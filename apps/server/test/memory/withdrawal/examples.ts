/** @file Identify the saved turn and the changes that must invalidate its private context. */

/** Replace a saved fact with a new revision. */
export const correction = 'corrected';

/** Remove a saved fact from future turns. */
export const removal = 'forgotten';

/** Apply the same withdrawal checks to both ways a member may change a fact. */
export const changes = [correction, removal] as const;

/** Identify the conversation whose first turn used the changed fact. */
export const conversationId = 'chat';

/** Identify the original turn independently of later turns in the same chat. */
export const withdrawnTurn = 'turn';

/** Pick the context to alter when simulating a faulty replay of the conversation. */
export const Target = {
  /** The turn that first used the fact. */
  Original: 'old',
  /** A second conversation unaffected by this withdrawal. */
  Other: 'other',
  /** A later turn in the same conversation. */
  Replacement: 'replacement',
} as const;

/** Alter one observable part of the saved private context at a time. */
export const Field = {
  /** Report a different stage of the turn. */
  Stage: 'status',
  /** Allow the withdrawn turn to resume execution. */
  Execution: 'execution',
  /** Erase the link to the saved fact. */
  References: 'references',
  /** Expose the original private prompt. */
  Input: 'input',
} as const;
