/** @file Keep the selected person and reviewed grants tied to the current group. */

import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import type { SharedStateKind } from '@opencrane/protocol-status/types';
import { PeopleNotice } from '../people.types';
import { GroupReply, type RemoveMember } from './requests/groups.types';

/** Match a membership change to the next step available to the reviewer. */
export const ActionState = {
  /** No request is being reviewed or followed. */
  Idle: 'idle',
  /** Wait for membership and permission checks to agree. */
  Applying: PeopleNotice.Applying,
  /** The command may still arrive. Keep its identifier for a status check. */
  Unconfirmed: PeopleNotice.Unconfirmed,
  /** The membership changed after the review opened. */
  Conflict: GroupReply.Conflict,
  /** The viewer can still read the group after this command was refused. */
  Refused: PeopleNotice.Refused,
  /** Both the directory and permissions include the requested change. */
  Confirmed: PeopleNotice.Confirmed,
} as const;

/** Track membership decisions independently of loading the selected group. */
export type ActionState = typeof ActionState[keyof typeof ActionState];

/** Show the status of a group read or a saved membership command. */
export type GroupNotice = SharedStateKind | typeof PeopleNotice.Applying
  | typeof PeopleNotice.Confirmed | typeof PeopleNotice.Refused | typeof PeopleNotice.Removed;

/** Allow a removal only for one of the members returned by the latest group read. */
export type Member = GroupRow['members'][number];

/** Show the effect of losing a resource granted through the group. */
export type Grant = GroupRow['access']['grants'][number];

/** Keep the same review and member identifiers before submitting a removal. */
export type RemovalDraft = {
  /** Identify the person shown in the review. */
  memberId: RemoveMember['memberId'];
  /** Keep status checks tied to the submitted action. */
  commandId: RemoveMember['commandId'];
};
