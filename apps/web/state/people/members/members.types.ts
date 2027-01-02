/** @file Connect member details, access and departure reviews to their checked replies. */

import type { z } from 'zod';
import {
  memberHeaderSchema, memberRoleStatusSchema, type memberDetailSchema,
  type memberRoleCommandSchema, type memberRoleReceiptSchema,
} from '@opencrane/protocol-people-members';
import type { MemberRemovalReceipt } from '@opencrane/protocol-people-members/types';
import {
  memberAccessSchema, type memberDepartureSchema,
} from '@opencrane/protocol-people-inventory';
import type { MemberAccessRow } from '@opencrane/protocol-people-inventory/types';
import { ScreenState } from '../../connection/reads/read-state.types';
import { PeopleNotice } from '../people.types';

/** Identify the current role, including owners managed through the separate ownership page. */
export const MemberRole = memberHeaderSchema.shape.role.enum;

/** Recognise when a concurrent ownership change prevents the requested role taking effect. */
export const RoleEffect = memberRoleStatusSchema.shape.effect.enum;

const sources = memberAccessSchema.shape.rows.element.shape.sources;

/** Explain whether a member gained access directly, through a group or through an assistant. */
export const GrantSource = sources.element.shape.kind.enum;

/** Use the same wording for a proposed role and the saved outcome. */
export const roleWithArticle = {
  /** Describe an administrator in a confirmation or result. */
  [MemberRole.admin]: 'an Admin',
  /** Use the same article for every proposed or confirmed Member role. */
  [MemberRole.member]: 'a Member',
} as const satisfies Record<AssignableRole, string>;

/** Offer only the two roles accepted by the role change command. */
export type AssignableRole = RoleCommand['newRole'];

/** Review a saved departure separately from a member’s general access. */
export type DepartureState = Exclude<AccessState, typeof AccessState.Idle>;

/** Show a name and role without exposing private contact details. */
export type Header = z.output<typeof memberHeaderSchema>;
/** Use the member list position from this review for any role change. */
export type Detail = z.output<typeof memberDetailSchema>;
/** Keep the access check separate from the member detail read. */
export type Access = z.output<typeof memberAccessSchema>;
/** Show where a grant came from on both the member and tool pages. */
export type MemberAccessSource = MemberAccessRow['sources'][number];
/** Distinguish a refused grant from one the service could not check. */
export type MemberGrantStatus = MemberAccessRow['eligibility']['person'];
/** Match a removal to the access and responsibilities the administrator reviewed. */
export type Departure = z.output<typeof memberDepartureSchema>;
/** Limit a role command to the checked role, position and command id. */
export type RoleCommand = z.output<typeof memberRoleCommandSchema>;
/** Keep the saved reference until the status read confirms its effect. */
export type RoleReceipt = z.output<typeof memberRoleReceiptSchema>;
/** Distinguish a role change from a target who has become an owner. */
export type RoleStatus = z.output<typeof memberRoleStatusSchema>;

/** Distinguish the reason an operation could not be confirmed. */
export const MemberResult = {
  /** A checked reply can replace the current member details. */
  Ok: 'ok',
  /** A session or permission change must clear the member view. */
  Denied: 'denied',
  /** The requested member or change cannot be found. */
  Missing: 'missing',
  /** A temporary failure leaves the outcome uncertain. */
  Failed: 'failed',
  /** Refresh the review before considering a new command. */
  Conflict: 'conflict',
  /** The proposed role change did not meet the request rules. */
  Invalid: 'invalid',
} as const;

/** Distinguish a checked read from a refusal or an unsuccessful lookup. */
export type ReadResult<T> =
  {
    /** Allow a checked reply to replace the current details. */
    kind: typeof MemberResult.Ok;
    /** Supply only the result permitted for this read. */
    value: T
  }
  | {
    /** Clear protected details when access is denied. */
    kind: typeof MemberResult.Denied;
    /** Tell an expired session from a permission refusal. */
    status: number
  }
  | {
    /** Clear missing members and offer retries for temporary failures. */
    kind: typeof MemberResult.Missing | typeof MemberResult.Failed
  };
type Conflict = { kind: typeof MemberResult.Conflict; reason: string };
/** Allow a role change to require corrected fields or a fresh review. */
export type RoleResult<T> = ReadResult<T> | {
  /** Indicate that the service rejected the proposed change. */
  kind: typeof MemberResult.Invalid
} | Conflict;
/** Check the removal receipt or ask the caller to renew the review. */
export type RemovalResult = ReadResult<MemberRemovalReceipt> | Conflict;

/** Load the access list only after the full member details have arrived. */
export const AccessState = {
  /** Wait for the member details before requesting private grants. */
  Idle: 'idle',
  /** Wait for a separate read of this member's grants. */
  Loading: ScreenState.Loading,
  /** Report the access data the service has checked. */
  Ready: ScreenState.Ready,
  /** Retry access independently of the member detail read. */
  Failed: ScreenState.Failed,
} as const;

/** Describe progress while a member's grants are being checked. */
export type AccessState = typeof AccessState[keyof typeof AccessState];

/** Keep a submitted command open until the result is known. */
const commandState = {
  /** The reviewer may start a new change. */
  Idle: 'idle',
  /** Prevent resubmission while waiting for the first reply. */
  Sending: 'sending',
  /** Check the original command before offering another action. */
  Unconfirmed: PeopleNotice.Unconfirmed,
} as const;

/** Distinguish saved removals from pending ones even after closing the drawer. */
export const RemovalState = {
  ...commandState,
  /** Revocation takes effect even if a later progress read fails. */
  Removed: PeopleNotice.Removed,
} as const;

/** Track removal independently of the member and access reads. */
export type RemovalState = typeof RemovalState[keyof typeof RemovalState];

/** Follow a role command until its effect on access is known. */
export const RoleChangeState = {
  ...commandState,
  /** The service recorded a change and is updating its permission checks. */
  Applying: PeopleNotice.Applying,
  /** The new role and permissions agree. */
  Confirmed: PeopleNotice.Confirmed,
  /** The member became an owner while the role change was pending. */
  Unchanged: 'unchanged',
} as const;

/** Choose the next safe action for a proposed role change. */
export type RoleChangeState = typeof RoleChangeState[keyof typeof RoleChangeState];

/** Every member operation can withdraw the caller’s permission to view this person. */
export type MemberReply = ReadResult<Access | Departure | Detail | Header>
  | RoleResult<RoleReceipt | RoleStatus> | RemovalResult;

/** Explain a refusal only when the requested change must use another route. */
export const MemberConflict = {
  /** Owners have a separate step-down procedure. */
  Owner: 'ownership_stream_required',
} as const;
