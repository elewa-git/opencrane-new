/**
 * @file Track which Memory facts each turn was given and when they stop applying.
 *
 * Evidence that does not add up blocks turns that rely on Memory. Ordinary chat commands still
 * work.
 */
import {
  MemoryContextAction, MemoryContextReason, MemoryDelivery,
} from '@opencrane/events-memory-context/values';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';

import type { ChatSummary } from './chat-summary.types.ts';

/** Keep command reads available when a Memory reader must fail. */
export function retainMemoryContext(summary: ChatSummary, row: StoredEvent)
{
  if (summary.memoryFailure !== undefined)
    return;
  try {
    addMemoryContext(summary, row);
  } catch (error) {
    // Keep chat commands available, but preserve the refusal for every memory reader.
    summary.memoryFailure = 'Memory evidence unavailable';
    if (error instanceof Error)
      summary.memoryFailure = error.message;
  }
}

/** Check the recorded evidence before changing the Memory context of a turn. */
function addMemoryContext(summary: ChatSummary, row: StoredEvent)
{
  const event = row.event;
  const data = memoryContextRecordedEventSchema.parse(event).data;
  const turnId = data.turnId;
  const lateInitialLoad = summary.conversationClosed && data.delivery === MemoryDelivery.Initial;
  const withdrawal = data.action === MemoryContextAction.Invalidated &&
    (data.reason === MemoryContextReason.ContentChanged || data.reason === MemoryContextReason.Expired ||
      data.reason === MemoryContextReason.AccessChanged);
  if (lateInitialLoad || (summary.closedTurnIds.has(turnId) && !withdrawal)) {
    throw new Error('Memory evidence arrived after the turn closed');
  }
  const previous = summary.memoryContexts.get(turnId);
  const context = foldMemoryContext(previous, event);
  summary.memoryContexts.set(turnId, context);
}

/** End the matching Memory context as soon as the turn ends. */
export function closeMemoryContexts(summary: ChatSummary, turnId: string | undefined)
{
  if (turnId !== undefined) {
    const context = summary.memoryContexts.get(turnId);
    if (context) {
      context.status = MemoryContextAction.Ended;
      context.reason = MemoryContextReason.Ended;
    }
  }
}

/** Return a private copy that reflects conversation closure even after a late recall. */
export function memoryContextFacts(summary: ChatSummary, turnId: string)
{
  const context = structuredClone(summary.memoryContexts.get(turnId));
  if (context && summary.conversationClosed) {
    // Keep closure separate from evidence: a recall append can finish after the
    // participation stream closes. Retain its accounting, but never reopen the context.
    context.status = MemoryContextAction.Ended;
    context.reason = MemoryContextReason.Ended;
  }
  return context;
}
