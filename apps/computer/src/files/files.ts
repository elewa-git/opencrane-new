/** @file Receive workspace files and exchange input and output with the local executor. */

import { sha256Hex } from '@opencrane/events/digest';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { isSafeFileName, isSafeId, MAX_UPLOAD_BYTES } from './file-rules.ts';
import { record } from '../codex/http.ts';

/** Metadata that describes the completed file expected by the receiver. */
export interface WorkspaceFile {
  /** Conversation that owns the upload. */
  conversationId: string;
  /** Identity assigned to the transferred file. */
  fileId: string;
  /** Checked workspace name. */
  name: string;
  /** Expected length in bytes. */
  size: number;
  /** Expected digest of the complete file. */
  sha256: string;
}

/** Check the metadata before accepting any chunks. */
function metadata(value: Record<string, unknown>): WorkspaceFile {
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
  receive: (file: WorkspaceFile, bytes: Buffer) => Promise<void | 'kept_existing'>,
) {
  let file: WorkspaceFile | undefined;
  let parts: Buffer[] = [];
  let size = 0;
  let busy = false;

  /** Open a transfer with checked identity and size. */
  function beginFile(input: Record<string, unknown>) {
    file = metadata(input);
    parts = [];
    size = 0;
  }

  /** Keep only the next chunk for the active file. */
  function appendChunk(input: Record<string, unknown>, currentFile: WorkspaceFile) {
    if (input['offset'] !== size || typeof input['bytes'] !== 'string'
      || input['bytes'].length > 88_000) {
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
  async function finishFile(currentFile: WorkspaceFile) {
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
      const outcome = await receive(currentFile, bytes) ?? 'saved';
      return {
        type: 'file_received',
        fileId: currentFile.fileId,
        sha256: currentFile.sha256,
        outcome,
      };
    } finally {
      busy = false;
    }
  }

  /** Handle the next packet and return the transfer result. */
  return async function receivePacket(input: Record<string, unknown>) {
    if (busy) {
      throw new Error('File delivery busy');
    }
    if (input['type'] === 'file_begin') {
      beginFile(input);
      return undefined;
    }
    const currentFile = file;
    if (!currentFile) {
      throw new Error('No file');
    }
    if (input['type'] === 'file_chunk') {
      appendChunk(input, currentFile);
      return undefined;
    }
    if (input['type'] !== 'file_end') {
      throw new Error('Incomplete file');
    }
    return finishFile(currentFile);
  };
}

/** Use the socket-denied tools executor: the Codex UID cannot write workspace files. */
export async function receiveFile(file: WorkspaceFile, bytes: Buffer) {
  const result = await workspaceProcess(
    ['/opt/python/bin/python', '/app/src/files/receive-file.py', JSON.stringify(file)],
    bytes,
  );
  if (result.exitCode === 10) {
    return 'kept_existing' as const;
  }
  if (result.exitCode !== 0) {
    throw new Error('Workspace conversion failed');
  }
  return;
}

interface PendingCall {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

/** Fail all outstanding calls if their executor disappears. */
function rejectPendingCalls(pending: Map<number, PendingCall>) {
  for (const call of pending.values()) {
    call.reject(new Error('Workspace executor unavailable'));
  }
}

/** Build a response reader for this connection's pending requests. */
function createResponseHandler(pending: Map<number, PendingCall>) {
  /** Resolve or reject the matching executor call. */
  return function handleResponseLine(line: string) {
    const message = record(JSON.parse(line) as unknown);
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
function createRpc(socket: ReturnType<typeof connect>, pending: Map<number, PendingCall>) {
  let nextId = 0;
  /** Send a numbered operation and await its reply. */
  return function rpc(method: string, params: Record<string, unknown>) {
    const id = ++nextId;
    /** Register the pending call before sending its arguments. */
    function sendRequest(resolve: (value: unknown) => void, reject: (error: Error) => void) {
      pending.set(id, { resolve, reject });
      const request = { id, method, params };
      socket.write(`${JSON.stringify(request)}\n`);
    }
    return new Promise<unknown>(sendRequest);
  };
}

/** Send a bounded portion of the process input. */
function writeChunk(rpc: ReturnType<typeof createRpc>, processId: string,
  offset: number, bytes: Buffer) {
  const chunkEnd = offset + 64 * 1024;
  const chunkBytes = bytes.subarray(offset, chunkEnd);
  const encodedChunk = chunkBytes.toString('base64');
  const params = {
    processId,
    writeId: String(offset),
    chunk: encodedChunk,
  };
  return rpc('process/write', params);
}

/** Write all input in order and finish the stream. */
async function sendInput(rpc: ReturnType<typeof createRpc>, processId: string, bytes: Buffer) {
  for (let offset = 0; offset < bytes.length; offset += 64 * 1024) {
    const response = record(await writeChunk(rpc, processId, offset, bytes));
    if (response['status'] !== 'accepted') {
      throw new Error('Workspace write refused');
    }
  }
}

/** Read process output until the executor confirms completion. */
async function readOutput(rpc: ReturnType<typeof createRpc>, processId: string) {
  let afterSeq: number | null = null;
  let length = 0;
  const output: Buffer[] = [];
  while (true) {
    const readParams = {
      processId,
      afterSeq,
      maxBytes: 64 * 1024,
      waitMs: 1000,
    };
    const rawResult = await rpc('process/read', readParams);
    const result = record(rawResult);
    if (!Array.isArray(result['chunks']) || typeof result['nextSeq'] !== 'number') {
      throw new Error('Invalid workspace output');
    }
    for (const rawChunk of result['chunks']) {
      const chunk = record(rawChunk);
      const data = chunk['chunk'];
      if (typeof data !== 'string') {
        throw new Error('Invalid workspace chunk');
      }
      const decodedChunk = Buffer.from(data, 'base64');
      length += decodedChunk.length;
      if (length > 64 * 1024) {
        throw new Error('Workspace output too large');
      }
      if (chunk['stream'] === 'stdout') {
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
export async function workspaceProcess(argv: string[], bytes: Buffer) {
  const socket = connect('/run/executor/exec.sock');
  const lines = createInterface({ input: socket });
  const pending = new Map<number, PendingCall>();
  const handleResponseLine = createResponseHandler(pending);
  const rpc = createRpc(socket, pending);
  const timeout = setTimeout(destroySocketForTimeout, 80_000);

  /** Close the executor connection if the operation exceeds its deadline. */
  function destroySocketForTimeout() {
    socket.destroy(new Error('Workspace delivery timed out'));
  }

  /** Release waiting callers when the executor socket closes. */
  function rejectCalls() {
    rejectPendingCalls(pending);
  }

  socket.on('error', rejectCalls);
  lines.on('line', handleResponseLine);

  try {
    const initializeParams = { clientName: 'opencrane-upload' };
    await rpc('initialize', initializeParams);
    const initializedNotification = { method: 'initialized', params: {} };
    socket.write(`${JSON.stringify(initializedNotification)}\n`);
    const processId = 'upload';
    const startParams = {
      processId,
      argv,
      cwd: 'file:///workspace',
      env: {},
      tty: false,
      pipeStdin: true,
      arg0: null,
    };
    await rpc('process/start', startParams);
    await sendInput(rpc, processId, bytes);
    return await readOutput(rpc, processId);
  } finally {
    clearTimeout(timeout);
    lines.close();
    socket.destroy();
  }
}
