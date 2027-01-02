/** @file Bind signed service commands on the installation's private Agent Gateway port. */
import type { GatewayCommandRoutes } from '@opencrane/models-decisions-commands/types';
import { gatewayCommands } from '@opencrane/models-gateway-service-commands';

import { startPrivateHttp } from '../private-http.ts';

/** Keep commands separate from approval, dispatch, settlement and nightly Memory traffic. */
export function startCommands(routes: GatewayCommandRoutes, port: number)
{
  const receive = gatewayCommands(routes);
  return startPrivateHttp(port, receive);
}
