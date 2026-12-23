import { memberAccessApplyingSchema, memberDirectorySchema } from '@opencrane/protocol';
import { retryRead } from '../connection/read-retry';
import { classifyStatus } from './groups-api';
import type { FailureKind } from './groups.types';

export type MemberDirectory = ReturnType<typeof memberDirectorySchema.parse>;

type DirectoryResult = { kind: 'ok'; value: MemberDirectory }
  | { kind: FailureKind; status: number } | { kind: 'unavailable' | 'access_applying' };

/** Check one bounded page of member results and report when access is still updating. */
export async function searchMembers(
  query: string, after: string, signal: AbortSignal, onApplying?: () => void,
): Promise<DirectoryResult> {
  const parameters = new URLSearchParams({ q: query.slice(0, 100), after, limit: '20' });
  let applyingReply: Response | undefined;
  /** Build each attempt from the current query and page position. */
  function url() {
    return `/api/members?${parameters.toString()}`;
  }
  /** Restart the directory at the first page when the signed-in account is changing. */
  function noteApplying(response: Response) {
    applyingReply = response;
    // Start over because the cursor may be from the previous account.
    if (onApplying) {
      parameters.set('after', '');
      onApplying();
    }
  }
  try {
    const response = await fetchMemberRead(url, signal, noteApplying);
    if (response === applyingReply) {
      return { kind: 'access_applying' };
    }
    if (!response.ok) {
      return { kind: classifyStatus(response.status, 'GET'), status: response.status };
    }
    const raw: unknown = await response.json();
    const parsed = memberDirectorySchema.safeParse(raw);
    if (!parsed.success) return { kind: 'unavailable' };
    return { kind: 'ok', value: parsed.data };
  } catch (error) {
    if (applyingReply && !signal.aborted && error instanceof DOMException
      && error.name === 'TimeoutError') {
      return { kind: 'access_applying' };
    }
    return { kind: 'unavailable' };
  }
}

/** Limit how long a directory or detail read can wait for a new account. */
export function fetchMemberRead(url: () => string, signal: AbortSignal,
  onApplying?: (response: Response) => void) {
  /** Pass the remaining time and any cancellation to the current read. */
  function readAttempt(readSignal: AbortSignal) {
    const request = { headers: { accept: 'application/json' }, signal: readSignal };
    return fetch(url(), request);
  }

  /** Consider waiting for a new account only on a 425 response. */
  function shouldRetry(response: Response) {
    if (response.status !== 425) {
      return false;
    }
    return readApplyingReply(response);
  }

  /** Distinguish pending access from an unrelated response with the same status. */
  async function readApplyingReply(response: Response) {
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      // Ignore non-JSON intermediary replies and let cancellation or transport errors end the read.
      if (error instanceof SyntaxError) {
        return false;
      }
      throw error;
    }
    if (!memberAccessApplyingSchema.safeParse(body).success) {
      return false;
    }
    onApplying?.(response);
    return true;
  }

  const retry = { attempts: 11, delayMs: 500, shouldRetry };
  return retryRead(readAttempt, signal, retry);
}
