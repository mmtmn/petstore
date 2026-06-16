import { spawnSync } from 'node:child_process';
import { createOpsService } from './index';

interface DispatchableMessage {
  id: string;
  whatsappInstanceId: string | null;
  whatsappChatId: string | null;
  title: string;
  body: string;
}

const service = createOpsService();
await service.migrate();

const dryRun = process.argv.includes('--dry-run');
const chatIdArgIndex = process.argv.indexOf('--chat-id');
const chatId = chatIdArgIndex >= 0 ? process.argv[chatIdArgIndex + 1] : process.env.OMNI_CHAT ?? process.env.GENIE_OMNI_CHAT_ID;

if (!chatId) {
  throw new Error('Provide --chat-id or run inside an Omni turn to dispatch messages');
}

const messages = (await service.inbox({ chatId }, false)) as DispatchableMessage[];
const sentIds: string[] = [];

for (const message of messages) {
  if (!message.whatsappInstanceId || !message.whatsappChatId) continue;
  const text = `*${message.title}*\n${message.body}`;
  if (dryRun) {
    console.log(JSON.stringify({ dryRun: true, instance: message.whatsappInstanceId, to: message.whatsappChatId, text }));
    continue;
  }
  const result = spawnSync(
    'omni',
    ['send', '--instance', message.whatsappInstanceId, '--to', message.whatsappChatId, '--text', text],
    { encoding: 'utf-8', stdio: 'pipe' },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `omni send failed for message ${message.id}`);
  }
  sentIds.push(message.id);
}

if (sentIds.length > 0) {
  await service.markMessagesSent(sentIds);
}
await service.close();

console.log(JSON.stringify({ dispatched: sentIds.length, dryRun }, null, 2));
