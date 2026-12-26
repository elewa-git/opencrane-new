/** @file Collect complete Web requests and send one response for each accepted file. */

import { constants, watch } from 'node:fs';
import { open, readdir, unlink, type FileHandle } from 'node:fs/promises';

import { parseJson } from '../../json/message.ts';
import { inputSchema, WebRefusal } from './contract.ts';
import type { WebRequest, WebReply, WebRequestHandler } from './exchange.types.ts';
import { webResponses } from './web-responses.ts';

const maximumRequestBytes = 8192;
const maximumConcurrentRequests = 4;
const maximumCauseDepth = 3;
const missingFile = 'ENOENT';
const fetchFailed = 'Web request failed.';
const requestRefused = 'Web request refused';
const WebOperation = {
  Input: 'computer.web.input',
  Fetch: 'computer.web',
  Files: 'computer.web.files',
} as const;
type WebOperationName = typeof WebOperation[keyof typeof WebOperation];

const requestName = /^[a-f0-9-]{36}\.json$/u;
interface FailureDetails
{
  name: string;
  code?: string;
  cause?: FailureDetails;
}

/** Read safe failure details without exposing private error text. */
function failureDetails(error: Error | undefined, depth = 0): FailureDetails
{
  if (!(error instanceof Error)) {
    return { name: 'UnknownError' };
  }
  const details: FailureDetails = { name: error.name };
  if ('code' in error && typeof error.code === 'string' && /^[A-Z_0-9]{1,80}$/u.test(error.code)) {
    details.code = error.code;
  }
  // Keep cause types and codes without logging messages that may contain private URLs.
  if (error.cause !== undefined && depth < maximumCauseDepth) {
    const cause = error.cause instanceof Error ? error.cause : undefined;
    details.cause = failureDetails(cause, depth + 1);
  }
  return details;
}

/** Report the failed operation to the structured log. */
function logFailure(error: Error | undefined, operation: WebOperationName)
{
  const entry = { level: 'warn', operation, err: failureDetails(error) };
  process.stderr.write(`${JSON.stringify(entry)}\n`);
}
/** Read and validate the file before processing a request. */
async function readRequest(path: string)
{
  let handle: FileHandle;
  try {
    // Treat shell files as untrusted: never follow links or block on a pipe.
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    // Ignore the watcher notification caused by removing a completed request.
    if (error instanceof Error && 'code' in error && error.code === missingFile) {
      return;
    }
    throw error;
  }
  try {
    const details = await handle.stat();
    // Bound the input because shell code can replace or grow request files.
    if (!details.isFile() || details.size > maximumRequestBytes) {
      throw new Error(requestRefused);
    }
    const bytes = Buffer.alloc(maximumRequestBytes + 1);
    const result = await handle.read(bytes, 0, bytes.length, 0);
    // Check the bytes read too because the file can grow after the size check.
    if (result.bytesRead > maximumRequestBytes) {
      throw new Error(requestRefused);
    }
    const text = bytes.toString('utf8', 0, result.bytesRead);
    const value = parseJson(text);
    return inputSchema.parse(value);
  } finally {
    await handle.close();
  }
}

/** Produce the page reply or a safe failure for the caller. */
async function requestReply(path: string, handleRequest: WebRequestHandler)
  : Promise<WebReply | undefined>
{
  let input: WebRequest | undefined;
  try {
    input = await readRequest(path);
  } catch (error) {
    const failure = error instanceof Error ? error : undefined;
    logFailure(failure, WebOperation.Input);
    return { reason: WebRefusal.InvalidRequest, error: 'Web request refused.' };
  }
  if (!input) {
    return;
  }
  try {
    return { result: await handleRequest(input) };
  } catch (error) {
    const failure = error instanceof Error ? error : undefined;
    logFailure(failure, WebOperation.Fetch);
    const message = failure?.message ?? fetchFailed;
    return { reason: WebRefusal.FetchFailed, error: message };
  }
}

/** Watch the exchange directory and limit concurrent work. */
export function webRequests(directory: string, handleRequest: WebRequestHandler)
{
  const pending = new Set<string>();
  let closed = false;
  /** Record a failure while processing the exchange. */
  function failed(error: Error | undefined)
  {
    logFailure(error, WebOperation.Files);
  }
  const responses = webResponses(`${directory}/responses`, failed);
  /** Process a pending request file and publish its reply. */
  async function serve(name: string)
  {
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
  async function pickUpWaiting()
  {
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
  function start(name: string)
  {
    pending.add(name);
    /** Release the slot and check for queued work after completion. */
    async function work()
    {
      try {
        await serve(name);
      } catch (error) {
        failed(error instanceof Error ? error : undefined);
      } finally {
        pending.delete(name);
      }
      await pickUpWaiting();
    }
    const active = work();
    void active.catch(failed);
  }
  /** Check the directory when a request file changes. */
  function changed(_event: string, filename: string | null)
  {
    if (closed || !filename || !requestName.test(filename) || pending.has(filename)
      || pending.size >= maximumConcurrentRequests) {
      return;
    }
    start(filename);
  }
  const listener = watch(`${directory}/requests`, changed);
  listener.on('error', failed);
  /** Stop accepting work and release the directory watcher. */
  function close()
  {
    closed = true;
    listener.close();
    responses.close();
  }
  return { close };
}
