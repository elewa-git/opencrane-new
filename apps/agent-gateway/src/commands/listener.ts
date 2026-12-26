/** @file Bind signed service commands on the installation's private Agent Gateway port. */
import { gatewayCommands } from '@opencrane/models/gateway-commands';

import { startPrivateHttp } from '../private-http.ts';
import type { CommandSettings } from './listener.types.ts';

/** Keep commands separate from approval, dispatch, settlement and nightly Memory traffic. */
export function startCommands(settings: CommandSettings, port: number)
{
  const { actor, identity, binding, providers, ...handlers } = settings;
  const receive = gatewayCommands(actor, identity, binding, providers, handlers);
  return startPrivateHttp(port, receive);
}
