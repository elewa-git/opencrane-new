/** @file Check whether a saved account still matches the reviewed tool permissions. */
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import { isToolReviewCurrent } from '@opencrane/projections-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

type AccountOwner = typeof ConnectionOwner[keyof typeof ConnectionOwner];

/** Keep personal consent after a failed check recovers the same reviewed tools. */
export function oauthPolicyCurrent(
  policy: ToolPolicy,
  revision: number,
  purpose: AccountOwner = ConnectionOwner.Personal,
): boolean
{
  if (policy.policyRevision === revision)
    return true;
  if (purpose !== ConnectionOwner.Personal)
    return false;
  if (policy.publicationRevision !== revision)
    return false;
  return isToolReviewCurrent(policy);
}
