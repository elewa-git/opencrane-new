import type { HandlerName } from "@opencrane/events";
import { handlerWorkerConcurrency } from '@opencrane/handlers';

const dispatcherLockConnections = 1;
const queueOperationConnections = 4;

export function dispatcherPoolSize(env: NodeJS.ProcessEnv): number {
  const handlers = dispatcherHandlerNames(env);
  const reactionConnections = handlers.length * handlerWorkerConcurrency;
  // Allow every reaction to hold a transaction during external work. Keep room for
  // the lasting dispatcher lock, queue fetches, completion, maintenance and schedules.
  return reactionConnections + dispatcherLockConnections + queueOperationConnections;
}

// Keep the operator command and dispatcher on the same enabled handler list.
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
    names.push("cleanup-memory");
  }
  if (env["MODEL_DECISION_URL"]) {
    names.push("settle-budget");
    names.push("dream-memory");
  }
  if (env["MCP_KUBE_NAMESPACE"]?.trim()) {
    names.push("stop-mcp-instance");
  }
  return names;
}
