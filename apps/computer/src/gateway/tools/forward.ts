/** @file Forward a tool call to Agent Gateway and return one outcome on the original connection. */
import { request, type IncomingMessage } from 'node:http';

import { retainForRetry } from '../../turns/approval-holds.ts';
import { hasGatewayRefusalMarker } from '../model-refusals.ts';
import {
  MAX_REQUEST_BYTES, McpMethod, VERSION, refusalText, requestedApproval, toolError,
} from './messages.ts';
import type { ProxyGrant, ToolApproval, ToolExchange } from './proxy.types.ts';

const noApproval = '';
const gatewayTimeoutMs = 120_000;
const UNCONFIRMED = 'The tool did not confirm a result. It may have received the request. '
  + 'OpenCrane will not send it again.';

/** Only a marked refusal can open an approval. A failed approved call may be retained once. */
function reply(
  exchange: ToolExchange,
  approval: ToolApproval,
  upstream: IncomingMessage,
  bytes: Buffer,
): typeof retainForRetry | undefined
{
  const { response, id } = exchange;
  const status = upstream.statusCode;
  if (status === 200)
  {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(bytes);
    return;
  }
  if ((status === 402 || status === 403) && hasGatewayRefusalMarker(upstream))
  {
    const approvalId = requestedApproval(status, bytes);
    if (typeof approval === 'function' && approvalId)
      approval(approvalId);
    else
      toolError(response, id, refusalText(bytes));
    return;
  }
  if (status === 503 && typeof approval !== 'function' && approval.keepFailedAttempt())
    return retainForRetry;
  toolError(response, id, UNCONFIRMED);
  return undefined;
}

/** Forward one tool request using the current turn credentials. */
export function forward(
  exchange: ToolExchange,
  grant: ProxyGrant,
  raw: Buffer,
  approval: ToolApproval,
)
{
  const { incoming, response, gateway, selection, id, requests } = exchange;
  const { server, thread } = selection;
  const approved = typeof approval === 'function' ? undefined : approval;

  /** Open the request to the gateway. */
  function send(resolve: (outcome?: typeof retainForRetry) => void)
  {
    let settled = false;
    /** Close the request on a forwarding failure. */
    function failed()
    {
      if (settled)
        return;
      settled = true;
      toolError(response, id, UNCONFIRMED);
      resolve();
    }
    /** Read the gateway reply and handle any pending approval. */
    function receive(upstream: IncomingMessage)
    {
      const chunks: Buffer[] = [];
      let length = 0;
      /** Collect the bounded response bytes. */
      function collect(chunk: Buffer)
      {
        length += chunk.length;
        if (length > MAX_REQUEST_BYTES) {
          failed();
          upstream.destroy();
          return;
        }
        chunks.push(chunk);
      }
      /** Complete the original request or retain it for approval. */
      function end()
      {
        if (settled)
          return;
        settled = true;
        if (response.destroyed || response.writableEnded) {
          resolve();
          return;
        }
        const bytes = Buffer.concat(chunks);
        resolve(reply(exchange, approval, upstream, bytes));
      }
      upstream.on('data', collect);
      upstream.on('end', end);
      upstream.on('error', failed);
    }
    const headers = { authorization: `Bearer ${grant.computer}`, 'x-turn-token': grant.token,
      'session-id': thread, 'content-type': 'application/json', accept: 'application/json',
      'mcp-protocol-version': VERSION, 'mcp-method': McpMethod.Call,
      'mcp-name': String(incoming.headers['mcp-name']),
      'x-opencrane-approval-id': approved?.approvalId ?? noApproval,
      'x-opencrane-tool-mode': server.modes[String(incoming.headers['mcp-name'])] };
    const path = `/mcp/${server.serverId}/${server.connectionId}`;
    const outgoing = request(`${gateway}${path}`, { method: 'POST', headers }, receive);
    /** Cancel an overdue gateway call. */
    function timedOut()
    {
      outgoing.destroy();
    }
    requests.track(grant.turnId, outgoing, response);
    outgoing.setTimeout(gatewayTimeoutMs, timedOut);
    outgoing.on('error', failed);
    // Preserve number text and every metadata field reviewed by the decision service.
    outgoing.end(raw);
  }
  return new Promise<void | typeof retainForRetry>(send);
}
