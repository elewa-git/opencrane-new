/** @file Receive one candidate from Server over a private, mutually authenticated connection. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';

import { readBody, requireConnectedClient } from '@opencrane/models-decision-request';
import { createLogger } from '@opencrane/observability';
import { containsCredentialText, credentialPatterns } from '@opencrane/secrets/credential-patterns';
import { connectionFailureCauses } from '@opencrane/tools-credentials-personal/diagnostic';
import {
  checkReply,
  checkRequest,
  keyCheckPath,
  maximumCheckBytes,
} from '@opencrane/tools-credentials-verification/check';
import type {
  CheckPersonalKey,
  KeyCheckTls,
} from '@opencrane/tools-credentials-verification/check.types';

import { startPrivateHttps } from '../private-http.ts';

const serverSubject = 'CN=opencrane-server';
const json = 'application/json';

/** Require Server's certificate even when the issuer is trusted for another service role. */
function fromServer(request: IncomingMessage): boolean
{
  const peer = request.socket;
  if (!(peer instanceof TLSSocket) || !peer.authorized)
    return false;
  const certificate = peer.getPeerX509Certificate();
  return certificate?.subject === serverSubject;
}

/** Require a bounded JSON body with a known size before reading the private value. */
function validUpload(request: IncomingMessage): boolean
{
  const length = Number(request.headers['content-length']);
  return Number.isSafeInteger(length) && length > 0 && length <= maximumCheckBytes &&
    request.headers['content-type'] === json;
}

/** Start the dedicated socket and leave all ordinary signed commands on their own listener. */
export async function startKeyChecks(
  port: number,
  tls: KeyCheckTls,
  verify: CheckPersonalKey,
  logger = createLogger('gateway-personal-key'),
)
{
  /** Refuse unexpected operations and return only a validated, credential-free subject. */
  async function receive(request: IncomingMessage, response: ServerResponse): Promise<void>
  {
    response.setHeader('cache-control', 'no-store');
    if (!fromServer(request) || request.url !== keyCheckPath || request.method !== 'POST')
    {
      response.writeHead(404);
      response.end();
      return;
    }
    if (!validUpload(request))
    {
      response.writeHead(400);
      response.end();
      return;
    }
    const text = await readBody(request);
    const input = checkRequest.parse(JSON.parse(text));
    requireConnectedClient(request, response);
    const subject = await verify(input);
    const patterns = credentialPatterns(input.material);
    if (containsCredentialText(subject, patterns))
      throw new Error('Identity not verified');
    const result = { subject };
    const checked = checkReply.parse(result);
    const body = JSON.stringify(checked);
    response.setHeader('content-type', json);
    response.end(body);
  }
  /** Keep the detailed cause on Gateway and send no error metadata to Server. */
  async function check(request: IncomingMessage, response: ServerResponse): Promise<void>
  {
    try
    {
      await receive(request, response);
    }
    catch (cause)
    {
      const error = cause instanceof Error ? cause : undefined;
      const causes = connectionFailureCauses(error);
      const details = { causes };
      logger.warn(details, 'Personal key check failed');
      if (!response.headersSent && !response.destroyed)
      {
        response.writeHead(503);
        response.end();
      }
    }
  }
  return startPrivateHttps(port, check, tls);
}
