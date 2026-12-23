import type { z } from 'zod';
import type {
  chatColleaguesSchema, chatGroupSnapshotSchema, chatGroupsSchema,
} from '@opencrane/protocol';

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

/** Describe the colleague search independently of the sender's own group pages. */
export const RecipientSearchState = {
  /** Wait for the next search after the draft was cleared. */
  Idle: 'idle',
  /** Keep waiting while the current search is in progress. */
  Loading: 'loading',
  /** Show the checked results, including a search with no matches. */
  Ready: 'ready',
  /** Report a failed read without showing rows from a previous search. */
  Failed: 'failed',
} as const;

/** Accept only states that the colleague search can send to the picker. */
export type RecipientSearchState = typeof RecipientSearchState[keyof typeof RecipientSearchState];
