/** @file Attach a released credential only to the approved MCP request and check its reply. */
import type { OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { constants as status } from 'node:http2';

import { ToolDispatchOutcome } from '@opencrane/events-tools-calls/dispatch';
import { exchangeRemote } from '@opencrane/isolation/network/remote-https';
import type {
  RemoteNetwork, RemoteSendDeadline,
} from '@opencrane/isolation/network/remote-https.types';
import { createLogger } from '@opencrane/observability';
import { toolCallMethod } from '@opencrane/protocol-tools-requests/call';
import { toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';
import { toolRevisionHeader } from '@opencrane/tools-dispatch/route';

import type {
  ApprovedTool, PersonalDelivery, RemoteExchange, RemoteObserver, RemoteTarget,
} from './exchange.types.ts';
import { requireRemoteReply } from './reply.ts';

const logger = createLogger('remote-tool');
const exchangeTimeoutMs = 30_000;
const maximumReplyBytes = 1024 * 1024;
const jsonMime = 'application/json';
const jsonHeaders = { 'content-type': jsonMime };
const printableCredential = /^[\x21-\x7e]+$/u;
const refusedCredential = 'MCP credential refused';

/** Build fresh headers so an agent cannot choose a credential or override the destination. */
function toolHeaders(call: RemoteExchange, material?: string): OutgoingHttpHeaders
{
  const headers: OutgoingHttpHeaders = {
    host: call.target.endpoint.host,
    'content-type': jsonMime,
    accept: jsonMime,
    'content-length': String(Buffer.byteLength(call.raw)),
    'mcp-protocol-version': toolProtocolVersion,
    'mcp-method': toolCallMethod,
    'mcp-name': call.toolName,
    [toolRevisionHeader]: call.schemaDigest,
  };
  if (material === undefined)
    return headers;
  const limit = call.network.sendDeadline;
  if (!limit || !Number.isFinite(limit.deadline) || !Number.isFinite(limit.expiresAt))
    throw new Error(refusedCredential);
  if (!printableCredential.test(material))
    throw new Error(refusedCredential);
  headers.authorization = `Bearer ${material}`;
  return headers;
}

/** Stop waiting after the exchange deadline. A lost reply cannot prove the tool did nothing. */
async function checkedReply(call: RemoteExchange, signal: AbortSignal, material?: string)
{
  const headers = toolHeaders(call, material);
  try
  {
    const post = { raw: call.raw, headers };
    const checks = { maximumBytes: maximumReplyBytes };
    const received = await exchangeRemote(call.target, post, call.network, signal, checks);
    return requireRemoteReply(received.data, received.contentType, call.raw, material);
  }
  catch (cause)
  {
    // The peer can put a credential in an error message or address. Log only the failure category.
    const diagnostic = { timedOut: signal.aborted, invalidJson: cause instanceof SyntaxError };
    logger.warn(diagnostic, 'Remote tool reply unavailable');
    return undefined;
  }
}

/** Save the result before returning any tool data. Never repeat an uncertain exchange. */
export async function forwardRemote(call: RemoteExchange, response: ServerResponse,
  observe: RemoteObserver, material?: string): Promise<void>
{
  const controller = new AbortController();
  /** Interrupt the outstanding request if the remote service stops responding. */
  function timedOut()
  {
    controller.abort();
  }
  const timer = setTimeout(timedOut, exchangeTimeoutMs);
  let data: Buffer | undefined;
  try
  {
    data = await checkedReply(call, controller.signal, material);
  }
  finally
  {
    clearTimeout(timer);
  }
  const outcome = data ? ToolDispatchOutcome.Responded : ToolDispatchOutcome.OutcomeUnknown;
  try
  {
    await observe(outcome);
  }
  catch (cause)
  {
    const diagnostic = { outcome, invalidRecord: cause instanceof TypeError };
    logger.warn(diagnostic, 'Could not record remote tool result');
    response.writeHead(status.HTTP_STATUS_SERVICE_UNAVAILABLE);
    response.end();
    return;
  }
  if (data)
  {
    response.writeHead(status.HTTP_STATUS_OK, jsonHeaders);
    response.end(data);
    return;
  }
  const failure = controller.signal.aborted
    ? status.HTTP_STATUS_GATEWAY_TIMEOUT
    : status.HTTP_STATUS_BAD_GATEWAY;
  response.writeHead(failure);
  response.end();
}

/** Pass only the checked destination, request bytes and approved tool fields to the adapter. */
export function remoteExchange(target: RemoteTarget, permit: ApprovedTool, raw: string,
  network: RemoteNetwork): RemoteExchange
{
  const { toolName, schemaDigest } = permit;
  return { target, raw, network, toolName, schemaDigest };
}

/** Apply every send limit and cancel an unsent personal request if the caller leaves. */
export async function forwardPersonal(
  delivery: PersonalDelivery, material: string, limit: RemoteSendDeadline,
): Promise<void>
{
  const { call, response: res, observer, deadline, expiresAt } = delivery;
  const { network } = call;
  const disconnected = new AbortController();

  /** Stop a pending TLS handshake when the caller leaves. */
  function cancel()
  {
    disconnected.abort();
  }

  const existing = network.sendDeadline;
  const signals = [disconnected.signal];
  if (existing?.signal)
    signals.push(existing.signal);
  if (limit.signal)
    signals.push(limit.signal);
  const sendDeadline = {
    signal: AbortSignal.any(signals),
    deadline: Math.min(limit.deadline, deadline, existing?.deadline ?? Infinity),
    expiresAt: Math.min(limit.expiresAt, expiresAt, existing?.expiresAt ?? Infinity),
  };
  const approved = { ...call, network: { ...network, sendDeadline } };
  res.once('close', cancel);
  try
  {
    await forwardRemote(approved, res, observer, material);
  }
  finally
  {
    res.off('close', cancel);
  }
}
