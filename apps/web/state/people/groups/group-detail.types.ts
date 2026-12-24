/** @file Keep the selected person and reviewed grants tied to the current group. */

import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import type { RemoveMember } from './requests/groups.types';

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
