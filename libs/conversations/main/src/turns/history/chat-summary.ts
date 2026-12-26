import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import type { MemoryContextState } from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import {
  readStreamSummary,
  WrongSiloError,
  type SummaryKind,
} from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { z } from 'zod';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { memoryContextRecordedEventSchema } from '@opencrane/events/memory-context';

import type { ChatFacts, ChatSummary, ComputerReports, Message } from './chat-summary.types.ts';

const { authorId, authorKind, executionMode, chatGptPlanRef } = messagePostedDataSchema.shape;
const messageFields = { authorId, authorKind, executionMode, chatGptPlanRef };
const savedMessage = z.object(messageFields);
const closedTurn = z.object({ turnId: z.string() });

/** Start with no saved positions so the first read processes the complete conversation. */
function emptyChat(): ChatSummary {
  return { contentSequence: 0, eventPositions: new Map<string, number>(), eventPositionBytes: 0, stopRows: [],
    created: undefined, conversationClosed: false,
    messages: new Map<string, Message>(), closedTurnIds: new Set(), cleanupEndedTurnIds: new Set(),
    reports: new Map<string, ComputerReports>(), reportCount: 0, memoryContexts: new Map<string, MemoryContextState>(), memoryFailure: undefined };
}

/** Keep the facts needed for commands and turn admission as each chat event arrives. */
function addChat(summary: ChatSummary, row: StoredEvent) {
  const event = row.event;
  addCommandFacts(summary, row);
  if (event.type === 'agent.memory_context_recorded') {
    retainMemoryContext(summary, row);
  }
  if (event.type === 'conversation.created' && summary.created === undefined)
    summary.created = conversationCreatedDataSchema.parse(event.data);
  if (event.type === 'message.posted')
    rememberMessage(summary, row);

  let closedTurnId: string | undefined;
  const budgetStopped = event.type === 'agent.turn_stop_requested' &&
    z.object({ reason: z.string().optional() }).parse(event.data).reason === 'budget';
  if (event.type === 'agent.turn_completed' || event.type === 'agent.turn_failed' || budgetStopped) {
    closedTurnId = closedTurn.parse(event.data).turnId;
  }
  addConversationFacts(summary, row);
  recordClosedTurn(summary, row, closedTurnId);
  closeMemoryContexts(summary, closedTurnId);
  if (event.report) addReport(summary, event.report, row.sequence);
}
/** Remember the first position of each event ID and the events needed to stop a turn. */
function addCommandFacts(summary: ChatSummary, row: StoredEvent) {
  const type = row.event.type;
  // Check every saved id so a command cannot reuse a report id after broker deduplication expires.
  if (!summary.eventPositions.has(row.event.id)) {
    summary.eventPositions.set(row.event.id, row.sequence);
    summary.eventPositionBytes += eventPositionSize(row);
  }
  if (type === 'conversation.created' || type === 'conversation.closed' ||
      type === 'agent.turn_stop_requested' || type === 'agent.turn_completed' ||
      type === 'agent.turn_failed') {
    summary.stopRows.push(row);
  }
}

/** Estimate the storage cost of a saved command or report position. */
function eventPositionSize(row: StoredEvent) {
  const type = row.event.type;
  const compactBytes = 64 + row.event.id.length * 2;
  if (type === 'conversation.created' || type === 'message.posted' ||
      type === 'agent.turn_stop_requested') {
    return Math.max(256, compactBytes);
  }
  // Count the id and numeric position without retaining the report or its text.
  return compactBytes;
}

/** Distinguish a turn ended by conversation cleanup from one finished by the computer. */
function recordClosedTurn(summary: ChatSummary, row: StoredEvent,
  turnId: string | undefined) {
  if (turnId === undefined) return;
  summary.closedTurnIds.add(turnId);
  const event = row.event;
  if (event.type === 'agent.turn_failed' && event.source === 'opencrane-server' &&
      event.principal?.id === 'close-cleanup') {
    summary.cleanupEndedTurnIds.add(turnId);
  }
}
/** Keep command reads available when a Memory reader must fail. */
function retainMemoryContext(summary: ChatSummary, row: StoredEvent) {
  if (summary.memoryFailure !== undefined) return;
  try {
    addMemoryContext(summary, row);
  } catch (error) {
    // Keep chat commands available, but preserve the refusal for every memory reader.
    summary.memoryFailure = 'Memory evidence unavailable';
    if (error instanceof Error) summary.memoryFailure = error.message;
  }
}
/** Check the recorded evidence before changing the Memory context of a turn. */
function addMemoryContext(summary: ChatSummary, row: StoredEvent) {
  const event = row.event;
  const data = memoryContextRecordedEventSchema.parse(event).data;
  const turnId = data.turnId;
  const lateInitialLoad = summary.conversationClosed && data.delivery === 'initial';
  const withdrawal = data.action === 'invalidated' &&
    (data.reason === 'content_changed' || data.reason === 'expired' ||
      data.reason === 'access_changed');
  if (lateInitialLoad || (summary.closedTurnIds.has(turnId) && !withdrawal)) {
    throw new Error('Memory evidence arrived after the turn closed');
  }
  const previous = summary.memoryContexts.get(turnId);
  const context = foldMemoryContext(previous, event);
  summary.memoryContexts.set(turnId, context);
}
/** End the matching Memory context as soon as the turn ends. */
function closeMemoryContexts(summary: ChatSummary, turnId: string | undefined) {
  if (turnId !== undefined) {
    const context = summary.memoryContexts.get(turnId);
    if (context) {
      context.status = 'ended';
      context.reason = 'ended';
    }
  }
}
/** Return a private copy that reflects conversation closure even after a late recall. */
function memoryContextFacts(summary: ChatSummary, turnId: string) {
  const context = structuredClone(summary.memoryContexts.get(turnId));
  if (context && summary.conversationClosed) {
    // Keep closure separate from evidence: a recall append can finish after the
    // participation stream closes. Retain its accounting, but never reopen the context.
    context.status = 'ended';
    context.reason = 'ended';
  }
  return context;
}
/** Keep the first posting for a retry and the last human author for turn checks. */
function rememberMessage(summary: ChatSummary, row: StoredEvent)
{
  const id = row.event.id;
  const posted = savedMessage.parse(row.event.data);
  if (!summary.messages.has(id))
  {
    const message: Message = {
      authorId: posted.authorId,
      executionMode: posted.executionMode,
      position: row.sequence,
    };
    if (posted.chatGptPlanRef !== undefined)
      message.chatGptPlanRef = posted.chatGptPlanRef;
    summary.messages.set(id, message);
  }
  if (posted.authorKind === 'human')
    summary.latestHuman = { id, authorId: posted.authorId };
}

/** Keep the content position separate from a later closure on the participation stream. */
function addConversationFacts(summary: ChatSummary, row: StoredEvent)
{
  if (row.event.subject.startsWith('conversation-'))
    summary.contentSequence = row.sequence;
  if (row.event.type === 'conversation.closed')
    summary.conversationClosed = true;
}

/** Retain the first saved position of each report for retries from the same computer. */
function addReport(summary: ChatSummary, report: NonNullable<StoredEvent['event']['report']>,
  position: number) {
  let reports = summary.reports.get(report.computerId);
  if (!reports) {
    reports = { lastSequence: 0, positions: new Map<number, number>() };
    summary.reports.set(report.computerId, reports);
  }
  reports.lastSequence = report.sequence;
  const preceding = report.preceding ?? [];
  const receipts = [...preceding, report];
  for (const receipt of receipts) {
    if (!reports.positions.has(receipt.sequence)) {
      reports.positions.set(receipt.sequence, position);
      summary.reportCount++;
    }
  }
}
const chat: SummaryKind<ChatSummary> = {
  name: 'chat', keep: 64, includeConversationCloses: true,
  empty: emptyChat, add: addChat,
  budget: { limit: 32 * 1024 * 1024, size: chatSize },
};
/** Estimate the space used by a conversation for the shared summary limit. */
function chatSize(summary: ChatSummary) {
  // Count compact replay positions separately so many reply chunks can stay warm.
  return summary.messages.size * 256 + summary.closedTurnIds.size * 128 +
    summary.cleanupEndedTurnIds.size * 128 + summary.reports.size * 256 +
    summary.reportCount * 64 + summary.eventPositionBytes +
    summary.stopRows.length * 512 + memorySize(summary);
}
/** Account for the Memory evidence retained across turns. */
function memorySize(summary: ChatSummary) {
  let bytes = (summary.memoryFailure?.length ?? 0) * 2;
  for (const context of summary.memoryContexts.values()) {
    bytes += 2048 + context.references.length * 1024;
    for (const saved of context.events.values()) {
      bytes += saved.length * 2 + 256;
    }
  }
  return bytes;
}

/** Read the facts needed to admit or resume a turn without rescanning earlier messages. */
export async function readChatFacts(store: Pick<EventStore, 'readStream' | 'clock'>, silo: string,
  conversationId: string, turnId: string, computerId?: string, reportSequence?: number,
  deadline = performance.now() + 10_000) {
  /** Select only this turn's details and the requested computer's report position. */
  function take(summary: ChatSummary): ChatFacts {
    if (summary.memoryFailure !== undefined) throw new Error(summary.memoryFailure);
    let messageId = turnId;
    const created = summary.created;
    const preparation = created && 'routinePreparation' in created
      ? created.routinePreparation : undefined;
    if (preparation !== undefined) {
      if (turnId === `routine-turn-${preparation.occurrenceId}`) {
        messageId = `routine-input-${preparation.occurrenceId}`;
      }
    }
    const message = summary.messages.get(messageId);
    const reports = computerId === undefined ? undefined : summary.reports.get(computerId);
    let reportPosition: number | undefined;
    if (reportSequence !== undefined) reportPosition = reports?.positions.get(reportSequence);
    return {
      created: summary.created === undefined ? undefined : { ...summary.created },
      message: message === undefined ? undefined : { ...message },
      turnEnded: summary.closedTurnIds.has(turnId),
      cleanupEnded: summary.cleanupEndedTurnIds.has(turnId),
      latestHuman: summary.latestHuman,
      conversationClosed: summary.conversationClosed,
      lastReportSequence: reports?.lastSequence ?? 0,
      reportPosition, sequence: summary.contentSequence,
      memoryContext: memoryContextFacts(summary, turnId),
    };
  }
  try {
    return await readStreamSummary(store, silo, `conversation-${conversationId}`,
      chat, deadline, take);
  } catch (error) {
    if (error instanceof WrongSiloError) throw new Error('Conversation silo mismatch', { cause: error });
    throw error;
  }
}

/** Find saved command and closure positions without loading full messages. */
export function readChatCommandFacts(store: Pick<EventStore, 'readStream' | 'clock'>, silo: string,
  conversationId: string, commandId: string, turnId?: string) {
  /** Find the event that established this conversation. */
  function isCreation(row: StoredEvent) { return row.event.type === 'conversation.created'; }
  /** Find the first closure so a retry can return the original result. */
  function isClose(row: StoredEvent) { return row.event.type === 'conversation.closed'; }
  /** Collect the recorded positions used to check a command or Stop request. */
  function take(summary: ChatSummary) {
    return {
      created: summary.stopRows.find(isCreation), closed: summary.conversationClosed,
      firstClose: summary.stopRows.find(isClose),
      position: summary.eventPositions.get(commandId), sequence: summary.contentSequence,
      turnPosition: turnId === undefined ? undefined : summary.eventPositions.get(turnId),
    };
  }
  return readStreamSummary(store, silo, `conversation-${conversationId}`, chat,
    performance.now() + 10_000, take);
}

/** Return only events relevant to stopping work in this conversation. */
export function readChatStopRows(store: Pick<EventStore, 'readStream' | 'clock'>, silo: string,
  conversationId: string) {
  /** Protect the retained event list from changes made by the caller. */
  function take(summary: ChatSummary) { return [...summary.stopRows]; }
  return readStreamSummary(store, silo, `conversation-${conversationId}`, chat,
    performance.now() + 10_000, take);
}
