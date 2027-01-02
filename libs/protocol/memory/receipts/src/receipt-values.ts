/** @file Share the exact reply values used by the Memory receipt checks and the website. */

/** Identify what Server can confirm about a requested change. */
export const MemoryChangeOutcome = {
  /** A new fact was saved in the named collection. */
  Saved: 'saved',
  /** Server rejected this save. The person may submit a corrected draft. */
  Failed: 'failed',
  /** The fact changed after the person reviewed it. */
  Conflict: 'conflict',
  /** Keep the command id and check the result before attempting another write. */
  Unconfirmed: 'unknown',
  /** Server accepted a correction or removal. Cleanup may still be pending. */
  Accepted: 'accepted',
} as const;

/** Match a change receipt to the kind of request that produced it. */
export const MemoryChangeOperation = {
  /** Replace the text of a reviewed fact. */
  Correct: 'correct',
  /** Hide the fact and clean up its previous content. */
  Forget: 'forget',
} as const;

/** Describe what happened to the old text after Server accepted the change. */
export const MemoryCleanupStatus = {
  /** The change is visible while cleanup continues. */
  Pending: 'pending',
  /** Cleanup of the previous version after a correction has finished. */
  Completed: 'completed',
  /** The removal has finished and includes the time the fact was forgotten. */
  Forgotten: 'forgotten',
  /** The service cannot confirm cleanup. Keep removed text hidden. */
  Unavailable: 'unavailable',
} as const;

/** Require both fields on a temporary refusal before allowing a save to be retried. */
export const MemoryBusyReply = {
  /** Read the reason before deciding how to handle this outage. */
  Unavailable: 'unavailable',
  /** Wait for the supplied delay before sending the original command again. */
  RetryLater: 'memory_busy',
} as const;

/** A saved binding or allowance is a receipt only. Do not send a turn to the Computer. */
export const maintenanceDispatch = 'disabled';
