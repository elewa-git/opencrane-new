/** @file Receive approved tool calls on a gateway port that cannot grant permission. */
import { once } from 'node:events';
import { createServer } from 'node:http';

import { closeServices } from '@opencrane/models-lifecycle/shutdown';
import type { CheckCataloguePage } from '@opencrane/tools-catalogue-approval/reference.types';
import { memoryPreparation } from '@opencrane/tools-dispatch/memory';
import type { ToolListener } from '@opencrane/models-decisions-contracts';
import { mcpDispatch } from '@opencrane/models/mcp-dispatch';
import type { McpDispatchOptions, ToolDispatchServices } from '@opencrane/tools-mcp-dispatch/types';

import { startDiscovery } from './discovery/main.ts';

/** Keep the tool receiver private to the gateway's network namespace. */
const loopback = '127.0.0.1';

/**
 * Bind the tool receiver only on the assigned port. Fail startup if another service owns it.
 * Tests can request port zero when the operating system may choose the address.
 */
export async function startToolListener(
  actor: ToolDispatchServices, port: number, approve: CheckCataloguePage, options?: McpDispatchOptions,
): Promise<ToolListener>
{
  const { permits: issuer, receive, personalPreparation } = mcpDispatch(actor, options);
  const preparationRoute = memoryPreparation(options?.routes ?? []);
  const permits = { ...issuer, preparationRoute };
  const server = createServer(receive);
  server.listen(port, loopback);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
  {
    await server[Symbol.asyncDispose]();
    throw new Error('The gateway could not bind its tool listener');
  }

  /** Stop accepting requests and disconnect any unfinished uploads. */
  async function stopReceiver(): Promise<void>
  {
    const closed = server[Symbol.asyncDispose]();
    server.closeAllConnections();
    await closed;
  }

  /** Release the permit socket if the installation agent cannot start. */
  async function startInstaller()
  {
    try
    {
      const access = { approve, network: options?.remoteNetwork ?? {} };
      return await startDiscovery(actor.store, actor.silo, access);
    }
    catch (error)
    {
      await stopReceiver();
      throw error;
    }
  }

  const installer = await startInstaller();
  let closing: Promise<void> | undefined;

  /** Finish both tasks before the leader releases the silo event store. */
  async function stopTools(): Promise<void>
  {
    const shutdown = [stopReceiver, installer.close];
    await closeServices(shutdown);
  }

  /** Let concurrent shutdown requests wait for the same cleanup. */
  function close(): Promise<void>
  {
    closing ??= stopTools();
    return closing;
  }

  return { url: `http://${loopback}:${address.port}`, permits, personalPreparation, close };
}
