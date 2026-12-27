/** @file Supply the gateway operations used by the private launcher and its integration tests. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import type { ChildStartHandler } from '@opencrane/models/decision-operations.types';
import type { ToolListener } from '@opencrane/models/decision-types';
import { commandRoutes } from '@opencrane/models/gateway-commands';
import type { McpDispatchOptions, ToolDispatchServices } from '@opencrane/models/mcp-dispatch.types';
import type { Db, Query } from '@opencrane/projections/db';

import { personalDispatchOptions } from '../../apps/agent-gateway/src/credentials/personal-dispatch.ts';
import { startDiscovery as startInstaller } from '../../apps/agent-gateway/src/discovery/main.ts';
import { remoteCatalogueWatch as watchRemote } from '../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts';
import { startGateway } from '../../apps/agent-gateway/src/main.ts';
import { gatewayUsageReader } from '../../apps/agent-gateway/src/commands/usage-reader.ts';
import { startRelays } from '../../apps/agent-gateway/src/relay-listener.ts';
import { startToolListener as startTools } from '../../apps/agent-gateway/src/tool-listener.ts';
import { catalogueApproval } from '../../apps/approver/src/permissions/catalogue.ts';
import { spendingCommand } from '../../apps/budget/src/commands.ts';
import type {
  ApproverServices, GatewayServices, PrepareListeners,
} from '../../apps/server/src/models/launch/models-main.types.ts';

/** Pair the installation's network settings with its local, read-only Approver. */
export function catalogueAccess(store: EventStore, silo: string, network: RemoteNetwork)
{
  return { approve: catalogueApproval(store, silo), network };
}

/** Bind the Gateway refresh worker to the local Approver for the same silo and event store. */
function remoteCatalogueWatch(
  database: Query, store: EventStore, silo: string,
  requireLeader: () => Promise<void>, network: RemoteNetwork = {},
)
{
  const access = catalogueAccess(store, silo, network);
  return watchRemote(database, store, silo, requireLeader, access);
}

/** Give the isolated installation journey its own network and the local page check. */
export function startDiscovery(store: EventStore, silo: string, network: RemoteNetwork)
{
  const access = catalogueAccess(store, silo, network);
  return startInstaller(store, silo, access);
}

/** Supply the same read permission to first installation without exposing a public route. */
export function startToolListener(
  actor: ToolDispatchServices, port: number, options?: McpDispatchOptions,
)
{
  const approve = catalogueApproval(actor.store, actor.silo);
  return startTools(actor, port, approve, options);
}

/** Keep the selected credential reader private to one lease's Gateway listener. */
export async function prepareGatewayTools(...dependencies: Parameters<PrepareListeners>)
{
  const { credentialDispatch } = await personalDispatchOptions(...dependencies);

  /** Select each route and check explicitly. Only the installed store can enable personal calls. */
  function openTools(actor: ToolDispatchServices, port: number,
    options: ApproverServices['dispatchOptions'])
  {
    const { routes, requireLeader, acknowledged, requireCatalogue, remoteNetwork } = options;
    const selected: McpDispatchOptions = { routes, requireLeader };
    if (credentialDispatch)
      selected.credentialDispatch = credentialDispatch;
    if (remoteNetwork)
      selected.remoteNetwork = remoteNetwork;
    if (acknowledged)
      selected.acknowledged = acknowledged;
    if (requireCatalogue)
      selected.requireCatalogue = requireCatalogue;
    return startToolListener(actor, port, selected);
  }

  return openTools;
}

/** Supply the lease holder with startup and monitoring operations only. */
export const gatewayServices = {
  startGateway,
  gatewayUsageReader,
  startRelays,
  remoteCatalogueWatch,
} satisfies GatewayServices;

/** Give Gateway a bound spending operation and keep the original session inside Budget. */
export function installedCommandRoutes(
  services: Pick<ApproverServices, 'actor' | 'identity' | 'binding' | 'providers'>,
  locked: Db, childStart?: ChildStartHandler,
)
{
  const { actor, identity, binding, providers } = services;
  const keys = { issuer: identity.issuer, jwks: identity.jwks };
  const settings = { actor, identity: keys, binding, locked };
  const budget = spendingCommand(settings);
  const handlers = { budget, childStart };
  return commandRoutes(actor, identity, binding, providers, handlers);
}

/** Supply the installed permission listener after Gateway has opened the tool receiver. */
export function installedApproverSettings(
  approval: Pick<ApproverServices,
    'actor' | 'identity' | 'binding' | 'port' | 'providers' | 'egress'>,
  tools: ToolListener,
)
{
  const { actor, identity, binding, port, providers, egress } = approval;
  const { permits, personalPreparation } = tools;
  return { actor, identity, binding, port, providers, egress, permits, personalPreparation };
}
