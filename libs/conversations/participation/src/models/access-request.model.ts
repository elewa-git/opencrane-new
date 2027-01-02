/** @file Describe what a chat route asks for when it checks a member's access. */

/** Name what a member can ask to do in a conversation. */
export const ConversationRelation = {
  /** Read the messages and activity. */
  Read: 'read',
  /** Add a message. */
  Post: 'post',
} as const;

/** Choose between reading a conversation and posting to it. */
export type Relation = typeof ConversationRelation[keyof typeof ConversationRelation];

/** Name the member, the conversation and what they want to do in it. */
export interface AccessRequest {
  /** Identify the member asking for access. */
  memberId: string;
  /** Identify the conversation. Leave it out to check membership alone. */
  conversationId?: string | undefined;
  /** Choose reading or posting. Reading is the default. */
  relation?: Relation;
  /** Give up after this time instead of waiting for a slow check. */
  deadline?: number;
  /** Accept a recorded join before the permission service has applied it. */
  allowApplying?: boolean;
}
