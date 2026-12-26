/** @file Hand one unsaved key to the installation's Gateway and receive a checked subject. */

import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';

import { readBody } from '@opencrane/models-decision-request';
import { containsCredentialText, credentialPatterns } from '@opencrane/secrets/credential-patterns';

import { checkReply, checkRequest, checkTimeoutMs, keyCheckPath } from './check.ts';
import type { CheckPersonalKey, KeyCheck, KeyCheckTls } from './check.types.ts';
import { keyCheckTls } from './tls.ts';

const secureProtocol = 'https:';
const readOnly = 'true';
const loopback = '127.0.0.1';
const unavailable = 'Identity not verified';

/** Allow only the installation's private HTTPS origin and the dedicated operation. */
export function keyCheckEndpoint(origin: string): URL
{
  const address = new URL(origin);
  if (address.protocol !== secureProtocol || address.hostname !== loopback ||
      Number(address.port) < 1 || address.origin !== origin)
    throw new Error('Invalid personal key check address');
  return new URL(keyCheckPath, address);
}

/** Send once, with neither automatic redirects nor a shared connection pool. */
async function postCheck(url: URL, tls: KeyCheckTls, body: string): Promise<IncomingMessage>
{
  const headers = {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
  };
  const options = {
    ...tls,
    method: 'POST',
    agent: false as const,
    headers,
    rejectUnauthorized: true,
    signal: AbortSignal.timeout(checkTimeoutMs),
  };
  const reply = Promise.withResolvers<IncomingMessage>();
  const outgoing = request(url, options, reply.resolve);
  outgoing.once('error', reply.reject);
  outgoing.end(body);
  return reply.promise;
}

/** Refuse an echoed key or an unexpected reply before the caller stages the private value. */
export function gatewayKeyCheck(origin: string, tls: KeyCheckTls): CheckPersonalKey
{
  const url = keyCheckEndpoint(origin);

  /** Accept only the subject obtained for this request on the authenticated connection. */
  async function verify(input: KeyCheck): Promise<string>
  {
    const command = checkRequest.parse(input);
    const body = JSON.stringify(command);
    const reply = await postCheck(url, tls, body);
    try
    {
      if (reply.statusCode !== 200)
        throw new Error(unavailable);
      const text = await readBody(reply);
      const account = checkReply.parse(JSON.parse(text));
      const patterns = credentialPatterns(command.material);
      if (containsCredentialText(account.subject, patterns))
        throw new Error(unavailable);
      return account.subject;
    }
    finally
    {
      reply.destroy();
    }
  }
  return verify;
}

/** Disable verification on a read-only restore or where no private endpoint was installed. */
export async function installedKeyCheck(
  environment: NodeJS.ProcessEnv,
): Promise<CheckPersonalKey | undefined>
{
  const origin = environment['GATEWAY_KEY_CHECK_URL'];
  if (!origin || environment['PILOT_RESTORE_READ_ONLY'] === readOnly)
    return undefined;
  const tls = await keyCheckTls(environment);
  return gatewayKeyCheck(origin, tls);
}
