/** Use the recorded name when a new conversation appears in a chat feed. */
export const ConversationEventType = {
  Created: 'conversation.created',
} as const;

/** These rows come from the decision stream even when a member sees them in chat. */
export const DecisionEventType = {
  Recorded: 'decision.recorded',
  ToolDispatchRecorded: 'tool.dispatch_recorded',
} as const;
