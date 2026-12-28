/** @file Keep the membership records needed when a person signs in again. */
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Retain how this person joined, even after a later role change or removal. */
export type Admission = {
  /** Identify the latest join or initial installation claim. */
  joined?: StoredEvent;
  /** Use the last membership change to decide whether the person still has a role. */
  latest?: StoredEvent;
  /** Match the person's confirmed appointments against the ownership stream. */
  confirmations: StoredEvent[];
};
