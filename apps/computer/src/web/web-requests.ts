/** @file Collect complete Web requests and send one response for each accepted file. */

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { constants, watch } from 'node:fs';
import { open, readdir, unlink } from 'node:fs/promises';
import { z } from 'zod';
import type { WebFetchResult } from './web-fetch.ts';
import { webResponses, type WebReply } from './web-responses.ts';

const inputSchema = z.strictObject({
  conversation: recordIdSchema, url: z.string().max(4096),
});
const requestName = /^[a-f0-9-]{36}\.json$/u;
interface FailureDetails {
  name: string;
  code?: string;
  cause?: FailureDetails;
}

/** Read safe failure details without exposing private error text. */
function failureDetails(error: unknown, depth = 0): FailureDetails {
  if (!(error instanceof Error)) {
    return { name: 'UnknownError' };
  }
  const details: FailureDetails = { name: error.name };
  if ('code' in error && typeof error.code === 'string' && /^[A-Z_0-9]{1,80}$/u.test(error.code)) {
    details.code = error.code;
  }
  // Keep cause types and codes without logging messages that may contain private URLs.
  if (error.cause !== undefined && depth < 3) {
    details.cause = failureDetails(error.cause, depth + 1);
  }
  return details;
}

/** Report the failed operation to the structured log. */
function logFailure(error: unknown, operation: string) {
  const entry = { level: 'warn', operation, err: failureDetails(error) };
  process.stderr.write(`${JSON.stringify(entry)}\n`);
}
/** Validated page request from the command line. */
export type WebRequest = z.infer<typeof inputSchema>;
/** Fetch one authorised page or reject with a failure. */
export type WebRequestHandler = (input: WebRequest) => Promise<WebFetchResult>;
export type { WebRefusalReason } from './web-responses.ts';

/** Read and validate the file before processing a request. */
async function readRequest(path: string) {
  let handle;
  try {
    // Treat shell files as untrusted: never follow links or block on a pipe.
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    // Ignore the watcher notification caused by removing a completed request.
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }
  try {
    const details = await handle.stat();
    // Bound the input because shell code can replace or grow request files.
    if (!details.isFile() || details.size > 8192) {
      throw new Error('Web request refused');
    }
    const bytes = Buffer.alloc(8193);
    const result = await handle.read(bytes, 0, bytes.length, 0);
    // Check the bytes read too because the file can grow after the size check.
    if (result.bytesRead > 8192) {
      throw new Error('Web request refused');
    }
    const value: unknown = JSON.parse(bytes.toString('utf8', 0, result.bytesRead));
    return inputSchema.parse(value);
  } finally {
    await handle.close();
  }
}

/** Produce the page reply or a safe failure for the caller. */
async function requestReply(path: string, handleRequest: WebRequestHandler)
  : Promise<WebReply | undefined> {
  let input: WebRequest | undefined;
  try {
    input = await readRequest(path);
  } catch (error) {
    logFailure(error, 'computer.web.input');
    return { reason: 'invalid_request', error: 'Web request refused.' };
  }
  if (!input) {
    return;
  }
  try {
    return { result: await handleRequest(input) };
  } catch (error) {
    logFailure(error, 'computer.web');
    const message = error instanceof Error ? error.message : 'Web request failed.';
    return { reason: 'fetch_failed', error: message };
  }
}

/** Watch the exchange directory and limit concurrent work. */
export function webRequests(directory: string, handleRequest: WebRequestHandler) {
  const pending = new Set<string>();
  let closed = false;
  /** Record a failure while processing the exchange. */
  function failed(error: unknown) {
    logFailure(error, 'computer.web.files');
  }
  const responses = webResponses(`${directory}/responses`, failed);
  /** Process a pending request file and publish its reply. */
  async function serve(name: string) {
    const requestPath = `${directory}/requests/${name}`;
    const reply = await requestReply(requestPath, handleRequest);
    if (!reply || closed) {
      return;
    }
    try {
      await responses.write(name, reply);
    } finally {
      // Remove failed requests too; a file error must not start the same fetch again.
      await unlink(requestPath);
    }
  }
  /** Find waiting requests when a slot becomes free. */
  async function pickUpWaiting() {
    if (closed) {
      return;
    }
    // Revisit files after a slot opens: their earlier watch notification may have found all four busy.
    const names = await readdir(`${directory}/requests`);
    for (const name of names) {
      changed('rename', name);
    }
  }
  /** Reserve a slot for the next accepted request. */
  function start(name: string) {
    pending.add(name);
    /** Release the slot and check for queued work after completion. */
    async function work() {
      try {
        await serve(name);
      } catch (error) {
        failed(error);
      } finally {
        pending.delete(name);
      }
      await pickUpWaiting();
    }
    const active = work();
    void active.catch(failed);
  }
  /** Check the directory when a request file changes. */
  function changed(_event: string, filename: string | null) {
    if (closed || !filename || !requestName.test(filename) || pending.has(filename)
      || pending.size >= 4) {
      return;
    }
    start(filename);
  }
  const listener = watch(`${directory}/requests`, changed);
  listener.on('error', failed);
  /** Stop accepting work and release the directory watcher. */
  function close() {
    closed = true;
    listener.close();
    responses.close();
  }
  return { close };
}
