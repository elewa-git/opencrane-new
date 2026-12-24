/** @file Identify the conversation section selected by a workspace link or list request. */

/** Use the same list sections for the page and a saved link lookup. */
export const ConversationSection = {
  /** Show the member’s active list. */
  Recent: 'recent',
  /** Show the conversations this member has put away. */
  Archived: 'archived',
} as const;

/** Restrict saved conversation links to the sections Server can return. */
export type ConversationSection = typeof ConversationSection[keyof typeof ConversationSection];
