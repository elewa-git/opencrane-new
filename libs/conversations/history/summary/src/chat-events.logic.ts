/** @file Work out what each conversation event adds to the summary kept in memory. */
import { z } from 'zod';

import { ChatStream } from '@opencrane/events-conversations/identity';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type {
  MemoryContextState,
} from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { MemoryContextEventType } from '@opencrane/events-memory-context/values';
import { ConversationEventType, closeCleanupPrincipal } from '@opencrane/events-conversations/names';
import { TurnStopReason } from '@opencrane/events-conversations-turns/fields';
import { ComputerReportType } from '@opencrane/events-conversations-reports';

import type { ChatSummary, ComputerReports, Message } from './chat-summary.types.ts';
import { eventPositionSize } from './chat-summary-size.logic.ts';
import { retainMemoryContext, closeMemoryContexts } from './chat-memory-evidence.logic.ts';

const { authorId, authorKind, executionMode, chatGptPlanRef } = messagePostedDataSchema.shape;

const messageFields = { authorId, authorKind, executionMode, chatGptPlanRef };

const savedMessage = z.object(messageFields);

const closedTurn = z.object({ turnId: z.string() });

/** Read why a turn was asked to stop. */
const stopReason = z.object({ reason: z.optional(z.string()) });

/** Start with no saved positions so the first read processes the complete conversation. */
export function emptyChat(): ChatSummary
{
  return { contentSequence: 0, eventPositions: new Map<string, number>(), eventPositionBytes: 0, stopRows: [],
    created: undefined, conversationClosed: false,
    messages: new Map<string, Message>(), closedTurnIds: new Set(), cleanupEndedTurnIds: new Set(),
    reports: new Map<string, ComputerReports>(), reportCount: 0, memoryContexts: new Map<string, MemoryContextState>(), memoryFailure: undefined };
}

/** Keep the facts needed for commands and turn admission as each chat event arrives. */
export function addChat(summary: ChatSummary, row: StoredEvent)
{
  const event = row.event;
  addCommandFacts(summary, row);
  if (event.type === MemoryContextEventType.Recorded) {
    retainMemoryContext(summary, row);
  }
  if (event.type === ConversationEventType.Created && summary.created === undefined)
    summary.created = conversationCreatedDataSchema.parse(event.data);
  if (event.type === ConversationEventType.MessagePosted)
    rememberMessage(summary, row);

  let closedTurnId: string | undefined;
  let budgetStopped = false;
  if (event.type === ConversationEventType.TurnStopRequested)
  {
    const stop = stopReason.parse(event.data);
    budgetStopped = stop.reason === TurnStopReason.Budget;
  }
  if (event.type === ComputerReportType.TurnCompleted || event.type === ComputerReportType.TurnFailed || budgetStopped) {
    closedTurnId = closedTurn.parse(event.data).turnId;
  }
  addConversationFacts(summary, row);
  recordClosedTurn(summary, row, closedTurnId);
  closeMemoryContexts(summary, closedTurnId);
  if (event.report)
    addReport(summary, event.report, row.sequence);
}

/** Remember the first position of each event ID and the events needed to stop a turn. */
function addCommandFacts(summary: ChatSummary, row: StoredEvent)
{
  const type = row.event.type;
  // Check every saved id so a command cannot reuse a report id after broker deduplication expires.
  if (!summary.eventPositions.has(row.event.id)) {
    summary.eventPositions.set(row.event.id, row.sequence);
    summary.eventPositionBytes += eventPositionSize(row);
  }
  if (type === ConversationEventType.Created || type === ConversationEventType.Closed ||
      type === ConversationEventType.TurnStopRequested || type === ComputerReportType.TurnCompleted ||
      type === ComputerReportType.TurnFailed) {
    summary.stopRows.push(row);
  }
}

/** Distinguish a turn ended by conversation cleanup from one finished by the computer. */
function recordClosedTurn(summary: ChatSummary, row: StoredEvent,
  turnId: string | undefined)
{
  if (turnId === undefined)
    return;
  summary.closedTurnIds.add(turnId);
  const event = row.event;
  if (event.type === ComputerReportType.TurnFailed && event.source === EventSource.Server &&
      event.principal?.id === closeCleanupPrincipal) {
    summary.cleanupEndedTurnIds.add(turnId);
  }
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
  if (posted.authorKind === PrincipalKind.Human)
    summary.latestHuman = { id, authorId: posted.authorId };
}

/** Keep the content position separate from a later closure on the participation stream. */
function addConversationFacts(summary: ChatSummary, row: StoredEvent)
{
  if (row.event.subject.startsWith(`${ChatStream.Conversation}-`))
    summary.contentSequence = row.sequence;
  if (row.event.type === ConversationEventType.Closed)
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
