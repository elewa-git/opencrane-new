/** @file Check whether a saved account still matches the reviewed tool permissions. */
import type { ToolPolicy } from '@opencrane/protocol/integrations';
import { isToolReviewCurrent } from '@opencrane/projections/tool-policy';

/** Allow a recovered personal review only while its original publication is current. */
export function oauthPolicyCurrent(policy: ToolPolicy, revision: number,
  purpose: 'personal' | 'company' = 'personal') {
  if (policy.policyRevision === revision) {
    return true;
  }
  // Keep personal consent when a failed check recovers the same reviewed tools.
  // Real policy edits clear the saved publication revision and still require new settings.
  return purpose === 'personal' && policy.publicationRevision === revision &&
    isToolReviewCurrent(policy);
}
