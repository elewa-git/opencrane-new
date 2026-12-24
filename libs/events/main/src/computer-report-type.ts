/** Name the conversation events that a Computer can report over the bridge. */
export const ComputerReportType = {
  OutputLost: 'agent.output_lost',
  PrivateExited: 'agent.private_exited',
  CommandRan: 'agent.command_ran',
  ReasoningSummarised: 'agent.reasoning_summarised',
  TurnStarted: 'agent.turn_started',
  TurnCompleted: 'agent.turn_completed',
  TurnFailed: 'agent.turn_failed',
  MessageDelta: 'agent.message_delta',
  MessageCompleted: 'agent.message_completed',
  ToolCallStarted: 'agent.tool_call_started',
  ToolCallFinished: 'agent.tool_call_finished',
  NativeConsentRefused: 'agent.native_consent_refused',
  NativeRequestRefused: 'agent.native_request_refused',
} as const;
