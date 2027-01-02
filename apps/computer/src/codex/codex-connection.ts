/** @file Route replies, notifications and native requests over Codex's input and output pipes. */

import { createInterface } from 'node:readline';
import type { Writable, Readable } from 'node:stream';
import type { JsonObject, JsonValue } from '../json/message.types.ts';
import { record } from './http.ts';

type Handlers = {
  /** Forward an unsolicited notification or a native request with its original line. */
  message(message: JsonObject, line: string): void;
  /** Stop the session if the pipe fails or the next line is malformed. */
  failed(): void;
};
type NativeError = {
  /** Error number defined by the native request protocol. */
  code: number;
  /** Refusal text safe to send back to the caller. */
  message: string;
};
type PendingCall = {
  /** Settle the request, allowing a missing result for acknowledgements. */
  resolve(value: JsonValue | undefined): void;
  /** Report a pipe failure, an RPC error or a timeout. */
  reject(error: Error): void;
};

const replyTimeoutMs = 30_000;
const connectionClosed = 'Codex connection closed';

/** Register a call before writing so even synchronous replies can settle it. */
function sendRequest(pending: Map<string, PendingCall>, id: string, send: () => void)
{
  /** Track a pending reply and arrange to release its timer. */
  function register(resolve: PendingCall['resolve'], reject: PendingCall['reject'])
  {
    /** Stop waiting for an overdue reply. */
    function timedOut()
    {
      pending.delete(id);
      reject(new Error('Codex request timed out'));
    }
    const timeout = setTimeout(timedOut, replyTimeoutMs);
    /** Return a reply and cancel the deadline. */
    function resolved(value: JsonValue | undefined)
    {
      clearTimeout(timeout);
      resolve(value);
    }
    /** Propagate the failure and cancel the deadline. */
    function rejected(error: Error)
    {
      clearTimeout(timeout);
      reject(error);
    }
    pending.set(id, { resolve: resolved, reject: rejected });
    try {
      send();
    } catch (cause) {
      pending.delete(id);
      rejected(new Error(connectionClosed, { cause }));
    }
  }
  return new Promise<JsonValue | undefined>(register);
}

/** Match requests with replies and notify callers when the connection fails. */
export function codexConnection(input: Writable, output: Readable, handlers: Handlers)
{
  const pending = new Map<string, PendingCall>();
  let nextRpc = 0;
  let failed = false;
  /** Release all waiting callers when no more replies can arrive. */
  function rejectPending()
  {
    for (const call of pending.values())
      call.reject(new Error(connectionClosed));
    pending.clear();
  }
  /** Stop processing an invalid response and fail outstanding calls. */
  function invalidOutput()
  {
    if (failed)
      return;
    failed = true;
    rejectPending();
    handlers.failed();
  }
  /** Dispatch a complete line to the pending call or the native request handler. */
  function receive(line: string)
  {
    if (failed)
      return;
    let message: JsonObject;
    try {
      message = record(JSON.parse(line));
    } catch {
      // Keep parser errors private because Node includes rejected input in its messages.
      invalidOutput();
      return;
    }
    const id = message['id'];
    const call = typeof id === 'string' ? pending.get(id) : undefined;
    if (call && typeof id === 'string' && typeof message['method'] !== 'string') {
      pending.delete(id);
      if (message['error'])
        call.reject(new Error('Codex request failed'));
      else
        call.resolve(message['result']);
      return;
    }
    handlers.message(message, line);
  }
  const lines = createInterface({ input: output });
  lines.on('line', receive);
  lines.on('close', rejectPending);
  output.on('error', invalidOutput);
  // Settle pending requests when Stop destroys a socket without an end event.
  output.on('close', rejectPending);
  input.on('error', invalidOutput);
  /** Encode one protocol message and terminate it with a newline. */
  function write(value: JsonObject)
  {
    if (failed || input.destroyed || input.writableEnded)
      throw new Error(connectionClosed);
    input.write(JSON.stringify(value) + '\n');
  }
  /** Send a numbered request and wait for a response within the deadline. */
  function rpc(method: string, params: JsonObject): Promise<JsonValue | undefined>
  {
    if (failed || input.destroyed || input.writableEnded)
      return Promise.reject(new Error(connectionClosed));
    const id = `bridge-${++nextRpc}`;
    const send = write.bind(null, { id, method, params });
    return sendRequest(pending, id, send);
  }
  /** Send a message that expects no reply. */
  function notify(method: string, params: JsonObject)
  {
    write({ method, params });
  }
  /** Answer a native request with its error and original identifier. */
  function reply(id: JsonValue, error: NativeError)
  {
    write({ id, error });
  }
  return { rpc, notify, reply, respond: write };
}
