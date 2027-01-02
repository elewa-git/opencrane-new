/** @file Prepare signed provider requests and read the saved results for one administrator. */

import assert from 'node:assert/strict';
import { z } from 'zod';
import type { LightMyRequestResponse } from 'fastify';

import { encodeSession } from '@opencrane/auth-sessions';
import { pgDb } from '@opencrane/projections-database/postgres';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { AccessRole, HttpMethod } from '../../../conversations/examples.ts';
import { ProviderExample, BindingExample } from '../../../models/providers/examples.ts';
import {
  config, nats, dbs, app, actor, auth,
} from './installation.ts';
import { VerificationExample } from './examples.ts';

type Payload = z.infer<typeof messageObjectSchema>;
type Session = { sub?: string; orgId?: string; origin?: string };

/** Send a signed request using the owner’s session unless the caller specifies another identity. */
export function request(method: typeof HttpMethod.Read | typeof HttpMethod.Write, url: string,
  payload?: Payload, caller: Session = {})
{
  const sub = caller.sub ?? VerificationExample.OwnerSubject;
  const orgId = caller.orgId ?? VerificationExample.Organisation;
  const origin = caller.origin ?? VerificationExample.Origin;
  const session = { sub, orgId, roles: [AccessRole.Owner],
    authTime: 1, exp: 2000000000 };
  const headers = { origin,
    'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const options = { method, url,
    ...(payload ? { payload: JSON.stringify(payload) } : {}), headers };
  return app.inject(options);
}

/** Find the provider address whether the fetch caller supplied a URL or a request. */
export function fetchUrl(resource: Parameters<typeof fetch>[0])
{
  if (typeof resource === 'string') {
    return resource;
  }
  if (resource instanceof URL) {
    return resource.href;
  }
  return resource.url;
}

/** Ask for a priced response only when the administrator explicitly consented. */
export function verificationInput(commandId: string,
  action: typeof ProviderExample.Reachability | typeof VerificationExample.PaidTest)
{
  const input = { commandId, expectedRevision: 2, action };
  if (action === VerificationExample.PaidTest) {
    return { ...input, model: BindingExample.Alternative,
      priceTableId: 'openai-2026-10-02-all-eur95', consent: true };
  }
  return input;
}

/** Create a separate provider and allow the owner to verify its first key. */
export async function preparesVerificationProvider(providerId: string)
{
  const create = { action: VerificationExample.Create, commandId: `create-${providerId}`, providerId,
    expectedRevision: 0, provider: ProviderExample.Service, name: providerId };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', create)).statusCode, 200);
  for await (const row of nats.store.readStream(`provider-${providerId}`)) {
    await auth.handler.handle(row.event, pgDb(dbs.queue));
  }
  const key = { commandId: `key-${providerId}`, expectedRevision: 1, key: 'fixture-only-key' };
  assert.equal((await request(HttpMethod.Write, `/api/org/providers/${providerId}/key`,
    key)).statusCode, 200);
  const budget = { scope: VerificationExample.Global, ceilingCents: 1000, dailyCeilingCents: 1000,
    setBy: AccessRole.Owner };
  await actor.configure(budget);
}

/** Read the entire response object for exact comparisons and malformed requests. */
export function received(reply: LightMyRequestResponse)
{
  return messageObjectSchema.parse(reply.json());
}

/** Check a provider’s saved settings or command status without changing them. */
export async function readProvider(url: string)
{
  const response = await request(HttpMethod.Read, url);
  return received(response);
}
