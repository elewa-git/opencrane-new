/** @file Pin a verified public address and limit the HTTPS request and its response. */

// Adapted from OpenCrane 1 commit 10abd0ef6182f36bec13d8f1358e43b15ead7cd5.
import type { LookupOptions } from 'node:dns';
import { lookup } from 'node:dns/promises';
import type { ClientRequest, IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import { request, type RequestOptions } from 'node:https';
import type { Socket } from 'node:net';
import { TLSSocket } from 'node:tls';

import { isPublicAddress, remoteEndpoint } from './address-policy.ts';
import type { RemoteNetwork, RemoteSendDeadline } from './remote-https.types.ts';

/** Check every address returned for the site before selecting one for the connection. */
export async function prepareRemote(locator: string, network: RemoteNetwork, signal: AbortSignal) {
  const endpoint = remoteEndpoint(locator);
  const addresses = await resolveAddresses(endpoint.hostname, network, signal);
  signal.throwIfAborted();
  /** Refuse the entire answer if even one address is not public. */
  function unsafe(address: { address: string; family: number }) {
    return !isPublicAddress(address);
  }
  if (!addresses.length || addresses.some(unsafe)) throw new Error('unsafe_address');
  return { endpoint, address: addresses[0]! };
}

/**
 * Send the request to the previously checked address while verifying the certificate against the
 * original hostname.
 */
export function exchangeRemote(target: Awaited<ReturnType<typeof prepareRemote>>, raw: string,
  headers: OutgoingHttpHeaders, network: RemoteNetwork, signal: AbortSignal, limit: number,
  replyType: 'json' | 'revocation' | 'discovery' = 'json') {
  const { endpoint, address } = target;
  /** Connect to the checked address without looking up the name a second time. */
  function pinned(_host: string, _options: LookupOptions,
    done: (error: Error | null, address: string, family: number) => void) {
    done(null, address.address, address.family);
  }
  const options: RequestOptions = { method: 'POST', agent: false, signal,
    family: address.family, servername: endpoint.hostname, rejectUnauthorized: true,
    lookup: pinned, headers };
  /**
   * Finish the request and its response through one promise so callers can handle errors from
   * either stream.
   */
  function exchange(resolve: (reply: { data: Buffer; contentType: string }) => void,
    reject: (error: Error) => void) {
    /** Keep the network error for diagnosis without returning it to the caller. */
    function failed(error: Error) {
      reject(new Error('network_refused', { cause: error }));
    }
    /**
     * Reject redirects, unexpected replies and oversized bodies. During discovery distinguish
     * missing sign-in from denied access.
     */
    function receive(res: IncomingMessage) {
      /** Close a refused reply before reading more data. */
      function refuse(code: string) { res.destroy(); reject(new Error(code)); }
      if (res.statusCode === 401 || res.statusCode === 403) {
        // Distinguish these refusals during discovery. Keep account recovery unchanged.
        if (replyType === 'discovery') {
          return refuse(res.statusCode === 401 ? 'discovery_sign_in' : 'discovery_denied');
        }
        return refuse('connection_required');
      }
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
        return refuse('redirect_refused');
      }
      const contentType = res.headers['content-type'] ?? '';
      const invalidContentType = replyType !== 'revocation' &&
        !/^application\/json(?:;|$)/iu.test(contentType);
      if (res.statusCode !== 200 || res.headers['mcp-session-id'] !== undefined ||
          invalidContentType) {
        return refuse('protocol_refused');
      }
      let bytes = 0;
      const chunks: Buffer[] = [];
      /** Apply the caller's byte limit before keeping each part of the reply. */
      function collect(chunk: Buffer) {
        bytes += chunk.length;
        if (bytes > limit) { refuse('response_limit'); return; }
        chunks.push(chunk);
      }
      /** Return the original bytes so the caller can apply its own response checks. */
      function finished() { resolve({ data: Buffer.concat(chunks), contentType }); }
      res.on('data', collect);
      res.once('end', finished);
      res.once('error', failed);
    }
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
async function resolveAddresses(hostname: string, network: RemoteNetwork, signal: AbortSignal) {
  /** Keep a removable listener even if starting the lookup fails. */
  let abort = () => {};
  /** Check all DNS answers for the site, including both IP versions. */
  function resolvePublic(host: string) { return lookup(host, { all: true }); }
  /** Give the lookup the same deadline as the rest of this request. */
  function cancelled(_resolve: (value: never) => void, reject: (error: Error) => void) {
    /** Use the same refusal for a late cancellation and an already cancelled lookup. */
    abort = function timedOut() { reject(new Error('discovery_timeout')); };
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  }
  try {
    const resolution = (network.resolve ?? resolvePublic)(hostname);
    return await Promise.race([resolution, new Promise<never>(cancelled)]);
  } finally { signal.removeEventListener('abort', abort); }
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
    outgoing.destroy(new Error('Permission expired before the HTTPS send'));
  }

  const duration = remaining();
  if (!(duration > 0))
    return refuse();
  const timer = setTimeout(refuse, Math.ceil(duration));

  /** Once the POST is sent, the normal response timeout still applies. */
  function cancelTimer()
  {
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
      outgoing.end(raw);
    }

    socket.once('secureConnect', send);
  }

  outgoing.once('finish', cancelTimer);
  outgoing.once('close', cancelTimer);
  outgoing.once('socket', connected);
}
