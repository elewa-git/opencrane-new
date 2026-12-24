/** @file Supply the gateway operations used by the private launcher and its integration tests. */
import { remoteCatalogueWatch } from '@opencrane/tools-catalogue/remote-watch';

import { startGateway } from '../../apps/agent-gateway/src/main.ts';
import type { GatewayServices } from '../../apps/server/src/models-main.types.ts';

/** Keep the running process and the check on its remote tool descriptions under one lease. */
export const gatewayServices = {
  startGateway,
  remoteCatalogueWatch,
} satisfies GatewayServices;
