/** @file Start the Computer watcher through a private Kubernetes proxy on the Server host. */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import type { Client } from 'minio/dist/esm/minio.mjs';

import { tokenIssuer } from '@opencrane/auth/tokens';
import { SandboxClient } from '@opencrane/isolation/workloads/kubernetes';
import { createLogger } from '@opencrane/observability';
import type { connectMcpCatalogue } from '@opencrane/projections/postgres';

import { watchBridges } from '../bridge.ts';
import type { ChatOptions } from '../options.ts';

type WatcherSettings = ChatOptions & {
  objects?: Client;
  gatewayCommandUrl?: string;
  catalogue?: Pick<ReturnType<typeof connectMcpCatalogue>, 'rows'>;
};

const proxyTimeoutMs = 10_000;
const localPort = /127\.0\.0\.1:(\d+)/u;

/** Wait for kubectl to announce the chosen loopback port before trying to reach any Pod. */
async function openProxy(kubeconfig: string)
{
  const args = ['--kubeconfig', kubeconfig, 'proxy', '--address=127.0.0.1', '--port=0'];
  const child = spawn('kubectl', args, { stdio: ['ignore', 'pipe', 'ignore'] });
  const ready = Promise.withResolvers<string>();

  /** Stop the child if it never announces a listening address. */
  function timedOut(): void
  {
    child.kill();
    ready.reject(new Error('Kubernetes bridge proxy timeout'));
  }

  /** Preserve the system error when kubectl cannot start. */
  function unavailable(cause: Error): void
  {
    ready.reject(new Error('Kubernetes bridge proxy unavailable', { cause }));
  }

  /** Stop startup when the proxy exits before opening a socket. */
  function exited(): void
  {
    ready.reject(new Error('Kubernetes bridge proxy exited'));
  }

  /** Ignore unrelated output and accept only the local address requested at startup. */
  function announced(line: string): void
  {
    const match = localPort.exec(line);
    const port = match?.[1];
    if (port)
      ready.resolve(`http://127.0.0.1:${port}`);
  }

  const timeout = setTimeout(timedOut, proxyTimeoutMs);
  child.once('error', unavailable);
  child.once('exit', exited);
  const lines = createInterface({ input: child.stdout });
  lines.on('line', announced);
  try
  {
    const url = await ready.promise;
    return { child, url };
  }
  finally
  {
    clearTimeout(timeout);
    lines.off('line', announced);
  }
}

/** Keep the credential issuer and the proxy alive for the lifetime of the watcher. */
export async function startBridges(
  options: WatcherSettings, kubeconfig: string, namespace: string,
  privateKeyPath: string, issuer: string,
)
{
  const signing = { privateKeyPath, issuer };
  const tokens = await tokenIssuer(signing);
  const { child, url } = await openProxy(kubeconfig);
  const stop = new AbortController();
  const keyDirectory = process.env['MEMORY_KEY_DIRECTORY']?.trim();

  /** Let approval routes ask a connected Computer about a waiting call. */
  function installRetainedCall(read: NonNullable<ChatOptions['retainedCall']>): void
  {
    options.retainedCall = read;
  }

  /** Let a due routine wake its Computer through the same watcher. */
  function installRoutineWake(wake: NonNullable<ChatOptions['routineWake']>): void
  {
    options.routineWake = wake;
  }

  const memory = keyDirectory ? { keyDirectory } : {};
  const bridgeOptions = { ...options, ...memory, installRetainedCall, installRoutineWake };
  const sandbox = new SandboxClient(kubeconfig, namespace);
  const work = watchBridges(bridgeOptions, tokens, sandbox, url, stop.signal);

  /** Restart Server because no Computer is reachable without the watcher. */
  function watcherFailed(error: Error): never
  {
    const logger = createLogger('bridge');
    const details = { err: error };
    logger.fatal(details, 'Bridge watcher stopped. Restarting Server.');
    stop.abort();
    child.kill();
    process.exit(1);
  }

  void work.catch(watcherFailed);

  /** Cancel the watcher and release its private connection before Server shuts down. */
  async function close(): Promise<void>
  {
    stop.abort();
    child.kill();
    await work;
  }

  return close;
}
