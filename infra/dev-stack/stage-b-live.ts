/** @file Run the shared demo tool server for a claimed development stack. */
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { readFile, writeFile, open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import type { DemoCredentials } from '../../tests/fixtures/demo-mcp/src/demo.types.ts';

import { requireStageBStack } from './stage-b-guard.ts';
import {
  missingStageBClaim, readStageBLaunch, stageBComposeOverride, StageBRole,
} from './stage-b-launch.ts';
import { recordDemoCalls } from './record-demo-calls.ts';

/** Match the Linux process states that make the claimed server unavailable. */
const ProcessState = {
  /** The child exited and its parent has yet to collect it. */
  Zombie: 'Z',
} as const;

const root = new URL('../../', import.meta.url).pathname.slice(0, -1);
const id = process.env['DEV_STACK_ID'];
const directory = await requireStageBStack(id, process.env['STAGE_B_CLAIMED_ID'] ?? missingStageBClaim,
  homedir(), root);
await readStageBLaunch();
const { readEnv } = await import('./config.ts');
const settings = await readEnv('settings');
assert.notEqual(settings['DEV_REAL_PROVIDER'], '1', 'Only the free model may run');
const { createDemoServer } = await import('../../tests/fixtures/demo-mcp/src/server.ts');
const accountsFile = process.env['DEMO_ACCOUNTS_FILE'];
const oauthRedirect = process.env['LOCAL_OAUTH_REDIRECT_URI'];
let credentials: DemoCredentials | undefined;
if (accountsFile) {
  const { demoAccountsSchema } = await import('../../tests/fixtures/demo-mcp/src/credential-tools.ts');
  const contents = await readFile(accountsFile, 'utf8');
  const accounts = demoAccountsSchema.parse(JSON.parse(contents));
  credentials = { accounts };
}
if (oauthRedirect && !credentials) {
  const { localOAuthCredentials } = await import('./test/oauth-demo.ts');
  credentials = localOAuthCredentials();
}
const demo = createDemoServer(undefined, credentials);
let closeOAuth: (() => Promise<void>) | undefined;
if (oauthRedirect) {
  if (!credentials) {
    throw new Error('Local OAuth needs demo accounts');
  }
  const { addLocalOAuthProvider } = await import('./test/oauth-demo.ts');
  closeOAuth = await addLocalOAuthProvider(demo, { redirectUri: oauthRedirect, directory,
    accessToken: credentials.accounts[0].key });
}
recordDemoCalls(demo, `${directory}/demo-calls.jsonl`);
await demo.listen({ path: `${directory}/stage-b-demo.sock` });
const execute = promisify(execFile);
const composeFile = `${directory}/stage-b-compose.json`;
const entry = 'infra/dev-stack/stage-b-entry.ts';
const override = stageBComposeOverride(root, directory, id!, Boolean(oauthRedirect));
await writeFile(composeFile, JSON.stringify(override), { mode: 0o600 });
const composeArgs = ['compose', '--project-name', `opencrane-dev-${id}`,
  '--env-file', `${directory}/settings.env`, '-f', 'infra/dev-stack/compose.yaml',
  '-f', 'infra/dev-stack/compose.secondary.yaml', '-f', composeFile];
try {
  await execute('docker', [...composeArgs, 'build', 'models'], { cwd: root });
} catch {
  await demo.close();
  throw new Error('Local TLS image build failed');
}
const record = await readFile(`${directory}/server.pid`, 'utf8');
const [pidText, started] = record.split(' ');
const pid = Number(pidText);

/** Use the Linux start time to reject a reused process identifier. */
async function fingerprint(processId: number)
{
  try {
    const stat = await readFile(`/proc/${processId}/stat`, 'utf8');
    const processNameEnd = stat.lastIndexOf(')');
    const details = stat.slice(processNameEnd + 2);
    const fields = details.split(' ');
    if (fields[0] === ProcessState.Zombie) {
      return undefined;
    }
    return fields[19];
  } catch {
    return undefined;
  }
}
assert(started && await fingerprint(pid) === started, 'Owned server process changed');
const environment = await readFile(`/proc/${pid}/environ`, 'utf8');
const env: NodeJS.ProcessEnv = {};
for (const field of environment.split('\0')) {
  const separator = field.indexOf('=');
  if (separator > 0) {
    env[field.slice(0, separator)] = field.slice(separator + 1);
  }
}
env['STAGE_B_CLAIMED_ID'] = id;
if (oauthRedirect) {
  env['MCP_OAUTH_CONFIGURATION_FILE'] = `${directory}/models/oauth.json`;
}
assert.equal(await fingerprint(pid), started, 'Owned server process changed');
process.kill(-pid, 'SIGTERM');
for (let attempt = 0; await fingerprint(pid) === started; attempt++) {
  assert(attempt < 150, 'Owned server did not stop');
  await delay(100);
}
const log = await open(`${directory}/stage-b-server.log`, 'a', 0o600);
const child = spawn(process.execPath, ['--experimental-strip-types', entry, StageBRole.Server],
  { cwd: root, env, detached: true, stdio: ['ignore', log.fd, log.fd] });
assert(child.pid, 'Rehearsal server did not start');
await log.close();
await writeFile(`${directory}/server.pid`, `${child.pid} ${await fingerprint(child.pid)}`);

/** Stop the replacement Server and both local fixtures when the rehearsal ends. */
async function close()
{
  child.kill('SIGTERM');
  await demo.close();
  await closeOAuth?.();
}

/** Make a shutdown failure visible to the caller of the rehearsal command. */
function failed()
{
  process.exitCode = 1;
}

/** Start cleanup once when the host sends a stop signal. */
function stop()
{
  const shutdown = close();
  void shutdown.catch(failed);
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
try {
  await execute('docker', [...composeArgs, 'up', '-d', '--no-deps', 'models'], { cwd: root });
  for (const endpoint of [
    `http://127.0.0.1:${settings['SERVER_PORT']}/healthz`,
    `http://127.0.0.1:${settings['MODEL_READINESS_PORT']}/healthz/ready`,
  ]) {
    let ready = false;
    for (let attempt = 0; attempt < 120 && !ready; attempt++) {
      try {
        ready = (await fetch(endpoint, { signal: AbortSignal.timeout(1000) })).ok;
      } catch {
        ready = false;
      }
      if (!ready) {
        await delay(1000);
      }
    }
    assert(ready, 'Injected service did not become ready');
  }
  console.log('PASS complete server and models processes ready with guarded local transport');
} catch {
  await close();
  throw new Error('Local rehearsal launch failed; inspect private process logs');
}
