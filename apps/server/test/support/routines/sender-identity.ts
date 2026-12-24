/** @file Identify the same run across sender admission, native execution and recovery. */

/** Identify the scheduled run in each sender command. */
export const input = { routineId: 'orders', occurrenceId: 'occurrence' };

/** Keep the selected thread and computer for the current run. */
export const selection = { threadId: 'prepared-thread', computerId: 'computer', generation: 1 };

/** Read the private chat created for this run. */
export const conversationId = 'routine-session-occurrence';

/** Identify the saved instructions independently of the turn. */
export const messageId = 'routine-input-occurrence';

/** Link the native turn to admission and recovery checks. */
export const turnId = 'routine-turn-occurrence';

/** Request a private thread for this turn or a competing turn supplied by the test. */
export function preparationIdentity(id = turnId) {
  return { id, conversationId, assistantId: 'sales-assistant', requesterId: 'alice',
    expiresAt: Date.now() + 50_000 };
}
