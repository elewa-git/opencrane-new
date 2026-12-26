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
export function preparationIdentity(id = turnId)
{
  return { id, conversationId, assistantId: 'sales-assistant', requesterId: 'alice',
    expiresAt: Date.now() + 50_000 };
}

/** Pin the sender's example subjects independently of the event validators. */
export const SenderIdentity = {
  /** Default bridge. A different identifier simulates a stale Computer. */
  Computer: 'computer',
  /** The assistant belongs to a team. */
  TeamAssistant: 'team',
  /** The issuer grants the model to a person and an assistant. */
  Model: 'model',
  /** Only a member grant can be revoked on the person's behalf. */
  Member: 'member',
  /** The worker records a due occurrence. */
  System: 'system',
  /** An administrator supplies the settlement. */
  Human: 'human',
  /** The assistant reports the tool result. */
  Agent: 'agent',
} as const;

/** Match the private Computer's frames to the events that close a native turn. */
export const SenderTurn = {
  /** Deliver one turn to the selected thread. */
  Frame: 'turn',
  /** Count the actual starts recorded by the bridge. */
  Started: 'computer.turn_started',
  /** Confirm the final report arrived before settling the run. */
  Closed: 'computer.turn_closed',
  /** Finish only after a successful private response. */
  Completed: 'completed',
} as const;
