/** @file Publish Web replies without exceeding the shared exchange volume. */

import { statSync } from 'node:fs';
import { open, readdir, rename, rm } from 'node:fs/promises';
import type { WebFetchResult } from '../web-fetch.ts';

/** Reasons that a Web command may receive a refusal. */
export type WebRefusalReason = 'invalid_request' | 'fetch_failed' | 'storage_full' | 'storage_failed';
/** Successful page data or a failure safe to display. */
export type WebReply = {
  /** Page returned by the approved site. */
  result: WebFetchResult
} | {
  /** Reason the page could not be returned. */
  reason: WebRefusalReason;
  /** Explanation for the person using the command. */
  error: string
};

const DATA_LIMIT = 6 * 1024 * 1024;
const TOTAL_LIMIT = 7 * 1024 * 1024;
interface StoredResponse {
  path: string;
  size: number;
  modified: number;
}
/** List complete responses already stored in the exchange. */
async function storedResponses(directory: string) {
  const names = await readdir(directory);
  const responses: StoredResponse[] = [];
  for (const name of names) {
    const path = `${directory}/${name}`;
    const options = { throwIfNoEntry: false as const };
    const details = statSync(path, options);
    if (details) {
      // Count allocated pages too: small replies still take a page in the memory volume.
      const size = Math.max(details.size, details.blocks * 512);
      const stored = { path, size, modified: details.mtimeMs };
      responses.push(stored);
    }
  }
  return responses;
}
/** Order existing files for removal by age. */
function oldestFirst(left: StoredResponse, right: StoredResponse) {
  return left.modified - right.modified;
}
/** Measure space used by a response on disk. */
function allocatedBytes(text: string) {
  const bytes = Buffer.byteLength(text);
  return Math.ceil(bytes / 4096) * 4096;
}
/** Fit the reply within the available storage budget. */
async function boundedReply(directory: string, reply: WebReply) {
  const responses = await storedResponses(directory);
  let total = 0;
  for (const response of responses) {
    total += response.size;
  }
  let text = JSON.stringify(reply);
  // Leave space for plain refusals and shell request files in the 8 MiB volume.
  if ('result' in reply && total + allocatedBytes(text) > DATA_LIMIT) {
    const refusal: WebReply = { reason: 'storage_full',
      error: 'Web response storage is full. Read earlier replies or let them expire.' };
    text = JSON.stringify(refusal);
  }
  responses.sort(oldestFirst);
  // Bound even a flood of unread refusals. Retain newer replies when the reserve fills.
  while (total + allocatedBytes(text) > TOTAL_LIMIT) {
    const oldest = responses.shift();
    if (!oldest) {
      throw new Error('Web response storage unavailable');
    }
    await rm(oldest.path, { force: true });
    total -= oldest.size;
  }
  return text;
}
/** Publish the completed reply with a single rename. */
async function writeResponse(path: string, text: string) {
  const temporaryPath = `${path}.tmp`;
  try {
    const response = await open(temporaryPath, 'wx', 0o644);
    try {
      await response.writeFile(text);
      await response.chmod(0o644);
    } finally {
      await response.close();
    }
    await rename(temporaryPath, path);
  } finally {
    // Release partial bytes before writing a storage refusal after a failed download.
    await rm(temporaryPath, { force: true });
  }
}
/** Coordinate writes so concurrent replies share the same storage limit. */
export function webResponses(directory: string, failed: (error: unknown) => void) {
  const removals = new Set<NodeJS.Timeout>();
  let previous = Promise.resolve();
  let closed = false;
  /** Allow room for a reply before saving it. */
  async function save(name: string, reply: WebReply) {
    if (closed) {
      return;
    }
    const path = `${directory}/${name}`;
    try {
      const text = await boundedReply(directory, reply);
      await writeResponse(path, text);
    } catch (error) {
      failed(error);
      const refusal: WebReply = { reason: 'storage_failed',
        error: 'Web response storage failed. Free storage before fetching again.' };
      const text = await boundedReply(directory, refusal);
      await writeResponse(path, text);
    }
    if (closed) {
      return;
    }
    /** Discard a reply after its collection period expires. */
    function removeResponse() {
      removals.delete(timer);
      const removal = rm(path, { force: true });
      void removal.catch(failed);
    }
    const timer = setTimeout(removeResponse, 60_000);
    removals.add(timer);
  }
  /** Queue one reply for the next available write. */
  function write(name: string, reply: WebReply) {
    /** Save the next queued reply without losing later writes. */
    async function saveNext() {
      await save(name, reply);
    }
    // Count and write replies one at a time so concurrent fetches cannot overbook storage.
    const work = previous.then(saveNext);
    previous = work.catch(failed);
    return work;
  }
  /** Prevent further writes and cancel outstanding removal timers. */
  function close() {
    closed = true;
    for (const timer of removals) {
      clearTimeout(timer);
    }
  }
  return { write, close };
}
