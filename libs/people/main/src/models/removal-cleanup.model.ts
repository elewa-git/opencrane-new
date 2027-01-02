/** @file Report cleanup progress independently of the access revoked by a saved removal. */
import type { z } from 'zod';

import type { departureCleanupCompletedSchema } from '@opencrane/events-people-membership/records';
import { MemberProgress } from '@opencrane/protocol-people-members';

/** Describe what the audit log can establish about a member's departure. */
export const CleanupState = {
  /** Allow time for the worker to finish a recent removal. */
  Applying: MemberProgress.Applying,
  /** The log cannot confirm completion or whether the worker is still running. */
  Unknown: 'unknown',
  /** The worker recorded completion for this removal. */
  Complete: 'complete',
} as const;

/** Return the time and cleared resources only after a matching completion. */
export type Cleanup =
  | {
    /** Tell the caller whether the worker still has time to finish. */
    state: typeof CleanupState.Applying | typeof CleanupState.Unknown;
  }
  | {
    /** Confirm that the log contains a matching completion. */
    state: typeof CleanupState.Complete;
    /** Report when the worker saved the first matching completion. */
    completedAt: string;
    /** Identify which groups, grants, assistants and computers the worker cleared. */
    sections: z.infer<typeof departureCleanupCompletedSchema>['sections'];
  };
