/** @file Supply independent examples for replay, bridge recovery and stopping a Memory turn. */

/** Name the expected changes and reports sent when a turn uses Memory. */
export const ContextExample = {
  /** Identify the conversation holding the prepared context. */
  ChatId: 'chat',
  /** Match the loaded facts to this individual turn. */
  TurnId: 'turn',
  /** Record events as the service that handles private instructions. */
  Server: 'system',
  /** Record the context that is about to be loaded. */
  Prepared: 'prepared',
  /** Start a turn without any remembered facts. */
  Empty: 'none',
  /** Confirm that the prepared context reached a turn. */
  Loaded: 'loaded',
  /** Withdraw the context after a change of access or content. */
  Invalidated: 'invalidated',
  /** Close the context when the Computer has finished with the turn. */
  Ended: 'ended',
  /** Run the turn under an assistant owned by a team. */
  Shared: 'team',
  /** Retain the references that justify using a fact in this turn. */
  Recorded: 'agent.memory_context_recorded',
  /** Mark the turn as complete before testing a late stop. */
  Completed: 'agent.turn_completed',
  /** Keep a report of discarded output without storing its private text. */
  OutputLost: 'agent.output_lost',
  /** Deliver one piece of an assistant reply. */
  Delta: 'agent.message_delta',
  /** Confirm that the bridge accepted the report. */
  Acknowledged: 'ack',
  /** Remove access because the original content changed. */
  Changed: 'content_changed',
} as const;
