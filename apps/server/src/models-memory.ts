import { mcpDispatchRouteSchema } from '@opencrane/models';

export function memoryModelRoute(environment: NodeJS.ProcessEnv) {
  const upstream = environment['MEMORY_MCP_UPSTREAM'];
  const generation = environment['MEMORY_MCP_GENERATION'];
  if (!upstream && !generation) {
    return undefined;
  }
  if (!upstream || !generation) {
    throw new Error('Memory delivery configuration incomplete');
  }
  const route = { serverId: 'memory', connectionId: 'server',
    upstream, generation, revisionHeader: 'x-opencrane-mcp-revision' };
  return mcpDispatchRouteSchema.parse(route);
}
