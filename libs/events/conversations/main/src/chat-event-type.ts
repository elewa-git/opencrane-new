/** @file Name the conversation changes used to follow messages, access and turns. */

/** Keep the event names used for chat history, membership and replay in one place. */
export const ConversationEventType = {
  /** Start a conversation in the chat feed. */
  Created: 'conversation.created',
  /** Give a person access to an existing conversation. */
  ParticipantAdded: 'participant.added',
  /** End a person's current participation in a conversation. */
  ParticipantRemoved: 'participant.removed',
  /** Record a new message that can supersede an outstanding approval. */
  MessagePosted: 'message.posted',
  /** Stop work on the named turn, even if its Computer has yet to confirm. */
  TurnStopRequested: 'agent.turn_stop_requested',
  /** Stop new activity in a conversation. */
  Closed: 'conversation.closed',
} as const;
