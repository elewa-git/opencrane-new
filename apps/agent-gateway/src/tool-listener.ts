/** @file Receive approved tool calls on a gateway port that cannot grant permission. */
import { once } from 'node:events';
import { createServer } from 'node:http';

import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { ToolListener } from '@opencrane/models/decision-types';
import { mcpDispatch } from '@opencrane/models/mcp-dispatch';
import type { McpDispatchOptions } from '@opencrane/models/mcp-dispatch.types';

const loopback = '127.0.0.1';
const automaticPort = 0;

/** Bind one permit store to one private listener for the lifetime of this gateway. */
export async function startToolListener(
  actor: BudgetActor, options?: McpDispatchOptions,
): Promise<ToolListener>
{
  const { permits, receive } = mcpDispatch(actor, options);
  const server = createServer(receive);
  server.listen(automaticPort, loopback);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
  {
    await server[Symbol.asyncDispose]();
    throw new Error('The gateway could not bind its tool listener');
  }

  /** Stop accepting requests before disconnecting any unfinished uploads. */
  async function close(): Promise<void>
  {
    if (!server.listening)
      return;
    const closed = server[Symbol.asyncDispose]();
    server.closeAllConnections();
    await closed;
  }

  return { url: `http://${loopback}:${address.port}`, permits, close };
}
