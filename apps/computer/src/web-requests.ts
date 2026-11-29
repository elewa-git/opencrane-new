import { recordIdSchema } from '@opencrane/events/ids';
import { constants, watch } from 'node:fs';
import { open, rename, unlink } from 'node:fs/promises';
import { z } from 'zod';
import type { WebFetchResult } from './web-fetch.ts';

const inputSchema = z.strictObject({
  conversation: recordIdSchema, url: z.string().max(4096),
});
const requestName = /^[a-f0-9-]{36}\.json$/u;
interface FailureDetails {
  name: string;
  code?: string;
  cause?: FailureDetails;
}

function failureDetails(error: unknown, depth = 0): FailureDetails {
  if (!(error instanceof Error)) return { name: 'UnknownError' };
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

function logFailure(error: unknown, operation: string) {
  const entry = { level: 'warn', operation, err: failureDetails(error) };
  process.stderr.write(`${JSON.stringify(entry)}\n`);
}
export type WebRequest = z.infer<typeof inputSchema>;
export type WebRequestHandler = (input: WebRequest) => Promise<WebFetchResult>;

async function readRequest(path: string) {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    // Ignore the watcher notification caused by removing a completed request.
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
  try {
    const details = await handle.stat();
    if (!details.isFile() || details.size > 8192) throw new Error('Web request refused');
    const bytes = Buffer.alloc(8193);
    const result = await handle.read(bytes, 0, bytes.length, 0);
    if (result.bytesRead > 8192) throw new Error('Web request refused');
    const value: unknown = JSON.parse(bytes.toString('utf8', 0, result.bytesRead));
    return inputSchema.parse(value);
  } finally {
    await handle.close();
  }
}

export function webRequests(directory: string, handleRequest: WebRequestHandler) {
  const pending = new Set<string>();
  const removals = new Set<NodeJS.Timeout>();
  let closed = false;
  async function serve(name: string) {
    const requestPath = `${directory}/requests/${name}`;
    const responsePath = `${directory}/responses/${name}`;
    let reply: object;
    try {
      const input = await readRequest(requestPath);
      if (!input) return;
      reply = { result: await handleRequest(input) };
    } catch (error) {
      logFailure(error, 'computer.web');
      const message = error instanceof Error ? error.message : 'Web request failed.';
      reply = { error: message };
    }
    if (closed) return;
    const temporaryPath = `${responsePath}.tmp`;
    const response = await open(temporaryPath, 'wx', 0o644);
    try {
      await response.writeFile(JSON.stringify(reply));
      await response.chmod(0o644);
    } finally {
      await response.close();
    }
    await rename(temporaryPath, responsePath);
    await unlink(requestPath);
    function removeResponse() {
      removals.delete(timer);
      void unlink(responsePath).catch(failed);
    }
    const timer = setTimeout(removeResponse, 60_000);
    removals.add(timer);
  }
  function failed(error: unknown) {
    logFailure(error, 'computer.web.files');
  }
  function changed(_event: string, filename: string | null) {
    if (!filename || !requestName.test(filename) || pending.has(filename) || pending.size >= 4) {
      return;
    }
    pending.add(filename);
    function finished() { pending.delete(filename!); }
    const work = serve(filename);
    void work.catch(failed).finally(finished);
  }
  const listener = watch(`${directory}/requests`, changed);
  listener.on('error', failed);
  function close() {
    closed = true;
    listener.close();
    for (const timer of removals) clearTimeout(timer);
  }
  return { close };
}
