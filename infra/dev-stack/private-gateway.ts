/** @file Supply the gateway operations used by the private launcher and its integration tests. */
import type { ChildStartHandler } from '@opencrane/models/decision-operations.types';
import type { ToolListener } from '@opencrane/models/decision-types';
import { commandRoutes } from '@opencrane/models/gateway-commands';
import type { Db } from '@opencrane/projections/db';

import { remoteCatalogueWatch } from '../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts';
import { startGateway } from '../../apps/agent-gateway/src/main.ts';
import { spendingCommand } from '../../apps/budget/src/commands.ts';
import type {
  ApproverServices, GatewayServices,
} from '../../apps/server/src/models/launch/models-main.types.ts';

/** Keep the running process and the check on its remote tool descriptions under one lease. */
export const gatewayServices = {
  startGateway,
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
