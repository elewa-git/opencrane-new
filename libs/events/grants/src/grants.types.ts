/** @file Describe the recipient and state recorded by a shared resource grant. */
import type { GrantState } from './changes.ts';
import type { GranteeKind } from './recipients.ts';

/** Identify who receives permission to use the resource. */
export type GrantRecipientKind = (typeof GranteeKind)[keyof typeof GranteeKind];

/** Describe the latest record without deciding whether the recipient still has access. */
export type RecordedGrantState = (typeof GrantState)[keyof typeof GrantState];
