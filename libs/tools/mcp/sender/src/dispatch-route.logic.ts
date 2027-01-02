/**
 * @file Decide where an approved tool call may go and how long its permit lasts.
 *
 * Agent Gateway asks these questions when it issues a permit. It checks an installed route again
 * just before sending. This file sends nothing itself.
 */
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import { maximumReleaseLifetimeMs } from '@opencrane/events-tools-credentials/values';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { memoryContextLifetimeMs } from '@opencrane/events-memory-catalogue';
import { personalUnavailable } from '@opencrane/tools-credentials-selection/personal';
import { isBuiltInMemory } from '@opencrane/tools-dispatch/memory';
import { toolRevisionHeader } from '@opencrane/tools-dispatch/route';
import { requireRemoteRevision } from '@opencrane/tools-remote/revision';
import { dispatchDigest as digest } from '@opencrane/tools-mcp-dispatch/request';
import type { McpDispatchOptions, Route } from '@opencrane/tools-mcp-dispatch/types';
import type { Policy } from './models/dispatch-policy.model.ts';

/** Limit a call with no personal credential or signed Memory pass to two seconds. */
const standardPermitLifetimeMs = 2_000;

/** Preserve the byte format used by saved approvals for the route and selected account. */
export function dispatchBindingDigest(route: Route, personal: Policy['personal'])
{
  const binding = JSON.stringify([route, personal]);
  return digest(binding);
}

/** Require a way to release the selected personal credential when a remote tool needs one. */
function remoteAccountAvailable(policy: Policy, hasCredentialDispatch: boolean)
{
  if (policy.policy.accountMode === ToolAccountMode.None)
    return true;
  return policy.policy.accountMode === ToolAccountMode.Personal && Boolean(policy.personal) &&
    hasCredentialDispatch;
}

/** Reject a call if the release names a different account or selection revision. */
export function requirePersonalRelease(policy: Policy,
  release: PersonalCredentialRelease | undefined)
{
  if (!policy.personal)
    return;
  if (!release || release.profileId !== policy.personal.profileId ||
      release.generation !== policy.personal.generation ||
      release.selectionRevision !== policy.personal.selectionRevision) {
    throw new Error(personalUnavailable);
  }
}

/** Reject an unregistered destination or one that cannot verify the approved revision. */
export function routeFor(serverId: string, connectionId: string,
  options: McpDispatchOptions | undefined)
{
  /** Match both identifiers so two connections to the same server stay separate. */
  function matches(route: Route)
  {
    return route.serverId === serverId && route.connectionId === connectionId;
  }
  options?.requireCatalogue?.(serverId);
  const route = options?.routes.find(matches);
  if (!route?.generation || !route.revisionHeader) {
    throw new Error('MCP atomic revision contract unavailable');
  }
  return route;
}

/** Require a published route with a revision check before issuing a permit. */
export function requireContract(policy: Policy, options: McpDispatchOptions | undefined): Route
{
  // Keep built-in memory on this path. Other hosted images still need image admission.
  const builtInMemory = isBuiltInMemory(policy.policy);
  if (policy.serverKind === ToolServerSource.Hosted && !builtInMemory) {
    throw new Error('Hosted image admission unavailable');
  }
  /** Check whether this policy refers to a route in the installed catalogue. */
  function configured(route: Route)
  {
    return route.serverId === policy.policy.serverId &&
      route.connectionId === policy.policy.connectionId;
  }
  if (!policy.personal && (options?.routes.some(configured) || builtInMemory)) {
    return routeFor(policy.policy.serverId!, policy.policy.connectionId!, options);
  }
  if (!policy.gatewayBinding || !policy.locator || policy.serverKind !== ToolServerSource.Remote ||
      !remoteAccountAvailable(policy, Boolean(options?.credentialDispatch))) {
    throw new Error('Remote MCP unavailable');
  }
  if (!options?.requireCatalogue) {
    throw new Error('MCP catalogue watch unavailable');
  }
  options.requireCatalogue(policy.policy.serverId!);
  requireRemoteRevision(policy.policy.catalogue?.discoverResult);
  return { serverId: policy.policy.serverId!, connectionId: policy.policy.connectionId!,
    upstream: '', locator: policy.locator, generation: String(policy.gatewayBinding.generation),
    revisionHeader: toolRevisionHeader };
}

/** Limit each permit according to the tool and the credential it needs. */
export function dispatchLifetimeMs(policy: Policy)
{
  if (isBuiltInMemory(policy.policy)) {
    return memoryContextLifetimeMs(policy.name);
  }
  if (policy.personal) {
    return maximumReleaseLifetimeMs;
  }
  return standardPermitLifetimeMs;
}
