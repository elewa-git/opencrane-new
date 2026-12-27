/** @file Give the Memory reply validators and their readers one set of wire values. */

/** Identify the collection the reader selected. Server decides who may open it. */
export const MemoryScopeKind = {
  /** Keep a member's own saved facts and preferences together. */
  Person: 'person',
  /** Share facts with readers of the specified group. */
  Group: 'group',
  /** Identify notes recorded for an assistant. */
  AssistantNotes: 'assistant_notes',
} as const;

/** Distinguish a saved observation from a member's preference. */
export const MemoryFactKind = {
  /** Record a fact the member wants the assistant to remember. */
  Fact: 'fact',
  /** Keep a personal preference in the member's own collection. */
  Preference: 'preference',
} as const;

/** Indicate what a reader may still see of a fact or its source. */
export const MemoryReadStatus = {
  /** A readable source can carry a label or a link to its message. */
  Available: 'available',
  /** The reader lacks access to the original message. Hide its label and link. */
  Refused: 'refused',
  /** Omit any stale contents when a fact or its source is no longer available. */
  Unavailable: 'unavailable',
} as const;

/** Identify the reasons that require special handling when Web reads a fact. */
export const MemoryReadReason = {
  /** Keep only the id and revision when the row exceeds the page limit. */
  PageLimit: 'page_limit',
  /** Allow a bounded retry while newly granted access takes effect. */
  PermissionsApplying: 'permissions_applying',
  /** Report a service outage without asking Web to wait for a permission change. */
  MemoryUnavailable: 'memory_unavailable',
  /** Remove the fact from the current page and close any editor for its old text. */
  Forgotten: 'forgotten',
  /** Keep the row but clear its text while access to that version is suspended. */
  Quarantined: 'quarantined',
  /** The contents of the old revision are gone. Discard any copy still on the page. */
  Destroyed: 'destroyed',
} as const;
