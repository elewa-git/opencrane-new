/** @file Send approved MCP requests to the local HTTP receiver selected by Agent Gateway. */
import { request, type IncomingMessage, type ServerResponse } from 'node:http';

import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';
import { toolCallMethod } from '@opencrane/protocol-tools-requests/call';
import { inventoryToolName, toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';
import { toolGenerationHeader, toolRevisionHeader } from '@opencrane/tools-dispatch/route';

import type { LocalPermit, LocalRoute } from './forward.types.ts';

/** Close an inactive socket without repeating a request that may already have run. */
const upstreamIdleTimeoutMs = 30_000;

/** Send a permitted request to its bound upstream once and stream the reply to the caller. */
export function forward(route: LocalRoute, permit: LocalPermit, body: string, res: ServerResponse,
  memoryContext?: string)
{
  const destination = new URL(`http://${route.upstream}`);
  const method = permit.memory?.method ?? toolCallMethod;
  const toolName = method === toolCallMethod ? permit.toolName : inventoryToolName;
  const headers = { 'content-type': 'application/json', accept: 'application/json',
    'mcp-protocol-version': toolProtocolVersion, 'mcp-method': method,
    'mcp-name': toolName, [DecisionRefusal.RequestIdHeader]: permit.requestId,
    [toolRevisionHeader]: permit.schemaDigest,
    [toolGenerationHeader]: route.generation!,
    ...(memoryContext ? { 'x-memory-context': memoryContext } : {}) };
  const transport = { method: 'POST', headers };
  destination.pathname = `/mcp/${route.serverId}/${route.connectionId}`;
  /** Return the tool response without allowing it to set a Gateway decision header. */
  function receive(upstream: IncomingMessage)
  {
    const replyHeaders = { ...upstream.headers };
    delete replyHeaders[DecisionRefusal.DecisionHeader];
    res.writeHead(upstream.statusCode ?? 502, replyHeaders);
    upstream.on('error', failed);
    upstream.pipe(res);
  }
  // Require the backend to check both preconditions atomically before executing the tool.
  // Never follow a redirect or retry a call whose outcome may be unknown.
  const upstream = request(destination, transport, receive);
  /** Report a failed upstream once. Close a partial reply instead of sending new headers. */
  function failed()
  {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(504);
    res.end();
  }
  /** Close a stalled connection without repeating a call that may have reached the tool. */
  function timedOut()
  {
    upstream.destroy();
  }
  upstream.setTimeout(upstreamIdleTimeoutMs, timedOut);
  upstream.on('error', failed);
  upstream.end(body);
}
