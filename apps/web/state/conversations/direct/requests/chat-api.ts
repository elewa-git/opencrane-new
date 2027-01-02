/** @file Check each direct chat reply against its Protocol contract before returning data. */

import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import { chatContextSchema } from '@opencrane/protocol-chat-context';
import {
  chatColleaguesSchema, chatParticipantsSchema,
} from '@opencrane/protocol-chat-participants';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { chatFeedSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import type { z } from 'zod';
import { retryRead } from '../../../connection/reads/read-retry';
import type { HistoryPage } from '../../requests/history-page.types';
import { findConversation } from '../../list/conversation-list.store';
import {
  ConversationLookup, DirectResult, firstColleaguePage, HistoryAction, type ArchiveCommand, type CloseConversation,
  type ConversationPage,
  type CreateConversation, type DirectCommand, type DirectHistory, type DirectOutcome, type DirectWrite,
  type ParticipantCommand, type ReadCommand, type SendMessage,
} from './chat-api.types';

/** Read the signed-in identity and the assistant available to this member. */
export async function fetchChatContext(signal: AbortSignal)
{
  return _request('/api/chat', signal, chatContextSchema);
}

/** Load the first authorised page while saved permissions may still be applying. */
export async function fetchDirectConversations(signal: AbortSignal)
{
  return _request('/api/conversations', signal, chatListSchema, fetchConversationRead);
}

/** Check a saved link separately when its conversation is missing from the first page. */
export async function fetchDirectPageAndRequested(
  requestedId: string, signal: AbortSignal,
): Promise<DirectOutcome<ConversationPage>>
{
  /** Match only the requested conversation, regardless of its page position. */
  function _matchesRequest(row: ChatConversation): boolean
  {
    return row.conversationId === requestedId;
  }

  const page = await fetchDirectConversations(signal);
  if (page.kind !== DirectResult.Ok)
    return page;
  let requested = page.value.rows.find(_matchesRequest);
  if (requestedId && !requested)
  {
    try
    {
      requested = await findConversation(requestedId, fetch, signal) ?? undefined;
    }
    catch (error)
    {
      if (error instanceof Error && error.message === DirectResult.AccessChanged)
      {
        return { kind: DirectResult.AccessChanged };
      }
      const changed = error instanceof Error && error.message === ConversationLookup.ListChanged;
      const lookupFailure = changed ? ConversationLookup.Changed : DirectResult.Unavailable;
      return { kind: DirectResult.Ok, value: {
        ...page.value, requested: undefined, lookupFailure,
      } };
    }
  }
  return { kind: DirectResult.Ok, value: { ...page.value, requested, lookupFailure: false } };
}

/** Read at most one page of colleagues for the current query. */
export async function searchColleagues(query: string, signal: AbortSignal, after = firstColleaguePage)
{
  const params = new URLSearchParams({ q: query, limit: '20' });
  if (after)
    params.set('after', after);
  return _request(`/api/chat/colleagues?${params.toString()}`, signal, chatColleaguesSchema);
}

/** Compare the authorised overlap before combining pages from separate reads. */
function historyPageAction(page: HistoryPage, generation?: number, boundary?: ChatRow)
{
  if (generation !== undefined && generation !== page.generation)
    return HistoryAction.Rebuild;
  if (!boundary)
    return HistoryAction.Append;
  const first = page.rows[0];
  if (!first || first.position > boundary.position)
    return HistoryAction.Replace;
  if (first.position === boundary.position && first.id === boundary.id)
    return HistoryAction.Append;
  return HistoryAction.Refuse;
}

/** Keep a fixed end for the read so a busy group cannot keep it open forever. */
export async function fetchDirectHistory(conversationId: string, signal: AbortSignal)
  : Promise<DirectOutcome<DirectHistory>>
{
  const id = encodeURIComponent(conversationId);
  const rows: ChatRow[] = [];
  let target: number | undefined;
  let generation: number | undefined;
  let rebuilt = false;
  let visibilityChanged = false;

  while (true)
  {
    // Ask for the last visible row again. The server limits each page to the current join.
    const boundary = rows.at(-1);
    const since = boundary ? boundary.position - 1 : 0;
    const url = `/api/conversations/${id}/messages?since=${since}`;
    const result = await _request(url, signal, chatFeedSchema, fetchConversationRead);
    if (result.kind !== DirectResult.Ok)
    {
      if (visibilityChanged)
        return { kind: DirectResult.AccessChanged };
      return result;
    }
    const page = result.value;
    const action = historyPageAction(page, generation, boundary);
    if (action === HistoryAction.Refuse)
      return { kind: DirectResult.AccessChanged };
    if (action === HistoryAction.Rebuild)
    {
      if (visibilityChanged)
        return { kind: DirectResult.AccessChanged };
      if (rebuilt)
        return { kind: DirectResult.Unavailable };
      rebuilt = true;
      rows.length = 0;
      generation = page.generation;
      target = undefined;
      continue;
    }
    generation = page.generation;
    if (action === HistoryAction.Replace)
    {
      // The previous join no longer covers this page. Drop the prefix, including live rows.
      if (visibilityChanged)
        return { kind: DirectResult.AccessChanged };
      visibilityChanged = true;
      rows.length = 0;
      target = undefined;
    }

    target ??= page.position;
    const before = rows.length;
    const position = appendHistoryPage(rows, page.rows, target);
    if (position >= target || rows.length === before)
    {
      return { kind: DirectResult.Ok, value: { ...page, rows, position, visibilityChanged } };
    }
  }
}

/** Skip the repeated boundary and leave later appends to the live subscription. */
function appendHistoryPage(rows: ChatRow[], page: ChatRow[], target: number)
{
  let position = rows.at(-1)?.position ?? 0;
  for (const row of page)
  {
    if (row.position <= position || row.position > target)
      continue;
    rows.push(row);
    position = row.position;
  }
  return position;
}

/** Start a chat with the exact people the sender reviewed. */
export async function createDirectChat(
  body: CreateConversation,
  signal: AbortSignal,
)
{
  return _append('/api/conversations', body, signal);
}

/** Send the text once under the original message id. */
export async function sendDirectMessage(
  conversationId: string, body: SendMessage, signal: AbortSignal,
)
{
  const id = encodeURIComponent(conversationId);
  return _append(`/api/conversations/${id}/messages`, body, signal);
}

/** Check the original command without reissuing the change. */
export async function checkDirectChange(
  conversationId: string, commandId: string, signal: AbortSignal,
  fetcher: typeof fetch = fetch,
)
{
  const conversation = encodeURIComponent(conversationId);
  const command = encodeURIComponent(commandId);
  return _request(`/api/conversations/${conversation}/changes/${command}`, signal,
    chatChangeSchema, fetcher);
}

/** Archive or restore only the conversation join the person reviewed. */
export async function changeArchive(conversationId: string,
  body: ArchiveCommand,
  signal: AbortSignal, fetcher: typeof fetch = fetch)
{
  const id = encodeURIComponent(conversationId);
  return _append(`/api/conversations/${id}/state`, body, signal, fetcher);
}

/** Close the selected conversation using its original command id. */
export async function closeConversation(conversationId: string, body: CloseConversation,
  signal: AbortSignal, fetcher: typeof fetch = fetch)
{
  const id = encodeURIComponent(conversationId);
  return _append(`/api/conversations/${id}/close`, body, signal, fetcher);
}

/** Record the last row the current member actually saw. */
export async function changeRead(conversationId: string,
  body: ReadCommand,
  signal: AbortSignal, fetcher: typeof fetch = fetch)
{
  const id = encodeURIComponent(conversationId);
  return _append(`/api/conversations/${id}/state`, body, signal, fetcher);
}

/** Load names and the revision needed for a later participant change. */
export async function fetchParticipants(conversationId: string, signal: AbortSignal)
{
  const id = encodeURIComponent(conversationId);
  return _request(`/api/conversations/${id}/participants`, signal, chatParticipantsSchema);
}

/** Apply the membership change with its original access position. */
export async function changeParticipant(conversationId: string,
  body: ParticipantCommand, signal: AbortSignal)
{
  const id = encodeURIComponent(conversationId);
  return _append(`/api/conversations/${id}/participants`, body, signal);
}

/** Retry only conversation reads whose saved rows or permissions are still being applied. */
export function fetchConversationRead(url: RequestInfo | URL, init?: RequestInit)
{
  /** Pass the same cancelled state and deadline through every attempt. */
  function readAttempt(signal: AbortSignal)
  {
    const request = { ...init, signal };
    return fetch(url, request);
  }
  return retryRead(readAttempt, init?.signal, conversationReadRetry);
}

/** Recheck saved reads only while the list or permissions are still changing. */
function conversationStillApplying(response: Response)
{
  return response.status === 425 || response.status === 409;
}

/** Bound read attempts independently of the ten-second cancellation deadline. */
const conversationReadRetry = {
  attempts: 50,
  delayMs: 100,
  shouldRetry: conversationStillApplying,
};

/** Confirm creation, messages and membership changes with the same saved sequence receipt. */
function _append(
  url: string, body: DirectCommand, signal: AbortSignal, fetcher: typeof fetch = fetch,
)
{
  const write = { body };
  return _request(url, signal, appendReceiptSchema, fetcher, write);
}

/** Submit once and check the status before parsing the operation's expected response. */
async function _request<T>(
  url: string, signal: AbortSignal, schema: z.ZodType<T>, fetcher: typeof fetch = fetch,
  write?: DirectWrite,
): Promise<DirectOutcome<T>>
{
  try
  {
    const request: RequestInit = { signal };
    if (write)
    {
      request.method = 'POST';
      request.headers = { 'content-type': 'application/json' };
      request.body = JSON.stringify(write.body);
    }
    else
    {
      request.headers = { accept: 'application/json' };
    }
    const response = await fetcher(url, request);
    if (!response.ok)
      return _failure(response.status);

    const parsed = schema.safeParse(await response.json());
    if (!parsed.success)
      return { kind: DirectResult.Unavailable };
    return { kind: DirectResult.Ok, value: parsed.data };
  }
  catch
  {
    // Preserve a pending write for its original status check after a lost or malformed reply.
    return { kind: DirectResult.Unavailable };
  }
}

/** Separate access loss from a pending permission and preserve the original status. */
function _failure(status: number): DirectOutcome<never>
{
  if (status === 425)
    return { kind: DirectResult.Applying, status };
  if (status === 404)
    return { kind: DirectResult.NotFound, status };
  if (status === 401 || status === 403)
    return { kind: DirectResult.AccessChanged, status };
  if (status === 400)
    return { kind: DirectResult.Invalid, status };
  if (status === 409)
    return { kind: DirectResult.Conflict, status };
  return { kind: DirectResult.Unavailable, status };
}
