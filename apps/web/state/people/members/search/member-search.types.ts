/** @file Distinguish a member page from an access delay or a failed search. */

import type { z } from 'zod';
import {
  memberAccessApplyingSchema, memberDirectorySchema,
} from '@opencrane/protocol-people-members';
import { ScreenState } from '../../../connection/reads/read-state.types';
import { GroupReply, type FailureKind } from '../../groups/requests/groups.types';

/** Keep only the checked rows, permission and counts returned for one page. */
export type MemberDirectory = z.output<typeof memberDirectorySchema>;
/** A new account can still be waiting for read access to apply. */
export const accessApplying = memberAccessApplyingSchema.shape.status.value;
/** Keep the original HTTP status when a request loses access. */
export type DirectoryResult =
  {
    /** This directory page passed the reply check. */
    kind: typeof GroupReply.Ok;
    /** Supply the checked rows, counts and invitation permission. */
    value: MemberDirectory
  }
  | {
    /** Indicate why this request could not return a page. */
    kind: FailureKind;
    /** Preserve the HTTP response code for access checks. */
    status: number
  }
  | {
    /** Distinguish a temporary read failure from access still being granted. */
    kind: typeof GroupReply.Unavailable | typeof accessApplying
  };

/** Limit the query to the same length in the member list and group search panel. */
export const memberSearchLimit = 100;

/** Show a total only when this page includes a current member count. */
export const memberCountStatus = memberDirectorySchema.shape.counts.shape.members.shape.status.enum;

/** Describe search progress that the member list and the group panel can display. */
export const MemberSearch = {
  /** Hide results until the panel receives a name. */
  Idle: 'idle',
  /** Keep the previous rows visible during a refresh. */
  Loading: ScreenState.Loading,
  /** Allow paging after a confirmed read. */
  Ready: ScreenState.Ready,
  /** Offer another read after a temporary failure. */
  Failed: ScreenState.Failed,
  /** Clear protected rows after a refusal. */
  Access: ScreenState.Access,
  /** Invite the person to retry after account setup. */
  Applying: 'applying',
} as const;

/** The directory reads its first page immediately. */
export type DirectoryState = Exclude<
  typeof MemberSearch[keyof typeof MemberSearch], typeof MemberSearch.Idle
>;

/** The group panel reports access loss to its parent and never presents account setup. */
export type GroupSearchState = Exclude<
  typeof MemberSearch[keyof typeof MemberSearch],
  typeof MemberSearch.Access | typeof MemberSearch.Applying
>;
