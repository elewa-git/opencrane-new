/** @file Receive workspace files and exchange input and output with the local executor. */

import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { sha256Hex } from '@opencrane/events-digest';
import { FileDeliveryOutcome, FileFrame } from '@opencrane/events-files/delivery';
import { ExecutorMethod, workspaceUrl, type WorkspaceRequests } from '../executor/requests.types.ts';
import { jsonObject } from '../json/message.ts';
import type { JsonObject, JsonValue } from '../json/message.types.ts';
import { isSafeFileName, isSafeId, MAX_UPLOAD_BYTES } from './file-rules.ts';
import type { WorkspaceFile } from './metadata/files.types.ts';

const maxEncodedPacketLength = 88_000;
const existingFileExitCode = 10;
const executorChunkBytes = 64 * 1024;
const executorOutputLimitBytes = 64 * 1024;
const executorPollMs = 1000;
const workspaceDeadlineMs = 80_000;
const acceptedWrite = 'accepted';
const standardOutput = 'stdout';

/** Check the metadata before accepting any chunks. */
function metadata(value: JsonObject): WorkspaceFile
{
  const conversationId = value['conversationId'];
  const fileId = value['fileId'];
  const name = value['name'];
  const size = value['size'];
  const sha256 = value['sha256'];

  if (typeof conversationId !== 'string' || !isSafeId(conversationId)
    || typeof fileId !== 'string' || !isSafeId(fileId)
    || typeof name !== 'string' || !isSafeFileName(name)
    || typeof size !== 'number' || !Number.isSafeInteger(size)
    || size < 1 || size > MAX_UPLOAD_BYTES
    || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(sha256)) {
    throw new Error('Invalid file');
  }
  return { conversationId, fileId, name, size, sha256 };
}

/** Assemble one bounded file transfer at a time. */
export function filePackets(
  receive: (file: WorkspaceFile, bytes: Buffer) => Promise<void | typeof FileDeliveryOutcome.KeptExisting>,
)
{
  let file: WorkspaceFile | undefined;
  let parts: Buffer[] = [];
  let size = 0;
  let busy = false;

  /** Open a transfer with checked identity and size. */
  function beginFile(input: JsonObject)
  {
    file = metadata(input);
    parts = [];
    size = 0;
  }

  /** Keep only the next chunk for the active file. */
  function appendChunk(input: JsonObject, currentFile: WorkspaceFile)
  {
    if (input['offset'] !== size || typeof input['bytes'] !== 'string'
      || input['bytes'].length > maxEncodedPacketLength) {
      throw new Error('Invalid chunk');
    }
    const bytes = Buffer.from(input['bytes'], 'base64');
    if (!bytes.length || size + bytes.length > currentFile.size) {
      throw new Error('File size mismatch');
    }
    parts.push(bytes);
    size += bytes.length;
  }

  /** Verify the completed bytes before handing them to the receiver. */
  async function finishFile(currentFile: WorkspaceFile)
  {
    if (size !== currentFile.size) {
      throw new Error('Incomplete file');
    }
    const bytes = Buffer.concat(parts);
    file = undefined;
    parts = [];
    busy = true;
    try {
      const digest = sha256Hex(bytes);
      if (digest !== currentFile.sha256) {
        throw new Error('File digest mismatch');
      }
      const outcome = await receive(currentFile, bytes) ?? FileDeliveryOutcome.Saved;
      return {
        type: FileFrame.Received,
        fileId: currentFile.fileId,
        sha256: currentFile.sha256,
        outcome,
      };
    } finally {
      busy = false;
    }
  }

  /** Handle the next packet and return the transfer result. */
  return async function receivePacket<Packet>(packet: Packet)
  {
    if (busy) {
      throw new Error('File delivery busy');
    }
    const input = jsonObject(packet);
    if (input['type'] === FileFrame.Begin) {
      beginFile(input);
      return undefined;
    }
    const currentFile = file;
    if (!currentFile) {
      throw new Error('No file');
    }
    if (input['type'] === FileFrame.Chunk) {
      appendChunk(input, currentFile);
      return undefined;
    }
    if (input['type'] !== FileFrame.End) {
      throw new Error('Incomplete file');
    }
    return finishFile(currentFile);
  };
}

/** Use the socket-denied tools executor: the Codex UID cannot write workspace files. */
export async function receiveFile(file: WorkspaceFile, bytes: Buffer)
  : Promise<void | typeof FileDeliveryOutcome.KeptExisting>
{
  const result = await workspaceProcess(
    ['/opt/python/bin/python', '/app/src/files/receive-file.py', JSON.stringify(file)],
    bytes,
  );
  if (result.exitCode === existingFileExitCode) {
    return FileDeliveryOutcome.KeptExisting;
  }
  if (result.exitCode !== 0) {
    throw new Error('Workspace conversion failed');
  }
  return;
}

interface PendingCall
{
  resolve(value: JsonValue | undefined): void;
  reject(error: Error): void;
}

/** Fail all outstanding calls if their executor disappears. */
function rejectPendingCalls(pending: Map<number, PendingCall>)
{
  for (const call of pending.values()) {
    call.reject(new Error('Workspace executor unavailable'));
  }
}

/** Build a response reader for this connection's pending requests. */
function createResponseHandler(pending: Map<number, PendingCall>)
{
  /** Resolve or reject the matching executor call. */
  return function handleResponseLine(line: string)
  {
    const message = jsonObject(JSON.parse(line));
    const id = message['id'];
    if (typeof id !== 'number') {
      return;
    }
    const call = pending.get(id);
    if (!call) {
      return;
    }
    pending.delete(id);
    if (message['error']) {
      call.reject(new Error('Workspace executor refused'));
    } else {
      call.resolve(message['result']);
    }
  };
}

/** Associate outgoing executor requests with their responses. */
function createRpc(socket: ReturnType<typeof connect>, pending: Map<number, PendingCall>)
{
  let nextId = 0;
  /** Send a numbered operation and await its reply. */
  return function rpc<Method extends keyof WorkspaceRequests>(
    method: Method, params: WorkspaceRequests[Method],
  )
  {
    const id = ++nextId;
    /** Register the pending call before sending its arguments. */
    function sendRequest(resolve: (value: JsonValue | undefined) => void, reject: (error: Error) => void)
    {
      pending.set(id, { resolve, reject });
      const request = { id, method, params };
      socket.write(`${JSON.stringify(request)}\n`);
    }
    return new Promise<JsonValue | undefined>(sendRequest);
  };
}

/** Send a bounded portion of the process input. */
function writeChunk(rpc: ReturnType<typeof createRpc>, processId: string,
  offset: number, bytes: Buffer)
{
  const chunkEnd = offset + executorChunkBytes;
  const chunkBytes = bytes.subarray(offset, chunkEnd);
  const encodedChunk = chunkBytes.toString('base64');
  const params = {
    processId,
    writeId: String(offset),
    chunk: encodedChunk,
  };
  return rpc(ExecutorMethod.Write, params);
}

/** Write all input in order and finish the stream. */
async function sendInput(rpc: ReturnType<typeof createRpc>, processId: string, bytes: Buffer)
{
  for (let offset = 0; offset < bytes.length; offset += executorChunkBytes) {
    const response = jsonObject(await writeChunk(rpc, processId, offset, bytes));
    if (response['status'] !== acceptedWrite) {
      throw new Error('Workspace write refused');
    }
  }
}

/** Read process output until the executor confirms completion. */
async function readOutput(rpc: ReturnType<typeof createRpc>, processId: string)
{
  let afterSeq: number | null = null;
  let length = 0;
  const output: Buffer[] = [];
  while (true) {
    const readParams: WorkspaceRequests[typeof ExecutorMethod.Read] = {
      processId,
      afterSeq,
      maxBytes: executorChunkBytes,
      waitMs: executorPollMs,
    };
    const rawResult = await rpc(ExecutorMethod.Read, readParams);
    const result = jsonObject(rawResult);
    if (!Array.isArray(result['chunks']) || typeof result['nextSeq'] !== 'number') {
      throw new Error('Invalid workspace output');
    }
    for (const rawChunk of result['chunks']) {
      const chunk = jsonObject(rawChunk);
      const data = chunk['chunk'];
      if (typeof data !== 'string') {
        throw new Error('Invalid workspace chunk');
      }
      const decodedChunk = Buffer.from(data, 'base64');
      length += decodedChunk.length;
      if (length > executorOutputLimitBytes) {
        throw new Error('Workspace output too large');
      }
      if (chunk['stream'] === standardOutput) {
        output.push(decodedChunk);
      }
    }
    // Resume after the last consumed record, including when this read returned no output.
    // The executor's nextSeq names the next unread record; afterSeq excludes its record.
    afterSeq = result['nextSeq'] - 1;
    if (result['exited'] && result['closed']) {
      return { exitCode: result['exitCode'], output: Buffer.concat(output) };
    }
  }
}

/** Run a file operation as the workspace user and collect its output. */
export async function workspaceProcess(argv: string[], bytes: Buffer)
{
  const socket = connect('/run/executor/exec.sock');
  const lines = createInterface({ input: socket });
  const pending = new Map<number, PendingCall>();
  const handleResponseLine = createResponseHandler(pending);
  const rpc = createRpc(socket, pending);
  const timeout = setTimeout(destroySocketForTimeout, workspaceDeadlineMs);

  /** Close the executor connection if the operation exceeds its deadline. */
  function destroySocketForTimeout()
  {
    socket.destroy(new Error('Workspace delivery timed out'));
  }

  /** Release waiting callers when the executor socket closes. */
  function rejectCalls()
  {
    rejectPendingCalls(pending);
  }

  socket.on('error', rejectCalls);
  lines.on('line', handleResponseLine);

  try {
    const initializeParams = { clientName: 'opencrane-upload' };
    await rpc(ExecutorMethod.Initialise, initializeParams);
    const initializedNotification = { method: ExecutorMethod.Ready, params: {} };
    socket.write(`${JSON.stringify(initializedNotification)}\n`);
    const processId = 'upload';
    const startParams: WorkspaceRequests[typeof ExecutorMethod.Start] = {
      processId,
      argv,
      cwd: workspaceUrl,
      env: {},
      tty: false,
      pipeStdin: true,
      arg0: null,
    };
    await rpc(ExecutorMethod.Start, startParams);
    await sendInput(rpc, processId, bytes);
    return await readOutput(rpc, processId);
  } finally {
    clearTimeout(timeout);
    lines.close();
    socket.destroy();
  }
}
