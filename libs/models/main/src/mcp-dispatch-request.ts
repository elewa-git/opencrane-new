/** @file Match a tool request to a single-use permit before choosing its destination. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { sha256Hex } from '@opencrane/events/digest';
import { ToolDispatchEvidence, ToolDispatchOutcome } from '@opencrane/events/tool-dispatch';
import { LoadedMemoryRefused, prepareRemote, type RemoteNetwork } from '@opencrane/isolation';

import { readBody } from './admission/decision-request-body.ts';
import type { PermitConsumer, Route } from './mcp-dispatch.types.ts';

/** Only a gateway request carrying an issued permit can use this private path. */
export const toolDispatchPrefix = '/dispatch/mcp/';

/** Consume the supplied permit before sending the approved bytes to the checked destination. */
type DeliverTool = (req: IncomingMessage, res: ServerResponse, body: string) => Promise<void>;

/** Keep the receiver independent of the permit issuer and the network adapter. */
export function toolReceiver(deliver: DeliverTool)
{
  /** Refuse unrelated paths before reading the body or consuming a permit. */
  function receive(req: IncomingMessage, res: ServerResponse): void
  {
    if (!req.url?.startsWith(toolDispatchPrefix))
    {
      res.writeHead(404);
      res.end();
      return;
    }
    void dispatchRequest(req, res, deliver);
  }

  return receive;
}

/** Pass the exact tool request to the dispatcher and return only a safe refusal on failure. */
async function dispatchRequest(req: IncomingMessage, res: ServerResponse,
  deliver: DeliverTool)
{
  try {
    const body = await readBody(req);
    await deliver(req, res, body);
  }
  catch (error)
  {
    res.setHeader('x-opencrane-decision', 'refused');
    res.writeHead(403);
    const refusal = error instanceof LoadedMemoryRefused ? { reason: error.message } : {};
    res.end(JSON.stringify(refusal));
  }
}

const callerCredentialHeaders = ['authorization', 'proxy-authorization', 'cookie',
  'x-api-key', 'x-opencrane-profile-id'];

/** Reject caller-supplied credentials before releasing a personal credential. */
function hasCallerCredentialHeaders(req: IncomingMessage)
{
  for (const name of callerCredentialHeaders)
  {
    if (req.headers[name] !== undefined)
      return true;
  }
  return false;
}

/** Bind the permit to the exact bytes of the approved request. */
export function dispatchDigest(body: string)
{
  return sha256Hex(body);
}

/** Remove the permit before checking expiry, ownership, body and request headers. */
export function consumePermit(req: IncomingMessage, body: string, state: PermitConsumer)
{
  const { pending, silo } = state;
  const token = req.headers['x-opencrane-mcp-permit'];
  const permit = typeof token === 'string' ? pending.get(token) : undefined;
  if (typeof token === 'string')
    pending.delete(token);
  // Consume even refused attempts, so neither errors nor lost replies cause a resend.
  if (!permit || permit.silo !== silo || permit.expiresAt <= Date.now() ||
      permit.bodyDigest !== dispatchDigest(body) || req.method !== 'POST')
  {
    throw new Error('MCP permit refused');
  }
  if (permit.release && hasCallerCredentialHeaders(req))
  {
    throw new Error('MCP credential headers refused');
  }
  return permit;
}

/** Resolve a remote tool before the access deadline. Local tools need no lookup. */
export async function dispatchRemoteTarget(route: Route, deadline: number, network: RemoteNetwork)
{
  if (!route.locator)
    return undefined;
  const duration = Math.max(0, Math.floor(Math.min(1000, deadline - performance.now())));
  const signal = AbortSignal.timeout(duration);
  return prepareRemote(route.locator, network, signal);
}

// Adapted from OpenCrane 1 commit 10abd0ef6182f36bec13d8f1358e43b15ead7cd5.
/** Match the transport result to the evidence Models saves for this request. */
export function remoteEvidence(
  outcome: typeof ToolDispatchOutcome[keyof typeof ToolDispatchOutcome],
)
{
  if (outcome === ToolDispatchOutcome.NotDispatched)
  {
    return ToolDispatchEvidence.AdapterDispatchRefused;
  }
  if (outcome === ToolDispatchOutcome.Responded)
  {
    return ToolDispatchEvidence.AdapterResponseReceived;
  }
  return ToolDispatchEvidence.AdapterTransportUncertain;
}
