/** @file Match a tool request to a single-use permit before choosing its destination. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { sha256Hex } from '@opencrane/events-digest';
import { LoadedMemoryRefused } from '@opencrane/isolation/loaded-memory-refused';
import { prepareRemote } from '@opencrane/isolation/network/remote-https';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';
import { readSignedBytes } from '@opencrane/models-decision-request';
import { toolPermitHeader } from '@opencrane/tools-dispatch/route';

import type { Permit, PermitConsumer, Route } from './mcp-dispatch.types.ts';

/** Only a gateway request carrying an issued permit can use this private path. */
export const toolDispatchPrefix = '/dispatch/mcp/';

/** Check the uploaded body against the permit removed when the request arrived. */
type DeliverTool = (
  req: IncomingMessage, res: ServerResponse, body: string, selected: Permit | undefined,
) => Promise<void>;

/** Keep the receiver independent of the permit issuer and the network adapter. */
export function toolReceiver(deliver: DeliverTool, consumer: PermitConsumer)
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
    void dispatchRequest(req, res, deliver, consumer);
  }

  return receive;
}

/** Pass the exact tool request to the dispatcher and return only a safe refusal on failure. */
async function dispatchRequest(req: IncomingMessage, res: ServerResponse,
  deliver: DeliverTool, consumer: PermitConsumer)
{
  try {
    const selected = takePermit(req, consumer);
    // Keep the approved bytes intact. A leading byte order mark must not disappear.
    const bytes = await readSignedBytes(req);
    const body = bytes.toString('utf8');
    await deliver(req, res, body, selected);
  }
  catch (error)
  {
    res.setHeader(DecisionRefusal.DecisionHeader, DecisionRefusal.Marker);
    res.writeHead(403);
    const refusal = error instanceof LoadedMemoryRefused ? { reason: error.message } : {};
    res.end(JSON.stringify(refusal));
  }
}

/** Never accept credentials or a profile choice from the caller of a personal tool. */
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

/** Spend the permit before waiting for the body, even if the upload never finishes. */
function takePermit(req: IncomingMessage, consumer: PermitConsumer)
{
  const token = req.headers[toolPermitHeader];
  if (typeof token !== 'string')
    return undefined;
  const selected = consumer.pending.get(token);
  consumer.pending.delete(token);
  return selected;
}

/** Recheck ownership, expiry, body and headers once the full request has arrived. */
export function requirePermit(
  req: IncomingMessage, body: string, permit: Permit | undefined, silo: string,
)
{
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

/** Refuse an expired permit or a client that disconnected before the send. */
export function requireFreshDispatch(req: IncomingMessage, res: ServerResponse,
  permit: Permit)
{
  if (permit.expiresAt <= Date.now() || performance.now() >= permit.accessDeadline ||
      req.socket.destroyed || res.destroyed) {
    throw new Error('MCP dispatch expired');
  }
}

/** Allow up to one second for address lookup within the original access deadline. */
const maximumLookupMs = 1_000;

/** Resolve a remote tool before the access deadline. Local tools need no lookup. */
export async function dispatchRemoteTarget(route: Route, deadline: number, network: RemoteNetwork)
{
  if (!route.locator)
    return undefined;
  const remaining = deadline - performance.now();
  const duration = Math.max(0, Math.floor(Math.min(maximumLookupMs, remaining)));
  const signal = AbortSignal.timeout(duration);
  return prepareRemote(route.locator, network, signal);
}
