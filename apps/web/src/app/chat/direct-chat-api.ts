import { retryRead } from '../core/read-retry';
import {
  chatChangeSchema, chatColleaguesSchema, chatContextSchema, chatFeedSchema,
  chatListSchema, chatParticipantCommandSchema, chatParticipantsSchema, chatStateCommandSchema,
} from '@opencrane/protocol';
import type { ChatRow } from '@opencrane/protocol';
import { z } from 'zod';
import { findConversation } from './conversations-data';

export type DirectFailure = 'access_changed' | 'refused' | 'invalid' | 'conflict'
  | 'unavailable' | 'access_applying' | 'not_found';
export type DirectOutcome<T> = { kind: 'ok'; value: T }
  | { kind: DirectFailure; status?: number };

const appendReceiptSchema = z.object({ status: z.literal('appended'), sequence: z.int().positive() });

export async function fetchChatContext(signal: AbortSignal) {
  return read('/api/chat', signal, chatContextSchema);
}

export async function fetchDirectConversations(signal: AbortSignal) {
  return read('/api/conversations', signal, chatListSchema, fetchConversationRead);
}

export async function fetchDirectPageAndRequested(requestedId: string, signal: AbortSignal) {
  const page = await fetchDirectConversations(signal);
  if (page.kind !== 'ok') return page;
  let requested = page.value.rows.find(row => row.conversationId === requestedId);
  if (requestedId && !requested) {
    try {
      requested = await findConversation(requestedId, fetch, signal) ?? undefined;
    } catch (error) {
      if (error instanceof Error && error.message === 'access_changed') {
        return { kind: 'access_changed' as const };
      }
      const lookupFailure = error instanceof Error && error.message === 'list_changed'
        ? 'changed' as const : 'unavailable' as const;
      return { kind: 'ok' as const, value: {
        ...page.value, requested: undefined, lookupFailure,
      } };
    }
  }
  return { kind: 'ok' as const, value: { ...page.value, requested, lookupFailure: false } };
}

export async function searchColleagues(query: string, signal: AbortSignal, after = '') {
  const params = new URLSearchParams({ q: query, limit: '20' });
  if (after) params.set('after', after);
  return read(`/api/chat/colleagues?${params.toString()}`, signal, chatColleaguesSchema);
}

type HistoryPage = z.infer<typeof chatFeedSchema>;
export type DirectHistory = HistoryPage & { visibilityChanged: boolean };

/** Compare the authorised overlap before combining pages from separate reads. */
function historyPageAction(page: HistoryPage, generation?: number, boundary?: ChatRow) {
  if (generation !== undefined && generation !== page.generation) return 'rebuild';
  if (!boundary) return 'append';
  const first = page.rows[0];
  if (!first || first.position > boundary.position) return 'replace';
  if (first.position === boundary.position && first.id === boundary.id) return 'append';
  return 'refuse';
}

/** Keep a fixed end for the read so a busy group cannot keep it open forever. */
export async function fetchDirectHistory(conversationId: string, signal: AbortSignal)
  : Promise<DirectOutcome<DirectHistory>> {
  const id = encodeURIComponent(conversationId);
  const rows: ChatRow[] = [];
  let target: number | undefined;
  let generation: number | undefined;
  let rebuilt = false;
  let visibilityChanged = false;

  while (true) {
    // Ask for the last visible row again. The server limits each page to the current join.
    const boundary = rows.at(-1);
    const since = boundary ? boundary.position - 1 : 0;
    const url = `/api/conversations/${id}/messages?since=${since}`;
    const result = await read(url, signal, chatFeedSchema, fetchConversationRead);
    if (result.kind !== 'ok') {
      if (visibilityChanged) return { kind: 'access_changed' };
      return result;
    }
    const page = result.value;
    const action = historyPageAction(page, generation, boundary);
    if (action === 'refuse') return { kind: 'access_changed' };
    if (action === 'rebuild') {
      if (visibilityChanged) return { kind: 'access_changed' };
      if (rebuilt) return { kind: 'unavailable' };
      rebuilt = true;
      rows.length = 0;
      generation = page.generation;
      target = undefined;
      continue;
    }
    generation = page.generation;
    if (action === 'replace') {
      // The previous join no longer covers this page. Drop the prefix, including live rows.
      if (visibilityChanged) return { kind: 'access_changed' };
      visibilityChanged = true;
      rows.length = 0;
      target = undefined;
    }

    target ??= page.position;
    const before = rows.length;
    const position = appendHistoryPage(rows, page.rows, target);
    if (position >= target || rows.length === before) {
      return { kind: 'ok', value: { ...page, rows, position, visibilityChanged } };
    }
  }
}

/** Skip the repeated boundary and leave later appends to the live subscription. */
function appendHistoryPage(rows: ChatRow[], page: ChatRow[], target: number) {
  let position = rows.at(-1)?.position ?? 0;
  for (const row of page) {
    if (row.position <= position || row.position > target) continue;
    rows.push(row);
    position = row.position;
  }
  return position;
}

export async function createDirectChat(
  body: { id: string; conversationId: string; mode: 'direct'; colleagueId: string }
    | { id: string; conversationId: string; mode: 'group'; participantIds: string[];
      groupId?: string; groupSnapshotPosition?: number },
  signal: AbortSignal,
) {
  return write('/api/conversations', body, signal, appendReceiptSchema);
}

export async function sendDirectMessage(
  conversationId: string, body: { id: string; text: string }, signal: AbortSignal,
) {
  const id = encodeURIComponent(conversationId);
  return write(`/api/conversations/${id}/messages`, body, signal, appendReceiptSchema);
}

export async function checkDirectChange(
  conversationId: string, commandId: string, signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const conversation = encodeURIComponent(conversationId);
  const command = encodeURIComponent(commandId);
  return read(`/api/conversations/${conversation}/changes/${command}`, signal,
    chatChangeSchema, fetcher);
}

export async function changeArchive(conversationId: string,
  body: Extract<z.infer<typeof chatStateCommandSchema>, { action: 'archive' }>,
  signal: AbortSignal, fetcher: typeof fetch = fetch) {
  const id = encodeURIComponent(conversationId);
  return write(`/api/conversations/${id}/state`, body, signal, appendReceiptSchema, fetcher);
}

export async function closeConversation(conversationId: string, body: { id: string },
  signal: AbortSignal, fetcher: typeof fetch = fetch) {
  const id = encodeURIComponent(conversationId);
  return write(`/api/conversations/${id}/close`, body, signal, appendReceiptSchema, fetcher);
}

export async function changeRead(conversationId: string,
  body: Extract<z.infer<typeof chatStateCommandSchema>, { action: 'read' }>,
  signal: AbortSignal, fetcher: typeof fetch = fetch) {
  const id = encodeURIComponent(conversationId);
  return write(`/api/conversations/${id}/state`, body, signal, appendReceiptSchema, fetcher);
}

export async function fetchParticipants(conversationId: string, signal: AbortSignal) {
  const id = encodeURIComponent(conversationId);
  return read(`/api/conversations/${id}/participants`, signal, chatParticipantsSchema);
}

export async function changeParticipant(conversationId: string,
  body: z.infer<typeof chatParticipantCommandSchema>, signal: AbortSignal) {
  const id = encodeURIComponent(conversationId);
  return write(`/api/conversations/${id}/participants`, body, signal, appendReceiptSchema);
}

// Retry only conversation reads whose saved rows or permissions are still being applied.
// Keep POSTs and access refusals outside this retry loop.
export function fetchConversationRead(url: RequestInfo | URL, init?: RequestInit) {
  function readAttempt(signal: AbortSignal) {
    const request = { ...init, signal };
    return fetch(url, request);
  }
  return retryRead(readAttempt, init?.signal, conversationReadRetry);
}

function conversationStillApplying(response: Response) {
  return response.status === 425 || response.status === 409;
}

const conversationReadRetry = { attempts: 50, delayMs: 100,
  shouldRetry: conversationStillApplying };

async function read<T>(url: string, signal: AbortSignal, schema: z.ZodType<T>,
  fetcher: typeof fetch = fetch)
  : Promise<DirectOutcome<T>> {
  try {
    const response = await fetcher(url, { headers: { accept: 'application/json' }, signal });
    if (!response.ok) return failure(response.status);
    const raw: unknown = await response.json();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return { kind: 'unavailable' };
    return { kind: 'ok', value: parsed.data };
  } catch {
    return { kind: 'unavailable' };
  }
}

async function write<T>(
  url: string, body: unknown, signal: AbortSignal, schema: z.ZodType<T>,
  fetcher: typeof fetch = fetch,
): Promise<DirectOutcome<T>> {
  try {
    const response = await fetcher(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal,
    });
    if (!response.ok) return failure(response.status);
    const raw: unknown = await response.json();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return { kind: 'unavailable' };
    return { kind: 'ok', value: parsed.data };
  } catch {
    return { kind: 'unavailable' };
  }
}

function failure(status: number): DirectOutcome<never> {
  if (status === 425) return { kind: 'access_applying', status };
  if (status === 404) return { kind: 'not_found', status };
  if (status === 401 || status === 403) {
    return { kind: 'access_changed', status };
  }
  if (status === 400) return { kind: 'invalid', status };
  if (status === 409) return { kind: 'conflict', status };
  return { kind: 'unavailable', status };
}
