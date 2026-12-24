/** @file Name the two kinds of assistant that can take part in a conversation. */

/** Distinguish a member’s own assistant from one paid for by a group. */
export const AssistantKind = {
  /** The current member’s personal assistant. */
  Personal: 'personal',
  /** A shared assistant selected for a group session. */
  Team: 'team',
} as const;
