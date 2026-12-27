/**
 * @file
 * Find out whether a member has finished the welcome steps.
 *
 * Personal Memory opens only after that, so the grant handler reads this first.
 */
import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import type { SummaryKind } from '@opencrane/event-store-reads-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { onboardingCompletedDataSchema } from '@opencrane/events-agents-onboarding';
import { parseEventByType } from '@opencrane/events/parse';

import type { MemoryOnboarding } from './models/memory-onboarding.model.ts';

/** Assume the welcome steps are unfinished until an event says otherwise. */
function emptyMemoryOnboarding(): MemoryOnboarding {
  return { completed: false };
}

/** Count completion only when the saved event belongs to this member's own stream. */
function addMemoryOnboarding(state: MemoryOnboarding, row: StoredEvent) {
  if (row.event.type !== OnboardingEventType.Completed) {
    return;
  }
  if (!parseEventByType(row.event).success) {
    throw new Error('Invalid onboarding completion');
  }
  const completed = onboardingCompletedDataSchema.parse(row.event.data);
  if (row.event.subject !== `personal-${completed.memberId}`) {
    throw new Error('Memory onboarding member mismatch');
  }
  state.completed = true;
}

/** Give the grant handler just the answer it needs. */
export function completedMemoryOnboarding(state: MemoryOnboarding)
{
  return state.completed;
}

/** Read a member's welcome history once and add only later events. */
export const memoryOnboarding: SummaryKind<MemoryOnboarding> = {
  name: 'memory-onboarding', keep: 64,
  empty: emptyMemoryOnboarding, add: addMemoryOnboarding,
};
