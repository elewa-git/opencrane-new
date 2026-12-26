/** @file Match the member's selected profile to the personal account and tool they may use. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import type { connectionSelectedDataSchema } from '@opencrane/events-connections/profiles';
import type { z } from 'zod';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import {
  connectionAccount, sameAccountIdentity, selectedProfileMatches,
} from '@opencrane/tools-credentials-profiles/account';
import { selectedOAuth, type OAuthConfigurationLoader } from './oauth.ts';
import { toolPolicyFromRows, toolPolicyExpiryMs } from '@opencrane/tools-review/choices';

type Selection = Extract<z.infer<typeof connectionSelectedDataSchema>, { action: 'select' }>;

export interface PersonalToolContext {
  requesterId: string;
  serverId: string;
  connectionId: string;
  profileId: string;
  profileRevision: number;
  selectionRevision: number;
  generation: number;
  policyRevision: number;
  accountDigest: string;
  scopeDigest: string;
  accountLabel: string;
  expiresAt: number;
}

/** Apply the same verified-account checks when choosing an account and using its key. */
export async function selectedPersonalAccount(rows: StoredEvent[], serverRows: StoredEvent[],
  selection: Selection, loadConfiguration?: OAuthConfigurationLoader, toolName?: string) {
  const profile = foldConnection(rows);
  const saved = profile.data;
  if (saved?.activation.reason === 'oauth_confirmed') {
    return selectedOAuth(rows, serverRows, selection, loadConfiguration, toolName);
  }
  const verification = saved?.activation.verification;
  if (!saved || !verification || profile.status !== 'saved_unverified' ||
      !selectedProfileMatches(saved, selection)) {
    return null;
  }
  function beforeChoice(row: StoredEvent) {
    return row.sequence <= selection.profileRevision;
  }
  const originalRows = rows.filter(beforeChoice);
  const original = foldConnection(originalRows);
  const originalAccount = original.data && connectionAccount(original.data.activation);
  if (original.sequence !== selection.profileRevision || !originalAccount ||
      !sameAccountIdentity(verification.account, originalAccount)) {
    return null;
  }
  const policy = toolPolicyFromRows(serverRows);
  if (!matchesReviewedIdentity(policy, verification, toolName)) {
    return null;
  }
  function configurationCurrent() {
    return Promise.resolve(true);
  }
  return {
    generation: saved.activation.generation,
    profileRevision: profile.sequence,
    expiresAt: Math.min(verification.account.expiresAt, toolPolicyExpiryMs(policy.expiresAt)),
    configurationCurrent,
  };
}

type Policy = ReturnType<typeof toolPolicyFromRows>;
type Activation = NonNullable<z.infer<typeof connectionCreatedDataSchema>['activation']>;
type BearerActivation = Exclude<Activation, { reason: 'oauth_confirmed' }>;
type Verification = NonNullable<BearerActivation['verification']>;

function matchesReviewedIdentity(policy: Policy, verification: Verification, toolName?: string) {
  function identityMatches(tool: Policy['tools'][number]) {
    return tool.name === verification.toolName && tool.revision === verification.toolRevision &&
      tool.readOnly && tool.reviewed && tool.costCents === 0;
  }
  function toolMatches(tool: Policy['tools'][number]) {
    return tool.name === toolName && tool.reviewed && tool.mode !== 'block';
  }
  return policy.published && policy.accountMode === 'personal' &&
    policy.identityTool === verification.toolName && policy.tools.some(identityMatches) &&
    (toolName === undefined || policy.tools.some(toolMatches));
}
