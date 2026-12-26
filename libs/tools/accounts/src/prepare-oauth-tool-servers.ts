import type { PreparePersonalOAuth } from '@opencrane/models/personal-mcp-dispatch.types';
import { createLogger } from '@opencrane/observability';

const logger = createLogger('bridge');

/** Keep the other servers available when a personal account cannot be renewed. */
export async function prepareOAuthToolServers(servers: { serverId: string }[], requesterId: string,
  prepare: PreparePersonalOAuth | undefined) {
  const availableServers: { serverId: string }[] = [];
  for (const server of servers) {
    try {
      await prepare?.(requesterId, server.serverId);
      availableServers.push(server);
    } catch (error) {
      // Omit only this server. Its failed renewal cannot authorise use of the old token.
      logger.error({ err: error, operation: 'chat.oauth_preparation', serverId: server.serverId },
        'Personal tool renewal unavailable; omitting this server');
    }
  }
  return availableServers;
}
