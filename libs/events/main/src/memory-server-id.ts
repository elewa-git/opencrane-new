/** @file Name the built-in Memory server without loading its catalogue on a Computer. */

/** Identify the built-in Memory server in registrations, reviews and catalogue checks. */
export const memoryPolicyServerId = 'memory';

/** Identify the built-in connection to this silo's own Memory service. */
export const memoryPolicyConnectionId = 'server';

/** Keep these tools in the order expected by the private thread on a Computer. */
export const MemoryTool = {
  /** Find saved facts that the current member may read. */
  Recall: 'recall',
  /** Save a new fact for this member. */
  Remember: 'remember',
  /** Replace a recalled fact after checking its revision. */
  Correct: 'correct',
  /** Remove a recalled fact after checking its revision. */
  Forget: 'forget',
} as const;

/** Refuse an invalid initial Memory block without disclosing the remembered content. */
export const memoryContextUnavailable = 'memory_context_unavailable';
