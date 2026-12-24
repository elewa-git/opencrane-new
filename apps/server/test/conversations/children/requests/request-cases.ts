/** @file Name the source, access and review changes in side chat request tests. */

/** Conditions under which a request must be checked again. */
export const StartCase = {
  Closed: 'closed',
  Rejoined: 'rejoined',
  BeforeJoin: 'pre-join',
  Source: 'source',
  Parent: 'parent',
  Assistant: 'assistant',
  Audience: 'audience',
  Tampered: 'tampered',
  Expired: 'expired',
  OtherMember: 'member',
} as const;

/** A reader may lose access or the saved source may no longer match. */
export const SourceCase = {
  Missing: 'missing source',
  ChildOnly: 'child only',
  JoinedLater: 'late parent join',
  Removed: 'removed parent',
  Position: 'position',
  Identifier: 'id',
  Event: 'type',
  Silo: 'silo',
  Parent: 'parent',
  Outage: 'outage',
} as const;

/** Points at which a request waits while the test changes the original chat. */
export const Delay = {
  Title: 'title',
  Source: 'source',
  Removal: 'removal',
  Timeout: 'timeout',
} as const;

/** Source route and visibility fields returned by Server. */
export const Origin = {
  Path: 'origin',
  Linked: 'linked',
  Applying: 'access_applying',
  Restricted: 'restricted',
  Hidden: 'hidden',
} as const;

/** Expected conversation, review and bridge fields for a requested side chat. */
export const StartWire = {
  Direct: 'direct',
  Queued: 'queued',
  Model: 'model',
  SharedOnly: 'shared_only',
  Acknowledged: 'ack',
} as const;
