import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'bun:test';

function runWhatsappTurn(args: string[]) {
  const result = spawnSync('bun', ['src/ops/whatsapp-turn.ts', ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`whatsapp-turn failed: ${result.stderr || result.stdout}`);
  }
  return JSON.parse(result.stdout) as {
    handled: boolean;
    action: string;
    reason?: string;
    reply: string;
    simulationEvent: unknown;
  };
}

describe('whatsapp-turn media handling', () => {
  test('rejects explicit image messages before the ops service', () => {
    const result = runWhatsappTurn([
      '--dry-run',
      '--message-kind',
      'imageMessage',
      '--message',
      'foto da ração',
      '--instance-id',
      'inst',
      '--chat-id',
      '00000000-0000-4000-8000-000000000001',
      '--role-chat-id',
      '5511999999999@s.whatsapp.net',
      '--message-id',
      'wa-image-1',
    ]);

    expect(result.handled).toBe(true);
    expect(result.action).toBe('unsupported_message');
    expect(result.reason).toBe('media_or_attachment');
    expect(result.reply).toContain('Recebi sua mensagem');
    expect(result.reply).toContain('texto simples');
    expect(result.simulationEvent).toBeNull();
  });

  test('rejects messages without readable text with a user-facing reply', () => {
    const result = runWhatsappTurn([
      '--dry-run',
      '--message-kind',
      'text',
      '--instance-id',
      'inst',
      '--chat-id',
      '00000000-0000-4000-8000-000000000001',
      '--role-chat-id',
      '5511999999999@s.whatsapp.net',
      '--message-id',
      'wa-empty-text-1',
    ]);

    expect(result.handled).toBe(true);
    expect(result.action).toBe('unsupported_message');
    expect(result.reason).toBe('missing_text');
    expect(result.reply).toContain('Recebi sua mensagem');
    expect(result.reply).toContain('texto simples');
    expect(result.simulationEvent).toBeNull();
  });
});
