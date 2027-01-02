/**
 * @file
 * Prepare the gateway program and watch it while it runs.
 *
 * The app starts the process. This file checks the program first, waits until it accepts traffic
 * and stops it when its usage can no longer be recorded.
 */
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

import { sha256Hex } from '@opencrane/events-digest';

import type {
  GatewayChild,
  GatewayCommand,
  GatewaySettings,
  RunningGateway,
} from './gateway.types.ts';
import { gatewayConfig } from './gateway-config.logic.ts';
import { gatewayUsage, observation, safeGatewayStderr } from './gateway-log.logic.ts';

// agentgateway v1.5.0. Checksum source and update steps:
// spikes/s0-2-gateway/scripts/fetch-tools.sh.
const linuxPlatform = 'linux';

const gatewayDigest = {
  linuxAmd64: 'daca5cda76e8c5ab0c1a75912fecf2d6365095403f810db72029c49d14a37e7b',
  darwinArm64: 'da432d35bd696da0564f7b2b6bbc783542b6b9c616d6c0c4d4c3daef9dfa11a1',
};

const fallbackSearchPath = '/usr/bin:/bin';

const stopSignal = 'SIGTERM';

/** Refuse unreviewed executables before writing private routes or handing a command to the app. */
export async function prepareGateway(options: GatewaySettings): Promise<GatewayCommand>
{
  const expected = process.platform === linuxPlatform
    ? gatewayDigest.linuxAmd64
    : gatewayDigest.darwinArm64;
  const binary = await readFile(options.binary);
  if (sha256Hex(binary) !== expected)
    throw new Error('Gateway digest mismatch');
  const config = gatewayConfig(options);
  await writeFile(options.configFile, JSON.stringify(config), { mode: 0o600 });
  const env = { PATH: process.env['PATH'] ?? fallbackSearchPath, RUST_LOG: 'info', NO_COLOR: '1' };
  return {
    binary: options.binary,
    arguments: ['-f', options.configFile],
    options: { env, stdio: ['ignore', 'pipe', 'pipe'] },
  };
}

const diagnosticLineLimit = 10;

const listenerTimeoutMs = 1000;

const readinessAttempts = 100;

const readinessIntervalMs = 50;

const localHost = '127.0.0.1';

/** Readiness can precede the request listener. A TCP probe creates no request audit. */
async function checkGatewayPorts(options: GatewaySettings): Promise<boolean>
{
  const status = await fetch(`http://${localHost}:${options.readinessPort}/healthz/ready`);
  if (!status.ok)
    return false;
  const probe = connect(options.port, localHost);
  /** Release a connection that has not reached the listener within its deadline. */
  function timedOut()
  {
    probe.destroy(new Error('Gateway listener timed out'));
  }
  probe.setTimeout(listenerTimeoutMs, timedOut);
  try
  {
    await once(probe, 'connect');
    return true;
  }
  finally
  {
    probe.destroy();
  }
}

/** Keep only safe diagnostics and usage records from the process output. */
function observeOutput(child: GatewayChild, usageFile: string)
{
  let writes = Promise.resolve();
  let usageFailure: Error | undefined;
  const stderrTail: string[] = [];
  const stderr = createInterface({ input: child.stderr });
  const lines = createInterface({ input: child.stdout });

  /** Retain a short list of safe diagnostics for a startup failure. */
  function recordStderr(line: string)
  {
    stderrTail.push(safeGatewayStderr(line));
    if (stderrTail.length > diagnosticLineLimit)
      stderrTail.shift();
  }

  /** Stop accepting traffic when the budget writer can no longer recover usage. */
  function writeFailed(cause: Error)
  {
    usageFailure ??= new Error('Gateway usage could not be recorded', { cause });
    child.kill(stopSignal);
  }

  /** Serialise validated usage in arrival order. Never persist raw lines or credentials. */
  function recordUsage(line: string)
  {
    const value = gatewayUsage(line);
    if (!value)
      return;
    const parsed = observation.safeParse(value);
    if (!parsed.success)
    {
      usageFailure ??= new Error('Gateway usage was invalid');
      return;
    }
    const record = `${JSON.stringify(parsed.data)}\n`;
    /** Append only when the previous record has finished writing. */
    function appendRecord()
    {
      return appendFile(usageFile, record, { mode: 0o600 });
    }
    const pending = writes.then(appendRecord);
    writes = pending.catch(writeFailed);
  }
  stderr.on('line', recordStderr);
  lines.on('line', recordUsage);

  /** Wait for both pipes to drain. The exit event can precede the final output. */
  async function waitForClose(): Promise<void>
  {
    await once(child, 'close');
  }
  const closed = waitForClose();
  /** Stop the child before releasing its usage log and diagnostic streams. */
  async function stop(signal: NodeJS.Signals = stopSignal)
  {
    if (child.exitCode === null && child.signalCode === null)
      child.kill(signal);
    await closed;
    await writes;
    lines.close();
    stderr.close();
    // A write can fail after the last health check, even while shutdown drains the pipes.
    if (usageFailure)
      throw usageFailure;
  }

  /** Require a running gateway and valid usage reports. */
  function healthy()
  {
    return child.exitCode === null && child.signalCode === null && !usageFailure;
  }

  /** Pass the listener error to the caller without disclosing private configuration. */
  function startupFailure()
  {
    const status = child.signalCode ? `signal ${child.signalCode}` : `exit code ${child.exitCode}`;
    const tail = stderrTail.join('\n');
    const detail = tail.trim();
    const message = `Gateway stopped (${status})`;
    if (detail)
      return new Error(`${message}: ${detail}`);
    return new Error(message);
  }
  return { stop, healthy, startupFailure };
}

/** Wait for both listeners and keep the usage log open until the last report is saved. */
export async function observeGateway(
  child: GatewayChild, options: GatewaySettings,
): Promise<RunningGateway>
{
  const { stop, healthy, startupFailure } = observeOutput(child, options.usageFile);
  options.onChildSpawn?.(child, stop);
  try
  {
    for (let i = 0; i < readinessAttempts; i++)
    {
      if (!healthy())
      {
        await stop();
        throw startupFailure();
      }
      try
      {
        if (await checkGatewayPorts(options))
          return { stop, healthy };
      }
      catch
      {
        // The listeners may still be starting. Check the child before probing again.
      }
      await delay(readinessIntervalMs);
    }
    throw new Error('Gateway readiness timed out');
  }
  catch (error)
  {
    await stop();
    throw error;
  }
}
