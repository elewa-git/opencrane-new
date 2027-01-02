/** @file Send one bounded website permission request between two mutually authenticated peers. */
import type { X509Certificate } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { request } from 'node:https';
import { checkServerIdentity, type PeerCertificate, TLSSocket } from 'node:tls';

import { readSignedBytes, requireConnectedClient } from '@opencrane/models-decision-request';
import {
  checkedWebsiteReply, checkedWebsiteRequest, websitePermissionReply, websitePermissionRequest,
} from '@opencrane/protocol-computers-destinations/approval';
import type {
  CheckWebsitePermission, WebsitePermissionRequest,
} from '@opencrane/protocol-computers-destinations/approval.types';

import { websiteCaller, websiteReceiver } from './settings.ts';
import type { WebsiteEndpoint, WebsiteIdentity } from './transport.types.ts';

const path = '/permissions/websites';
const json = 'application/json';
const unavailable = 'Website permission unavailable';
const https = 'https:';

/** Require a fresh TLS session on every hop and limit each peer to its own issuer. */
const websiteTlsVersion = 'TLSv1.3';

/** Prevent a permission reference from going to a different service or URL. */
function endpoint(origin: string, host: string)
{
  const address = new URL(origin);
  if (address.protocol !== https || address.hostname !== host ||
      address.origin !== origin || Number(address.port) < 1)
    throw new Error(unavailable);
  return new URL(path, address);
}

/** Reject a valid certificate for a different role before any body bytes are sent. */
function verifyListener(expected: X509Certificate)
{
  /** Preserve standard host validation as well as checking the exact public leaf. */
  function verify(hostname: string, peer: PeerCertificate)
  {
    const failure = checkServerIdentity(hostname, peer);
    if (failure)
      return failure;
    if (!expected.raw.equals(peer.raw))
      return new Error(unavailable);
    return undefined;
  }

  return verify;
}

/** Send the validated reference once. Abort the socket when the original caller stops waiting. */
export function websiteClient(
  origin: string, identity: WebsiteIdentity, target: WebsiteEndpoint,
): CheckWebsitePermission
{
  const caller = websiteCaller(target, identity);
  const url = endpoint(origin, caller.address);
  const verify = verifyListener(caller.peer);

  /** Bind this answer to the supplied operation, administrator, change, installation and attempt. */
  async function check(input: WebsitePermissionRequest, signal: AbortSignal)
  {
    signal.throwIfAborted();
    const reference = checkedWebsiteRequest(input);
    const body = JSON.stringify(reference);
    const headers = { 'content-type': json, 'content-length': Buffer.byteLength(body) };
    const options = {
      ...caller.local, minVersion: websiteTlsVersion, rejectUnauthorized: true,
      checkServerIdentity: verify, agent: false, method: 'POST', signal, headers,
    } as const;
    const reply = Promise.withResolvers<IncomingMessage>();
    const outgoing = request(url, options, reply.resolve);
    outgoing.once('error', reply.reject);
    outgoing.end(body);
    const response = await reply.promise;
    try
    {
      if (response.statusCode !== 200 || response.headers['content-type'] !== json)
        throw new Error(unavailable);
      const bytes = await readSignedBytes(response);
      signal.throwIfAborted();
      const parsed = websitePermissionReply.parse(JSON.parse(bytes.toString()));
      return checkedWebsiteReply(reference, parsed);
    }
    finally
    {
      response.destroy();
    }
  }

  return check;
}

/** Accept only the pinned caller over fresh mutual TLS. No other service may use this port. */
function authorised(request: IncomingMessage, expected: X509Certificate)
{
  const socket = request.socket;
  if (!(socket instanceof TLSSocket) || !socket.authorized || socket.isSessionReused() ||
      socket.getProtocol() !== websiteTlsVersion)
    return false;
  const certificate = socket.getPeerX509Certificate();
  return certificate !== undefined && certificate.raw.equals(expected.raw);
}

/** Refuse unrelated operations before parsing input or consulting membership. */
export function websiteHandler(
  identity: WebsiteIdentity, check: CheckWebsitePermission, target: WebsiteEndpoint,
)
{
  const receiver = websiteReceiver(target, identity);
  const tls = { ...receiver.local, minVersion: websiteTlsVersion } as const;

  /** Cancel the next permission check when its caller disconnects or the upstream deadline passes. */
  async function handle(request: IncomingMessage, response: ServerResponse)
  {
    response.setHeader('cache-control', 'no-store');
    if (!authorised(request, receiver.peer) || request.url !== path || request.method !== 'POST')
    {
      response.writeHead(404);
      response.end();
      return;
    }
    if (request.headers['content-type'] !== json)
    {
      response.writeHead(400);
      response.end();
      return;
    }
    const stop = new AbortController();

    /** Close the next connection before it can return an answer to a lost caller. */
    function cancel()
    {
      stop.abort();
    }

    response.once('close', cancel);
    const bytes = await readSignedBytes(request);
    const input = websitePermissionRequest.parse(JSON.parse(bytes.toString()));
    requireConnectedClient(request, response);
    const reference = { ...input };
    const answer = await check(reference, stop.signal);
    stop.signal.throwIfAborted();
    const result = checkedWebsiteReply(input, answer);
    response.setHeader('content-type', json);
    response.end(JSON.stringify(result));
  }

  return { handle, tls };
}
