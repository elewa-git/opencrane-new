import type { z } from 'zod';
import {
  addMemberCommandSchema, removeMemberCommandSchema, type createGroupCommandSchema,
  type groupChangeSchema, type groupReceiptSchema,
} from '@opencrane/protocol';

/** Create a group under the same id used for status checks. */
export type CreateGroup = z.output<typeof createGroupCommandSchema>;
/** Add a local member with the original command reference. */
export type AddMember = z.output<typeof addMemberCommandSchema>;
/** Remove a local member after review. */
export type RemoveMember = z.output<typeof removeMemberCommandSchema>;
/** Send only the selected action and identifiers, never a display name. */
export type MembershipChange = AddMember | RemoveMember;
/** Distinguish membership changes by the action required in the checked request. */
export const MembershipAction = {
  /** Join the selected local group. */
  Add: addMemberCommandSchema.shape.action.value,
  /** Stop belonging to the selected local group. */
  Remove: removeMemberCommandSchema.shape.action.value,
} as const;

/** Remember the selected person while waiting for the original command. */
export type PendingChange = MembershipChange & { displayName: string };
/** Keep the saved reference even before access has caught up. */
export type Receipt = z.output<typeof groupReceiptSchema>;
/** Match the saved reference to the current content and access records. */
export type GroupChange = z.output<typeof groupChangeSchema>;

/** Distinguish an HTTP refusal from an unconfirmed or still applying change. */
export const GroupReply = {
  /** The reply passed the check for this request. */
  Ok: 'ok',
  /** Clear protected rows before reporting a lost session or read permission. */
  AccessChanged: 'access_changed',
  /** Keep checking the group after refusal of one command. */
  Refused: 'refused',
  /** Review the proposed fields before another attempt. */
  Invalid: 'invalid',
  /** Refresh the changed membership before asking for another decision. */
  Conflict: 'conflict',
  /** Do not assume a missing change means the command failed. */
  NotFound: 'not_found',
  /** The response could not confirm an outcome. */
  Unavailable: 'unavailable',
  /** The content and access records both include the change. */
  Current: 'current',
  /** An accepted change is still being applied. */
  Applying: 'still_applying',
} as const;

export type FailureKind =
  | typeof GroupReply.AccessChanged | typeof GroupReply.Refused | typeof GroupReply.Invalid
  | typeof GroupReply.Conflict | typeof GroupReply.NotFound | typeof GroupReply.Unavailable;

/** Use a value only when it passes the Protocol check for this request. */
export type Outcome<T> = { kind: typeof GroupReply.Ok; value: T }
  | { kind: FailureKind; status?: number };

/** Confirm membership only when the group and access records are current. */
export type ChangeCheck = { kind: typeof GroupReply.Current; checkedAt: string }
  | { kind: typeof GroupReply.Applying | typeof GroupReply.NotFound | typeof GroupReply.Unavailable }
  | { kind: typeof GroupReply.AccessChanged; status?: number };
