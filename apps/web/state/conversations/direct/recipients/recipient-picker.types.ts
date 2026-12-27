/** @file Describe the people and selection state available to the recipient picker. */

import type { z } from 'zod';
import type {
  chatColleaguesSchema, chatGroupSnapshotSchema, chatGroupsSchema,
} from '@opencrane/protocol-chat-participants';

/** Identify one colleague even when a display name is missing or shared. */
export type Colleague = z.output<typeof chatColleaguesSchema>['rows'][number];

/** Offer a page of groups the sender can choose. A page does not confirm membership. */
export type GroupPage = z.output<typeof chatGroupsSchema>;

/** Show the group name and use its ID to request the current members. */
export type OwnGroup = GroupPage['rows'][number];

/** Keep the group position the server must check again before the first message. */
export type ReviewedSnapshot = z.output<typeof chatGroupSnapshotSchema>;

/** Keep the audience in the draft until the sender submits the first message. */
export type RecipientSelection = {
  /** Include the sender only when the reviewed group already lists them. */
  people: Colleague[];
  /** Omit the group when the sender selected colleagues individually. */
  snapshot?: ReviewedSnapshot;
};
