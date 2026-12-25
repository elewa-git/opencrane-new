/** @file Fetch an approved page through the organisation's gateway. */

import { Socket } from 'node:net';
import { once } from 'node:events';
import { request as tunnelRequest, IncomingMessage, type ClientRequest } from 'node:http';
import { Agent, request, type RequestOptions } from 'node:https';
import { connect } from 'node:tls';
import { z } from 'zod';
import type { WebFetchInput, WebFetchResult } from './web-fetch.types.ts';

const maximumPassLength = 8192;
const maximumRedirects = 5;
const httpsProtocol = 'https:';
const httpsPort = 443;
/** Ask for any page format and default to binary bytes when no media type is supplied. */
const PageMedia = {
  Any: '*/*',
  Binary: 'application/octet-stream',
} as const;
const invalidResponse = 'Invalid website response.';
const passText = z.string();
const nonEmptyPass = passText.min(1);
const passValue = nonEmptyPass.max(maximumPassLength);
const passSchema = z.object({ value: passValue });
const responseMessage = z.instanceof(IncomingMessage);
const tunnelSocket = z.instanceof(Socket);
const isBuffer = Buffer.isBuffer.bind(Buffer);
const initialBytes = z.custom<Buffer>(isBuffer);
const connectionReply = z.tuple([responseMessage, tunnelSocket, initialBytes]);
const websiteReply = z.tuple([responseMessage]);
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const AUTHORISATION_REFUSED = 'Authorisation refused by the organisation’s gateway. ' +
  'The organisation’s domain list or your access rules do not allow this request.';

/** Reject web addresses that lack HTTPS or include account details. */
function destination(value: string)
{
  const url = new URL(value);
  if (url.protocol !== httpsProtocol || url.username || url.password) {
    throw new Error('Use an https:// web address without account details.');
  }
  return url;
}

/** Ask the gateway for permission to reach one host and port for this turn. */
async function capability(input: WebFetchInput, url: URL)
{
  const headers = { authorization: `Bearer ${input.grant.computer}`,
    'x-turn-token': input.grant.token, 'session-id': input.thread,
    'content-type': 'application/json' };
  const destination = { host: url.hostname, port: Number(url.port || httpsPort) };
  const body = JSON.stringify(destination);
  const options = { method: 'POST', headers, body, signal: input.signal };
  const response = await fetch(`${input.gateway}/egress/capability`, options);
  if (response.status === 401 || response.status === 403) {
    throw new Error(AUTHORISATION_REFUSED);
  }
  if (!response.ok) {
    throw new Error('The organisation’s gateway is unavailable.');
  }
  const pass = passSchema.parse(await response.json());
  return pass.value;
}

/** Check the gateway's response, socket and any bytes already read before beginning TLS. */
async function gatewayConnection(outgoing: ClientRequest, signal: AbortSignal)
{
  const options = { signal };
  const reply = connectionReply.safeParse(await once(outgoing, 'connect', options));
  if (!reply.success)
    throw new Error('Invalid gateway response.', { cause: reply.error });
  return reply.data;
}

/** Verify that the request supplied a response stream before reading page data. */
async function websiteResponse(outgoing: ClientRequest, signal: AbortSignal)
{
  const options = { signal };
  const reply = websiteReply.safeParse(await once(outgoing, 'response', options));
  if (!reply.success)
    throw new Error(invalidResponse, { cause: reply.error });
  return reply.data[0];
}

/** Authorise this destination and verify its certificate through the gateway. */
async function openTunnel(input: WebFetchInput, url: URL)
{
  const bearer = await capability(input, url);
  const gateway = new URL(input.gateway);
  const authority = `${url.hostname}:${url.port || httpsPort}`;
  const headers = { 'proxy-authorization': `Bearer ${bearer}`, host: authority };
  const options = { hostname: gateway.hostname, port: gateway.port, method: 'CONNECT',
    path: authority, headers, signal: input.signal };
  const outgoing = tunnelRequest(options);
  const connected = gatewayConnection(outgoing, input.signal);
  outgoing.end();
  const [response, socket, initialData] = await connected;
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
  const tls = { socket, servername: url.hostname, rejectUnauthorized: true };
  const tunnel = connect(tls);
  try {
    await once(tunnel, 'secureConnect', { signal: input.signal });
    return tunnel;
  } catch (error) {
    tunnel.destroy();
    throw error;
  }
}

/** Read one response over the approved tunnel and close it even on failure. */
async function readPage(input: WebFetchInput, url: URL)
{
  const tunnel = await openTunnel(input, url);
  const agent = new Agent({ keepAlive: false });
  /** Keep the HTTPS client on the verified connection to the gateway. */
  function useTunnel()
  {
    return tunnel;
  }
  // Supply only the gateway tunnel. The HTTPS client must never resolve the website itself.
  agent.createConnection = useTunnel;
  const options: RequestOptions = { agent, signal: input.signal,
    headers: { accept: PageMedia.Any, 'accept-encoding': 'identity', 'user-agent': 'OpenCrane' } };
  const outgoing = request(url, options);
  const pending = websiteResponse(outgoing, input.signal);
  outgoing.end();
  try {
    const response = await pending;
    const chunks: Buffer[] = [];
    let size = 0;
    const content: AsyncIterable<Buffer | string, void, void> = response;
    for await (const bytes of content) {
      if (!Buffer.isBuffer(bytes)) {
        throw new Error(invalidResponse);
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
      contentType: response.headers['content-type'] ?? PageMedia.Binary,
      bytes: encoded };
  } finally {
    outgoing.destroy();
    tunnel.destroy();
    agent.destroy();
  }
}

/** Fetch a page through the gateway and ask for fresh permission on every redirect. */
export async function fetchThroughGateway(input: WebFetchInput): Promise<WebFetchResult>
{
  let url = destination(input.url);
  for (let redirect = 0; redirect <= maximumRedirects; redirect++) {
    const page = await readPage(input, url);
    if (page.status >= 300 && page.status < 400 && page.location) {
      // Check every redirect through the gateway, including a different domain or port.
      const redirected = new URL(page.location, url);
      url = destination(redirected.href);
      continue;
    }
    return { status: page.status, contentType: page.contentType, bytes: page.bytes };
  }
  throw new Error('The website redirected too many times.');
}
