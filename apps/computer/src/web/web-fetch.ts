/** @file Fetch an approved page through the organisation's gateway. */

import { Socket } from 'node:net';
import { once } from 'node:events';
import { request as tunnelRequest, IncomingMessage } from 'node:http';
import { Agent, request, type RequestOptions } from 'node:https';
import { connect } from 'node:tls';
import { z } from 'zod';
import type { ProxyGrant } from '../gateway/mcp-proxy.ts';

const passSchema = z.object({ value: z.string().min(1).max(8192) });
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const AUTHORISATION_REFUSED = 'Authorisation refused by the organisation’s gateway. ' +
  'The organisation’s domain list or your access rules do not allow this request.';

/** Details that bind a page request to the active turn. */
export interface WebFetchInput {
  /** Requested HTTPS address. */
  url: string;
  /** Codex thread that requested the page. */
  thread: string;
  /** Permission to make the request on this turn. */
  grant: ProxyGrant;
  /** Gateway that checks access to the destination. */
  gateway: string;
  /** Cancellation requested by the caller. */
  signal: AbortSignal;
}
/** Page data available to the Web command. */
export interface WebFetchResult {
  /** HTTP status returned by the site. */
  status: number;
  /** Media type of the response. */
  contentType: string;
  /** Page contents encoded for the local exchange. */
  bytes: string;
}

/** Reject web addresses that lack HTTPS or include account details. */
function destination(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Use an https:// web address without account details.');
  }
  return url;
}

/** Ask the gateway for permission to reach one host and port for this turn. */
async function capability(input: WebFetchInput, url: URL) {
  const headers = { authorization: `Bearer ${input.grant.computer}`,
    'x-turn-token': input.grant.token, 'session-id': input.thread,
    'content-type': 'application/json' };
  const body = JSON.stringify({ host: url.hostname, port: Number(url.port || 443) });
  const options = { method: 'POST', headers, body, signal: input.signal };
  const response = await fetch(`${input.gateway}/egress/capability`, options);
  if (response.status === 401 || response.status === 403) {
    throw new Error(AUTHORISATION_REFUSED);
  }
  if (!response.ok) {
    throw new Error('The organisation’s gateway is unavailable.');
  }
  return passSchema.parse(await response.json()).value;
}

/** Authorise this destination and verify its certificate through the gateway. */
async function openTunnel(input: WebFetchInput, url: URL) {
  const bearer = await capability(input, url);
  const gateway = new URL(input.gateway);
  const authority = `${url.hostname}:${url.port || 443}`;
  const headers = { 'proxy-authorization': `Bearer ${bearer}`, host: authority };
  const options = { hostname: gateway.hostname, port: gateway.port, method: 'CONNECT',
    path: authority, headers, signal: input.signal };
  const outgoing = tunnelRequest(options);
  const connected = once(outgoing, 'connect', { signal: input.signal });
  outgoing.end();
  const reply: unknown[] = await connected;
  const [response, socket, initialData] = reply;
  if (!(response instanceof IncomingMessage) || !(socket instanceof Socket) ||
      !Buffer.isBuffer(initialData)) {
    throw new Error('Invalid gateway response.');
  }
  if (response.statusCode !== 200) {
    socket.destroy();
    if (response.statusCode === 401 || response.statusCode === 403) {
      throw new Error(AUTHORISATION_REFUSED);
    }
    throw new Error('The organisation’s gateway could not connect to that website.');
  }
  if (initialData.length) {
    socket.unshift(initialData);
  }
  // Finish TLS before giving the socket to the HTTPS agent. Its pending data check
  // can otherwise mistake an incoming handshake for an unread HTTP response.
  const tunnel = connect({ socket, servername: url.hostname, rejectUnauthorized: true });
  try {
    await once(tunnel, 'secureConnect', { signal: input.signal });
    return tunnel;
  } catch (error) {
    tunnel.destroy();
    throw error;
  }
}

/** Read one response over the approved tunnel and close it even on failure. */
async function readPage(input: WebFetchInput, url: URL) {
  const tunnel = await openTunnel(input, url);
  const agent = new Agent({ keepAlive: false });
  /** Keep the HTTPS client on the verified connection to the gateway. */
  function useTunnel() {
    return tunnel;
  }
  // Supply only the gateway tunnel. The HTTPS client must never resolve the website itself.
  agent.createConnection = useTunnel;
  const options: RequestOptions = { agent, signal: input.signal,
    headers: { accept: '*/*', 'accept-encoding': 'identity', 'user-agent': 'OpenCrane' } };
  const outgoing = request(url, options);
  const pending = once(outgoing, 'response', { signal: input.signal });
  outgoing.end();
  try {
    const reply: unknown[] = await pending;
    const response = reply[0];
    if (!(response instanceof IncomingMessage)) {
      throw new Error('Invalid website response.');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      const bytes: unknown = chunk;
      if (!Buffer.isBuffer(bytes)) {
        throw new Error('Invalid website response.');
      }
      size += bytes.length;
      if (size > MAX_RESPONSE_BYTES) {
        throw new Error('The website response exceeds 4 MiB.');
      }
      chunks.push(bytes);
    }
    const body = Buffer.concat(chunks);
    const encoded = body.toString('base64');
    return { status: response.statusCode ?? 502, location: response.headers.location,
      contentType: response.headers['content-type'] ?? 'application/octet-stream',
      bytes: encoded };
  } finally {
    outgoing.destroy();
    tunnel.destroy();
    agent.destroy();
  }
}

/** Fetch a page through the gateway and ask for fresh permission on every redirect. */
export async function fetchThroughGateway(input: WebFetchInput): Promise<WebFetchResult> {
  let url = destination(input.url);
  for (let redirect = 0; redirect <= 5; redirect++) {
    const page = await readPage(input, url);
    if (page.status >= 300 && page.status < 400 && page.location) {
      // Check every redirect through the gateway, including a different domain or port.
      url = destination(new URL(page.location, url).href);
      continue;
    }
    return { status: page.status, contentType: page.contentType, bytes: page.bytes };
  }
  throw new Error('The website redirected too many times.');
}
