/** @file Validate a worker operation against a live supervisor registration without starting it. */

import { sha256HexOfJson } from '@opencrane/events/digest';
import { record } from '../../codex/http.ts';

/** Identify the executor connection that owns the operation. */
export type Binding = Readonly<{
  /** Executor assigned by the supervisor. */
  executorId: string;
  /** Silo that issued this binding. */
  siloId: string;
  /** Person whose request is being checked. */
  personId: string;
  /** Computer running this executor. */
  computerId: string;
  /** Registered process on this connection. */
  processId: string;
  /** Computer generation that must still be active. */
  generation: number;
}>;
/** Bind one approved operation and its destination to an executor connection. */
export type Registration = Binding & Readonly<{
  /** Codex thread that requested the operation. */
  threadId: string;
  /** Tool invocation covered by this approval. */
  toolCallId: string;
  /** Turn that owns the request. */
  turnId: string;
  /** Unique operation and workspace name. */
  operationId: string;
  /** Digest of the exact arguments, working directory and saved input. */
  operationDigest: string;
  /** Approved destination host. */
  host: string;
  /** Approved destination port. */
  port: number;
  /** Time in milliseconds after which the approval expires. */
  expiresAt: number;
}>;
/** Look up a current registration by its trusted connection binding. */
export type Lookup = (binding: Binding) => {
  /** Expected operation and approval lifetime. */
  registration: Registration;
  /** Saved operation input for the registered request. */
  input: string;
  // Claim this exact registration atomically, only while it is current and unused.
  // Share its consumed state across every lookup and connection; never reset it on retry.
  /** Claim this registration once before returning the plan. */
  consume: () => boolean;
} | undefined;

type PrivateInput = { lockfile: string; manifest: string | undefined };
const inputs = new WeakMap<object, PrivateInput>();

// Hand the checked bytes to preparation once; copied plans carry no permission.
/** Release the checked input exactly once to the code that prepares the workspace. */
export function takeWorkerInput(plan: object) {
  const input = inputs.get(plan);
  if (!input) {
    throw new Error('worker_input_refused');
  }
  inputs.delete(plan);
  return input;
}

const limits = Object.freeze({ wallMs: 300_000, idleMs: 30_000,
  outputBytes: 65_536, excerptLimit: 2000, frameBytes: 65_536 });
const npmForm = ['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund'];
const version = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;

/** Reject unexpected request fields. */
function only(value: Record<string, unknown>, keys: string[]) {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new Error();
  }
}
/** Require non-empty operation text. */
function text(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error();
  return value;
}
/** Validate the HTTPS address before comparing it with the approved destination. */
function httpsDestination(value: string) {
  const url = new URL(value);
  const hostname = url.hostname;
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.href !== value || !/^[a-z0-9.-]+\.[a-z]{2,63}$/u.test(hostname) ||
      /[%\\\s]/u.test(value)) throw new Error();
  for (const label of hostname.split('.')) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label)) throw new Error();
  }
  return { host: hostname, port: Number(url.port || 443) };
}
/** Check every declared version against its installed package. */
function pinnedDependencies(raw: unknown, packages: Record<string, unknown>) {
  if (raw === undefined) return;
  const dependencies = record(raw);
  for (const [name, pinned] of Object.entries(dependencies)) {
    if (!packageName.test(name) || !version.test(text(pinned))) throw new Error();
    const installed = record(packages[`node_modules/${name}`]);
    if (installed['version'] !== pinned) throw new Error();
  }
}
/** Validate the locked package tree and derive its private manifest. */
function checkLockfile(input: string) {
  const lock = record(JSON.parse(input));
  only(lock, ['lockfileVersion', 'packages']);
  if (lock['lockfileVersion'] !== 3) throw new Error();
  const packages = record(lock['packages']);
  const root = record(packages['']);
  only(root, ['dependencies']);
  pinnedDependencies(root['dependencies'], packages);
  if (Object.keys(packages).length < 2) throw new Error();
  for (const [path, raw] of Object.entries(packages)) {
    if (path === '') continue;
    const name = path.slice('node_modules/'.length);
    if (!path.startsWith('node_modules/') || !packageName.test(name)) throw new Error();
    const entry = record(raw);
    only(entry, ['version', 'resolved', 'integrity', 'dependencies']);
    const pinned = text(entry['version']);
    if (!version.test(pinned)) throw new Error();
    const resolved = text(entry['resolved']);
    const destination = httpsDestination(resolved);
    const segments = name.split('/');
    const basename = segments.at(-1)!;
    const expected = `https://registry.npmjs.org/${name}/-/${basename}-${pinned}.tgz`;
    if (destination.host !== 'registry.npmjs.org' || resolved !== expected) throw new Error();
    const integrity = text(entry['integrity']);
    if (!/^sha512-[A-Za-z0-9+/]{86}==$/u.test(integrity)) throw new Error();
    pinnedDependencies(entry['dependencies'], packages);
  }
  const manifest = { private: true, dependencies: root['dependencies'] ?? {} };
  return JSON.stringify(manifest);
}
/** Select the fixed invocation and destination for a supported operation. */
function operation(argv: string[], input: string) {
  if (JSON.stringify(argv) === JSON.stringify(npmForm)) {
    const manifest = checkLockfile(input);
    const fixed = ['/usr/bin/npm', ...npmForm.slice(1), '--registry=https://registry.npmjs.org',
      '--userconfig=/dev/null', '--globalconfig=/dev/null'];
    return { manifest, argv: fixed, host: 'registry.npmjs.org', port: 443,
      env: { HOME: '/operation', PATH: '/usr/bin:/bin' } };
  }
  if (argv.length !== 4 || argv[0] !== 'git' || argv[1] !== 'clone' ||
      argv[2] !== '--no-checkout' || input !== '') throw new Error();
  const url = text(argv[3]);
  const destination = httpsDestination(url);
  if (!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)*\.git$/u.test(new URL(url).pathname)) {
    throw new Error();
  }
  const fixed = ['/usr/bin/git', '-c', 'credential.helper=', '-c',
    'core.hooksPath=/var/empty', '-c', 'protocol.allow=never', '-c',
    'protocol.https.allow=always', '-c', 'http.followRedirects=false', 'clone',
    '--no-checkout', '--no-recurse-submodules', '--template=/var/empty', '--',
    url, '/operation/repository'];
  const env = { HOME: '/operation', PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '0' };
  return { manifest: undefined, argv: fixed, ...destination, env };
}
/** Read a bounded request to start a worker process. */
function startFrame(frame: Buffer) {
  if (frame.length > limits.frameBytes || frame.at(-1) !== 10 ||
      frame.subarray(0, -1).includes(10)) throw new Error();
  const request = record(JSON.parse(frame.toString('utf8')));
  only(request, ['id', 'method', 'params']);
  if (request['method'] !== 'process/start' || !Number.isSafeInteger(request['id'])) {
    throw new Error();
  }
  const params = record(request['params']);
  only(params, ['processId', 'argv', 'cwd', 'env', 'tty', 'pipeStdin', 'arg0', 'metadata']);
  const processId = text(params['processId']);
  if (params['cwd'] !== 'file:///workspace' || params['tty'] !== false ||
      params['pipeStdin'] !== false || params['arg0'] !== null ||
      Object.keys(record(params['env'])).length !== 0) throw new Error();
  const metadata = record(params['metadata']);
  only(metadata, ['threadId', 'toolCallId']);
  const argv = params['argv'];
  if (!Array.isArray(argv)) throw new Error();
  const checked = argv.map(text);
  return { processId, argv: checked, cwd: params['cwd'], threadId: text(metadata['threadId']),
    toolCallId: text(metadata['toolCallId']) };
}

/** Require a complete supervisor binding before consulting the register. */
export function connectionBinding(context: Binding | undefined): Binding {
  if (!context || !Number.isSafeInteger(context.generation)) throw new Error();
  const binding = {
    executorId: text(context.executorId),
    siloId: text(context.siloId),
    personId: text(context.personId),
    computerId: text(context.computerId),
    processId: text(context.processId),
    generation: context.generation,
  };
  return Object.freeze(binding);
}

/** Match the caller, thread, tool call and expiry with the saved request. */
function checkRegistration(saved: Registration, binding: Binding,
  request: ReturnType<typeof startFrame>, now: number) {
  if (saved.executorId !== binding.executorId || saved.siloId !== binding.siloId ||
      saved.personId !== binding.personId || saved.computerId !== binding.computerId ||
      saved.processId !== binding.processId || saved.generation !== binding.generation) {
    throw new Error();
  }
  if (saved.threadId !== request.threadId || saved.toolCallId !== request.toolCallId ||
      !Number.isSafeInteger(saved.expiresAt) || now >= saved.expiresAt) throw new Error();
}

// Supply the current connection binding from supervisor-owned state, never from the frame.
// Native delivery is not proved yet; production supplies neither binding nor registration.
/** Consume one matching registration and return a disabled plan with fixed limits. */
export function workerRequest(frame: Buffer, lookup: Lookup,
  context: Binding | undefined, now = Date.now()) {
  try {
    const request = startFrame(frame);
    const binding = connectionBinding(context);
    if (request.processId !== binding.processId) throw new Error();
    const live = lookup(binding);
    if (!live) {
      throw new Error();
    }
    const input = live.input;
    if (Buffer.byteLength(input) > limits.frameBytes) {
      throw new Error();
    }
    const saved = live.registration;
    checkRegistration(saved, binding, request, now);
    const prepared = operation(request.argv, input);
    if (prepared.host !== saved.host || prepared.port !== saved.port) throw new Error();
    if (sha256HexOfJson([request.argv, request.cwd, input]) !== saved.operationDigest) throw new Error();
    // Copy only reviewed identity fields; never copy credentials from trusted state either.
    const identity = {
      ...binding,
      threadId: saved.threadId,
      toolCallId: saved.toolCallId,
      turnId: text(saved.turnId),
      operationId: text(saved.operationId),
      operationDigest: saved.operationDigest,
      host: saved.host,
      port: saved.port,
      expiresAt: saved.expiresAt,
    };
    const plan = {
      execution: 'disabled' as const,
      argv: Object.freeze(prepared.argv),
      env: Object.freeze(prepared.env),
      cwd: '/operation',
      identity: Object.freeze(identity),
      limits,
    };
    // Consume only after all checks pass, and before returning a plan to any caller.
    if (live.consume() !== true) throw new Error();
    const privateInput = { lockfile: input, manifest: prepared.manifest };
    inputs.set(plan, privateInput);
    return Object.freeze(plan);
  } catch {
    throw new Error('worker_request_refused');
  }
}
