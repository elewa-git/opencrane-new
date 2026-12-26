/** @file Identify who takes part in a saved conversation. */

/** Identify who takes part before showing a saved conversation or sending to it. */
export const ConversationMode = {
  /** Address a single colleague. */
  Colleague: 'direct',
  /** Address the reviewed set of participants. */
  Group: 'group',
  /** Speak to the selected assistant. */
  Assistant: 'agent_session',
} as const;
