import { afterEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempRoots: string[] = [];
const instanceId = '11111111-2222-3333-4444-555555555555';

function writeExecutable(path: string, content: string): void {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

function makeWorkspace(): { root: string; env: NodeJS.ProcessEnv; logPath: string; queryPath: string } {
  const root = mkdtempSync(join(tmpdir(), 'petstore-script-test-'));
  tempRoots.push(root);

  mkdirSync(join(root, 'scripts'), { recursive: true });
  mkdirSync(join(root, 'apps/sim-web'), { recursive: true });
  mkdirSync(join(root, 'agents/petcare-concierge'), { recursive: true });
  mkdirSync(join(root, 'data'), { recursive: true });
  mkdirSync(join(root, 'home'), { recursive: true });

  for (const script of ['bootstrap-upstreams.sh', 'install-wizard.sh', 'register-agent.sh', 'wire-omni.sh']) {
    const target = join(root, 'scripts', script);
    copyFileSync(join(process.cwd(), 'scripts', script), target);
    chmodSync(target, 0o755);
  }
  copyFileSync(join(process.cwd(), '.env.example'), join(root, '.env.example'));

  const bin = join(root, 'bin');
  const logPath = join(root, 'commands.log');
  const queryPath = join(root, 'genie-query.sql');
  const registeredPath = join(root, 'genie.registered');
  mkdirSync(bin, { recursive: true });

  writeExecutable(
    join(bin, 'bun'),
    `#!/usr/bin/env bash
set -euo pipefail
echo "bun:$PWD:$*" >> "$PETSTORE_TEST_LOG"
exit 0
`,
  );

  writeExecutable(
    join(bin, 'genie'),
    `#!/usr/bin/env bash
set -euo pipefail
echo "genie:$*" >> "$PETSTORE_TEST_LOG"
registered="$PETSTORE_FAKE_GENIE_REGISTERED"
if [[ "\${PETSTORE_FAKE_GENIE_PRE_REGISTERED:-0}" == "1" ]]; then
  touch "$registered"
fi
if [[ "\${1:-}" == "dir" && "\${2:-}" == "ls" ]]; then
  if [[ -f "$registered" ]]; then
    echo '{"ok":true}'
    exit 0
  fi
  exit 1
fi
if [[ "\${1:-}" == "agent" && "\${2:-}" == "register" ]]; then
  touch "$registered"
  exit 0
fi
if [[ "\${1:-}" == "db" && "\${2:-}" == "query" ]]; then
  printf '%s\\n' "\${*:3}" > "$PETSTORE_TEST_GENIE_QUERY"
  exit 0
fi
exit 0
`,
  );

  writeExecutable(
    join(bin, 'omni'),
    `#!/usr/bin/env bash
set -euo pipefail
echo "omni:$*" >> "$PETSTORE_TEST_LOG"
if [[ "\${1:-}" == "instances" && "\${2:-}" == "create" ]]; then
  echo "Created instance $OMNI_FAKE_INSTANCE_ID"
fi
exit 0
`,
  );

  writeExecutable(
    join(bin, 'docker'),
    `#!/usr/bin/env bash
set -euo pipefail
echo "docker:$*" >> "$PETSTORE_TEST_LOG"
if [[ "\${1:-}" == "compose" && "\${2:-}" == "version" ]]; then
  echo "Docker Compose version fake"
fi
exit 0
`,
  );

  for (const command of ['curl', 'git', 'go', 'pm2', 'tmux', 'unzip']) {
    writeExecutable(
      join(bin, command),
      `#!/usr/bin/env bash
set -euo pipefail
echo "${command}:$*" >> "$PETSTORE_TEST_LOG"
exit 0
`,
    );
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: join(root, 'home'),
    OMNI_FAKE_INSTANCE_ID: instanceId,
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    PETSTORE_FAKE_GENIE_REGISTERED: registeredPath,
    PETSTORE_TEST_GENIE_QUERY: queryPath,
    PETSTORE_TEST_LOG: logPath,
  };

  return { root, env, logPath, queryPath };
}

function runScript(root: string, env: NodeJS.ProcessEnv, script: string, args: string[] = [], extraEnv: NodeJS.ProcessEnv = {}) {
  return spawnSync('bash', [join(root, 'scripts', script), ...args], {
    cwd: root,
    env: { ...env, ...extraEnv },
    encoding: 'utf8',
  });
}

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('Genie and Omni setup scripts', () => {
  test('register-agent registers a Codex-backed Genie agent and writes provider metadata', () => {
    const { root, env, logPath, queryPath } = makeWorkspace();
    const result = runScript(root, env, 'register-agent.sh', [], {
      ...env,
      GENIE_AGENT_SCOPE: 'project',
      PETCARE_AGENT_NAME: 'petcare-test',
      PETCARE_CODEX_MODEL: 'gpt-5.4',
    });

    expect(result.status).toBe(0);
    const log = read(logPath);
    expect(log).toContain(`bun:${root}:install`);
    expect(log).toContain(`bun:${root}:run seed`);
    expect(log).toContain(`genie:agent register petcare-test --dir ${root}/agents/petcare-concierge --prompt-mode append --skip-omni`);
    expect(log).toContain('genie:db query');
    expect(read(queryPath)).toContain("'provider', 'codex'");
    expect(read(queryPath)).toContain("'model', 'gpt-5.4'");
  });

  test('register-agent can skip project setup when the wizard already handled it', () => {
    const { root, env, logPath } = makeWorkspace();
    const result = runScript(root, env, 'register-agent.sh', [], {
      ...env,
      PETCARE_AGENT_NAME: 'petcare-test',
      PETSTORE_REGISTER_PROJECT_SETUP: '0',
    });

    expect(result.status).toBe(0);
    const log = read(logPath);
    expect(log).not.toContain('bun:');
    expect(result.stdout).toContain('Skipping project dependency install/seed before Genie registration.');
    expect(log).toContain('genie:agent register petcare-test');
  });

  test('wire-omni connects the Omni instance to the Genie agent with configured bridge options', () => {
    const { root, env, logPath } = makeWorkspace();
    const result = runScript(root, env, 'wire-omni.sh', [instanceId], {
      ...env,
      GENIE_NATS_URL: 'nats://127.0.0.1:4222',
      OMNI_CONNECT_MODE: 'streaming',
      OMNI_REPLY_FILTER: 'raw',
      PETCARE_AGENT_NAME: 'petcare-test',
    });

    expect(result.status).toBe(0);
    const log = read(logPath);
    expect(log).toContain('genie:agent register petcare-test');
    expect(log).toContain(`omni:connect ${instanceId} petcare-test --mode streaming --reply-filter raw --nats-url nats://127.0.0.1:4222`);
  });

  test('install-wizard performs one project setup pass and migrates local Postgres', () => {
    const { root, env, logPath } = makeWorkspace();
    const result = runScript(root, env, 'install-wizard.sh', ['--no-start']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Skipping project dependency install/seed; caller will handle project setup.');
    expect(read(join(root, '.env'))).toContain(`PETSTORE_REPO_ROOT=${root}`);

    const log = read(logPath);
    expect(log.match(/^bun:.*:install$/gm)?.length).toBe(2);
    expect(log.match(/^bun:.*:run seed$/gm)?.length).toBe(1);
    expect(log).toContain('docker:compose up -d postgres');
    expect(log).toContain('docker:compose exec -T postgres pg_isready -U petstore -d petstore');
    expect(log).toContain(`bun:${root}:run ops:migrate`);
  });

  test('install-wizard wires WhatsApp through Omni and Genie when an instance id is returned', () => {
    const { root, env, logPath } = makeWorkspace();
    const result = runScript(root, env, 'install-wizard.sh', ['--with-whatsapp', '--instance-name', 'qa-wa', '--no-start']);

    expect(result.status).toBe(0);
    const log = read(logPath);
    expect(log).toContain('omni:install');
    expect(log).toContain('omni:start');
    expect(log).toContain('omni:instances create --name qa-wa --channel whatsapp-baileys');
    expect(log).toContain(`omni:connect ${instanceId} petcare-concierge --mode turn-based --reply-filter filtered --nats-url localhost:4222`);
    expect(log).toContain(`omni:instances connect ${instanceId} --force-new-qr`);
    expect(log).toContain(`omni:instances qr ${instanceId} --no-watch`);
    expect(log).toContain('genie:serve start');
    expect(log.match(/^bun:.*:run seed$/gm)?.length).toBe(1);
  });
});
