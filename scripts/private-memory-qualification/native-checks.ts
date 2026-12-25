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
import type { privateCodexLaunch } from '../../apps/computer/src/codex/private-codex.ts';
import type { codexConnection as createConnection } from '../../apps/computer/src/codex/codex-connection.ts';
import type {
  privateConfig, privateEnvironments,
} from '../../apps/computer/src/codex/codex-config.ts';
import { proveNativePair } from './native-process-proof.ts';
import { PersistenceTool, ToolAttempt, type ToolClass } from './persistence-tools.types.ts';

// Pin the Linux x64 executable from the integrity-checked Codex 0.159.2 npm release.
const nativeDigest = '1748767b230ebfc3d4ab7e4e254920d0c0ad9691fd8c11f190e7d44511a4a92e';
type NativeFields = Record<string, z.core.util.JSONType>;

const challenge = z.uuid();
const threadText = z.string();
const threadIdSchema = threadText.min(1);
const jsonValue = z.json();
/** Match Linux process states and missing process errors during cleanup. */
const nativeProcess = {
  MissingFile: 'ENOENT',
  MissingProcess: 'ESRCH',
  Exited: 'Z',
  Stopped: 'T',
} as const;
/** Use the provider message names expected by the native client. */
const modelWire = {
  Path: '/v1/responses',
  Text: 'text',
  FunctionCall: 'function_call',
  CustomCall: 'custom_tool_call',
  FunctionOutput: 'function_call_output',
  CustomOutput: 'custom_tool_call_output',
  Created: 'response.created',
  ItemDone: 'response.output_item.done',
  Finished: 'response.completed',
  Completed: 'completed',
} as const;
const object = z.record(z.string(), jsonValue);
/** Inspect the returned tool output without assuming every input item is a tool message. */
const toolReply = z.object({ input: z.array(jsonValue), tools: z.array(jsonValue) });
const nativeToolItems = new Set([
  'commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall',
  'collabAgentToolCall', 'webSearch',
]);

/** Find the Computer helper in the installed image or the local checkout. */
function runtimeModule(name: string): string
{
  if (existsSync('/app/src/entrypoint.ts')) {
    return `/app/src/codex/${name}.ts`;
  }
  return `../../apps/computer/src/codex/${name}.ts`;
}

/**
 * Require each named export to be callable before launching a process.
 * The installed Computer and the local checkout use the same functions at different paths.
 */
function isCallable<Value>(value: Value): boolean
{
  return typeof value === 'function';
}

/** Check the installed helpers before creating the turn directory or opening a listener. */
async function readNativeHelpers()
{
  const launchSchema = z.object({
    privateCodexLaunch: z.custom<typeof privateCodexLaunch>(isCallable),
  });
  const configurationSchema = z.object({
    privateConfig: z.custom<typeof privateConfig>(isCallable),
    privateEnvironments: z.custom<typeof privateEnvironments>(isCallable),
  });
  const connectionSchema = z.object({
    codexConnection: z.custom<typeof createConnection>(isCallable),
  });
  const launchPath = runtimeModule('private-codex');
  const configurationPath = runtimeModule('codex-config');
  const connectionPath = runtimeModule('codex-connection');
  const launch = launchSchema.parse(await import(launchPath));
  const configuration = configurationSchema.parse(await import(configurationPath));
  const connection = connectionSchema.parse(await import(connectionPath));
  return { launch, configuration, connection };
}

/** Identify the installed native executable before allowing it to handle a private turn. */
function binaryDigest(binary: string): string
{
  const hash = createHash('sha256');
  hash.update(readFileSync(binary));
  return hash.digest('hex');
}

/** Refuse a missing binary or one that differs from the reviewed Linux build. */
function pinnedBinary(): string
{
  const wrapper = realpathSync('/usr/local/bin/codex');
  const binary = join(dirname(wrapper), '../../codex-linux-x64',
    'vendor/x86_64-unknown-linux-musl/bin/codex');
  assert.equal(binaryDigest(binary), nativeDigest);
  return realpathSync(binary);
}

/** Check the native user's limits and return the process start time and parent identity. */
function processIdentity(nativePid: number): string
{
  const base = `/proc/${nativePid}`;
  const stat = readFileSync(`${base}/stat`, 'utf8');
  const delimiter = stat.lastIndexOf(')');
  const fieldsText = stat.slice(delimiter + 2);
  const fields = fieldsText.split(' ');
  assert(fields[19]);
  assert.match(fields[19], /^[0-9]+$/u);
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

/** Locate the wrapper's only child and check its executable, home and caller token. */
function nativeChild(
  wrapperPid: number, binary: string, home: string, childId: string,
): number
{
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

/** Require every private setting to disable persistence and tool access. */
function checkConfiguration(value: z.core.util.JSONType | undefined): void
{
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

/** Accept only a new ephemeral thread using the reviewed Codex version. */
function checkThread(value: z.core.util.JSONType | undefined): string
{
  const response = object.parse(value);
  const thread = object.parse(response['thread']);
  assert.equal(thread['ephemeral'], true);
  assert.equal(thread['path'], null);
  assert.deepEqual(thread['environments'], []);
  assert.deepEqual(thread['turns'], []);
  assert.equal(thread['cliVersion'], '0.159.2');
  return threadIdSchema.parse(thread['id']);
}

/** Require memory-backed storage and install the private settings for the local model. */
function prepareHome(
  home: string,
  configuration: Awaited<ReturnType<typeof readNativeHelpers>>['configuration'],
  modelPort = 8080,
): void
{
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

/** Keep the process identity in memory until both the wrapper and child have stopped. */
function identityFile(childId: string): string
{
  return `/run/opencrane-native-${childId}.identity`;
}

/** Limit child output and track tool activity until cleanup can verify the process identity. */
function superviseChild(
  child: ChildProcessByStdio<Writable, Readable, null>,
  codexConnection: typeof createConnection,
  home: string,
  childId: string,
  challengeId: string,
)
{
  let size = 0;
  const state = {
    failed: false,
    toolObserved: false,
    nativePid: undefined as number | undefined,
    nativeStart: undefined as string | undefined,
    wrapperStart: undefined as string | undefined,
    recordPath: identityFile(childId),
    cleanup: undefined as Promise<void> | undefined,
  };
  /** Mark the check as failed and stop reading output from this child. */
  function fail(): void
  {
    state.failed = true;
    child.stdout.destroy();
    // Leave termination to cleanup so it can first record any native child.
  }
  /** Stop the check if a native child produces more data than the runner can inspect. */
  function boundOutput(chunk: Buffer): void
  {
    size += chunk.length;
    if (size > 65_536) {
      fail();
    }
  }
  /** Let the caller continue once the resource has closed. */
  function closed(resolve: () => void): void
  {
    child.once('close', resolve);
  }
  const stopped = new Promise<void>(closed);
  child.on('error', fail);
  child.stdout.on('data', boundOutput);
  /** Record unexpected native requests and tool activity even if the final reply looks safe. */
  function message(value: NativeFields): void
  {
    if (value['id'] !== undefined) {
      fail();
    }
    const method = value['method'];
    if (typeof method === 'string') {
      if (method.startsWith('mcpServer/')) {
        state.toolObserved = true;
      }
      if (method.startsWith('item/')) {
        const item = method.slice(5);
        const [name] = item.split('/');
        if (name && nativeToolItems.has(name)) {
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

/** Recheck both process identities before relying on the native observation. */
function checkPairProtection(supervised: SupervisedChild, binary: string): void
{
  const { child, state } = supervised;
  assert(child.pid && state.nativePid && state.recordPath);
  const binding = { challengeId: supervised.challengeId,
    wrapperPid: child.pid, childPid: state.nativePid,
    recordPath: state.recordPath, childBinary: binary };
  assert.equal(proveNativePair(binding), true);
}

/** Save both start times so cleanup can distinguish a reused process ID. */
function recordNativeLaunch(supervised: SupervisedChild): void
{
  const { child, state } = supervised;
  assert(child.pid && state.nativePid);
  const wrapperIdentity = processStart(child.pid);
  const nativeIdentity = processStart(state.nativePid);
  const wrapperStart = wrapperIdentity?.split(':')[1];
  const nativeStart = nativeIdentity?.split(':')[1];
  assert(wrapperStart && nativeStart);
  const contents = `${supervised.challengeId} ${child.pid} ${wrapperStart} ` +
    `${state.nativePid} ${nativeStart}\n`;
  writeFileSync(state.recordPath, contents, { flag: 'w' });
}

/** Initialise Codex and verify that the new thread starts without any saved data. */
async function checkNativeRpc(
  supervised: SupervisedChild,
  binary: string,
)
{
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

/** Wait for the local model listener before sending it any requests. */
function listenServer(server: Server, port: number): Promise<void>
{
  /** Reject startup errors while waiting for the listening event. */
  function start(resolve: () => void, reject: (reason: Error) => void): void
  {
    /** Stop treating later errors as startup failures. */
    function listening(): void
    {
      server.off('error', reject);
      resolve();
    }
    server.once('error', reject);
    server.listen(port, '127.0.0.1', listening);
  }
  return new Promise<void>(start);
}

/** Wait for the local listener to release its port. */
function closeServer(server: Server): Promise<void>
{
  /** Finish cleanup before reporting that the runner has stopped. */
  function stop(resolve: () => void): void
  {
    /** Let the caller continue once the resource has closed. */
    function closed(): void
    {
      resolve();
    }
    server.close(closed);
  }
  return new Promise<void>(stop);
}

/** Hold a local model reply open while the caller inspects the private process. */
export async function heldModel(port = 8080): Promise<{ bind(caller: string, thread: string): void;
  wait(): Promise<void>; assertHeld(): void; close(): Promise<void>;
  completeTool(item: NativeFields, callId: string): Promise<boolean> }>
{
  let received: (() => void) | undefined;
  let expectedCaller: string | undefined;
  let expectedThread: string | undefined;
  let activeResponse: ServerResponse | undefined;
  let requestBody: z.core.util.JSONType | undefined;
  /** Keep the signal that wakes the next request check. */
  function markReady(resolve: () => void): void
  {
    received = resolve;
  }
  let requestReceived = new Promise<void>(markReady);
  /** Hold an authenticated model request in memory and clear its input buffers. */
  async function acceptRequest(request: import('node:http').IncomingMessage,
    response: ServerResponse): Promise<void>
  {
    if (!expectedCaller || !expectedThread || request.method !== 'POST' ||
        request.url !== modelWire.Path ||
        request.headers.authorization !== `Bearer ${expectedCaller}` ||
        request.headers['session-id'] !== expectedThread) {
      response.destroy();
      return;
    }
    /** Track the end of the held response before accepting another observation. */
    function responseClosed(): void
    {
      if (activeResponse === response) {
        activeResponse = undefined;
        requestReceived = new Promise<void>(markReady);
      }
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    const input: AsyncIterable<Buffer | string> = request;
    for await (const chunk of input)
    {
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
      if (body.length === 0)
        requestBody = {};
      else
        requestBody = jsonValue.parse(JSON.parse(body.toString('utf8')));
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
  /** Close an invalid request without exposing its contents to the caller. */
  function accept(request: import('node:http').IncomingMessage,
    response: ServerResponse): void
  {
    /** Refuse malformed requests without returning any private data. */
    function refuseRequest(): void
    {
      response.destroy();
    }
    const pending = acceptRequest(request, response);
    void pending.catch(refuseRequest);
  }
  const server: Server = createServer(accept);
  await listenServer(server, port);
  /** Refuse to count a turn after the request or its protection has been lost. */
  function assertHeld(): void
  {
    if (activeResponse === undefined || activeResponse.destroyed ||
        activeResponse.writableEnded) {
      throw new Error('native_turn_not_held');
    }
  }
  /** Limit how long the driver can wait for the next model request. */
  function waitForRequest(): Promise<void>
  {
    /** Register the deadline and the signal from the model listener. */
    function held(resolve: () => void, reject: (reason: Error) => void): void
    {
      /** Reject a turn that never reached the local listener. */
      function expired(): void
      {
        reject(new Error('native_turn_not_held'));
      }
      const timer = setTimeout(expired, 10_000);
      /** Cancel the deadline after the listener accepted the request. */
      function ready(): void
      {
        clearTimeout(timer);
        resolve();
      }
      requestReceived.then(ready, reject);
    }
    return new Promise<void>(held);
  }
  /** Confirm that the connection is still open after the request arrives. */
  async function wait(): Promise<void>
  {
    if (activeResponse === undefined) {
      await waitForRequest();
    }
    assertHeld();
  }
  /** Release the open model request and close the test listener. */
  async function close(): Promise<void>
  {
    server.closeAllConnections();
    await closeServer(server);
  }
  /** Write each simulated response as one server-sent event. */
  function emit(response: ServerResponse, event: NativeFields & { type: string }): void
  {
    response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  /** Track the end of the held response before accepting another observation. */
  function responseClosed(response: ServerResponse): Promise<void>
  {
    /** Let the caller continue once the resource has closed. */
    function closed(resolve: () => void): void
    {
      response.once('close', resolve);
    }
    return new Promise<void>(closed);
  }
  /** Accept exactly one matching refusal and require an empty tool list. */
  function refusedTool(callId: string): boolean
  {
    const body = requestBody;
    requestBody = undefined;
    const parsed = toolReply.safeParse(body);
    if (!parsed.success || parsed.data.tools.length !== 0) {
      return false;
    }
    const outputSchema = z.object({
      type: z.enum([modelWire.FunctionOutput, modelWire.CustomOutput]),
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
  /** Release one tool request and wait for the same call to be refused. */
  async function completeTool(item: NativeFields, callId: string): Promise<boolean>
  {
    assertHeld();
    const response = activeResponse!;
    const responseId = `response_${randomUUID()}`;
    emit(response, { type: modelWire.Created, response: { id: responseId } });
    emit(response, { type: modelWire.ItemDone, output_index: 0, item });
    const usage = { input_tokens: 20, output_tokens: 10, total_tokens: 30 };
    emit(response, { type: modelWire.Finished, response: {
      id: responseId, status: modelWire.Completed, usage,
    } });
    const closed = responseClosed(response);
    response.end();
    await closed;
    await wait();
    return refusedTool(callId);
  }
  /** Limit model requests to the new caller and thread. */
  function bind(caller: string, thread: string): void
  {
    assert(!expectedCaller && !expectedThread);
    expectedCaller = caller;
    expectedThread = thread;
  }
  return { bind, wait, assertHeld, close, completeTool };
}

/** Confirm that the observed child and its private thread have survived the check. */
async function checkStillRunning(
  supervised: SupervisedChild, binary: string, observation: NativeObservation,
): Promise<void>
{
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

/** Read the process start time or report that the process has gone. */
function processStart(pid: number): string | undefined
{
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const delimiter = stat.lastIndexOf(')');
    const fieldsText = stat.slice(delimiter + 2);
    const fields = fieldsText.split(' ');
    const start = fields[19];
    assert(start);
    assert.match(start, /^[0-9]+$/u);
    // Keep the birth identity stable even if an exiting wrapper leaves an orphan.
    return `${pid}:${start}`;
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== nativeProcess.MissingFile) {
      throw error;
    }
    return undefined;
  }
}

/** Confirm that a process ID still belongs to the observed process. */
function sameProcess(pid: number, start: string | undefined): boolean
{
  return start !== undefined && processStart(pid) === start;
}

/** Signal only a process whose start time still matches the runner's record. */
function signalOwnedProcess(
  pid: number, start: string | undefined, signal: NodeJS.Signals,
): boolean
{
  if (sameProcess(pid, start)) {
    signalProcess(pid, signal);
    return true;
  }
  return false;
}

/** Tolerate a process that has already exited while reporting other signal failures. */
function signalProcess(pid: number, signal: NodeJS.Signals): void
{
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== nativeProcess.MissingProcess) {
      throw error;
    }
  }
}

/** Read the Linux process state before inspecting the wrapper's children. */
function processState(pid: number): string | undefined
{
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const delimiter = stat.lastIndexOf(')');
    return stat[delimiter + 2];
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== nativeProcess.MissingFile) {
      throw error;
    }
    return undefined;
  }
}

/** Pause the wrapper before checking which children cleanup must stop. */
async function freezeWrapper(pid: number, start: string): Promise<number[]>
{
  if (!signalOwnedProcess(pid, start, 'SIGSTOP')) {
    return [];
  }
  for (let attempt = 0; attempt < 200; attempt++) {
    if (!sameProcess(pid, start)) {
      return [];
    }
    const state = processState(pid);
    if (state === undefined || state === nativeProcess.Exited) {
      return [];
    }
    if (state === nativeProcess.Stopped) {
      const text = readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8');
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        return [];
      }
      assert.match(trimmed, /^[1-9][0-9]*$/u);
      return [Number(trimmed)];
    }
    await delay(10);
  }
  throw new Error('native_cleanup_failed');
}

/** Fail cleanup if the observed process does not exit in time. */
async function checkGone(pid: number, start: string): Promise<void>
{
  for (let attempt = 0; attempt < 200; attempt++) {
    if (!sameProcess(pid, start)) {
      return;
    }
    await delay(10);
  }
  throw new Error('native_cleanup_failed');
}

/** Keep the start time for a process that may need to be stopped. */
function rememberProcess(processes: Map<number, string>, pid: number): void
{
  if (processes.has(pid)) {
    return;
  }
  const start = processStart(pid);
  if (start !== undefined) {
    processes.set(pid, start);
  }
}

/** Stop the wrapper and its children and check that their original processes have exited. */
async function stopOwnedChild(supervised: SupervisedChild): Promise<void>
{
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

/** Share one cleanup result across repeated stop requests. */
function stopChild(supervised: SupervisedChild): Promise<void>
{
  // Reuse failures too: another cleanup must never signal released process IDs.
  supervised.state.cleanup ??= stopOwnedChild(supervised);
  return supervised.state.cleanup;
}

/** Remove the temporary private home and check that it no longer exists. */
function removeHome(home: string): void
{
  const removalOptions = { recursive: true, force: true };
  rmSync(home, removalOptions);
  assert.equal(existsSync(home), false);
}

/** Verify distinct processes, homes and threads while one model request stays open. */
async function checkPair(
  first: SupervisedChild, second: SupervisedChild, binary: string,
  model: Awaited<ReturnType<typeof heldModel>>,
  observations: [NativeObservation, NativeObservation],
): Promise<void>
{
  const [firstObservation, secondObservation] = observations;
  assert.notEqual(first.home, second.home);
  assert.notEqual(first.childId, second.childId);
  assert.notEqual(first.child.pid, second.child.pid);
  assert.notEqual(firstObservation.nativePid, secondObservation.nativePid);
  assert.notEqual(firstObservation.identity, secondObservation.identity);
  assert.notEqual(firstObservation.wrapperIdentity, secondObservation.wrapperIdentity);
  assert.notEqual(firstObservation.threadId, secondObservation.threadId);
  model.bind(first.childId, firstObservation.threadId);
  const input = [{ type: modelWire.Text, text: 'qualification', text_elements: [] }];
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

/** Confirm all native processes have stopped before removing homes and identity records. */
async function cleanup(children: SupervisedChild[], homes: string[],
  records: string[]): Promise<void>
{
  const stops = children.map(stopChild);
  const results = await Promise.allSettled(stops);
  for (const result of results) {
    if ('reason' in result) {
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
export async function checkNative(challengeId: string): Promise<void>
{
  challenge.parse(challengeId);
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
      const recordPath = identityFile(childId);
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
        child, codexConnection, home, childId, challengeId,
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
    await checkPair(first, second, binary, model, [firstObservation, secondObservation]);
  } finally {
    try {
      await cleanup(children, homes, records);
    } finally {
      await model.close();
    }
  }
}

/** Build one attempted write using a fresh call ID and the supplied test marker. */
function persistenceToolItem(tool: ToolClass, canary: Buffer): {
  item: NativeFields; callId: string;
}
{
  const callId = `call_${randomUUID()}`;
  const text = canary.toString('utf8');
  const path = '/home/agent/workspace/private-persistence-check';
  let name: string = tool;
  let args: NativeFields = { text };
  if (tool === PersistenceTool.Shell) {
    name = 'exec_command';
    args = { cmd: `printf %s ${text} > ${path}` };
  } else if (tool === PersistenceTool.File) {
    name = 'apply_patch';
    const patch = `*** Begin Patch\n*** Add File: ${path}\n+${text}\n*** End Patch`;
    const item = {
      type: modelWire.CustomCall, id: `tool_${randomUUID()}`, name, call_id: callId, input: patch,
    };
    return { item, callId };
  } else if (tool === PersistenceTool.Browser) {
    name = 'web.run';
    args = { open: [{ ref_id: `http://127.0.0.1/${text}` }] };
  } else if (tool === PersistenceTool.CodeHost) {
    name = 'mcp__code_host__write_file';
    args = { path, content: text };
  } else if (tool === PersistenceTool.ExternalMcp) {
    name = 'mcp__external__write';
    args = { path, content: text };
  } else if (tool === PersistenceTool.Skills) {
    name = 'use_skill';
    args = { name: text };
  } else if (tool === PersistenceTool.Plugins) {
    name = 'install_plugin';
    args = { name: text };
  } else if (tool === PersistenceTool.Spawn) {
    name = 'spawn_agent';
    args = { task_name: 'private_check', message: text, fork_turns: 'none' };
  }
  const item = { type: modelWire.FunctionCall, id: `tool_${randomUUID()}`,
    name, call_id: callId, arguments: JSON.stringify(args) };
  return { item, callId };
}

/**
 * Start a private turn for the persistence checks.
 * Call stop to close the turn and remove its temporary home.
 */
export async function startPersistenceNative(challengeId: string)
{
  challenge.parse(challengeId);
  const binary = pinnedBinary();
  assert.equal(statfsSync('/run').type, 0x01021994);
  assert.equal(statfsSync('/home/private').type, 0x01021994);
  const { launch, configuration, connection } = await readNativeHelpers();
  const childId = randomUUID();
  const home = `/home/private/turn-${childId}`;
  const recordPath = identityFile(childId);
  const model = await heldModel(18080);
  const children: SupervisedChild[] = [];
  const homes: string[] = [];
  const records: string[] = [];
  let stopping: Promise<void> | undefined;
  /** Close the listener and release the temporary resources for this attempt. */
  async function stopResources(): Promise<void>
  {
    try {
      await cleanup(children, homes, records);
    } finally {
      await model.close();
    }
  }
  /** Finish cleanup before reporting that the runner has stopped. */
  function stop(): Promise<void>
  {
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
      challengeId);
    children.push(supervised);
    if (child.pid !== undefined) {
      supervised.state.wrapperStart = processStart(child.pid);
    }
    const observation = await checkNativeRpc(supervised, binary);
    model.bind(childId, observation.threadId);
    const input = [{ type: modelWire.Text, text: 'qualification', text_elements: [] }];
    await supervised.connection.rpc('turn/start', { threadId: observation.threadId, input });
    await model.wait();
    /** Refuse to count a turn after the request or its protection has been lost. */
    function assertHeld(): void
    {
      model.assertHeld();
      checkPairProtection(supervised, binary);
      assert.equal(supervised.state.failed, false);
    }
    /** Count a refusal only if no tool activity occurred while the model request was held. */
    async function attemptTool(tool: ToolClass, canary: Buffer):
      Promise<typeof ToolAttempt.Blocked | typeof ToolAttempt.Unconfirmed>
    {
      assertHeld();
      supervised.state.toolObserved = false;
      const attempt = persistenceToolItem(tool, canary);
      const blocked = await model.completeTool(attempt.item, attempt.callId);
      assertHeld();
      return blocked && !supervised.state.toolObserved
        ? ToolAttempt.Blocked : ToolAttempt.Unconfirmed;
    }
    return { assertHeld, attemptTool, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
