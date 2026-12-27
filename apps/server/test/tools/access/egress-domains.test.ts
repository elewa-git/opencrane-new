import { z } from 'zod';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { encodeSession } from '@opencrane/auth/session';
import { buildServer } from '../../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { pgDb } from '@opencrane/projections-database/postgres';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let binding: Awaited<ReturnType<typeof createStore>>;
function options() {
  return { silo: 'test', store: nats.store, binding };
}
async function initialise() {
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  binding = await createStore(fga.apiUrl, 'test');
  const joined = { ...event('joined', 'member-alice'), data: {
    memberId: 'alice', role: 'admin', displayName: 'Alice', email: 'alice@example.test',
  } };
  expect((await nats.store.append({ event: joined, expectedSequence: 0 })).status).toBe('appended');
  await memberAuthorisation(binding).handler.handle(joined, pgDb(dbs.queue));
  const info = await nats.connection.request('$JS.API.STREAM.INFO.EVENTS');
  const streamInfo = z.object({ config: z.record(z.string(), z.json()) });
  const { config } = streamInfo.parse(info.json());
  const updated = { ...config, duplicate_window: 100_000_000 };
  const response = await nats.connection.request('$JS.API.STREAM.UPDATE.EVENTS',
    new TextEncoder().encode(JSON.stringify(updated)));
  const streamUpdate = z.object({ error: z.json().optional() });
  const { error } = streamUpdate.parse(response.json());
  expect(error).toBeUndefined();
}
async function close() {
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
beforeAll(initialise, 120_000);
afterAll(close);

async function organisationDomainSettings() {
  const settings = await import('@opencrane/computers-destinations');
  expect(await settings.readDomains(options(), 'alice'))
    .toEqual({ domains: [], sequence: 0 });
  const command = { domains: ['Example.COM'], commandId: 'domain-list', expectedSequence: 0 };
  const invalid = { ...command, expectedSequence: -1 };
  const wrongSilo = { ...options(), silo: 'other' };
  await expect(settings.setDomains(wrongSilo, 'alice', invalid)).rejects.toThrow('Wrong silo');
  await expect(settings.setDomains(options(), 'unknown', invalid)).rejects.toBeInstanceOf(z.ZodError);
  const saved = await settings.setDomains(options(), 'alice', command);
  expect(saved.domains).toEqual(['example.com']);
  expect(saved.sequence).toBeGreaterThan(0);
  expect(await settings.readDomains(options(), 'alice')).toEqual(saved);
  expect(await settings.setDomains(options(), 'alice', command)).toEqual(saved);
  await expect(settings.setDomains(options(), 'alice', { ...command, domains: ['other.com'] }))
    .rejects.toThrow('Conflict');
  await expect(settings.setDomains(options(), 'alice', { ...command, commandId: 'stale-list' }))
    .rejects.toThrow('Conflict');
  await expect(settings.readDomains(options(), 'unknown')).rejects.toThrow();
  await expect(settings.setDomains(options(), 'unknown', command)).rejects.toThrow();
  const clearing = { domains: [], commandId: 'clear-list', expectedSequence: saved.sequence };
  expect((await settings.setDomains(options(), 'alice', clearing)).domains).toEqual([]);
}
it('saves, restores and clears the organisation domain list with admin access and conflict checks',
  organisationDomainSettings);

async function httpSettingsCheckAccess() {
  const config = testAuthConfig({ expectedOrgId: 'org-test' });
  function memberId() { return Promise.resolve('alice'); }
  const modelAccess = { ...options(), db: pgDb(dbs.queue), feed: { memberId } };
  const app = buildServer(config, { modelAccess });
  const session = { sub: 'alice', orgId: 'org-test', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  try {
    const missing = await app.inject({ url: '/api/org/egress/domains' });
    expect(missing.statusCode).toBe(401);
    const current = await app.inject({ url: '/api/org/egress/domains', headers });
    expect(current.statusCode).toBe(200);
    const saved = z.object({ domains: z.array(z.string()), sequence: z.number() })
      .parse(current.json());
    const payload = { domains: ['example.com'], commandId: 'browser-save',
      expectedSequence: saved.sequence };
    const foreignHeaders = { ...headers, origin: 'https://other.example.test' };
    const refused = await app.inject({ url: '/api/org/egress/domains', method: 'POST',
      headers: foreignHeaders, payload });
    expect(refused.statusCode).toBe(403);
    const invalid = { ...payload, expectedSequence: -1 };
    const invalidRequest = {
      url: '/api/org/egress/domains', method: 'POST', headers, payload: invalid,
    } as const;
    const untrusted = { ...invalidRequest, headers: foreignHeaders };
    const denied = await app.inject(untrusted);
    expect(denied.statusCode).toBe(403);
    const rejected = await app.inject(invalidRequest);
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toEqual({ status: 'refused' });
    const response = await app.inject({ url: '/api/org/egress/domains', method: 'POST',
      headers, payload });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ domains: ['example.com'] });
  } finally { await app.close(); }
}
it('serves the admin setting through authenticated routes and rejects another browser origin',
  httpSettingsCheckAccess);
