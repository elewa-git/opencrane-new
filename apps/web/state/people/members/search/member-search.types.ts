/** @file Distinguish a member page from an access delay or a failed search. */

import type { z } from 'zod';
import { memberAccessApplyingSchema, type memberDirectorySchema } from '@opencrane/protocol';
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
