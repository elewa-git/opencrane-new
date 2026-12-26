/** @file Supply independent wire examples and failure scenarios for the Memory HTTP suites. */

/** Select the member and the silo used to check isolation. */
export const MemberSample = {
  Acme: 'acme',
  Organisation: 'org-acme',
  Admin: 'admin',
  Bob: 'bob',
  Member: 'member',
  Owner: 'owner',
  Other: 'other',
  Foreign: 'foreign',
  Human: 'human',
  System: 'system',
  AgentSession: 'agent_session',
} as const;

/** Give each fact an audience and an access requirement. */
export const ScopeSample = {
  Person: 'person',
  Group: 'group',
  Personal: 'personal',
  Assistant: 'assistant',
  Team: 'team',
  AssistantNotes: 'assistant_notes',
  MemoryRead: 'memory_read',
  MemoryWrite: 'memory_write',
  TeamGrants: 'team-grants',
  Both: 'both',
  Neither: 'neither',
  Read: 'read',
  Write: 'write',
  Grant: 'grant',
  GrantGiven: 'grant.given',
  GrantRevoked: 'grant.revoked',
  Allow: 'allow',
  Restricted: 'restricted',
} as const;

/** Describe a saved fact and the record used to look it up. */
export const FactSample = {
  Fact: 'fact',
  Preference: 'preference',
  Text: 'text',
  Original: 'original',
  Current: 'current',
  Target: 'target',
  DifferentTeam: 'other_scope',
  InaccessibleSource: 'inaccessible-source',
  None: 'none',
  Missing: 'missing',
  Forgotten: 'forgotten',
  Destroyed: 'destroyed',
  Available: 'available',
  Superseded: 'superseded',
  Erased: 'erased',
  Stale: 'stale',
  MultilingualText: 'Deliveries café 東京',
  RecallDescription: 'Recall saved memory',
} as const;

/** Identify the event and the actor seen during a turn. */
export const EventSample = {
  MemoryCleanupRecorded: 'memory.cleanup_recorded',
  MemoryForgotten: 'memory.forgotten',
  ComputerTurnStarted: 'computer.turn_started',
  Hosted: 'hosted',
  Dreamer: 'dreamer',
  Preview: 'preview',
  ConversationPreviewChat: 'conversation-preview-chat',
  Utf8: 'UTF-8',
  QuotedMatch: 'B0',
  UnquotedMatch: 'C2',
} as const;

/** Distinguish the results visible to the caller on the wire. */
export const OutcomeSample = {
  Unknown: 'unknown',
  Refused: 'refused',
  Accepted: 'accepted',
  Unavailable: 'unavailable',
  Pending: 'pending',
  Failed: 'failed',
  Saved: 'saved',
  Ok: 'ok',
  Conflict: 'conflict',
  Append: 'append',
  Completed: 'completed',
  Rejected: 'rejected',
  Clean: 'clean',
  Missed: 'missed',
  NoChanges: 'no_changes',
  Invalid: 'invalid',
  Disabled: 'disabled',
  Quarantined: 'quarantined',
  Expired: 'expired',
} as const;

/** Identify why a request cannot finish safely. */
export const ReasonSample = {
  WindowMissed: 'window_missed',
  InvalidEvent: 'invalid_event',
  MemoryBusy: 'memory_busy',
  MemoryUnavailable: 'memory_unavailable',
  PageLimit: 'page_limit',
  QualificationBlocked: 'qualification_blocked',
  NotConfigured: 'not_configured',
} as const;

/** Select when the fixture changes a permission, delays a reply or interrupts a write. */
export const Scenario = {
  Recovery: 'recovery',
  Retry: 'retry',
  Removed: 'removed',
  RemovedLate: 'removed-late',
  FgaRead: 'fga-read',
  FgaWrite: 'fga-write',
  FgaDenied: 'fga-denied',
  OpenFGA: 'OpenFGA',
  Iam: 'iam',
  PollReceipt: 'status',
  History: 'history',
  Concurrent: 'concurrent',
  Delayed: 'delayed',
  Final: 'final',
  Exhaustion: 'exhaustion',
  Correct: 'correct',
  Forget: 'forget',
  SubsequentRequest: 'later-command',
  ForgetRaceOne: 'forget-race-one',
  ForgetRaceTwo: 'forget-race-two',
  QueueBobActive: 'queue-bob-active',
  ThrowError: 'throw',
  ScopeHistory: 'scope history',
  SameScopeAppend: 'same-scope append',
  PermissionHistory: 'permission history',
} as const;
