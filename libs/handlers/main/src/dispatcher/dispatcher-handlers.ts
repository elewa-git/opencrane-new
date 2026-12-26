import { memoryCleanupQueue, type HandlerName } from "@opencrane/events/handlers";

// Keep the operator command and dispatcher on the same enabled handler list.
/** Select the configured reactions in order, using the worker's cleanup check when supplied. */
export function dispatcherHandlerNames(
  env: NodeJS.ProcessEnv,
  connectionCleanupAvailable = Boolean(env["CONNECTION_CUSTODY_FILE"]?.trim()),
): HandlerName[] {
  const names: HandlerName[] = ["update-openfga", "seed-ownership", "confirm-ownership", "seed-model-grants",
    "check-hosted-image",
    "prepare-gateway-configuration", "seed-provider-default", "create-assistant", "claim-computer",
    "cleanup-departure", "stop-budget-turns", "complete-welcome"];
  if (env["PERSONAL_KEY_DIRECTORY"]?.trim()) {
    names.push("prepare-personal-key");
  }
  if (connectionCleanupAvailable) {
    names.push("cleanup-connection");
  }
  if (env["MEMORY_KEY_DIRECTORY"]?.trim()) {
    names.push(memoryCleanupQueue);
  }
  if (env['BUDGET_SETTLEMENT_URL']?.trim())
    names.push('settle-budget');
  if (env['GATEWAY_MAINTENANCE_URL']?.trim())
    names.push('dream-memory');
  if (env["MCP_KUBE_NAMESPACE"]?.trim()) {
    names.push("stop-mcp-instance");
  }
  return names;
}
