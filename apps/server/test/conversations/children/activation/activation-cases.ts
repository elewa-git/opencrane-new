/** @file Name the saved inputs and concurrent changes that can prevent a side chat from starting. */

/** How far the test writes and projects the side chat before activation. */
export const Stage = {
  Complete: 'complete',
  NoCreation: 'missing creation',
  NotApplied: 'unapplied',
  NoInput: 'absent input',
} as const;

/** Changes in source authorship, team membership or chat access during activation. */
export const Change = {
  Author: 'author',
  Silo: 'silo',
  Input: 'input',
  Creation: 'creation',
  SourceAuthor: 'source author',
  ParentClosed: 'parent closed',
  ChildClosed: 'child closed',
  ParentRemoved: 'parent removed',
  ChildRemoved: 'child removed',
  NoChild: 'no child',
  Removed: 'removed',
  Rejoined: 'rejoined',
  SiloRemoved: 'silo removed',
  LaterEntry: 'later entry',
} as const;

/** Checks which must be retried if their service is unavailable. */
export const Outage = {
  Authorisation: 'IAM',
  Storage: 'storage',
} as const;

/** The field changed on a previously saved first message. */
export const InputField = {
  Text: 'text',
  Author: 'authorId',
  Authorship: 'authorKind',
  Format: 'contentType',
  Execution: 'executionMode',
  CommandId: 'commandId',
  Principal: 'principal',
  Source: 'source',
  Correlation: 'correlation',
  Event: 'type',
} as const;

/** The field changed when the saved side chat disagrees with the request. */
export const CreationField = {
  Input: 'firstInputId',
  Assistant: 'assistant',
  Payer: 'payer',
  Audience: 'audience',
  Intent: 'intent',
} as const;

/** Budget scope, grantee resource and stop reason on the wire. */
export const Allowance = {
  Global: 'global',
  Model: 'model',
  Ended: 'turn_ended',
} as const;

/** Expected explanations for conflicting roots and replaced Computers. */
export const AllocationError = {
  Conflict: 'Root binding conflict',
  ComputerChanged: 'Child computer changed',
} as const;

/** Saved or concurrent changes that prevent a new spending allowance. */
export const BudgetChange = {
  Missing: 'missing',
  Failed: 'failed',
  Superseded: 'superseded',
  Deadline: 'deadline',
  Membership: 'membership',
  Grant: 'grant',
  SavedGrant: 'saved grant',
  Failure: 'failure',
  Parent: 'parent',
  Child: 'child',
} as const;
