/**
 * @file Wire the gateway, its relay listener and Approver into the current budget leader.
 * Leave each application in charge of its own sockets.
 */

import type { GatewayCommandRoutes } from '@opencrane/models/decision-operations.types';
import { toolDispatchServices } from '@opencrane/models/mcp-dispatch';
import { closeServices } from '@opencrane/models-lifecycle/shutdown';

import type { Db } from '@opencrane/projections/db';
import { keyCheckTls } from '@opencrane/tools-credentials-verification/tls';

import { gatewayIdentity } from '../../apps/agent-gateway/src/credentials/identity.ts';
import { startKeyChecks } from '../../apps/agent-gateway/src/credentials/listener.ts';
import { startCommands } from '../../apps/agent-gateway/src/commands/listener.ts';
import { startMaintenance } from '../../apps/agent-gateway/src/maintenance-listener.ts';
import { startDecision } from '../../apps/approver/src/main.ts';
import { runBudget } from '../../apps/budget/src/main.ts';
import { startSettlement } from '../../apps/budget/src/settlement.ts';
import { runPrivateServices } from '../../apps/server/src/models-main.ts';

import type {
  ApproverServices, PrepareListeners, PrivateListeners, StartListeners,
} from '../../apps/server/src/models/launch/models-main.types.ts';

import { gatewayApproval } from './private-approval.ts';
import {
  gatewayServices, installedApproverSettings, installedCommandRoutes, prepareGatewayTools,
} from './private-gateway.ts';

type OpenTools = Awaited<ReturnType<typeof prepareGatewayTools>>;

/** Accept private key checks only when the installation has assigned its Gateway port. */
async function keyListener(services: ApproverServices)
{
  const approve = await gatewayApproval(
    process.env, process.argv, services.actor.store, services.binding,
  );
  const setting = process.env['GATEWAY_KEY_CHECK_PORT'];
  if (setting === undefined)
    return undefined;
  const port = Number(setting);
  if (!Number.isInteger(port) || port < 1)
    throw new Error('Personal key checks need a dedicated Gateway port');

  const tls = await keyCheckTls(process.env);
  const verify = gatewayIdentity(approve, services.dispatchOptions.remoteNetwork);
  return startKeyChecks(port, tls, verify);
}

/** Keep tool delivery in Agent Gateway and supply only permission checks to Approver. */
async function startGatewayListeners(
  services: ApproverServices, routes: GatewayCommandRoutes, openTools: OpenTools,
): Promise<PrivateListeners>
{
  const port = Number(process.env['TOOL_DISPATCH_PORT']);
  if (!Number.isInteger(port) || port < 1)
    throw new Error('Tool dispatch needs a dedicated port');

  const maintenancePort = Number(process.env['GATEWAY_MAINTENANCE_PORT']);
  if (!Number.isInteger(maintenancePort) || maintenancePort < 1)
    throw new Error('Memory preparation needs a dedicated gateway port');

  const commandPort = Number(process.env['GATEWAY_COMMAND_PORT']);
  if (!Number.isInteger(commandPort) || commandPort < 1)
    throw new Error('Signed commands need a dedicated gateway port');

  const { maintenancePrepare, dispatchOptions } = services;
  const toolServices = toolDispatchServices(services.actor);
  const tools = await openTools(toolServices, port, dispatchOptions);
  const stop = [tools.close];
  try
  {
    const keys = await keyListener(services);
    if (keys)
      stop.unshift(keys.close);
    const memory = await startMaintenance(maintenancePrepare, maintenancePort);
    stop.unshift(memory.close);
    const commands = await startCommands(routes, commandPort);
    stop.unshift(commands.close);
    const settings = installedApproverSettings(services, tools);
    const decision = await startDecision(settings);
    stop.unshift(decision.close);

    /** Stop issuing new permits and release the tool port even if Approver fails to stop. */
    async function close(): Promise<void>
    {
      await closeServices(stop);
    }

    return { ...decision, dispatchUrl: tools.url, close };
  }
  catch (error)
  {
    await closeServices(stop);
    throw error;
  }
}

/**
 * Bind Budget first so a failed port assignment cannot leave a working gateway.
 * Finish all settlement work before the process releases its writer lease.
 */
async function startListeners(openTools: OpenTools, services: ApproverServices,
  locked: Db): Promise<PrivateListeners>
{
  const port = Number(process.env['BUDGET_SETTLEMENT_PORT']);
  const budget = await startSettlement(services.actor, port);
  try
  {
    const routes = installedCommandRoutes(services, locked, services.dispatchOptions.childStart);
    const gateway = await startGatewayListeners(services, routes, openTools);

    /** Close Budget even if Agent Gateway or Approver fails during shutdown. */
    async function close(): Promise<void>
    {
      try
      {
        await gateway.close();
      }
      finally
      {
        await budget.close();
      }
    }

    return { ...gateway, close };
  }
  catch (error)
  {
    await budget.close();
    throw error;
  }
}

/** Prepare credentials before starting relays. Give Server only the bound startup operation. */
async function prepareListeners(...dependencies: Parameters<PrepareListeners>): Promise<StartListeners>
{
  const openTools = await prepareGatewayTools(...dependencies);
  return startListeners.bind(undefined, openTools);
}

await runPrivateServices(prepareListeners, gatewayServices, runBudget);
