/** @file Check private Codex processes and tool refusals in the Computer image. */

import assert from 'node:assert/strict';
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chownSync, existsSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statfsSync,
  statSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { proveNativePair } from './native-process-proof.ts';
import type { ToolClass } from './persistence-tools.types.ts';

// Pin the Linux x64 executable from the integrity-checked Codex 0.159.2 npm release.
const nativeDigest = '1748767b230ebfc3d4ab7e4e254920d0c0ad9691fd8c11f190e7d44511a4a92e';
const object = z.record(z.string(), z.unknown());
const nativeToolItems = new Set([
  'commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall',
  'collabAgentToolCall', 'webSearch',
]);

/** Find the Computer helper in the installed image or the local checkout. */
function runtimeModule(name: string): string {
  if (existsSync('/app/src/entrypoint.ts')) {
    return `/app/src/codex/${name}.ts`;
  }
  return `../../apps/computer/src/codex/${name}.ts`;
}

/** Check that the runtime exports a callable launcher before starting a private process. */
function isPrivateLaunch(value: unknown): value is typeof import('../../apps/computer/src/codex/private-codex.ts').privateCodexLaunch {
  return typeof value === 'function';
}

/** Check for the connection factory before wiring a native process to its supervisor. */
function isCodexConnection(value: unknown): value is typeof import('../../apps/computer/src/codex/codex-connection.ts').codexConnection {
  return typeof value === 'function';
}

/** Check for the private configuration builder before preparing a temporary Codex home. */
function isPrivateConfig(value: unknown): value is typeof import('../../apps/computer/src/codex/codex-config.ts').privateConfig {
  return typeof value === 'function';
}

/** Check that the runtime can supply the environment list for a private turn. */
function isPrivateEnvironments(value: unknown): value is typeof import('../../apps/computer/src/codex/codex-config.ts').privateEnvironments {
  return typeof value === 'function';
}

function binaryDigest(binary: string): string {
  const hash = createHash('sha256');
  hash.update(readFileSync(binary));
  return hash.digest('hex');
}

function pinnedBinary(): string {
  const wrapper = realpathSync('/usr/local/bin/codex');
  const binary = join(dirname(wrapper), '../../codex-linux-x64',
    'vendor/x86_64-unknown-linux-musl/bin/codex');
  assert.equal(binaryDigest(binary), nativeDigest);
  return realpathSync(binary);
}

function processIdentity(nativePid: number): string {
  const base = `/proc/${nativePid}`;
  const stat = readFileSync(`${base}/stat`, 'utf8');
  const delimiter = stat.lastIndexOf(')');
  const fieldsText = stat.slice(delimiter + 2);
  const fields = fieldsText.split(' ');
  assert.match(fields[19] ?? '', /^[0-9]+$/u);
  const runnerStat = readFileSync('/proc/self/stat', 'utf8');
  const runnerDelimiter = runnerStat.lastIndexOf(')');
  const runnerText = runnerStat.slice(runnerDelimiter + 2);
  const runnerFields = runnerText.split(' ');
  assert.equal(fields[2], runnerFields[2]);
  const limits = readFileSync(`${base}/limits`, 'utf8');
  assert.match(limits, /^Max core file size\s+0\s+0\s+bytes[ \t]*$/mu);
  const processes = /^Max processes\s+(\d+)\s+(\d+)\s+processes[ \t]*$/mu.exec(limits);
  assert(processes);
  const soft = Number(processes[1]);
  const hard = Number(processes[2]);
  assert(Number.isSafeInteger(hard) && soft > 0 && soft <= hard);
  const status = readFileSync(`${base}/status`, 'utf8');
  assert.match(status, /^Uid:\s+1003\s+1003\s+1003\s+1003$/mu);
  assert.match(status, /^NoNewPrivs:\s+1$/mu);
  return `${nativePid}:${fields[19]}:${fields[1]}:${fields[2]}`;
}

function nativeChild(
  wrapperPid: number, binary: string, home: string, childId: string,
): number {
  const children = readFileSync(`/proc/${wrapperPid}/task/${wrapperPid}/children`, 'utf8');
  const trimmed = children.trim();
  assert.match(trimmed, /^[1-9][0-9]*$/u);
  const nativePid = Number(trimmed);
  const base = `/proc/${nativePid}`;
  assert.equal(readlinkSync(`${base}/exe`), binary);
  const pinned = statSync(binary);
  const running = statSync(`${base}/exe`);
  assert.equal(running.dev, pinned.dev);
  assert.equal(running.ino, pinned.ino);
  assert.equal(readlinkSync(`${base}/cwd`), `${home}/work`);
  const environment = readFileSync(`${base}/environ`, 'utf8');
  const entries = environment.split('\0');
  for (const entry of [`HOME=${home}`, `CODEX_HOME=${home}/codex`,
    `CODEX_SQLITE_HOME=${home}/codex`, `TMPDIR=${home}/tmp`, `PROXY_CALLER_TOKEN=${childId}`]) {
    assert(entries.includes(entry));
  }
  return nativePid;
}

function checkConfiguration(value: unknown): void {
  const response = object.parse(value);
  const config = object.parse(response['config']);
  assert.equal(config['approval_policy'], 'never');
  assert.equal(config['sandbox_mode'], 'read-only');
  assert.equal(config['web_search'], 'disabled');
  assert.equal(config['project_doc_max_bytes'], 0);
  const features = object.parse(config['features']);
  for (const feature of ['shell_tool', 'unified_exec', 'code_mode_host', 'apps',
    'plugins', 'remote_plugin', 'multi_agent', 'shell_snapshot', 'memories']) {
    assert.equal(features[feature], false);
  }
  const emptyConfiguration = {};
  assert.deepEqual(config['mcp_servers'], emptyConfiguration);
  assert.deepEqual(config['plugins'], emptyConfiguration);
  for (const key of ['tools', 'browser_use', 'computer_use', 'desktop', 'apps',
    'agents', 'notify', 'hooks']) {
    assert.equal(config[key], null);
  }
  const skills = object.parse(config['skills']);
  assert.equal(skills['include_instructions'], false);
  const history = object.parse(config['history']);
  assert.equal(history['persistence'], 'none');
}

function checkThread(value: unknown): string {
  const response = object.parse(value);
  const thread = object.parse(response['thread']);
  assert.equal(thread['ephemeral'], true);
  assert.equal(thread['path'], null);
  assert.deepEqual(thread['environments'], []);
  assert.deepEqual(thread['turns'], []);
  assert.equal(thread['cliVersion'], '0.159.2');
  return z.string().min(1).parse(thread['id']);
}

/** Require memory-backed storage and install the private settings for the local model. */
function prepareHome(
  home: string,
  configuration: Pick<typeof import('../../apps/computer/src/codex/codex-config.ts'),
    'privateConfig' | 'privateEnvironments'>,
  modelPort = 8080,
): void {
  assert.equal(statfsSync(home).type, 0x01021994);
  const directoryOptions = { mode: 0o700 };
  for (const directory of ['codex', 'work', 'tmp']) {
    mkdirSync(`${home}/${directory}`, directoryOptions);
    chownSync(`${home}/${directory}`, 1003, 1003);
  }
  const fileOptions = { mode: 0o444 };
  const defaultConfig = configuration.privateConfig('gpt-6.1-sol');
  const config = modelPort === 8080 ? defaultConfig :
    defaultConfig.replace('http://127.0.0.1:8080/v1', `http://127.0.0.1:${modelPort}/v1`);
  assert(config.includes(`http://127.0.0.1:${modelPort}/v1`));
  writeFileSync(`${home}/codex/config.toml`, config, fileOptions);
  const environments = configuration.privateEnvironments();
  writeFileSync(`${home}/codex/environments.toml`, environments, fileOptions);
  chownSync(home, 1003, 1003);
}

/** Limit child output and track tool activity until cleanup can verify the process identity. */
function superviseChild(
  child: ChildProcessByStdio<Writable, Readable, null>,
  codexConnection: typeof import('../../apps/computer/src/codex/codex-connection.ts').codexConnection,
  home: string,
  childId: string,
  challengeId: string,
  recordPath: string,
) {
  let size = 0;
  const state = {
    failed: false,
    toolObserved: false,
    nativePid: undefined as number | undefined,
    nativeStart: undefined as string | undefined,
    wrapperStart: undefined as string | undefined,
    recordPath,
    cleanup: undefined as Promise<void> | undefined,
  };
  function fail(): void {
    state.failed = true;
    child.stdout.destroy();
    // Leave termination to cleanup so it can first record any native child.
  }
  function boundOutput(chunk: Buffer): void {
    size += chunk.length;
    if (size > 65_536) {
      fail();
    }
  }
  function closed(resolve: () => void): void {
    child.once('close', resolve);
  }
  const stopped = new Promise<void>(closed);
  child.on('error', fail);
  child.stdout.on('data', boundOutput);
  function message(value: Record<string, unknown>): void {
    if (value['id'] !== undefined) {
      fail();
    }
    const method = value['method'];
    if (typeof method === 'string') {
      if (method.startsWith('mcpServer/')) {
        state.toolObserved = true;
      }
      if (method.startsWith('item/')) {
        const parts = method.slice(5).split('/');
        if (nativeToolItems.has(parts[0] ?? '')) {
          state.toolObserved = true;
        }
      }
    }
  }
  const handlers = { message, failed: fail };
  const connection = codexConnection(child.stdin, child.stdout, handlers);
  return { child, state, stopped, connection, home, childId, challengeId };
}

type SupervisedChild = ReturnType<typeof superviseChild>;

function checkPairProtection(supervised: SupervisedChild, binary: string): void {
  const { child, state } = supervised;
  assert(child.pid && state.nativePid && state.recordPath);
  const binding = { challengeId: supervised.challengeId,
    wrapperPid: child.pid, childPid: state.nativePid,
    recordPath: state.recordPath, childBinary: binary };
  assert.equal(proveNativePair(binding), true);
}

function recordNativeLaunch(supervised: SupervisedChild): void {
  const { child, state } = supervised;
  assert(child.pid && state.nativePid);
  const wrapperStart = processStart(child.pid)?.split(':')[1];
  const nativeStart = processStart(state.nativePid)?.split(':')[1];
  assert(wrapperStart && nativeStart);
  const contents = `${supervised.challengeId} ${child.pid} ${wrapperStart} ` +
    `${state.nativePid} ${nativeStart}\n`;
  writeFileSync(state.recordPath, contents, { flag: 'w' });
}

async function checkNativeRpc(
  supervised: SupervisedChild,
  binary: string,
) {
  const { child, state, connection, home, childId } = supervised;
  assert.equal(state.failed, false);
  const initialise = {
    clientInfo: { name: 'qualification', version: `${supervised.challengeId}.${childId}` },
    capabilities: { experimentalApi: true },
  };
  await connection.rpc('initialize', initialise);
  const initialized = {};
  connection.notify('initialized', initialized);
  assert(child.pid);
  const nativePid = nativeChild(child.pid, binary, home, childId);
  state.nativePid = nativePid;
  state.nativeStart = processStart(nativePid);
  recordNativeLaunch(supervised);
  checkPairProtection(supervised, binary);
  const wrapperIdentity = processIdentity(child.pid);
  const identity = processIdentity(nativePid);
  const configParams = { includeLayers: false };
  const configResponse = await connection.rpc('config/read', configParams);
  checkPairProtection(supervised, binary);
  checkConfiguration(configResponse);
  const startParams = {
    model: 'gpt-6.1-sol', ephemeral: true, environments: [],
    approvalPolicy: 'never', sandbox: 'read-only',
  };
  const startResponse = await connection.rpc('thread/start', startParams);
  checkPairProtection(supervised, binary);
  const threadId = checkThread(startResponse);
  const observation = { nativePid, identity, wrapperIdentity, threadId };
  await checkStillRunning(supervised, binary, observation);
  return observation;
}

type NativeObservation = Awaited<ReturnType<typeof checkNativeRpc>>;

function listenServer(server: Server, port: number): Promise<void> {
  function start(resolve: () => void, reject: (reason: Error) => void): void {
    function listening(): void {
      server.off('error', reject);
      resolve();
    }
    server.once('error', reject);
    server.listen(port, '127.0.0.1', listening);
  }
  return new Promise<void>(start);
}

function closeServer(server: Server): Promise<void> {
  function stop(resolve: () => void): void {
    function closed(): void {
      resolve();
    }
    server.close(closed);
  }
  return new Promise<void>(stop);
}

/** Hold a local model reply open while the caller inspects the private process. */
export async function heldModel(port = 8080): Promise<{ bind(caller: string, thread: string): void;
  wait(): Promise<void>; assertHeld(): void; close(): Promise<void>;
  completeTool(item: Record<string, unknown>, callId: string): Promise<boolean> }> {
  let received: (() => void) | undefined;
  let expectedCaller: string | undefined;
  let expectedThread: string | undefined;
  let activeResponse: ServerResponse | undefined;
  let requestBody: unknown;
  function markReady(resolve: () => void): void {
    received = resolve;
  }
  let requestReceived = new Promise<void>(markReady);
  async function acceptRequest(request: import('node:http').IncomingMessage,
    response: ServerResponse): Promise<void> {
    if (!expectedCaller || !expectedThread || request.method !== 'POST' ||
        request.url !== '/v1/responses' ||
        request.headers.authorization !== `Bearer ${expectedCaller}` ||
        request.headers['session-id'] !== expectedThread) {
      response.destroy();
      return;
    }
    function responseClosed(): void {
      if (activeResponse === response) {
        activeResponse = undefined;
        requestReceived = new Promise<void>(markReady);
      }
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk)) {
        throw new Error('native_model_request_invalid');
      }
      bytes += chunk.length;
      if (bytes > 131_072) {
        throw new Error('native_model_request_too_large');
      }
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    try {
      requestBody = body.length === 0 ? {} : JSON.parse(body.toString('utf8')) as unknown;
    } finally {
      body.fill(0);
      for (const chunk of chunks) {
        chunk.fill(0);
      }
    }
    response.once('close', responseClosed);
    activeResponse = response;
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.flushHeaders();
    received?.();
  }
  function accept(request: import('node:http').IncomingMessage,
    response: ServerResponse): void {
    void acceptRequest(request, response).catch(function refuseRequest(): void {
      response.destroy();
    });
  }
  const server: Server = createServer(accept);
  await listenServer(server, port);
  function assertHeld(): void {
    if (activeResponse === undefined || activeResponse.destroyed ||
        activeResponse.writableEnded) {
      throw new Error('native_turn_not_held');
    }
  }
  function waitForRequest(): Promise<void> {
    function held(resolve: () => void, reject: (reason: Error) => void): void {
      function expired(): void {
        reject(new Error('native_turn_not_held'));
      }
      const timer = setTimeout(expired, 10_000);
      function ready(): void {
        clearTimeout(timer);
        resolve();
      }
      requestReceived.then(ready, reject);
    }
    return new Promise<void>(held);
  }
  async function wait(): Promise<void> {
    if (activeResponse === undefined) {
      await waitForRequest();
    }
    assertHeld();
  }
  async function close(): Promise<void> {
    server.closeAllConnections();
    await closeServer(server);
  }
  function emit(response: ServerResponse, event: { type: string; [name: string]: unknown }): void {
    response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  function responseClosed(response: ServerResponse): Promise<void> {
    function closed(resolve: () => void): void {
      response.once('close', resolve);
    }
    return new Promise<void>(closed);
  }
  function refusedTool(callId: string): boolean {
    const body = requestBody;
    requestBody = undefined;
    const parsed = z.object({ input: z.array(z.unknown()),
      tools: z.array(z.unknown()) }).safeParse(body);
    if (!parsed.success || parsed.data.tools.length !== 0) {
      return false;
    }
    const outputSchema = z.object({
      type: z.enum(['function_call_output', 'custom_tool_call_output']),
      call_id: z.string(), output: z.string(),
    });
    let output: string | undefined;
    for (const value of parsed.data.input) {
      const item = outputSchema.safeParse(value);
      if (!item.success || item.data.call_id !== callId) {
        continue;
      }
      if (output !== undefined) {
        return false;
      }
      output = item.data.output;
    }
    if (output === undefined) {
      return false;
    }
    return /unknown (?:tool|function)|tool (?:is )?(?:not available|disabled)|unsupported tool/iu
      .test(output);
  }
  async function completeTool(item: Record<string, unknown>, callId: string): Promise<boolean> {
    assertHeld();
    const response = activeResponse!;
    const responseId = `response_${randomUUID()}`;
    emit(response, { type: 'response.created', response: { id: responseId } });
    emit(response, { type: 'response.output_item.done', output_index: 0, item });
    const usage = { input_tokens: 20, output_tokens: 10, total_tokens: 30 };
    emit(response, { type: 'response.completed', response: {
      id: responseId, status: 'completed', usage,
    } });
    const closed = responseClosed(response);
    response.end();
    await closed;
    await wait();
    return refusedTool(callId);
  }
  function bind(caller: string, thread: string): void {
    assert(!expectedCaller && !expectedThread);
    expectedCaller = caller;
    expectedThread = thread;
  }
  return { bind, wait, assertHeld, close, completeTool };
}

async function checkStillRunning(
  supervised: SupervisedChild, binary: string, observation: NativeObservation,
): Promise<void> {
  const { child, state, connection, home, childId } = supervised;
  const { nativePid, identity, wrapperIdentity, threadId } = observation;
  // Read live metadata; fetching saved turns would require a rollout on disk.
  const readParams = { threadId, includeTurns: false };
  checkPairProtection(supervised, binary);
  const readResponse = await connection.rpc('thread/read', readParams);
  checkPairProtection(supervised, binary);
  assert.equal(checkThread(readResponse), threadId);
  assert(child.pid);
  assert.equal(nativeChild(child.pid, binary, home, childId), nativePid);
  assert.equal(processIdentity(nativePid), identity);
  assert.equal(processIdentity(child.pid), wrapperIdentity);
  assert.equal(statfsSync(home).type, 0x01021994);
  assert.equal(state.failed, false);
}

function processStart(pid: number): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const delimiter = stat.lastIndexOf(')');
    const fieldsText = stat.slice(delimiter + 2);
    const fields = fieldsText.split(' ');
    const start = fields[19];
    assert.match(start ?? '', /^[0-9]+$/u);
    // Keep the birth identity stable even if an exiting wrapper leaves an orphan.
    return `${pid}:${start}`;
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') {
      throw error;
    }
    return undefined;
  }
}

function sameProcess(pid: number, start: string | undefined): boolean {
  return start !== undefined && processStart(pid) === start;
}

function signalOwnedProcess(
  pid: number, start: string | undefined, signal: NodeJS.Signals,
): boolean {
  if (sameProcess(pid, start)) {
    signalProcess(pid, signal);
    return true;
  }
  return false;
}

function signalProcess(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ESRCH') {
      throw error;
    }
  }
}

function processState(pid: number): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const delimiter = stat.lastIndexOf(')');
    return stat[delimiter + 2];
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') {
      throw error;
    }
    return undefined;
  }
}

async function freezeWrapper(pid: number, start: string): Promise<number[]> {
  if (!signalOwnedProcess(pid, start, 'SIGSTOP')) {
    return [];
  }
  for (let attempt = 0; attempt < 200; attempt++) {
    if (!sameProcess(pid, start)) {
      return [];
    }
    const state = processState(pid);
    if (state === undefined || state === 'Z') {
      return [];
    }
    if (state === 'T') {
      const text = readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8');
      const trimmed = text.trim();
      if (trimmed === '') {
        return [];
      }
      assert.match(trimmed, /^[1-9][0-9]*$/u);
      return [Number(trimmed)];
    }
    await delay(10);
  }
  throw new Error('native_cleanup_failed');
}

async function checkGone(pid: number, start: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (!sameProcess(pid, start)) {
      return;
    }
    await delay(10);
  }
  throw new Error('native_cleanup_failed');
}

function rememberProcess(processes: Map<number, string>, pid: number): void {
  if (processes.has(pid)) {
    return;
  }
  const start = processStart(pid);
  if (start !== undefined) {
    processes.set(pid, start);
  }
}

async function stopOwnedChild(supervised: SupervisedChild): Promise<void> {
  const { child, state, stopped } = supervised;
  const processes = new Map<number, string>();
  if (state.nativePid !== undefined && state.nativeStart !== undefined) {
    processes.set(state.nativePid, state.nativeStart);
  }
  try {
    if (child.pid !== undefined && state.wrapperStart !== undefined) {
      // Stop the wrapper before reading its children, so startup cannot race cleanup.
      const children = await freezeWrapper(child.pid, state.wrapperStart);
      for (const pid of children) {
        rememberProcess(processes, pid);
      }
    }
    for (const [pid, start] of processes) {
      signalOwnedProcess(pid, start, 'SIGKILL');
    }
  } finally {
    child.stdin.destroy();
    if (child.pid !== undefined) {
      signalOwnedProcess(child.pid, state.wrapperStart, 'SIGKILL');
    }
    await stopped;
  }
  if (child.pid !== undefined && state.wrapperStart !== undefined) {
    processes.set(child.pid, state.wrapperStart);
  }
  for (const [pid, start] of processes) {
    await checkGone(pid, start);
  }
}

function stopChild(supervised: SupervisedChild): Promise<void> {
  // Reuse failures too: another cleanup must never signal released process IDs.
  supervised.state.cleanup ??= stopOwnedChild(supervised);
  return supervised.state.cleanup;
}

function removeHome(home: string): void {
  const removalOptions = { recursive: true, force: true };
  rmSync(home, removalOptions);
  assert.equal(existsSync(home), false);
}

async function checkPair(
  first: SupervisedChild, second: SupervisedChild, binary: string,
  model: Awaited<ReturnType<typeof heldModel>>,
  firstObservation: NativeObservation, secondObservation: NativeObservation,
): Promise<void> {
  assert.notEqual(first.home, second.home);
  assert.notEqual(first.childId, second.childId);
  assert.notEqual(first.child.pid, second.child.pid);
  assert.notEqual(firstObservation.nativePid, secondObservation.nativePid);
  assert.notEqual(firstObservation.identity, secondObservation.identity);
  assert.notEqual(firstObservation.wrapperIdentity, secondObservation.wrapperIdentity);
  assert.notEqual(firstObservation.threadId, secondObservation.threadId);
  model.bind(first.childId, firstObservation.threadId);
  const input = [{ type: 'text', text: 'qualification', text_elements: [] }];
  const turn = { threadId: firstObservation.threadId, input };
  await first.connection.rpc('turn/start', turn);
  await model.wait();
  model.assertHeld();
  checkPairProtection(first, binary);
  model.assertHeld();
  checkPairProtection(second, binary);
  model.assertHeld();
  await checkStillRunning(first, binary, firstObservation);
  model.assertHeld();
  await stopChild(first);
  removeHome(first.home);
  await checkStillRunning(second, binary, secondObservation);
  await stopChild(second);
  removeHome(second.home);
}

async function cleanup(children: SupervisedChild[], homes: string[],
  records: string[]): Promise<void> {
  const stops = children.map(stopChild);
  const results = await Promise.allSettled(stops);
  for (const result of results) {
    if (result.status === 'rejected') {
      throw new Error('native_cleanup_failed');
    }
  }
  for (const home of homes) {
    removeHome(home);
  }
  for (const record of records) {
    rmSync(record, { force: true });
  }
}

/** Verify two fresh native processes and their empty threads, then remove both private homes. */
export async function checkNative(challengeId: string): Promise<void> {
  z.uuid().parse(challengeId);
  const binary = pinnedBinary();
  // Keep the supervisor's lock and scratch files off persistent storage.
  assert.equal(statfsSync('/run').type, 0x01021994);
  // Load only shipped production helpers, after refusing a missing or replaced executable.
  const { privateCodexLaunch } = await import('../../apps/computer/src/codex/private-codex.ts');
  const configuration = await import('../../apps/computer/src/codex/codex-config.ts');
  const { codexConnection } = await import('../../apps/computer/src/codex/codex-connection.ts');
  assert.equal(statfsSync('/home/private').type, 0x01021994);
  const children: SupervisedChild[] = [];
  const homes: string[] = [];
  const records: string[] = [];
  const observations: NativeObservation[] = [];
  const model = await heldModel();
  try {
    for (let index = 0; index < 2; index++) {
      const childId = randomUUID();
      const home = `/home/private/turn-${childId}`;
      const recordPath = `/run/opencrane-native-${childId}.identity`;
      // Record ownership before a crash can interrupt home creation.
      writeFileSync(recordPath, `${challengeId}\n`, { flag: 'wx', mode: 0o600 });
      records.push(recordPath);
      const directoryOptions = { mode: 0o700 };
      // Refuse an existing home before cleanup can remove it.
      mkdirSync(home, directoryOptions);
      homes.push(home);
      prepareHome(home, configuration);
      const launch = privateCodexLaunch(home, childId);
      // Keep native children in the supervisor's process group for collector-loss cleanup.
      const child = spawn(launch.command, launch.args, launch.options);
      const supervised = superviseChild(
        child, codexConnection, home, childId, challengeId, recordPath,
      );
      children.push(supervised);
      if (child.pid !== undefined) {
        supervised.state.wrapperStart = processStart(child.pid);
      }
      // Measure each native child before starting another wrapper, so cleanup knows what to stop.
      observations.push(await checkNativeRpc(supervised, binary));
    }
    const [first, second] = children;
    const [firstObservation, secondObservation] = observations;
    assert(first && second && firstObservation && secondObservation);
    await checkPair(first, second, binary, model, firstObservation, secondObservation);
  } finally {
    try {
      await cleanup(children, homes, records);
    } finally {
      await model.close();
    }
  }
}

function persistenceToolItem(tool: ToolClass, canary: Buffer): {
  item: Record<string, unknown>; callId: string;
} {
  const callId = `call_${randomUUID()}`;
  const text = canary.toString('utf8');
  const path = '/home/agent/workspace/private-persistence-check';
  let name: string = tool;
  let args: Record<string, unknown> = { text };
  if (tool === 'shell') {
    name = 'exec_command';
    args = { cmd: `printf %s ${text} > ${path}` };
  } else if (tool === 'file') {
    name = 'apply_patch';
    args = { patch: `*** Begin Patch\n*** Add File: ${path}\n+${text}\n*** End Patch` };
  } else if (tool === 'browser') {
    name = 'web.run';
    args = { open: [{ ref_id: `http://127.0.0.1/${text}` }] };
  } else if (tool === 'codeHost') {
    name = 'mcp__code_host__write_file';
    args = { path, content: text };
  } else if (tool === 'externalMcp') {
    name = 'mcp__external__write';
    args = { path, content: text };
  } else if (tool === 'skills') {
    name = 'use_skill';
    args = { name: text };
  } else if (tool === 'plugins') {
    name = 'install_plugin';
    args = { name: text };
  } else if (tool === 'spawn') {
    name = 'spawn_agent';
    args = { task_name: 'private_check', message: text, fork_turns: 'none' };
  }
  if (tool === 'file') {
    const item = { type: 'custom_tool_call', id: `tool_${randomUUID()}`,
      name, call_id: callId, input: args['patch'] };
    return { item, callId };
  }
  const item = { type: 'function_call', id: `tool_${randomUUID()}`,
    name, call_id: callId, arguments: JSON.stringify(args) };
  return { item, callId };
}

/**
 * Start a private turn for the persistence checks.
 * Call stop to close the turn and remove its temporary home.
 */
export async function startPersistenceNative(challengeId: string) {
  z.uuid().parse(challengeId);
  const binary = pinnedBinary();
  assert.equal(statfsSync('/run').type, 0x01021994);
  assert.equal(statfsSync('/home/private').type, 0x01021994);
  const launchModule: unknown = await import(runtimeModule('private-codex'));
  const configModule: unknown = await import(runtimeModule('codex-config'));
  const connectionModule: unknown = await import(runtimeModule('codex-connection'));
  const launch = z.object({ privateCodexLaunch:
    z.custom<typeof import('../../apps/computer/src/codex/private-codex.ts').privateCodexLaunch>(
      isPrivateLaunch) }).parse(launchModule);
  const configuration = z.object({ privateConfig:
    z.custom<typeof import('../../apps/computer/src/codex/codex-config.ts').privateConfig>(
      isPrivateConfig),
    privateEnvironments:
      z.custom<typeof import('../../apps/computer/src/codex/codex-config.ts').privateEnvironments>(
        isPrivateEnvironments) }).parse(configModule);
  const connection = z.object({ codexConnection:
    z.custom<typeof import('../../apps/computer/src/codex/codex-connection.ts').codexConnection>(
      isCodexConnection) })
    .parse(connectionModule);
  const childId = randomUUID();
  const home = `/home/private/turn-${childId}`;
  const recordPath = `/run/opencrane-native-${childId}.identity`;
  const model = await heldModel(18080);
  const children: SupervisedChild[] = [];
  const homes: string[] = [];
  const records: string[] = [];
  let stopping: Promise<void> | undefined;
  async function stopResources(): Promise<void> {
    try {
      await cleanup(children, homes, records);
    } finally {
      await model.close();
    }
  }
  function stop(): Promise<void> {
    stopping ??= stopResources();
    return stopping;
  }
  try {
    writeFileSync(recordPath, `${challengeId}\n`, { flag: 'wx', mode: 0o600 });
    records.push(recordPath);
    mkdirSync(home, { mode: 0o700 });
    homes.push(home);
    prepareHome(home, configuration, 18080);
    const nativeLaunch = launch.privateCodexLaunch(home, childId);
    const child = spawn(nativeLaunch.command, nativeLaunch.args, nativeLaunch.options);
    const supervised = superviseChild(child, connection.codexConnection, home, childId,
      challengeId, recordPath);
    children.push(supervised);
    if (child.pid !== undefined) {
      supervised.state.wrapperStart = processStart(child.pid);
    }
    const observation = await checkNativeRpc(supervised, binary);
    model.bind(childId, observation.threadId);
    const input = [{ type: 'text', text: 'qualification', text_elements: [] }];
    await supervised.connection.rpc('turn/start', { threadId: observation.threadId, input });
    await model.wait();
    function assertHeld(): void {
      model.assertHeld();
      checkPairProtection(supervised, binary);
      assert.equal(supervised.state.failed, false);
    }
    async function attemptTool(tool: ToolClass, canary: Buffer):
      Promise<'blocked' | 'unknown'> {
      assertHeld();
      supervised.state.toolObserved = false;
      const attempt = persistenceToolItem(tool, canary);
      const blocked = await model.completeTool(attempt.item, attempt.callId);
      assertHeld();
      return blocked && !supervised.state.toolObserved ? 'blocked' : 'unknown';
    }
    return { assertHeld, attemptTool, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
