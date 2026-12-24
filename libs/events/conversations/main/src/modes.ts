/** @file Identify who takes part in a saved conversation and which assistant is involved. */

/** Distinguish a member’s own assistant from one paid for by a group. */
export const AssistantKind = {
  /** The current member’s personal assistant. */
  Personal: 'personal',
  /** A shared assistant selected for a group session. */
  Team: 'team',
} as const;

/** Identify who takes part before showing a saved conversation or sending to it. */
export const ConversationMode = {
  /** Address a single colleague. */
  Colleague: 'direct',
  /** Address the reviewed set of participants. */
  Group: 'group',
  /** Speak to the selected assistant. */
  Assistant: 'agent_session',
} as const;
