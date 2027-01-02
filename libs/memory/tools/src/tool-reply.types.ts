/** @file Describe private Memory replies and the refusals callers can safely see. */

/** Keep the safe refusal codes shared by Memory handlers and their callers. */
export const MemoryToolRefusal = {
  /** Restrict the assistant to the requester's own facts. */
  PersonOnly: 'agent_person_scope_only',
  /** Refuse a call that does not match the reviewed Memory setup. */
  Configuration: 'memory_tool_configuration',
  /** Decline the request if the selected tool is unavailable. */
  Unavailable: 'memory_tool_unavailable',
} as const;

/** Private tools return the checked result without a second plain text copy. */
export type MemoryToolReply<Result> = {
  /** Keep the text channel empty so private facts appear only once. */
  content: [];
  /** Return the checked fields that the Computer expects for this operation. */
  structuredContent: Result;
};
