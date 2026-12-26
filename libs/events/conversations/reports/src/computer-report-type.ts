/** @file Share the saved names of Computer reports with the chat readers and writers. */
/** Name the conversation events that a Computer can report over the bridge. */
export const ComputerReportType = {
  /** Record a gap in a private reply after a restart. */
  OutputLost: 'agent.output_lost',
  /** Confirm the private process for this turn has stopped. */
  PrivateExited: 'agent.private_exited',
  /** Report a command digest and its exit code. */
  CommandRan: 'agent.command_ran',
  /** Identify a summary of the reasoning for a turn. */
  ReasoningSummarised: 'agent.reasoning_summarised',
  /** Record when the assistant starts work on a turn. */
  TurnStarted: 'agent.turn_started',
  /** Mark the successful end of a turn. */
  TurnCompleted: 'agent.turn_completed',
  /** Record why a turn ended without completing. */
  TurnFailed: 'agent.turn_failed',
  /** Carry the next piece of assistant text. */
  MessageDelta: 'agent.message_delta',
  /** Mark the final text of one assistant message. */
  MessageCompleted: 'agent.message_completed',
  /** Identify the tool the agent has started using. */
  ToolCallStarted: 'agent.tool_call_started',
  /** Record whether a tool call succeeded and how long it took when known. */
  ToolCallFinished: 'agent.tool_call_finished',
  /** Report a tool consent request that the bridge could not accept. */
  NativeConsentRefused: 'agent.native_consent_refused',
  /** Record a refused built-in request and the outcome returned to the agent. */
  NativeRequestRefused: 'agent.native_request_refused',
} as const;
