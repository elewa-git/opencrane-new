/** @file Group appointments by member so a role check can skip unrelated changes. */
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Keep each person's appointments together, so that one lookup need not read everyone's. */
export type OwnershipChanges = {
  /** Keep the event that named the first owners. */
  seed?: StoredEvent;
  /** List the appointments and step-downs for each member. */
  byMember: Map<string, StoredEvent[]>;
  /** Count the saved changes so that memory use stays limited. */
  size: number;
};
