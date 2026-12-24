/** @file Route replies, notifications and native requests over Codex's input and output pipes. */

import type { Writable, Readable } from 'node:stream';
import { record } from './http.ts';
import { createInterface } from 'node:readline';

type Handlers = {
  message(message: Record<string, unknown>, line: string): void;
  failed(): void;
};
type PendingCall = { resolve(value: unknown): void; reject(error: Error): void };

/** Match requests with replies and notify callers when the connection fails. */
export function codexConnection(input: Writable, output: Readable, handlers: Handlers) {
  const pending = new Map<string, PendingCall>();
  let nextRpc = 0;
  let failed = false;
  /** Release all waiting callers when no more replies can arrive. */
  function rejectPending() {
    for (const call of pending.values()) call.reject(new Error('Codex connection closed'));
    pending.clear();
  }
  /** Stop processing an invalid response and fail outstanding calls. */
  function invalidOutput() {
    if (failed) return;
    failed = true;
    rejectPending();
    handlers.failed();
  }
  /** Dispatch a complete line to the pending call or the native request handler. */
  function receive(line: string) {
    if (failed) return;
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(line);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        invalidOutput();
        return;
      }
      message = record(parsed);
    } catch {
      // Keep JSON parser errors private: Node includes the rejected input in their messages.
      invalidOutput();
      return;
    }
    const id = message['id'];
    const call = typeof id === 'string' ? pending.get(id) : undefined;
    if (call && typeof message['method'] !== 'string') {
      pending.delete(String(id));
      if (message['error']) call.reject(new Error('Codex request failed'));
      else call.resolve(message['result']);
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
  function write(value: unknown) {
    if (failed || input.destroyed || input.writableEnded) throw new Error('Codex connection closed');
    input.write(JSON.stringify(value) + '\n');
  }
  /** Send a numbered request and wait for a response within the deadline. */
  function rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (failed || input.destroyed || input.writableEnded) {
      return Promise.reject(new Error('Codex connection closed'));
    }
    const id = `bridge-${++nextRpc}`;
    /** Track a pending reply and arrange to release its timer. */
    function register(resolve: (value: unknown) => void, reject: (error: Error) => void) {
      /** Stop waiting for an overdue reply. */
      function timedOut() {
        pending.delete(id);
        reject(new Error('Codex request timed out'));
      }
      const timeout = setTimeout(timedOut, 30_000);
      /** Return a reply and cancel the deadline. */
      function resolved(value: unknown) { clearTimeout(timeout); resolve(value); }
      /** Propagate the failure and cancel the deadline. */
      function rejected(error: Error) { clearTimeout(timeout); reject(error); }
      pending.set(id, { resolve: resolved, reject: rejected });
      try { write({ id, method, params }); }
      catch { pending.delete(id); rejected(new Error('Codex connection closed')); }
    }
    return new Promise(register);
  }
  /** Send a message that expects no reply. */
  function notify(method: string, params: Record<string, unknown>) { write({ method, params }); }
  /** Answer a native request with its error and original identifier. */
  function reply(id: unknown, error: { code: number; message: string }) { write({ id, error }); }
  return { rpc, notify, reply, respond: write };
}
