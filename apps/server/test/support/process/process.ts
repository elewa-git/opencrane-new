/** @file Run Server in a child process so tests can observe startup, requests and shutdown. */

import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { ProcessOutput, type RunningServer, type ServerExit } from './process.types.ts';

/** Give Server a local test identity independent of credentials in the parent environment. */
export const TEST_OIDC_ENV = {
  OIDC_ISSUER_URL: 'https://issuer.example.test',
  OIDC_CLIENT_ID: 'opencrane-test',
  OIDC_REDIRECT_URI: 'https://app.example.test/auth/callback',
  OIDC_COOKIE_SECRET: 'test-only-cookie-secret-test-only-cookie-secret',
  // Blanked so a value exported by the host shell cannot change the result.
  OIDC_CLIENT_SECRET_ENV_VAR: '',
  OIDC_COOKIE_SECURE: '',
  OIDC_ALLOW_INSECURE_REQUESTS: '',
  OIDC_EXPECTED_ORG_ID: '',
};

const loopback = '127.0.0.1';
const startupLimitMs = 25_000;
const pollIntervalMs = 100;
const hardKillDelayMs = 3000;
const testGracePeriod = '1000';
const notHealthy = 'server never became healthy';
const listeningPrefix = 'opencrane-server listening on ';

/** Read a snapshot while the process may still be writing the final line. */
export function parseJsonLines<Output, Input>(
  text: string, validator: z.ZodType<Output, Input>,
): Output[]
{
  const records: Output[] = [];
  for (const line of text.split('\n')) {
    if (!line)
      continue;
    try {
      const parsed = validator.safeParse(JSON.parse(line));
      if (parsed.success)
        records.push(parsed.data);
    } catch (error) {
      if (!(error instanceof SyntaxError))
        throw error;
    }
  }
  return records;
}

const json = z.json();
const optionalJson = json.optional();
const requestEntry = z.object({ req: optionalJson });
const requestDetails = z.object({ url: optionalJson });

/** The `req.url` of every line that has one. */
export function loggedUrls(text: string): string[]
{
  const urls: string[] = [];
  const entries = parseJsonLines(text, requestEntry);
  for (const entry of entries) {
    const details = requestDetails.parse(entry.req ?? {});
    if (typeof details.url === 'string')
      urls.push(details.url);
  }
  return urls;
}

/** Send a request line that the standard HTTP client would refuse to build. */
export async function sendRaw(port: number, request: string): Promise<string>
{
  /** Collect the response until Server closes its side of the connection. */
  function send(resolve: (response: string) => void, reject: (error: Error) => void)
  {
    let received = '';
    const socket = connect(port, loopback);

    /** Preserve each chunk in arrival order. */
    function receive(chunk: Buffer)
    {
      received += chunk.toString('utf8');
    }

    /** Return only after the last response bytes have arrived. */
    function closed()
    {
      resolve(received);
    }

    socket.on('data', receive);
    socket.on('close', closed);
    socket.on('error', reject);
    socket.write(request);
  }

  return new Promise<string>(send);
}

const logText = z.string();
const listeningMessage = logText.startsWith(listeningPrefix);
const listeningEntry = z.object({ msg: listeningMessage });

/** Clear host service settings before applying the caller's temporary test services. */
function launchServer(extraEnv: NodeJS.ProcessEnv)
{
  const args = ['--experimental-strip-types'];
  if (extraEnv['TEST_PROCESS_FAULTS'])
    args.push('--import', './apps/server/test/support/process/process-faults.ts');
  args.push('apps/server/src/main.ts');

  const env = {
    ...process.env,
    ...TEST_OIDC_ENV,
    NATS_URL: '',
    NATS_CA_FILE: '',
    NATS_CERT_FILE: '',
    NATS_KEY_FILE: '',
    SILO_ID: '',
    DATABASE_URL: '',
    SHUTDOWN_GRACE_MS: testGracePeriod,
    PORT: '0',
    HOST: loopback,
    LOG_LEVEL: 'info',
    // Do not send test telemetry to a collector configured by the parent shell.
    OTEL_EXPORTER_OTLP_ENDPOINT: '',
    ...extraEnv,
  };
  const stdio: ['ignore', 'pipe', 'pipe'] = ['ignore', 'pipe', 'pipe'];
  const options = { cwd: process.cwd(), env, stdio };
  return spawn(process.execPath, args, options);
}

/** Record the exit immediately, even if the child stops before opening a port. */
function watchExit(child: RunningServer['child'])
{
  /** Observe the first exit event and keep the parent's clock for timing checks. */
  function observe(resolve: (result: ServerExit) => void)
  {
    /** Distinguish an exit code from termination by a signal. */
    function onExit(code: number | null, signal: NodeJS.Signals | null)
    {
      const result = { code, signal, exitedAtMs: Date.now() };
      resolve(result);
    }
    child.once('exit', onExit);
  }
  return new Promise<ServerExit>(observe);
}

/** Return only after the health response body has been consumed. */
async function healthy(response: Response)
{
  await response.arrayBuffer();
  return response.ok;
}

/** A connection refusal during startup means the health endpoint is not ready yet. */
function notListening()
{
  return false;
}

/** Probe the port that Server actually bound on the loopback interface. */
function healthCheck(port: number)
{
  const response = fetch('http://' + loopback + ':' + port + '/healthz');
  return response.then(healthy, notListening);
}

/** Prefer an early exit over the startup deadline when both have occurred. */
function startupFailure(child: RunningServer['child'], deadline: number)
{
  if (child.exitCode !== null)
    return 'server exited early with code ' + String(child.exitCode);
  if (Date.now() >= deadline)
    return notHealthy;
  return undefined;
}

/** Launch main.ts and return control to the test once the health endpoint answers. */
export async function startServer(extraEnv: NodeJS.ProcessEnv = {}): Promise<RunningServer>
{
  let port = 0;
  let stdout = '';
  let stderr = '';
  const child = launchServer(extraEnv);
  const exited = watchExit(child);

  /** Keep normal output available for the listening message and test assertions. */
  function readOutput(chunk: Buffer)
  {
    stdout += chunk.toString('utf8');
  }

  /** Retain startup errors separately so failure reports identify each stream. */
  function readError(chunk: Buffer)
  {
    stderr += chunk.toString('utf8');
  }

  /** Give the caller an up-to-date snapshot, including output written after startup. */
  function outputText()
  {
    return stdout;
  }

  child.stdout.on('data', readOutput);
  child.stderr.on('data', readError);

  /** End a child that does not respond to its normal shutdown signal. */
  function forceStop()
  {
    child.kill('SIGKILL');
  }

  /** Send the shutdown signal once and check the result before returning. */
  async function stop(output?: typeof ProcessOutput.ExitOnly): Promise<void>
  {
    if (child.exitCode !== null || child.signalCode !== null)
      return;
    child.kill('SIGTERM');
    const hardKill = setTimeout(forceStop, hardKillDelayMs);
    const result = await exited;
    clearTimeout(hardKill);
    if (result.code !== 0 || result.signal) {
      if (output === ProcessOutput.ExitOnly)
        throw safeShutdownError(result, stdout);
      const status = JSON.stringify(result);
      throw new Error('Server did not stop cleanly: ' + status + '\\n' + stdout + '\\n' + stderr);
    }
  }

  const deadline = Date.now() + startupLimitMs;
  for (;;) {
    const failure = startupFailure(child, deadline);
    if (failure !== undefined) {
      await stop();
      throw new Error(failure + '\\nstdout:\\n' + stdout + '\\nstderr:\\n' + stderr);
    }
    const [ready] = parseJsonLines(stdout, listeningEntry);
    if (ready)
      port = Number(/http:\/\/127\.0\.0\.1:(\d+)/.exec(ready.msg)?.[1]);
    if (port && await healthCheck(port))
      return { child, exited, port, stdout: outputText, stop };
    await sleep(pollIntervalMs);
  }
}

// Keep these expected log messages independent of the Server logger.
const shutdownMessages = {
  Started: 'server shutdown started',
  Forced: 'server shutdown forced',
  TimedOut: 'server shutdown timed out',
  Failed: 'server shutdown failed',
} as const;
const shutdownStages = z.enum(shutdownMessages);
const shutdownEntry = z.object({ msg: shutdownStages });

/** Only expose fixed shutdown messages. Other process output may contain private data. */
function safeShutdownError(result: ServerExit, stdout: string)
{
  const absent = 'none';
  const code = result.code ?? absent;
  const signal = result.signal ?? absent;
  const error = new Error(`Server did not stop cleanly (exit code ${code}, signal ${signal})`);
  const entries = parseJsonLines(stdout, shutdownEntry);
  const last = entries.at(-1);
  const details = { shutdownStage: last?.msg };
  return Object.assign(error, details);
}
