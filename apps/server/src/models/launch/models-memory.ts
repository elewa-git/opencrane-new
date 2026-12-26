/** @file Read the fixed Memory destination when the silo starts. */
import { mcpDispatchRouteSchema, toolRevisionHeader } from '@opencrane/tools-dispatch/route';

/** Refuse incomplete Memory settings before installing the gateway route. */
export function memoryModelRoute(environment: NodeJS.ProcessEnv)
{
  const upstream = environment['MEMORY_MCP_UPSTREAM'];
  const generation = environment['MEMORY_MCP_GENERATION'];
  if (!upstream && !generation) {
    return undefined;
  }
  if (!upstream || !generation) {
    throw new Error('Memory delivery configuration incomplete');
  }
  const route = {
    serverId: 'memory',
    connectionId: 'server',
    upstream,
    generation,
    revisionHeader: toolRevisionHeader,
  };
  return mcpDispatchRouteSchema.parse(route);
}
