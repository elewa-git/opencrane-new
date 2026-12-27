/**
 * @file Catch up on a long conversation without holding up the current decision.
 *
 * The current request is refused and a single read continues in the background. The next request
 * can then use the finished history.
 */
import { peekStreamSummary, readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { createLogger } from '@opencrane/observability';
import { decisionChatSummary } from './decision-summary.ts';

/** Refuse a decision for now because its conversation history is still being read. */
export class ConversationHistoryApplying extends Error {
  /** Tell the caller that a later decision can use the completed history. */
  constructor() {
    super('Conversation history is catching up. Please try again shortly.');
  }
}

const pending = new WeakMap<EventStore, Set<string>>();
const logger = createLogger('conversation-history');

/** Use a complete summary or start one background read and refuse this attempt. */
export function caughtUpConversation(store: EventStore, silo: string,
  conversationId: string, capturedPosition: number, latest: number) {
  const subject = `conversation-${conversationId}`;
  /** Limit the result to the position captured when this decision started. */
  function snapshot(rows: StoredEvent[], sequence: number) {
    /** Exclude events saved after the decision began. */
    function captured(row: StoredEvent) {
      return row.sequence <= capturedPosition;
    }
    return { conversation: rows.filter(captured), sequence: Math.min(sequence, capturedPosition) };
  }
  const ready = peekStreamSummary(store, silo, subject, decisionChatSummary, latest);
  if (ready) {
    return snapshot(ready.summary, ready.sequence);
  }
  startCatchup(store, silo, subject);
  throw new ConversationHistoryApplying();
}

/** Share one pending read per conversation without extending the caller’s deadline. */
function startCatchup(store: EventStore, silo: string, subject: string) {
  let subjects = pending.get(store);
  if (!subjects) {
    subjects = new Set();
    pending.set(store, subjects);
  }
  if (subjects.has(subject)) {
    return;
  }
  subjects.add(subject);
  const activeSubjects = subjects;
  /** Allow a later request to start another read once this one finishes. */
  function complete() {
    activeSubjects.delete(subject);
  }
  /** Report the failed read before releasing its place in the pending set. */
  function failed(error: unknown) {
    logger.warn({ err: error }, 'Conversation history catch-up failed');
    complete();
  }
  /** Leave the completed summary in the store for subsequent decisions. */
  function discard() {
    // Let later decisions copy the completed summary without retaining another result.
  }
  // Catch up independently after refusing the request. Never extend its access deadline.
  const deadline = store.clock.now() + 10_000;
  const catchingUp = readStreamSummary(store, silo, subject, decisionChatSummary, deadline, discard);
  void catchingUp.then(complete, failed);
}
