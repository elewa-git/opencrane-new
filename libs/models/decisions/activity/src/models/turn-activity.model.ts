/** @file Describe which turn to read and how long the history read may take. */
import type { DecisionConversationReader } from '@opencrane/models-decisions-conversation';

/** Set the limits for reading a turn's history. */
export type ActivityReadOptions = {
  /** Stop reading at this point on the event store's clock. */
  deadline: number;
  /** Show that the member's own ChatGPT plan pays, so no company provider is needed. */
  personalReply?: boolean;
  /** Read only the events needed for this turn, so a long chat is not replayed in full. */
  conversationHistory?: DecisionConversationReader | undefined;
};

/** Name the turn to read and the point in history to read up to. */
export type TurnActivityRequest = {
  /** Find the computer that runs this assistant. */
  assistantId: string;
  /** Find the conversation that contains the turn. */
  conversationId: string;
  /** Pick out the turn's start and close on that computer. */
  turnId: string;
  /** Leave out events saved after this position. Later checks read those separately. */
  head: number;
  /** Apply the caller's deadline and choice of conversation reader. */
  options: ActivityReadOptions;
};
