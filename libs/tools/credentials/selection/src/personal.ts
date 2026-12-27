/** @file Check a selected account before an assistant can request the member's credential. */
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  ActivationReason,
  type connectionCreatedDataSchema,
} from '@opencrane/events-connections/accounts';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { personalProfileMetadataSchema } from '@opencrane/protocol/personal-connections';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import {
  connectionAccount,
  sameAccountIdentity,
  selectedProfileMatches,
} from '@opencrane/tools-credentials-profiles/account';
import { toolPolicyExpiryMs, toolPolicyFromRows } from '@opencrane/tools-review/choices';

import { selectedOAuth } from './oauth.ts';
import { profileAtSelection } from './profile-revision.ts';
import type { OAuthConfigurationLoader, SelectedProfile } from './selection.types.ts';

/** Hide the rejected credential and account details from the caller. */
export const personalUnavailable = 'Personal tool unavailable';

const profileStatus = personalProfileMetadataSchema.shape.status.enum;

/** Apply the same verified-account checks when choosing an account and using its key. */
export async function selectedPersonalAccount(
  rows: StoredEvent[],
  serverRows: StoredEvent[],
  selection: SelectedProfile,
  loadConfiguration?: OAuthConfigurationLoader,
  toolName?: string,
)
{
  const profile = foldConnection(rows);
  const saved = profile.data;
  if (saved?.activation.reason === ActivationReason.OAuthConfirmed) {
    return selectedOAuth(rows, serverRows, selection, loadConfiguration, toolName);
  }
  const verification = saved?.activation.verification;
  if (!saved || !verification || profile.status !== profileStatus.saved_unverified ||
      !selectedProfileMatches(saved, selection)) {
    return null;
  }
  const original = profileAtSelection(rows, selection.profileRevision);
  const originalAccount = original.data && connectionAccount(original.data.activation);
  if (original.sequence !== selection.profileRevision || !originalAccount ||
      !sameAccountIdentity(verification.account, originalAccount)) {
    return null;
  }
  const policy = toolPolicyFromRows(serverRows);
  if (!matchesReviewedIdentity(policy, verification, toolName)) {
    return null;
  }
  /** Key verification has no operator OAuth settings to recheck before release. */
  function configurationCurrent()
  {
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
type BearerActivation = Exclude<Activation, { reason: typeof ActivationReason.OAuthConfirmed }>;
type Verification = NonNullable<BearerActivation['verification']>;

/** Require the reviewed identity operation and any requested tool to remain eligible. */
function matchesReviewedIdentity(policy: Policy, verification: Verification, toolName?: string)
{
  /** Only the same free, read-only operation can confirm this account. */
  function identityMatches(tool: Policy['tools'][number])
  {
    return tool.name === verification.toolName && tool.revision === verification.toolRevision &&
      tool.readOnly && tool.reviewed && tool.costCents === 0;
  }
  /** A blocked tool cannot use the profile even while the identity review is current. */
  function toolMatches(tool: Policy['tools'][number])
  {
    return tool.name === toolName && tool.reviewed && tool.mode !== ToolMode.Block;
  }
  return policy.published && policy.accountMode === ToolAccountMode.Personal &&
    policy.identityTool === verification.toolName && policy.tools.some(identityMatches) &&
    (toolName === undefined || policy.tools.some(toolMatches));
}
