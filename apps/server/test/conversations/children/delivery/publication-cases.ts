/** @file Describe the review, publication and access changes made by the publication tests. */

/** The source and audience of the answer offered for review. */
export const Publication = {
  Final: 'final',
  Interim: 'interim',
  Human: 'human',
  SharedOnly: 'shared_only',
} as const;

/** Wire responses for successful reviews and invalidated submissions. */
export const ReviewReply = {
  Reviewed: 'reviewed',
  Stale: 'review_stale',
  ParentClosed: 'parent_closed',
  FilesUnavailable: 'files_unavailable',
} as const;

/** A reason a previously valid review could be refused or need another check. */
export const ReviewChange = {
  Text: 'text',
  Expiry: 'expiry',
  Lost: 'lost',
  Moved: 'moved',
  Missing: 'missing',
  Incomplete: 'incomplete',
  Unshared: 'unshared',
  Delta: 'delta',
  Outage: 'outage',
  Join: 'join',
  Removal: 'removal',
  Closed: 'closed',
  Message: 'message',
  OtherTurn: 'other-turn',
  Failed: 'failed',
  OtherFailed: 'other-failed',
  AnswerCategory: 'kind',
  Source: 'source',
} as const;

/** Details changed between the review and publication requests. */
export const AccessChange = {
  Signature: 'signature',
  AnotherPublisher: 'another-publisher',
  MissingChat: 'unknown',
  Parent: 'parent',
  Private: 'private',
  Foreign: 'foreign',
  OtherChild: 'other-child',
  ParentOnly: 'parent-only',
  ChildOnly: 'child-only',
  Child: 'child',
  Member: 'member',
  RoleRevoked: 'role',
  Close: 'close',
} as const;

/** Substitutions made to a valid review to check the scope of its signature. */
export const SignedField = {
  Turn: 'turn',
  Ancestor: 'ancestor',
  Silo: 'silo',
  Purpose: 'purpose',
} as const;

/** Where a concurrent change arrives while Server checks the publication. */
export const ReviewStage = {
  History: 'history',
  Recheck: 'recheck',
  Append: 'append',
} as const;

/** Known identifiers and signing purposes in the saved test review. */
export const ReviewFixture = {
  Submission: 'publication',
  SigningPurpose: 'child-publication',
  OtherPurpose: 'child-review',
  SavedTurn: 'saved-turn',
  OtherTurn: 'other-turn',
  OtherParent: 'ancestor',
  OtherSilo: 'foreign',
  Silo: 'test',
  Elsewhere: 'elsewhere',
  Interrupted: 'bridge_interrupted',
} as const;
