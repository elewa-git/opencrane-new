/** @file Identify assistants and the resources their initial grants can cover. */

/** Distinguish a member’s own assistant from one paid for by a group. */
export const AssistantKind = {
  /** The current member’s personal assistant. */
  Personal: 'personal',
  /** A shared assistant selected for a group session. */
  Team: 'team',
} as const;

/** Choose the identifier rule for an assistant's model or tool server grant. */
export const AssistantGrantResource = {
  /** A model the assistant can ask a provider to run. */
  Model: 'model',
  /** A server that offers tools to the assistant. */
  ToolServer: 'mcp_server',
} as const;
