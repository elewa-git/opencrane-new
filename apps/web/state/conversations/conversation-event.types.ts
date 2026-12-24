/** @file Identify saved changes that confirm browser commands and displayed messages. */

/** Confirm the saved event matches the change being checked. */
export const DirectEvent = {
  /** The requested conversation now exists. */
  Created: 'conversation.created',
  /** The message was recorded, independently of delivery. */
  Posted: 'message.posted',
  /** The member's archive choice was saved. */
  Archived: 'conversation.archive_set',
} as const;
