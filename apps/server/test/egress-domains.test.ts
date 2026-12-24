import { z } from 'zod';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { encodeSession } from '@opencrane/auth';
import { buildServer } from '../src/server.ts';
import { testAuthConfig } from './support/test-auth-config.ts';
import { createStore, memberAuthorisation } from '@opencrane/authz';
import { databases, openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { pgDb } from '@opencrane/projections';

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
  const data: unknown = info.json();
  const config = z.object({ config: z.record(z.string(), z.unknown()) }).parse(data).config;
  const updated = { ...config, duplicate_window: 100_000_000 };
  const response = await nats.connection.request('$JS.API.STREAM.UPDATE.EVENTS',
    new TextEncoder().encode(JSON.stringify(updated)));
  expect(z.object({ error: z.unknown().optional() }).parse(response.json()).error).toBeUndefined();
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
    const response = await app.inject({ url: '/api/org/egress/domains', method: 'POST',
      headers, payload });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ domains: ['example.com'] });
  } finally { await app.close(); }
}
it('serves the admin setting through authenticated routes and rejects another browser origin',
  httpSettingsCheckAccess);
