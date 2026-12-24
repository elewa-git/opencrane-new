/** @file Identify conversation creation and the changes that affect who may participate. */

/** Keep the event names used for chat history, membership and replay in one place. */
export const ConversationEventType = {
  /** Start a conversation in the chat feed. */
  Created: 'conversation.created',
  /** Give a person access to an existing conversation. */
  ParticipantAdded: 'participant.added',
  /** End a person's current participation in a conversation. */
  ParticipantRemoved: 'participant.removed',
  /** Stop new activity in a conversation. */
  Closed: 'conversation.closed',
} as const;
