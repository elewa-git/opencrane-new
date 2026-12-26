/** @file Match membership commands with their checked replies and status readings. */

import type { z } from 'zod';
import {
  addMemberCommandSchema, removeMemberCommandSchema, type createGroupCommandSchema,
  type groupChangeSchema, type groupReceiptSchema,
} from '@opencrane/protocol-people-groups';

/** Distinguish a refused read from a single command the caller cannot make. */
export const GroupMethod = {
  /** Read groups or check the result of an earlier command. */
  Read: 'GET',
  /** Ask for a new group or a membership change. */
  Change: 'POST',
} as const;

/** Only group reads and commands take part in status classification. */
export type GroupMethod = typeof GroupMethod[keyof typeof GroupMethod];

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
export type PendingChange = MembershipChange & {
    /** Name the selected person while their membership change is pending. */
    displayName: string
  };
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

/** Distinguish loss of access from other unconfirmed or refused changes. */
export type FailureKind =
  | typeof GroupReply.AccessChanged | typeof GroupReply.Refused | typeof GroupReply.Invalid
  | typeof GroupReply.Conflict | typeof GroupReply.NotFound | typeof GroupReply.Unavailable;

/** Use a value only when it passes the Protocol check for this request. */
export type Outcome<T> =
  {
    /** The reply passed the checks for this request. */
    kind: typeof GroupReply.Ok;
    /** Supply the checked group, list or receipt. */
    value: T
  }
  | {
    /** Identify why the request returned no usable value. */
    kind: FailureKind;
    /** Preserve an HTTP refusal when the service supplies one. */
    status?: number
  };

/** Explain an unsuccessful group command without depending on one particular request. */
export type GroupFailure = Exclude<Outcome<Receipt>, {
  /** Leave a checked receipt to the successful command path. */
  kind: typeof GroupReply.Ok
}>;

/** Confirm membership only when the group and access records are current. */
export type ChangeCheck =
  {
    /** Both membership and access now reflect the change. */
    kind: typeof GroupReply.Current;
    /** Report when the latest records were checked. */
    checkedAt: string
  }
  | {
    /** Wait for confirmation or offer another status read. */
    kind: typeof GroupReply.Applying | typeof GroupReply.NotFound | typeof GroupReply.Unavailable
  }
  | {
    /** Stop showing the group when access is withdrawn. */
    kind: typeof GroupReply.AccessChanged;
    /** Distinguish a lost session from refused access when possible. */
    status?: number
  };
