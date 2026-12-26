/** @file Supply the gateway operations used by the private launcher and its integration tests. */
import { remoteCatalogueWatch } from '../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts';
import { startGateway } from '../../apps/agent-gateway/src/main.ts';
import type { GatewayServices } from '../../apps/server/src/models/launch/models-main.types.ts';

/** Keep the running process and the check on its remote tool descriptions under one lease. */
export const gatewayServices = {
  startGateway,
  remoteCatalogueWatch,
} satisfies GatewayServices;
