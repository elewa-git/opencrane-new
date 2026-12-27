/** @file Start the reviewed Agent Gateway process for this silo. */
import { spawn } from 'node:child_process';

import { observeGateway, prepareGateway } from '@opencrane/models-gateway-runtime/gateway-process';
import type { GatewaySettings, RunningGateway } from '@opencrane/models-gateway-runtime/types';

/** Start only after verification and give the leader control once both ports accept traffic. */
export async function startGateway(settings: GatewaySettings): Promise<RunningGateway>
{
  const command = await prepareGateway(settings);
  const child = spawn(command.binary, command.arguments, command.options);
  return observeGateway(child, settings);
}
