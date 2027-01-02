/**
 * @file Stop one person's work from continuing in a thread that belongs to someone else.
 *
 * A thread keeps earlier messages, so reusing the wrong one could reveal private context.
 */
import type { ThreadSummary } from '@opencrane/auth-computers/models/computer-summary';
import type { SessionConfiguration } from '@opencrane/events-conversations-session/types';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';
import { TurnAdmissionRejected } from './turn-authority.ts';

type ThreadBinding = {
  threadId?: string | undefined;
  turnId: string;
  requesterId: string;
  conversationId: string;
};

/** Keep a thread with the same requester and conversation. */
export function requireThreadOwner(threads: Map<string, ThreadSummary>, input: ThreadBinding) {
  if (input.threadId === undefined) {
    return;
  }
  const thread = threads.get(input.threadId);
  const owner = JSON.stringify([input.requesterId, input.conversationId]);
  if (thread && hasOtherValue(thread.owners, owner)) {
    throw new ReportRejected('Thread belongs to another requester or conversation');
  }
}
/** Detect a different recorded owner or turn. */
function hasOtherValue(values: Set<string>, current: string) {
  for (const value of values) {
    if (value !== current) {
      return true;
    }
  }
  return false;
}

/** Prevent private work from reusing a thread when the session requires isolation. */
export function requireFreshPrivateThread(threads: Map<string, ThreadSummary>, input: ThreadBinding,
  configuration: Pick<SessionConfiguration, 'process' | 'memory'>) {
  if (input.threadId === undefined) {
    return;
  }
  const thread = threads.get(input.threadId);
  if (!thread) {
    return;
  }
  const otherStarted = hasOtherValue(thread.startedTurnIds, input.turnId);
  const personalMemory = configuration.memory === 'personal';
  const otherRestricted = !personalMemory
    && hasOtherValue(thread.restrictedTurnIds, input.turnId);
  if ((configuration.process === 'fresh_isolated' && otherStarted) || otherRestricted) {
    throw new TurnAdmissionRejected('Private thread reused');
  }
}
