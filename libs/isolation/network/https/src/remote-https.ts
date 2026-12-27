/** @file Pin a verified public address and limit the HTTPS request and its response. */

// Adapted from OpenCrane 1 commit 10abd0ef6182f36bec13d8f1358e43b15ead7cd5.
import type { LookupAddress, LookupOptions } from 'node:dns';
import { lookup } from 'node:dns/promises';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { request, type RequestOptions } from 'node:https';
import type { Socket } from 'node:net';
import { TLSSocket } from 'node:tls';

import { RemoteRefusal } from '@opencrane/events-egress';
import type { RemoteRefusal as RemoteRefusalCode } from '@opencrane/events-egress/types';

import { isPublicAddress, remoteEndpoint } from '@opencrane/isolation-network-addresses';
import {
  RemoteReply,
  type RemoteNetwork, type RemotePost, type RemoteResponseChecks, type RemoteSendDeadline,
} from './remote-https.types.ts';

const absentMime = '';
const sendExpired = 'Permission expired before the HTTPS send';

/** Report cancellation without copying a private reason from the caller. */
function cancelledSend()
{
  return new DOMException('HTTPS request cancelled before sending', 'AbortError');
}

/** Check every address returned for the site before selecting one for the connection. */
export async function prepareRemote(locator: string, network: RemoteNetwork, signal: AbortSignal)
{
  const endpoint = remoteEndpoint(locator);
  const addresses = await resolveAddresses(endpoint.hostname, network, signal);
  signal.throwIfAborted();
  /** Refuse the entire answer if even one address is not public. */
  function unsafe(address: LookupAddress)
  {
    return !isPublicAddress(address);
  }
  if (!addresses.length || addresses.some(unsafe))
    throw new Error(RemoteRefusal.UnsafeAddress);
  return { endpoint, address: addresses[0]! };
}

/** Carry the checked address into Node's HTTPS lookup callback. */
function pinnedLookup(address: LookupAddress)
{
  /** Connect to the checked address without looking up the name a second time. */
  function pinned(
    _host: string, _options: LookupOptions,
    done: (error: Error | null, address: string, family: number) => void,
  )
  {
    done(null, address.address, address.family);
  }
  return pinned;
}

/**
 * Send the request to the previously checked address while verifying the certificate against the
 * original hostname.
 */
export function exchangeRemote(
  target: Awaited<ReturnType<typeof prepareRemote>>,
  post: RemotePost,
  network: RemoteNetwork,
  signal: AbortSignal,
  checks: RemoteResponseChecks,
)
{
  const { raw, headers } = post;
  const { maximumBytes, replyType = RemoteReply.Json } = checks;
  const { endpoint, address } = target;
  const options: RequestOptions = {
    method: 'POST', agent: false, signal,
    family: address.family, servername: endpoint.hostname, rejectUnauthorized: true,
    lookup: pinnedLookup(address), headers,
  };
  /**
   * Finish the request and its response through one promise so callers can handle errors from
   * either stream.
   */
  function exchange(
    resolve: (reply: { data: Buffer; contentType: string }) => void,
    reject: (error: Error) => void,
  )
  {
    /** Keep the network error for diagnosis without returning it to the caller. */
    function failed(error: Error)
    {
      reject(new Error(RemoteRefusal.Network, { cause: error }));
    }
    /**
     * Reject redirects, unexpected replies and oversized bodies. During discovery distinguish
     * missing sign-in from denied access.
     */
    function receive(res: IncomingMessage)
    {
      /** Close a refused reply before reading more data. */
      function refuse(code: RemoteRefusalCode)
      {
        res.destroy();
        reject(new Error(code));
      }
      if (res.statusCode === 401 || res.statusCode === 403) {
        // Distinguish these refusals during discovery. Keep account recovery unchanged.
        if (replyType === RemoteReply.Discovery) {
          if (res.statusCode === 401)
            return refuse(RemoteRefusal.DiscoverySignIn);
          return refuse(RemoteRefusal.DiscoveryDenied);
        }
        return refuse(RemoteRefusal.Connection);
      }
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
        return refuse(RemoteRefusal.Redirect);
      }
      const contentType = res.headers['content-type'] ?? absentMime;
      const invalidContentType = replyType !== RemoteReply.Revocation &&
        !/^application\/json(?:;|$)/iu.test(contentType);
      if (res.statusCode !== 200 || res.headers['mcp-session-id'] !== undefined ||
          invalidContentType) {
        return refuse(RemoteRefusal.Protocol);
      }
      let bytes = 0;
      const chunks: Buffer[] = [];
      /** Apply the caller's byte limit before keeping each part of the reply. */
      function collect(chunk: Buffer)
      {
        bytes += chunk.length;
        if (bytes > maximumBytes)
          return refuse(RemoteRefusal.ResponseLimit);
        chunks.push(chunk);
      }
      /** Return the original bytes so the caller can apply its own response checks. */
      function finished()
      {
        const data = Buffer.concat(chunks);
        resolve({ data, contentType });
      }
      res.on('data', collect);
      res.once('end', finished);
      res.once('error', failed);
    }
    if (network.sendDeadline?.signal?.aborted)
      return failed(cancelledSend());
    const req = (network.request ?? request)(endpoint, options, receive);
    req.removeHeader('connection');
    req.once('error', failed);
    if (network.sendDeadline)
      return sendBeforeExpiry(req, raw, network.sendDeadline);
    req.end(raw);
  }
  return new Promise<{ data: Buffer; contentType: string }>(exchange);
}

/** Stop waiting for DNS when the caller cancels the operation. */
async function resolveAddresses(hostname: string, network: RemoteNetwork, signal: AbortSignal)
{
  /** Keep a removable listener even if starting the lookup fails. */
  let abort: (() => void) | undefined;
  /** Check all DNS answers for the site, including both IP versions. */
  function resolvePublic(host: string)
  {
    const options = { all: true } as const;
    return lookup(host, options);
  }
  /** Give the lookup the same deadline as the rest of this request. */
  function cancelled(_resolve: (value: never) => void, reject: (error: Error) => void)
  {
    /** Use the same refusal for a late cancellation and an already cancelled lookup. */
    function timedOut()
    {
      reject(new Error(RemoteRefusal.DiscoveryTimeout));
    }
    abort = timedOut;
    if (signal.aborted)
      return abort();
    const options = { once: true };
    signal.addEventListener('abort', abort, options);
  }
  try {
    const resolution = (network.resolve ?? resolvePublic)(hostname);
    const cancellation = new Promise<never>(cancelled);
    return await Promise.race([resolution, cancellation]);
  }
  finally
  {
    if (abort)
      signal.removeEventListener('abort', abort);
  }
}

/** Keep a protected POST out of the TLS buffer until the peer is authenticated in time. */
function sendBeforeExpiry(outgoing: ClientRequest, raw: string, limit: RemoteSendDeadline)
{
  /** Refuse an expired review even if the local monotonic clock shows time left. */
  function remaining()
  {
    return Math.min(limit.deadline - performance.now(), limit.expiresAt - Date.now());
  }

  /** Leave error handling and cancellation to the original request. */
  function refuse()
  {
    outgoing.destroy(new Error(sendExpired));
  }

  /** Cancel only the pending handshake. Keep the reply timeout separate. */
  function cancel()
  {
    outgoing.destroy(cancelledSend());
  }

  const signal = limit.signal;
  if (signal?.aborted)
    return cancel();
  const duration = remaining();
  if (!(duration > 0))
    return refuse();
  const timer = setTimeout(refuse, Math.ceil(duration));
  signal?.addEventListener('abort', cancel, { once: true });

  /** Once the POST is sent, the normal response timeout still applies. */
  function release()
  {
    signal?.removeEventListener('abort', cancel);
    clearTimeout(timer);
  }

  /** Check the deadline again on the TLS event even if a busy event loop delayed the timer. */
  function connected(socket: Socket)
  {
    if (!(socket instanceof TLSSocket))
      return refuse();
    const secure = socket;

    /** Release the body and headers together after TLS verifies the original hostname. */
    function send()
    {
      if (!secure.authorized || outgoing.destroyed || !(remaining() > 0))
        return refuse();
      signal?.removeEventListener('abort', cancel);
      outgoing.end(raw);
    }

    socket.once('secureConnect', send);
  }

  outgoing.once('finish', release);
  outgoing.once('close', release);
  outgoing.once('socket', connected);
}
