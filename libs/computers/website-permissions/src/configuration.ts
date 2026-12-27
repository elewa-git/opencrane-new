/** @file Require a complete website connection and close pending checks when an app stops. */
import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Server } from 'node:https';
import type { Socket } from 'node:net';

import { createLogger } from '@opencrane/observability';
import type {
  CheckWebsitePermission,
} from '@opencrane/protocol-computers-destinations/approval.types';
import { serviceAddress } from '@opencrane/secrets-certificates/address';

import { websiteAddress } from './settings.ts';
import { websiteClient, websiteHandler } from './transport.ts';
import type {
  WebsiteConnection, WebsiteEndpoint, WebsiteListenerSettings,
} from './transport.types.ts';

const invalid = 'Invalid website permission connection';
const maximumPort = 65_535;
/** URL removes the default HTTPS port. This protocol requires the exact port in its origin. */
const implicitHttpsPort = 443;
/** Bound incomplete handshakes and uploads. The original write deadline still governs approval. */
const uploadTimeoutMs = 15_000;

/** Preserve the exact HTTPS origin required by the transport, including an explicit port. */
function validatePort(port: number)
{
  if (!Number.isInteger(port) || port < 0 || port > maximumPort || port === implicitHttpsPort)
    throw new Error(invalid);
}

/** Choose only a private Service or a loopback peer. No caller supplies a host or a URL. */
function endpoint(service: WebsiteEndpoint['service'], namespace?: string): WebsiteEndpoint
{
  if (namespace === undefined)
    return { service };
  return { service, namespace };
}

/** Refuse an absent destination before the local service accepts any calls. */
export function configuredWebsiteClient(
  settings: WebsiteConnection, service: WebsiteEndpoint['service'],
)
{
  const { identity, namespace, port } = settings;
  validatePort(port);
  if (!port)
    throw new Error(invalid);
  const target = endpoint(service, namespace);
  const origin = `https://${websiteAddress(target)}:${port}`;
  return websiteClient(origin, identity, target);
}

/** Require the Pod IP and namespace together before checking the certificate for that Service. */
function bindAddress(settings: WebsiteListenerSettings, target: WebsiteEndpoint)
{
  const { namespace, address } = settings;
  if (namespace === undefined && address === undefined)
    return websiteAddress(target);
  if (namespace === undefined || address === undefined)
    throw new Error(invalid);
  return serviceAddress(address, invalid);
}

/** Prepare one HTTPS operation for an app to bind after both roles have been checked. */
export function configuredWebsiteListener(
  settings: WebsiteListenerSettings, service: WebsiteEndpoint['service'], check: CheckWebsitePermission,
)
{
  const { port, identity, namespace } = settings;
  validatePort(port);
  const target = endpoint(service, namespace);
  const address = bindAddress(settings, target);
  const { handle, tls } = websiteHandler(identity, check, target);
  const options = {
    ...tls, requestCert: true, rejectUnauthorized: true, handshakeTimeout: uploadTimeoutMs,
    requestTimeout: uploadTimeoutMs, headersTimeout: uploadTimeoutMs,
  };
  const logger = createLogger(service);

  /** Log the error class only. The request or failure message may contain private details. */
  async function respond(request: IncomingMessage, response: ServerResponse)
  {
    try
    {
      await handle(request, response);
    }
    catch (cause)
    {
      const errorName = cause instanceof Error ? cause.name : Error.name;
      const details = { errorName };
      logger.error(details, 'Website permission check failed');
      if (response.destroyed || response.writableEnded)
        return;
      if (response.headersSent)
      {
        response.destroy();
        return;
      }
      response.writeHead(503);
      response.end();
    }
  }

  /** Node does not wait for a promise returned by a request listener. */
  function receive(request: IncomingMessage, response: ServerResponse)
  {
    void respond(request, response);
  }

  return { address, port, options, receive };
}

/** Confirm the app's private socket and keep even unfinished TLS handshakes cancellable. */
export async function boundWebsiteListener(server: Server)
{
  const sockets = new Set<Socket>();

  /** Track the raw connection before the caller has sent its client certificate. */
  function record(socket: Socket)
  {
    sockets.add(socket);

    /** Release closed connections without retaining a peer across requests. */
    function forget()
    {
      sockets.delete(socket);
    }

    socket.once('close', forget);
  }

  server.maxRequestsPerSocket = 1;
  server.on('connection', record);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
  {
    await server[Symbol.asyncDispose]();
    throw new Error(invalid);
  }

  let stopped: Promise<void> | undefined;

  /** Abort outstanding permission reads so they cannot approve a change after shutdown. */
  function close()
  {
    if (!stopped)
    {
      stopped = server[Symbol.asyncDispose]();
      for (const socket of sockets)
        socket.destroy();
    }
    return stopped;
  }

  return { address: address.address, port: address.port, close };
}
