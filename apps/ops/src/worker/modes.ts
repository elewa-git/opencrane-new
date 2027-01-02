/** @file Check the worker command before opening any service connections. */

/** Keep the order shown in the command-line error when an operator omits the mode. */
export const WorkerMode = {
  /** Update the member directory and related access tables. */
  Members: 'members',
  /** Track available tools, connections and permissions. */
  Catalogue: 'mcp-catalogue',
  /** Follow the state of assistant computers. */
  Computers: 'computers',
  /** Deliver saved events to the handlers that act on them. */
  Dispatcher: 'dispatcher',
  /** Update amounts spent and the remaining budgets. */
  Budgets: 'budgets',
  /** Keep conversation history and requests to start child agents current. */
  Conversations: 'conversations',
  /** Update the audit trail. */
  Audit: 'audit',
  /** Track files made available to members. */
  Files: 'files',
  /** Update private Memory tables when the worker can read the keys. */
  Memory: 'memory',
  /** Track delegated access. */
  Delegations: 'delegations',
  /** Follow saved routine changes without scheduling work. */
  Routines: 'routines',
} as const;

/** Return a supported mode or list the available choices before starting the worker. */
export function workerMode(argument: string | undefined)
{
  const choices = Object.values(WorkerMode);
  for (const mode of choices) {
    if (mode === argument)
      return mode;
  }
  const list = choices.join(', ');
  throw new Error(`Expected one of: ${list}`);
}
