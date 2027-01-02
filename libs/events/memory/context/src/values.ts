/** @file Name each part of a private turn record so writers and readers agree on replay. */

/** Identify the conversation record containing references to private facts. */
export const MemoryContextEventType = {
  /** Store the preparation, delivery or withdrawal of a turn’s private input. */
  Recorded: 'agent.memory_context_recorded',
} as const;

/** Identify what happened to the private input for this turn. */
export const MemoryContextAction = {
  /** Choose a set of facts without handing over their text. */
  Prepared: 'prepared',
  /** Record which references were supplied to the turn. */
  Loaded: 'loaded',
  /** Stop the turn from using previously loaded facts. */
  Invalidated: 'invalidated',
  /** Close the saved input for this turn. */
  Ended: 'ended',
} as const;

/** Identify how the assistant received the recorded revisions. */
export const MemoryDelivery = {
  /** Include the original input prepared for the turn. */
  Initial: 'initial',
  /** Add facts supplied by a later Recall request. */
  Recall: 'recall',
} as const;

/** Explain why a set of facts may no longer be used. */
export const MemoryContextReason = {
  /** The record prepares or loads input. */
  None: 'none',
  /** A later correction or deletion affects the saved input. */
  ContentChanged: 'content_changed',
  /** The original access no longer applies. */
  AccessChanged: 'access_changed',
  /** The time allowed for using a fact has elapsed. */
  Expired: 'expired',
  /** The turn is over. */
  Ended: 'ended',
  /** The facts cannot be made available to the turn. */
  Unavailable: 'unavailable',
} as const;
