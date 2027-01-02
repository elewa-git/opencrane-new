/** @file Check scoped Memory responses before exposing any saved text or source references. */
import {
  memoryDetailSchema,
  memoryPageSchema,
  memoryPermissionsApplyingSchema,
  memoryScopesSchema,
} from '@opencrane/protocol-memory-reads';
import type {
  MemoryPage,
  MemoryScope as Scope,
  MemorySource as Source,
  MemorySourceReference,
} from '@opencrane/protocol-memory-reads/types';
import { MemoryReadStatus, MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import type { z } from 'zod';
import {
  ReadOutcome, type ApplyingRead, type DetailRead, type JsonRead, type UnavailableRead,
} from './memory-panel-reads.types';

const permissionDeadlineMs = 30_000;
const initialDelayMs = 1_000;
const maximumBackoffMs = 5_000;

/** Check the body before giving a caller access to any saved content. */
async function readOnce<Body>(
  url: string,
  signal: AbortSignal,
  validator: z.ZodType<Body>,
): Promise<JsonRead<Body> | ApplyingRead>
{
  try
  {
    const headers = { accept: 'application/json' };
    const request = { signal, headers };
    const response = await fetch(url, request);
    if (response.status === 401 || response.status === 403 || response.status === 404)
      return { kind: ReadOutcome.AccessLost };
    if (response.status === 409)
      return { kind: ReadOutcome.Conflict };
    if (response.status === 422)
      return { kind: ReadOutcome.Invalid };
    if (response.status === 503)
      return await permissionDelay(response);
    if (!response.ok)
      return { kind: ReadOutcome.Unavailable };

    const checked = validator.safeParse(await response.json());
    if (!checked.success)
      return { kind: ReadOutcome.Unavailable };
    return { kind: ReadOutcome.Checked, body: checked.data };
  }
  catch (failure)
  {
    if (!signal.aborted)
    {
      // Avoid logging private response content, including snippets from invalid JSON.
      const cause = failure instanceof Error ? failure.name : typeof failure;
      console.warn('Memory read failed', { cause });
    }
    return { kind: ReadOutcome.Unavailable };
  }
}

/** Honour Retry-After only while Server is applying access changes. */
async function permissionDelay(response: Response): Promise<ApplyingRead | UnavailableRead>
{
  const applying = memoryPermissionsApplyingSchema.safeParse(await response.json());
  if (!applying.success)
    return { kind: ReadOutcome.Unavailable };
  const seconds = Number(response.headers.get('retry-after'));
  let retryAfterMs = initialDelayMs;
  if (Number.isFinite(seconds) && seconds > 0)
    retryAfterMs = Math.min(seconds * 1_000, permissionDeadlineMs);
  return { kind: ReadOutcome.Applying, retryAfterMs };
}

/** Start permission checks afresh when the panel opens for a new requester. */
export function readScopes(url: string, signal: AbortSignal, onApplying: () => void)
{
  return readJson(url, signal, memoryScopesSchema, onApplying);
}

/** Match the returned page to the requested scope before exposing rows or a cursor. */
export async function readPage(
  scopeId: string,
  query: string,
  cursor: string | null,
  signal: AbortSignal,
  onApplying: () => void,
): Promise<JsonRead<MemoryPage>>
{
  const params = new URLSearchParams();
  params.set('q', query);
  if (cursor)
    params.set('cursor', cursor);
  const url = `/api/memory/${encodeURIComponent(scopeId)}/facts?${params}`;
  const reply = await readJson(url, signal, memoryPageSchema, onApplying);
  if (reply.kind === ReadOutcome.Checked && reply.body.scopeId !== scopeId)
    return { kind: ReadOutcome.Unavailable };
  return reply;
}

/** Verify the selected fact on initial display and on every correction refresh. */
export async function readDetail(
  scopeId: string,
  memoryId: string,
  signal: AbortSignal,
  onApplying?: () => void,
): Promise<DetailRead>
{
  const url = detailUrl(scopeId, memoryId);
  const reply = await readJson(url, signal, memoryDetailSchema, onApplying);
  if (reply.kind === ReadOutcome.AccessLost)
    return reply;
  if (reply.kind !== ReadOutcome.Checked)
    return { kind: ReadOutcome.Unavailable };

  const detail = reply.body;
  if (detail.scopeId !== undefined && detail.scopeId !== scopeId)
    return { kind: ReadOutcome.Unavailable };
  if (detail.status === MemoryReadStatus.Unavailable)
  {
    if (detail.memoryId !== undefined && detail.memoryId !== memoryId)
      return { kind: ReadOutcome.Unavailable };
    return { kind: ReadOutcome.Missing, reason: detail.reason };
  }
  if (detail.fact.memoryId !== memoryId)
    return { kind: ReadOutcome.Unavailable };
  return { kind: ReadOutcome.Checked, detail };
}

/** Retry only while Server is applying permissions and the view is still current. */
async function readJson<Body>(
  url: string,
  signal: AbortSignal,
  validator: z.ZodType<Body>,
  onApplying?: () => void,
): Promise<JsonRead<Body>>
{
  const timeout = new AbortController();
  const requestSignal = AbortSignal.any([signal, timeout.signal]);
  /** Bound the time spent reading the response and its body. */
  function stopReading()
  {
    timeout.abort();
  }
  const timer = window.setTimeout(stopReading, permissionDeadlineMs);
  let backoffMs = initialDelayMs;
  try {
    while (!requestSignal.aborted) {
      const reply = await readOnce(url, requestSignal, validator);
      if (requestSignal.aborted)
        break;
      if (reply.kind !== ReadOutcome.Applying)
        return reply;
      onApplying?.();
      const delayMs = Math.max(backoffMs, reply.retryAfterMs);
      await waitForPermissions(delayMs, requestSignal);
      backoffMs = Math.min(backoffMs * 2, maximumBackoffMs);
    }
    return { kind: ReadOutcome.Unavailable };
  } finally {
    window.clearTimeout(timer);
  }
}

/** Stop the backoff as soon as the person leaves this view. */
async function waitForPermissions(delayMs: number, signal: AbortSignal): Promise<void>
{
  /** Make the wait cancellable even when access changes before it starts. */
  function wait(resolve: () => void)
  {
    if (signal.aborted) {
      resolve();
      return;
    }
    /** Clear the timer and listener together when the wait ends. */
    function finish()
    {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    const timer = window.setTimeout(finish, delayMs);
    signal.addEventListener('abort', finish, { once: true });
  }
  await new Promise<void>(wait);
}

/** Keep both identifiers in their own URL segments. */
export function detailUrl(scopeId: string, memoryId: string): string
{
  return `/api/memory/${encodeURIComponent(scopeId)}/facts/` +
    encodeURIComponent(memoryId);
}

/** Ignore pages for an earlier scope or search. */
export function isCurrentListRead(controller: AbortController, startedGeneration: number,
  currentGeneration: number, startedRequestId: number, currentRequestId: number): boolean
{
  return !controller.signal.aborted && startedGeneration === currentGeneration &&
    startedRequestId === currentRequestId;
}

/** Ignore a late reply after the person opens another fact. */
export function isCurrentDetailRead(controller: AbortController, startedGeneration: number,
  currentGeneration: number): boolean
{
  return !controller.signal.aborted && startedGeneration === currentGeneration;
}

/** Discard permissions loaded for an earlier request. */
export function isCurrentScopeRead(controller: AbortController, startedRequestId: number,
  currentRequestId: number): boolean
{
  return !controller.signal.aborted && startedRequestId === currentRequestId;
}

/** Find the selected scope in the latest list. */
export function scopeHasId(scopeId: string, scope: Scope): boolean
{
  return scope.scopeId === scopeId;
}

/** Tell the person who can see facts in the selected scope. */
export function selectedScopeAudience(scopes: Scope[], scopeId: string): string
{
  const scope = scopes.find(scopeHasId.bind(null, scopeId));
  if (!scope)
    return 'Audience unavailable';
  return scopeAudience(scope);
}

/** Respect the delay requested by Server before refreshing. */
export function waitForRetry(seconds: number, resolve: () => void): void
{
  window.setTimeout(resolve, seconds * 1000);
}

/** Carry a source into a save only while it is available. */
export function firstTrustedSource(sources: Source[]): MemorySourceReference | undefined
{
  for (const source of sources) {
    if (source.status === MemoryReadStatus.Available && source.reference)
      return source.reference;
  }
  return undefined;
}

/** Check both the conversation and the source message. */
export function sourceMatchesReference(reference: MemorySourceReference, source: Source)
{
  return source.status === MemoryReadStatus.Available &&
    source.reference?.conversationId === reference.conversationId &&
    source.reference.messageId === reference.messageId;
}

/** Limit scope discovery to the current conversation context. */
export function scopeUrl(groupId: string | undefined, assistantId: string | undefined): string
{
  const params = new URLSearchParams();
  if (groupId)
    params.set('groupId', groupId);
  if (assistantId)
    params.set('assistantId', assistantId);
  const query = params.toString();
  if (!query)
    return '/api/memory/scopes';
  return `/api/memory/scopes?${query}`;
}

/** Give each kind of memory a recognisable name. */
export function scopeName(scope: Scope): string
{
  if (scope.scopeKind === MemoryScopeKind.Person)
    return 'Your memory';
  if (scope.scopeKind === MemoryScopeKind.Group)
    return 'Group memory';
  return 'Assistant notes';
}

/** Identify whether a fact is private or shared and with whom. */
export function scopeAudience(scope: Scope): string
{
  if (scope.audience.kind === MemoryScopeKind.Person)
    return 'Only you';
  return `Shared with ${scope.audience.kind} ${scope.audience.ownerId}`;
}

/** Show the same saved day across time zones. */
export function savedDate(value: string): string
{
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    return 'Date unavailable';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}

/** Open the source conversation from a permitted reference. */
export function sourceLink(conversationId: string): string
{
  return `/workspace?conversation=${encodeURIComponent(conversationId)}`;
}
