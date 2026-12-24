/** @file Run the reviewed gateway on temporary test ports without loading an application. */
import { spawn } from 'node:child_process';

import { observeGateway, prepareGateway } from '../../src/admission/gateway.ts';
import type { GatewaySettings, RunningGateway } from '../../src/admission/gateway.types.ts';

/** Use the same routes and readiness checks as the installed service. Stop it after each test. */
export async function startTestGateway(settings: GatewaySettings): Promise<RunningGateway>
{
  const command = await prepareGateway(settings);
  const child = spawn(command.binary, command.arguments, command.options);
  return observeGateway(child, settings);
}
