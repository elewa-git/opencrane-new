/** @file Identify permission decisions and tool dispatches in the silo log. */
/** These rows come from the decision stream even when a member sees them in chat. */
export const DecisionEventType = {
  Recorded: 'decision.recorded',
  ToolDispatchRecorded: 'tool.dispatch_recorded',
} as const;
