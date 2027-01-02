/** @file Describe what the event log confirmed, refused or left uncertain after a write. */
import type { AppendRecovery, AppendStatus } from '@opencrane/event-store-receipts';
import type {
  AppendFailure,
  AppendRefusalReason,
  CheckedRejection,
} from '@opencrane/event-store-receipts/types';

import type { StoredEvent } from '../contract.ts';

/** Record how the store resolved the command, including evidence from an earlier attempt. */
export type AppendOutcome =
  | {
    /** Confirm that this attempt saved the event. */
    kind: typeof AppendStatus.Appended;
  }
  | {
    /** Show that an earlier attempt had already saved the same command. */
    kind: typeof AppendRecovery.DuplicateSaved;
    /** Give the event saved by that earlier attempt. */
    saved: StoredEvent;
  }
  | {
    /** Say whether later events explain why the expected position was refused. */
    kind: CheckedRejection;
    /** List the later events so the caller can decide again from them. */
    rows: StoredEvent[];
    /** Warn that an earlier attempt may still have saved the event. */
    possiblyPublished: boolean;
  }
  | {
    /** Say whether the write itself failed or its result could not be checked. */
    kind: AppendFailure;
    /** Warn that the event may have been saved. */
    possiblyPublished: boolean;
  }
  | {
    /** Show that the store refused the command itself. */
    kind: typeof AppendStatus.Rejected;
    /** Name the check that refused it. */
    reason: AppendRefusalReason;
    /** Warn that an earlier attempt may still have saved the event. */
    possiblyPublished: boolean;
  };

/** Tell the caller which result is confirmed and retain any private recovery evidence. */
export type AppendResult = (
  | {
    /** Confirm that the event is in the log. */
    status: typeof AppendStatus.Appended;
    /** Give the event's position in the whole log. */
    sequence: number;
  }
  | {
    /** Show that another change came first and nothing was saved. */
    status: typeof AppendStatus.Conflict;
  }
  | {
    /** Leave the result uncertain. The event may or may not have been saved. */
    status: typeof AppendStatus.Unavailable;
    /** Keep errors and text as supplied. Other values are the cause of an internal error. */
    cause: Error | string;
  }
  | {
    /** Show that the store refused the command itself. */
    status: typeof AppendStatus.Rejected;
    /** Name the check that refused it. */
    reason: AppendRefusalReason;
  }
) & {
  /** Hold the recovery evidence. It is left out when the result is turned into JSON. */
  outcome?: AppendOutcome;
};
