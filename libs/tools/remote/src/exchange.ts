/** @file Attach a released credential only to the approved MCP request and check its reply. */
import type { ServerResponse } from 'node:http';

import { ToolDispatchOutcome } from '@opencrane/events-tools-calls/dispatch';
import { exchangeRemote } from '@opencrane/isolation/network/remote-https';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { toolRevisionHeader } from '@opencrane/tools-dispatch/route';

import type { ApprovedTool, RemoteObserver, RemoteTarget } from './exchange.types.ts';
import { requireRemoteReply } from './reply.ts';

/** Forward the authorised bytes once and save evidence before replying to the gateway. */
export async function forwardRemote(target: RemoteTarget, permit: ApprovedTool,
  raw: string, res: ServerResponse, network: RemoteNetwork, observe: RemoteObserver,
  material?: string)
{
  if (material !== undefined && !/^[\x21-\x7e]+$/u.test(material)) {
    throw new Error('MCP credential refused');
  }
  const controller = new AbortController();
  function timedOut() { controller.abort(); }
  const timer = setTimeout(timedOut, 30_000);
  const headers = { host: target.endpoint.host, 'content-type': 'application/json',
    accept: 'application/json', 'content-length': String(Buffer.byteLength(raw)),
    'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call',
    'mcp-name': permit.toolName, [toolRevisionHeader]: permit.schemaDigest,
    ...(material === undefined ? {} : { authorization: `Bearer ${material}` }) };
  let reply: Awaited<ReturnType<typeof exchangeRemote>> | undefined;
  try {
    const received = await exchangeRemote(target, raw, headers, network,
      controller.signal, 1024 * 1024);
    const safeData = requireRemoteReply(received.data, received.contentType, raw, material);
    reply = { ...received, data: safeData };
  } catch {
    // Keep every failed exchange unknown, including refusal before confirmed receipt.
  } finally { clearTimeout(timer); }
  try {
    const outcome = reply ? ToolDispatchOutcome.Responded : ToolDispatchOutcome.OutcomeUnknown;
    await observe(outcome);
  } catch {
    res.writeHead(503);
    res.end();
    return;
  }
  if (reply) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply.data);
    return;
  }
  res.writeHead(controller.signal.aborted ? 504 : 502);
  res.end();
}
