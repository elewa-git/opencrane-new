/**
 * @file Check that a tool server's sign-in settings match what an administrator reviewed.
 *
 * Sign-in uses these answers before it creates any private values. Connection hints use them to
 * decide whether to offer sign-in at all.
 */
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import {
  scopesSchema as scopes, ConnectionOwner,
} from '@opencrane/events-connections/identifiers';
import type { Target } from '@opencrane/tools-accounts/options';
import { oauthRedirectUri } from '@opencrane/tools-accounts-oauth-provider/redirect';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionEndpointDigest } from '@opencrane/tools-credentials-registration/server';
import { remoteEndpoint } from '@opencrane/isolation-network-addresses';
import { toolPolicyFromRows, toolPolicyExpiryMs } from '@opencrane/tools-review/choices';
import { oauthPolicyCurrent } from '@opencrane/tools-credentials-oauth/policy';

type Configuration = z.infer<typeof oauthConfigurationSchema>;

/** Refuse an address that changes when checked. */
function exactHttps(value: string) {
  const parsed = remoteEndpoint(value);
  if (parsed.href !== value) {
    throw new Error('OAuth configuration invalid');
  }
}

/** Ask only for protocol permissions and those needed by enabled, reviewed tools. */
function requiredScopes(configuration: z.infer<typeof oauthConfigurationSchema>,
  policy: ReturnType<typeof toolPolicyFromRows>)
{
  const required = new Set(configuration.protocolScopes);
  for (const tool of policy.tools) {
    if (tool.mode === ToolMode.Block) {
      continue;
    }
    const declared = configuration.toolScopes[tool.name];
    if (!tool.reviewed || !declared) {
      throw new Error('OAuth configuration invalid');
    }
    for (const value of declared) {
      required.add(value);
    }
  }
  const result = [...required];
  result.sort();
  return scopes.parse(result);
}

/**
 * Request permissions only for the reviewed endpoint, connection and account type. Refuse invalid
 * consent or return addresses.
 */
export function reviewedOAuthScopes(configuration: z.infer<typeof oauthConfigurationSchema>,
  policy: ReturnType<typeof toolPolicyFromRows>, endpointDigest: string | undefined,
  purpose: typeof ConnectionOwner.Personal | typeof ConnectionOwner.Company)
{
  if (configuration.serverId !== policy.serverId || configuration.connectionId !== policy.connectionId ||
      configuration.endpointDigest !== endpointDigest ||
      !oauthPolicyCurrent(policy, configuration.policyRevision, purpose)) {
    return undefined;
  }
  try {
    exactHttps(configuration.issuer);
    exactHttps(configuration.consentEndpoint);
    oauthRedirectUri(configuration.redirectUri);
    return requiredScopes(configuration, policy);
  } catch {
    return undefined;
  }
}

/** Accept only the registered server, connection and callback with identity checks enabled. */
export function matchesOAuthSetup(settings: Configuration, target: Target, redirectUri: string):
  settings is Configuration & { tokenEndpoint: string } {
  if (!settings.tokenEndpoint) return false;
  try {
    remoteEndpoint(settings.tokenEndpoint);
  } catch {
    return false;
  }
  return settings.serverId === target.serverId && settings.connectionId === target.connectionId
    && settings.redirectUri === redirectUri && Boolean(settings.identityVerification);
}

/** Check the current registration and review without preparing credentials or contacting the provider. */
export function personalOAuthConfigured(configuration: z.infer<typeof oauthConfigurationSchema>,
  state: { policy: ReturnType<typeof toolPolicyFromRows>; registration: StoredEvent | undefined })
{
  const { policy, registration } = state;
  const endpointDigest = connectionEndpointDigest(registration);
  return policy.accountMode === ToolAccountMode.Personal && policy.published && Boolean(policy.identityTool)
    && Date.now() < toolPolicyExpiryMs(policy.expiresAt)
    && reviewedOAuthScopes(configuration, policy, endpointDigest, ConnectionOwner.Personal) !== undefined;
}
