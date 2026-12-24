/** @file Pass a removal selection and its keyboard target to the group page. */

import type { GroupRow } from '@opencrane/protocol';

/** Ask the parent to review a removal and remember where to return focus. */
export type RemoveRequested = {
  /** Identify the membership the administrator selected. */
  member: GroupRow['members'][number];
  /** Return focus to this button after closing the review. */
  opener: HTMLButtonElement;
};
