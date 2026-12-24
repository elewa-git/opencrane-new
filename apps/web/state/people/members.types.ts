import type { z } from 'zod';
import type {
  memberHeaderSchema, memberDetailSchema, memberAccessSchema, memberDepartureSchema,
  MemberAccessRow,
  memberRoleCommandSchema, memberRoleReceiptSchema, memberRoleStatusSchema, MemberRemovalReceipt,
} from '@opencrane/protocol';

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

export type ReadResult<T> = { kind: typeof MemberResult.Ok; value: T }
  | { kind: typeof MemberResult.Denied; status: number }
  | { kind: typeof MemberResult.Missing | typeof MemberResult.Failed };
type Conflict = { kind: typeof MemberResult.Conflict; reason: string };
export type RoleResult<T> = ReadResult<T> | { kind: typeof MemberResult.Invalid } | Conflict;
export type RemovalResult = ReadResult<MemberRemovalReceipt> | Conflict;

/** Track a member or group read, including missing records and lost access. */
export type ScreenState = 'loading' | 'ready' | 'failed' | 'missing' | 'access';
/** Load the access list only after the full member details have arrived. */
export type AccessState = 'idle' | 'loading' | 'ready' | 'failed';

/** Every member operation can withdraw the caller’s permission to view this person. */
export type MemberReply = ReadResult<Access | Departure | Detail | Header>
  | RoleResult<RoleReceipt | RoleStatus> | RemovalResult;

/** Explain a refusal only when the requested change must use another route. */
export const MemberConflict = {
  /** Owners have a separate step-down procedure. */
  Owner: 'ownership_stream_required',
} as const;
