/** @file Read a tool description or list through the isolated HTTPS client. */
import { randomUUID } from 'node:crypto';
import { losslessJson } from '@opencrane/events/lossless-json';
import { prepareRemote, exchangeRemote, type RemoteNetwork } from '@opencrane/isolation';
import { z } from 'zod';

import type { InventoryMethod } from './inventory.types.ts';

/** Use the protocol version supported by the discovery client. */
export const version = '2026-07-28';
const rpcResult = z.object({ jsonrpc: z.literal('2.0'), id: z.string(), result: z.record(z.string(), z.unknown()) }).strict();

/** Use the saved endpoint, without caller headers, credentials, sessions or redirects. */
export async function remoteRequest(locator: string, method: InventoryMethod, cursor: string | undefined,
  network: RemoteNetwork, signal: AbortSignal) {
  const id = randomUUID();
  const body = JSON.stringify({ jsonrpc: '2.0', id, method, params: { ...(cursor ? { cursor } : {}),
    _meta: { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} } } });
  if (Buffer.byteLength(body) > 1024 * 1024) throw new Error('request_limit');
  const target = await prepareRemote(locator, network, signal);
  const headers = { 'content-type': 'application/json', accept: 'application/json',
    'mcp-protocol-version': version, 'mcp-method': method };
  const limit = 4 * 1024 * 1024;
  const reply = await exchangeRemote(target, body, headers, network, signal, limit, 'discovery');
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(reply.data);
    const parsed = losslessJson(text); // Reject duplicate keys and excessive nesting before ordinary parsing.
    const result = rpcResult.parse(JSON.parse(text));
    if (result.id !== id) throw new Error('protocol_refused');
    if (!(parsed.value instanceof Map)) throw new Error('protocol_refused');
    return { resultJson: parsed.value.get('result')!.canonical };
  } catch { throw new Error('protocol_refused'); }
}
