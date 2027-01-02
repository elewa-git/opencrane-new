/** @file Run the native compaction check in its own RAM home with a separate test proxy. */
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chown, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';

import { privateConfig, privateEnvironments } from '/app/src/codex/codex-config.ts';
import { privateCodexLaunch } from '/app/src/codex/private-codex.ts';
import { proxy } from '/app/src/gateway/proxy.ts';
import { proxyControl } from '/app/src/gateway/proxy-control.ts';

const privateUser = 1003;
const lifetimeMs = 120_000;

/** Give the isolated child only its own files and the address of its test proxy. */
async function prepare(home, address)
{
  const config = home + '/codex/config.toml';
  const environments = home + '/codex/environments.toml';
  const ownerOnly = { mode: 0o700 };
  const folders = [home + '/codex', home + '/tmp', home + '/work'];
  for (const folder of folders)
    await mkdir(folder, ownerOnly);
  const settings = privateConfig('gpt-6.1-sol');
  const original = 'http://127.0.0.1:8080/v1';
  if (!settings.includes(original))
    throw new Error('Private proxy address missing');
  await writeFile(config, settings.replace(original, address + '/v1'));
  await writeFile(environments, privateEnvironments());
  for (const path of [...folders, config, environments, home])
    await chown(path, privateUser, privateUser);
}

/** Bind a fresh caller to one thread. Never reach the running bridge's control socket. */
async function start(home, runtime, controlSocket, key, run)
{
  await prepare(home, runtime.url);
  const turnId = randomUUID();
  const expires = Date.now() + lifetimeMs;
  const binding = { turnId, conversation: turnId, generation: 1, inputGeneration: 1, expires };
  const access = runtime.privateCaller(binding);
  /** Authorise the thread once Codex returns its id. */
  async function grant(thread)
  {
    access.bind(thread);
    const input = { ...binding, thread, computer: 'probe-computer', token: 'probe-turn' };
    await proxyControl('/grant', input, controlSocket, key);
  }
  const launch = privateCodexLaunch(home, access.caller);
  const child = spawn(launch.command, launch.args, launch.options);
  const exited = once(child, 'exit');
  try
  {
    return await run(child, grant);
  }
  finally
  {
    access.close();
    child.stdin.end();
    await exited;
  }
}

/** Keep each test credential in the disposable Pod and remove all files after child exit. */
export async function withPrivateChild(run)
{
  const root = await mkdtemp('/home/private/qualification-');
  const key = randomBytes(32).toString('hex');
  const controlSocket = root + '/control.sock';
  const options = { controlSocket, callerPath: root + '/caller', port: 0 };
  try
  {
    const runtime = await proxy(process.env.GATEWAY, options, undefined, undefined, key);
    try
    {
      const home = await mkdtemp('/home/private/turn-');
      try
      {
        return await start(home, runtime, controlSocket, key, run);
      }
      finally
      {
        await rm(home, { recursive: true, force: true });
      }
    }
    finally
    {
      await runtime.close();
    }
  }
  finally
  {
    await rm(root, { recursive: true, force: true });
  }
}
