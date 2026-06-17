import { spawnSync } from 'node:child_process';
import { createOpsService } from './index';

type Flags = Map<string, string[]>;

interface OmniWhere {
  instance?: string;
  chat?: string;
  message?: string;
  warning?: string;
}

interface OmniChat {
  id: string;
  externalId?: string | null;
  canonicalId?: string | null;
  name?: string | null;
}

interface OmniMessage {
  id: string;
  chatId: string;
  isFromMe: boolean;
  textContent?: string | null;
  senderDisplayName?: string | null;
  rawPayload?: {
    key?: {
      remoteJid?: string;
      remoteJidAlt?: string;
    };
    originalLidJid?: string;
    resolvedPhoneJid?: string;
    resolvedSenderPhone?: string;
    pushName?: string;
    messageType?: string;
    type?: string;
    mediaType?: string;
    mimeType?: string;
    mimetype?: string;
    message?: Record<string, unknown>;
    messages?: Record<string, unknown>;
    [key: string]: unknown;
  } | null;
}

const TEXT_ONLY_REPLY = [
  '[Assistente]',
  'Recebi sua mensagem, mas por enquanto este atendimento aceita apenas texto simples.',
  'Não consigo processar imagens, vídeos, áudios, figurinhas, documentos ou mensagens sem texto legível. Descreva sua solicitação em texto, por favor.',
].join('\n');

const UNREADABLE_MESSAGE_REPLY = [
  '[Assistente]',
  'Recebi uma atualização do WhatsApp, mas não consegui identificar uma mensagem de texto para atendimento.',
  'Por favor, envie novamente sua solicitação em texto simples. Posso ajudar com produtos, reservas, adoção e consultas veterinárias.',
].join('\n');

const TEMPORARY_ERROR_REPLY = [
  '[Assistente]',
  'Recebi sua mensagem, mas tive uma instabilidade ao processar o atendimento agora.',
  'Por favor, tente novamente em alguns instantes. Se for urgente para o animal, procure atendimento veterinário presencial.',
].join('\n');

function parseFlags(argv: string[]): Flags {
  const flags: Flags = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token?.startsWith('--')) continue;
    const name = token.slice(2);
    const next = argv[i + 1];
    const value = next !== undefined && !next.startsWith('--') ? next : 'true';
    if (value !== 'true') i += 1;
    const current = flags.get(name) ?? [];
    current.push(value);
    flags.set(name, current);
  }
  return flags;
}

function flag(flags: Flags, name: string): string | undefined {
  return flags.get(name)?.at(-1);
}

function boolFlag(flags: Flags, name: string): boolean {
  return flag(flags, name) === 'true';
}

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    env: process.env,
  });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`${command} ${args.join(' ')} failed${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout.trim();
}

function tryJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function isUuid(value: string | undefined): boolean {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function latestInbound(messages: OmniMessage[]): OmniMessage | null {
  return messages.find((message) => !message.isFromMe) ?? null;
}

function roleChatId(message: OmniMessage, fallback?: string): string | undefined {
  return (
    message.rawPayload?.key?.remoteJid ??
    message.rawPayload?.originalLidJid ??
    message.rawPayload?.resolvedPhoneJid ??
    message.rawPayload?.key?.remoteJidAlt ??
    fallback
  );
}

async function resolveChatUuid(instanceId: string | undefined, chatRef: string | undefined): Promise<string | undefined> {
  if (!chatRef || isUuid(chatRef)) return chatRef;
  const args = ['chats', 'list', '--json'];
  if (instanceId) args.push('--instance', instanceId);
  const output = run('omni', args);
  const chats = tryJson<OmniChat[] | { items?: OmniChat[] }>(output);
  const items = Array.isArray(chats) ? chats : chats?.items ?? [];
  return items.find((chat) => chat.id === chatRef || chat.externalId === chatRef || chat.canonicalId === chatRef || chat.name === chatRef)?.id;
}

function isMediaMarker(key: string, value: unknown): boolean {
  const normalizedKey = key.toLowerCase();
  if (
    /(?:imagemessage|videomessage|audiomessage|documentmessage|stickermessage|pttmessage|viewoncemessage|documentwithcaptionmessage)/.test(normalizedKey)
  ) {
    return true;
  }
  if (/^(?:messagetype|type|mediatype|mimetype|mimetype)$/.test(normalizedKey) && typeof value === 'string') {
    const normalizedValue = value.toLowerCase();
    return /(?:image|video|audio|document|sticker|media|ptt|application\/|image\/|video\/|audio\/)/.test(normalizedValue);
  }
  return false;
}

function hasMediaPayload(value: unknown, depth = 0): boolean {
  if (!value || typeof value !== 'object' || depth > 4) return false;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (isMediaMarker(key, child)) return true;
    if (hasMediaPayload(child, depth + 1)) return true;
  }
  return false;
}

function isSupportedTextMessage(message: OmniMessage): boolean {
  if (hasMediaPayload(message.rawPayload)) return false;
  const text = message.textContent?.trim();
  return !!text;
}

async function main(): Promise<void> {
  const flags = parseFlags(Bun.argv.slice(2));
  const dryRun = boolFlag(flags, 'dry-run');
  const limit = flag(flags, 'history-limit') ?? '8';
  const explicitMessage = flag(flags, 'message');
  const explicitMessageKind = flag(flags, 'message-kind') ?? flag(flags, 'kind');

  const whereOutput = (() => {
    try {
      return run('omni', ['where', '--json']);
    } catch {
      return '';
    }
  })();
  const where = whereOutput ? tryJson<OmniWhere>(whereOutput) : null;

  const instanceId = flag(flags, 'instance-id') ?? flag(flags, 'instance') ?? where?.instance ?? process.env.OMNI_INSTANCE;
  const chatRef = flag(flags, 'chat-id') ?? flag(flags, 'chat') ?? where?.chat ?? process.env.OMNI_CHAT ?? process.env.GENIE_OMNI_CHAT_ID;
  const chatUuid = await resolveChatUuid(instanceId, chatRef);

  let inbound: OmniMessage | null = null;
  if (explicitMessage !== undefined || explicitMessageKind !== undefined) {
    const explicitRoleChatId = flag(flags, 'role-chat-id') ?? chatRef;
    const explicitPhone = flag(flags, 'phone')?.replace(/^\+/, '');
    const explicitDisplayName = flag(flags, 'display-name');
    const kind = explicitMessageKind ?? 'text';
    inbound = {
      id: flag(flags, 'message-id') ?? 'manual',
      chatId: chatUuid ?? chatRef ?? 'manual',
      isFromMe: false,
      ...(explicitMessage !== undefined && { textContent: explicitMessage }),
      ...(explicitDisplayName !== undefined && { senderDisplayName: explicitDisplayName }),
      rawPayload: {
        messageType: kind,
        type: kind,
        key: {
          ...(explicitRoleChatId !== undefined && { remoteJid: explicitRoleChatId }),
        },
        ...(explicitPhone !== undefined && { resolvedSenderPhone: explicitPhone }),
      },
    };
  } else {
    const historyArgs = ['history', '--limit', limit, '--json'];
    if (instanceId) historyArgs.push('--instance', instanceId);
    if (chatUuid) historyArgs.push('--chat', chatUuid);
    const history = tryJson<OmniMessage[]>(run('omni', historyArgs)) ?? [];
    inbound = latestInbound(history);
  }

  if (!inbound) {
    let sent = false;
    if (!dryRun && instanceId && chatUuid) {
      run('omni', ['done', '--instance', instanceId, '--chat', chatUuid, UNREADABLE_MESSAGE_REPLY]);
      sent = true;
    }
    console.log(
      JSON.stringify(
        {
          ok: true,
          handled: sent || dryRun,
          sent,
          action: 'unreadable_message',
          reply: UNREADABLE_MESSAGE_REPLY,
          reason: 'no_inbound_message',
          where,
          inbound: {
            chatUuid,
            instanceId,
          },
        },
        null,
        2,
      ),
    );
    return;
  }

  const opsChatId = roleChatId(inbound, chatRef);
  const displayName = inbound.senderDisplayName ?? inbound.rawPayload?.pushName ?? flag(flags, 'display-name') ?? 'WhatsApp user';
  const phone = inbound.rawPayload?.resolvedSenderPhone ? `+${inbound.rawPayload.resolvedSenderPhone}` : flag(flags, 'phone');

  if (!isSupportedTextMessage(inbound)) {
    let sent = false;
    if (!dryRun) {
      if (!instanceId || !chatUuid) throw new Error('Omni instance and chat UUID are required to close an unsupported WhatsApp turn');
      run('omni', ['done', '--instance', instanceId, '--chat', chatUuid, TEXT_ONLY_REPLY]);
      sent = true;
    }
    console.log(
      JSON.stringify(
        {
          ok: true,
          handled: true,
          sent,
          action: 'unsupported_message',
          reply: TEXT_ONLY_REPLY,
          reason: hasMediaPayload(inbound.rawPayload) ? 'media_or_attachment' : 'missing_text',
          simulationEvent: null,
          inbound: {
            id: inbound.id,
            chatId: opsChatId,
            chatUuid,
            instanceId,
          },
        },
        null,
        2,
      ),
    );
    return;
  }

  const service = createOpsService();
  try {
    await service.migrate();
    const result = await service.handleInboundMessage(inbound.textContent!, {
      chatId: opsChatId,
      instanceId,
      displayName,
      phone,
      messageId: inbound.id,
    });

    let sent = false;
    if (result.handled && !dryRun) {
      if (!instanceId || !chatUuid) throw new Error('Omni instance and chat UUID are required to close a handled WhatsApp turn');
      run('omni', ['done', '--instance', instanceId, '--chat', chatUuid, result.reply]);
      sent = true;
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          handled: result.handled,
          sent,
          action: result.action,
          reply: result.reply,
          simulationEvent: result.simulationEvent
            ? {
                id: result.simulationEvent.id,
                kind: result.simulationEvent.kind,
                summary: result.simulationEvent.summary,
                metadata: result.simulationEvent.metadata,
              }
            : null,
          inbound: {
            id: inbound.id,
            text: inbound.textContent,
            chatId: opsChatId,
            chatUuid,
            instanceId,
          },
        },
        null,
        2,
      ),
    );
  } catch (error) {
    let sent = false;
    if (!dryRun && instanceId && chatUuid) {
      run('omni', ['done', '--instance', instanceId, '--chat', chatUuid, TEMPORARY_ERROR_REPLY]);
      sent = true;
    }
    console.log(
      JSON.stringify(
        {
          ok: false,
          handled: sent || dryRun,
          sent,
          action: 'temporary_error',
          reply: TEMPORARY_ERROR_REPLY,
          error: error instanceof Error ? error.message : String(error),
          inbound: {
            id: inbound.id,
            chatId: opsChatId,
            chatUuid,
            instanceId,
          },
        },
        null,
        2,
      ),
    );
    if (!sent && !dryRun) process.exitCode = 1;
  } finally {
    await service.close();
  }
}

await main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
