/** @file Select background jobs in the same order at startup and during upgrades. */
import { HandlerQueue, type HandlerName } from '@opencrane/events/handlers';

/** Select the configured reactions in order, using the worker's cleanup check when supplied. */
export function dispatcherHandlerNames(
  env: NodeJS.ProcessEnv,
  connectionCleanupAvailable = Boolean(env['CONNECTION_CUSTODY_FILE']?.trim()),
): HandlerName[]
{
  const names: HandlerName[] = [
    HandlerQueue.UpdateOpenFga,
    HandlerQueue.SeedOwnership,
    HandlerQueue.ConfirmOwnership,
    HandlerQueue.SeedModelGrants,
    HandlerQueue.CheckHostedImage,
    HandlerQueue.PrepareGatewayConfiguration,
    HandlerQueue.SeedProviderDefault,
    HandlerQueue.CreateAssistant,
    HandlerQueue.ClaimComputer,
    HandlerQueue.CleanupDeparture,
    HandlerQueue.StopBudgetTurns,
    HandlerQueue.CompleteWelcome,
  ];
  if (env['PERSONAL_KEY_DIRECTORY']?.trim()) {
    names.push(HandlerQueue.PreparePersonalKey);
  }
  if (connectionCleanupAvailable) {
    names.push(HandlerQueue.CleanupConnection);
  }
  if (env['MEMORY_KEY_DIRECTORY']?.trim()) {
    names.push(HandlerQueue.CleanupMemory);
  }
  if (env['BUDGET_SETTLEMENT_URL']?.trim())
    names.push(HandlerQueue.SettleBudget);
  if (env['GATEWAY_MAINTENANCE_URL']?.trim())
    names.push(HandlerQueue.PrepareMemory);
  if (env['MCP_KUBE_NAMESPACE']?.trim()) {
    names.push(HandlerQueue.StopMcpInstance);
  }
  return names;
}
