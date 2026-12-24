import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { z } from 'zod';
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

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Read a snapshot while the process may still be writing the final line. */
export function parseJsonLines<Output, Input>(
  text: string, validator: z.ZodType<Output, Input>,
): Output[] {
  const records: Output[] = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      const parsed = validator.safeParse(JSON.parse(line));
      if (parsed.success) records.push(parsed.data);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return records;
}

const requestEntry = z.object({ req: z.json().optional() });
const requestDetails = z.object({ url: z.json().optional() });

/** The `req.url` of every line that has one. */
export function loggedUrls(text: string): string[] {
  const urls: string[] = [];
  const entries = parseJsonLines(text, requestEntry);
  for (const entry of entries) {
    const details = requestDetails.parse(entry.req ?? {});
    if (typeof details.url === 'string') urls.push(details.url);
  }
  return urls;
}

/** Send raw bytes and return the reply, so a request line `fetch` would refuse to build can be tested. */
export async function sendRaw(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let received = '';
    const socket = connect(port, '127.0.0.1');
    socket.on('data', (chunk: Buffer) => (received += chunk.toString('utf8')));
    socket.on('close', () => resolve(received));
    socket.on('error', reject);
    socket.write(request);
  });
}

export interface RunningServer {
  child: ReturnType<typeof spawn>;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null; exitedAtMs: number }>;
  port: number;
  stdout: () => string;
  stop: (output?: 'exit-only') => Promise<void>;
}

const listeningMessage = z.string().startsWith('opencrane-server listening on ');
const listeningEntry = z.object({ msg: listeningMessage });

/** Launch main.ts as a child process and wait until /healthz answers. */
export async function startServer(extraEnv: NodeJS.ProcessEnv = {}): Promise<RunningServer> {
  let port = 0;
  let stdout = '';
  let stderr = '';
  const child = spawn(process.execPath, ['--experimental-strip-types', ...(extraEnv['TEST_PROCESS_FAULTS'] ? ['--import', './apps/server/test/support/process/process-faults.ts'] : []), 'apps/server/src/main.ts'], {
    cwd: process.cwd(),
    // OTEL_EXPORTER_OTLP_ENDPOINT is blanked so the result never depends on what the host shell exports.
    // The OIDC settings are made-up test values: main.ts will not start without them, but nothing here
    // signs anyone in, so the issuer is never contacted.
    env: { ...process.env, ...TEST_OIDC_ENV, NATS_URL: '', NATS_CA_FILE: '', NATS_CERT_FILE: '', NATS_KEY_FILE: '', SILO_ID: '', DATABASE_URL: '', SHUTDOWN_GRACE_MS: '1000', PORT: '0', HOST: '127.0.0.1', LOG_LEVEL: 'info', OTEL_EXPORTER_OTLP_ENDPOINT: '', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null; exitedAtMs: number }>((resolve) => child.once('exit', (code, signal) => resolve({ code, signal, exitedAtMs: Date.now() })));
  child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));

  /** Ask the child to stop, hard-kill it after 3 seconds, and resolve only once it has exited. */
  const stop = async (output?: 'exit-only'): Promise<void> => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    child.kill('SIGTERM');
    const hardKill = setTimeout(() => child.kill('SIGKILL'), 3000);
    const result = await exited;
    clearTimeout(hardKill);
    if (result.code !== 0 || result.signal) {
      if (output === 'exit-only') {
        throw safeShutdownError(result, stdout);
      }
      throw new Error(`Server did not stop cleanly: ${JSON.stringify(result)}\n${stdout}\n${stderr}`);
    }
  };

  // Poll rather than guess a delay: a cold type-stripping boot can take seconds on a loaded machine.
  const deadline = Date.now() + 25_000;
  for (;;) {
    const failure = child.exitCode !== null ? `server exited early with code ${String(child.exitCode)}` : Date.now() >= deadline ? 'server never became healthy' : undefined;
    if (failure !== undefined) {
      await stop();
      throw new Error(`${failure}\nstdout:\n${stdout}\nstderr:\n${stderr}`);
    }
    const [ready] = parseJsonLines(stdout, listeningEntry);
    if (ready) port = Number(/http:\/\/127\.0\.0\.1:(\d+)/.exec(ready.msg)?.[1]);
    if (port && await fetch(`http://127.0.0.1:${port}/healthz`).then(async (response) => {
      await response.arrayBuffer();
      return response.ok;
    }, () => false)) {
      return { child, exited, port, stdout: () => stdout, stop };
    }
    await sleep(100);
  }
}

const shutdownStages = z.enum([
  'server shutdown started', 'server shutdown forced', 'server shutdown timed out',
  'server shutdown failed',
]);
const shutdownEntry = z.object({ msg: shutdownStages });

/** Only expose fixed shutdown messages. Other process output may contain private data. */
function safeShutdownError(result: Awaited<RunningServer['exited']>, stdout: string) {
  const code = result.code ?? 'none';
  const signal = result.signal ?? 'none';
  const error = new Error(`Server did not stop cleanly (exit code ${code}, signal ${signal})`);
  const entries = parseJsonLines(stdout, shutdownEntry);
  const last = entries.at(-1);
  return Object.assign(error, { shutdownStage: last?.msg });
}
