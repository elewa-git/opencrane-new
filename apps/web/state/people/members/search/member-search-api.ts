/** @file Read one member page and wait for a new account's directory access when requested. */

import {
  memberAccessApplyingSchema, memberDirectorySchema,
} from '@opencrane/protocol-people-members';
import { retryRead } from '../../../connection/reads/read-retry';
import { classifyStatus } from '../../groups/requests/groups-api';
import { GroupReply } from '../../groups/requests/groups.types';
import { accessApplying, memberSearchLimit, type DirectoryResult } from './member-search.types';

const memberPageSize = '20';
const timeoutErrorName = 'TimeoutError';

/** Check one bounded page of member results and report when access is still updating. */
export async function searchMembers(
  query: string, after: string, signal: AbortSignal, onApplying?: () => void,
): Promise<DirectoryResult>
{
  const search = query.slice(0, memberSearchLimit);
  const page = { q: search, after, limit: memberPageSize };
  const parameters = new URLSearchParams(page);
  let applyingReply: Response | undefined;
  /** Build each attempt from the current query and page position. */
  function url()
  {
    return `/api/members?${parameters.toString()}`;
  }
  /** Restart the directory at the first page when the signed-in account is changing. */
  function noteApplying(response: Response)
  {
    applyingReply = response;
    // Start over because the cursor may be from the previous account.
    if (onApplying)
    {
      parameters.set('after', '');
      onApplying();
    }
  }
  try
  {
    const response = await fetchMemberRead(url, signal, noteApplying);
    if (response === applyingReply)
    {
      return { kind: accessApplying };
    }
    if (!response.ok)
    {
      return { kind: classifyStatus(response.status, 'GET'), status: response.status };
    }
    const parsed = memberDirectorySchema.safeParse(await response.json());
    if (!parsed.success)
      return { kind: GroupReply.Unavailable };
    return { kind: GroupReply.Ok, value: parsed.data };
  }
  catch (error)
  {
    if (applyingReply && !signal.aborted && error instanceof DOMException
      && error.name === timeoutErrorName)
    {
      return { kind: accessApplying };
    }
    return { kind: GroupReply.Unavailable };
  }
}

/** Limit how long a directory or detail read can wait for a new account. */
export function fetchMemberRead(url: () => string, signal: AbortSignal,
  onApplying?: (response: Response) => void)
{
  /** Pass the remaining time and any cancellation to the current read. */
  function readAttempt(readSignal: AbortSignal)
  {
    const request = { headers: { accept: 'application/json' }, signal: readSignal };
    return fetch(url(), request);
  }

  /** Consider waiting for a new account only on a 425 response. */
  function shouldRetry(response: Response)
  {
    if (response.status !== 425)
    {
      return false;
    }
    return readApplyingReply(response);
  }

  /** Distinguish pending access from an unrelated response with the same status. */
  async function readApplyingReply(response: Response)
  {
    try
    {
      const reply = memberAccessApplyingSchema.safeParse(await response.json());
      if (!reply.success)
        return false;
    }
    catch (error)
    {
      // Ignore non-JSON intermediary replies and let cancellation or transport errors end the read.
      if (error instanceof SyntaxError)
      {
        return false;
      }
      throw error;
    }
    onApplying?.(response);
    return true;
  }

  const retry = { attempts: 11, delayMs: 500, shouldRetry };
  return retryRead(readAttempt, signal, retry);
}
