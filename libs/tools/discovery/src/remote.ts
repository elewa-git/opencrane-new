/** @file Read a tool description or list through the isolated HTTPS client. */
import { randomUUID } from 'node:crypto';

import { losslessJson } from '@opencrane/events-json';
import { JsonKind } from '@opencrane/events-json/types';
import { prepareRemote, exchangeRemote } from '@opencrane/isolation/network/remote-https';
import { RemoteReply, type RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { jsonRpcVersion, toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';

import type { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { InventoryFailure } from './inventory.types.ts';

/** Bound both the internal installation request and the outbound MCP request in bytes. */
export const maximumRequestBytes = 1024 * 1024;
const maximumReplyBytes = 4 * 1024 * 1024;
const replyFieldCount = 3;
const decoderOptions = { fatal: true };

/** Reject malformed UTF-8 and repeated keys before reading a result from another server. */
function parseReply(bytes: Uint8Array)
{
  try
  {
    const decoder = new TextDecoder('utf-8', decoderOptions);
    return losslessJson(decoder.decode(bytes));
  }
  catch (cause)
  {
    throw new Error(InventoryFailure.Protocol, { cause });
  }
}

/** Keep the exact submitted numbers and accept only a successful reply to this request. */
function readResult(bytes: Uint8Array, id: string)
{
  const reply = parseReply(bytes);
  if (reply.kind !== JsonKind.Object || reply.value.size !== replyFieldCount)
    throw new Error(InventoryFailure.Protocol);

  const version = reply.value.get('jsonrpc');
  if (version?.kind !== JsonKind.String || version.value !== jsonRpcVersion)
    throw new Error(InventoryFailure.Protocol);

  const request = reply.value.get('id');
  if (request?.kind !== JsonKind.String || request.value !== id)
    throw new Error(InventoryFailure.Protocol);

  const result = reply.value.get('result');
  if (result?.kind !== JsonKind.Object)
    throw new Error(InventoryFailure.Protocol);

  return { resultJson: result.canonical };
}

/** Use the saved endpoint, without caller headers, credentials, sessions or redirects. */
export async function remoteRequest(
  locator: string,
  method: InventoryMethod,
  cursor: string | undefined,
  network: RemoteNetwork,
  signal: AbortSignal,
)
{
  const id = randomUUID();
  const metadata = {
    'io.modelcontextprotocol/protocolVersion': toolProtocolVersion,
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const params = { ...(cursor ? { cursor } : {}), _meta: metadata };
  const request = { jsonrpc: jsonRpcVersion, id, method, params };
  const body = JSON.stringify(request);
  if (Buffer.byteLength(body) > maximumRequestBytes)
    throw new Error(InventoryFailure.RequestSize);

  const target = await prepareRemote(locator, network, signal);
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json',
    'mcp-protocol-version': toolProtocolVersion,
    'mcp-method': method,
  };
  const post = { raw: body, headers };
  const checks = { maximumBytes: maximumReplyBytes, replyType: RemoteReply.Discovery } as const;
  const reply = await exchangeRemote(target, post, network, signal, checks);
  return readResult(reply.data, id);
}
