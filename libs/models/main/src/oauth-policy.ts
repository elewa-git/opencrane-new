import type { ToolPolicy } from '@opencrane/protocol/integrations';
import { isToolReviewCurrent } from '@opencrane/projections/tool-policy';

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
