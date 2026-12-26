/** @file Compare the selected OAuth profile with the operator's current configuration and scopes. */
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { ActivationReason } from '@opencrane/events-connections/accounts';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import {
  oauthConfigurationDigest,
  oauthConfigurationSchema,
} from '@opencrane/tools-credentials-oauth/configuration';
import { oauthPolicyCurrent } from '@opencrane/tools-credentials-oauth/policy';
import {
  sameAccountIdentity,
  selectedProfileMatches,
} from '@opencrane/tools-credentials-profiles/account';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';

import { profileAtSelection } from './profile-revision.ts';
import type { OAuthConfigurationLoader, SelectedProfile } from './selection.types.ts';

/** Keep the operator's private settings out of the error returned to a caller. */
const configurationUnavailable = 'Selection configuration unavailable';

/** Signal that Server cannot establish which OAuth configuration applies to this selection. */
export class SelectionConfigurationUnavailable extends Error
{
}

/** Check saved account evidence only. No result from here permits a credential release. */
export async function selectedOAuth(
  rows: StoredEvent[],
  serverRows: StoredEvent[],
  selection: SelectedProfile,
  loadConfiguration?: OAuthConfigurationLoader,
  toolName?: string,
)
{
  const current = foldConnection(rows);
  const original = profileAtSelection(rows, selection.profileRevision);
  const account = matchingAccount(current, original, selection);
  if (!loadConfiguration || !account) {
    return null;
  }
  const configuration = await configurationFor(loadConfiguration, selection.serverId);
  const configurationDigest = oauthConfigurationDigest(configuration);
  const policy = toolPolicyFromRows(serverRows);
  if (configurationDigest !== account.configurationDigest ||
      configuration.serverId !== selection.serverId ||
      configuration.connectionId !== selection.connectionId ||
      !oauthPolicyCurrent(policy, configuration.policyRevision) ||
      configuration.endpointDigest !== account.endpointDigest ||
      configuration.issuer !== account.account.issuer ||
      !hasScopes(account.account.scopes, configuration.protocolScopes)) {
    return null;
  }
  if (toolName !== undefined && !toolEligible(policy, configuration, account.account.scopes, toolName)) {
    return null;
  }
  const loader = loadConfiguration;
  /** Reject a settings change between selecting an account and releasing a credential. */
  async function configurationCurrent()
  {
    const parsed = await configurationFor(loader, selection.serverId);
    return oauthConfigurationDigest(parsed) === configurationDigest;
  }
  return { refreshable: account.refreshable === true, generation: account.generation,
    profileRevision: current.sequence,
    expiresAt: account.account.expiresAt, configurationCurrent };
}

/** Allow a renewal only while the original account and its configuration still match. */
function matchingAccount(current: ReturnType<typeof foldConnection>,
  original: ReturnType<typeof foldConnection>, selection: SelectedProfile)
{
  const saved = current.data;
  // Refuse the old access token while a refresh is unfinished, including after provider refusal.
  if (!saved || current.refreshAttempt || saved.activation.reason !== ActivationReason.OAuthConfirmed) {
    return null;
  }
  const account = saved.activation;
  const chosen = original.data?.activation;
  if (chosen?.reason !== ActivationReason.OAuthConfirmed) {
    return null;
  }
  if (original.sequence !== selection.profileRevision || !selectedProfileMatches(saved, selection) ||
      !sameAccountIdentity(account.account, chosen.account) ||
      account.configurationDigest !== chosen.configurationDigest) {
    return null;
  }
  return account;
}

/** Check the requested tool against the current review and every required OAuth scope. */
function toolEligible(policy: ReturnType<typeof toolPolicyFromRows>,
  configuration: z.infer<typeof oauthConfigurationSchema>, granted: string[], toolName: string)
{
  /** Match the requested operation by its exact registered name. */
  function namedTool(tool: Pick<typeof policy.tools[number], 'name'>)
  {
    return tool.name === toolName;
  }
  const tool = policy.tools.find(namedTool);
  const required = configuration.toolScopes[toolName];
  return tool?.reviewed && tool.mode !== ToolMode.Block && required && hasScopes(granted, required);
}

/**
 * Validate the saved OAuth settings and hide configuration values when loading or parsing fails.
 */
async function configurationFor(load: OAuthConfigurationLoader, serverId: string)
{
  try {
    const candidate = await load(serverId);
    return oauthConfigurationSchema.parse(candidate);
  } catch {
    // The loader or parser can include private settings in its error and cause.
    throw new SelectionConfigurationUnavailable(configurationUnavailable);
  }
}

/** Accept additional scopes only when none of the required scopes is missing. */
function hasScopes(granted: string[], required: string[])
{
  for (const scope of required) {
    if (!granted.includes(scope)) {
      return false;
    }
  }
  return true;
}
