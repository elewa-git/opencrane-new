/** @file Bind a signed Memory preparation to the local destination selected by Agent Gateway. */
import { z } from 'zod';

import { rememberPreparationMs } from '@opencrane/events-memory-catalogue';
import {
  MemoryTool, memoryPolicyConnectionId, memoryPolicyServerId,
} from '@opencrane/events-memory-recall/server';
import { toolCallMethod } from '@opencrane/protocol-tools-requests/call';
import { toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';

import { mcpDispatchRouteSchema } from './route.ts';

type Route = z.infer<typeof mcpDispatchRouteSchema>;
/** A policy without a published destination can have either identifier unset. */
type Destination = {
  serverId: Route['serverId'] | null;
  connectionId: Route['connectionId'] | null;
};
type Operation = typeof MemoryTool[keyof typeof MemoryTool];

const preparationReply = z.strictObject({ preparationId: z.uuid(), inputGeneration: z.string() });
const historyReadMs = 10_000;
const unavailable = 'Memory preparation unavailable';

/** Exclude other tools, including a connection that shares only the server name. */
export function isBuiltInMemory(route: Destination)
{
  return route.serverId === memoryPolicyServerId && route.connectionId === memoryPolicyConnectionId;
}

/** Read the current route for each call and keep its generation and destination together. */
export function memoryPreparation(routes: readonly Route[])
{
  /** Bind the address before Approver signs the generation. Refuse remote locators. */
  function preparationRoute()
  {
    const selected = routes.find(isBuiltInMemory);
    if (!selected?.generation)
      throw new Error(unavailable);
    const { upstream } = mcpDispatchRouteSchema.parse(selected);
    const address = `http://${upstream}/mcp/memory/server/prepare`;

    /** Send only the signed request to this receiver. Never forward a credential on a redirect. */
    async function send(operation: Operation, body: string, credential: string)
    {
      const headers = {
        'content-type': 'application/json',
        'mcp-method': toolCallMethod,
        'mcp-name': operation,
        'mcp-protocol-version': toolProtocolVersion,
        'x-memory-context': credential,
      };
      const timeout = operation === MemoryTool.Remember ? rememberPreparationMs : historyReadMs;
      const signal = AbortSignal.timeout(timeout);
      const request: RequestInit = { method: 'POST', headers, body, signal, redirect: 'error' };
      const response = await fetch(address, request);
      if (!response.ok)
        throw new Error('Memory preparation refused');
      return preparationReply.parse(await response.json());
    }

    return { generation: selected.generation, send };
  }

  return preparationRoute;
}
