/**
 * @file Answer questions about a conversation without rereading all of its messages.
 *
 * Turn admission, message commands and Stop requests use these reads. They share one summary per
 * conversation, held in memory and topped up with new events.
 */
import {
  readStreamSummary,
  WrongSiloError,
  type SummaryKind,
} from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';

import type { ChatFacts, ChatSummary } from './chat-summary.types.ts';
import { emptyChat, addChat } from './chat-events.logic.ts';
import { memoryContextFacts } from './chat-memory-evidence.logic.ts';
import { chatSize } from './chat-summary-size.logic.ts';

/** Keep summaries of recent conversations within a shared 32 MiB limit. */
const chat: SummaryKind<ChatSummary> = {
  name: 'chat', keep: 64, includeConversationCloses: true,
  empty: emptyChat, add: addChat,
  budget: { limit: 32 * 1024 * 1024, size: chatSize },
};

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
