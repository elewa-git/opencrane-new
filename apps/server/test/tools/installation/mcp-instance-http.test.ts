import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { mcpInstanceId } from '@opencrane/projections-tools-instances';
import { pgDb } from '@opencrane/projections-database/postgres';
import { buildServer } from '../../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

const config = testAuthConfig({ expectedOrgId: 'org-test' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let counter = 0;

async function initialise() {
  nats = await natsFixture();
  fga = await openfga();
  storage = await databases();
  const binding = await createStore(fga.apiUrl, 'test');
  const authorisation = memberAuthorisation(binding);
  for (const memberId of ['alice', 'bob', 'carol', 'dave']) {
    const role = memberId === 'carol' ? 'admin' : memberId === 'dave' ? 'owner' : 'member';
    const data = { memberId, role, email: `${memberId}@example.test`,
      displayName: memberId };
    const joined = envelope('test', `member-${memberId}`, 'member.joined', data);
    await nats.store.append({ event: joined, expectedSequence: 0 });
    await authorisation.handler.handle(joined, pgDb(storage.queue));
  }
  function memberId(_silo: string, _issuer: string, subject: string) {
    return Promise.resolve(['alice', 'bob', 'carol', 'dave'].includes(subject)
      ? subject : undefined);
  }
  const mcpInstances = { silo: 'test', store: nats.store, binding,
    db: pgDb(storage.queue), feed: { memberId } };
  app = buildServer(config, { mcpInstances });
}
beforeAll(initialise, 120_000);

async function close() {
  await app?.close();
  await storage?.close();
  await fga?.close();
  await nats?.close();
}
afterAll(close);

function headers(memberId = 'alice', orgId = 'org-test') {
  const now = Math.floor(Date.now() / 1000);
  const session = { sub: memberId, orgId, roles: ['owner'], authTime: now, exp: now + 60 };
  return { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
}

async function start(siloId = 'test', userId = 'alice') {
  counter += 1;
  const identity = { siloId, userId, profileId: `profile-${counter}`,
    serverId: 'server-id', startupAccessGeneration: 1 };
  const instanceId = mcpInstanceId(identity);
  const requestedAt = new Date().toISOString();
  const deadline = new Date(Date.parse(requestedAt) + 20_000).toISOString();
  const data = { ...identity, instanceId, connectionId: 'connection-id',
    imageDigest: 'a'.repeat(64), installGeneration: 1, upstreamBindingDigest: 'b'.repeat(64),
    workloadSpecDigest: 'c'.repeat(64), runGeneration: 1, changeRef: `start-${counter}`,
    requestedAt, deadline };
  const event = envelope(siloId, `mcp-instance-${instanceId}`,
    'mcp.instance_start_requested', data);
  const result = await nats.store.append({ event, expectedSequence: 0 });
  if (result.status !== 'appended') throw new Error('Start fixture failed');
  const reference = { instanceId, profileId: identity.profileId, serverId: identity.serverId };
  const stop = { changeRef: `stop-${counter}`, expectedSequence: result.sequence };
  return { reference, data, event, sequence: result.sequence, stop };
}

function instanceUrl(reference: Awaited<ReturnType<typeof start>>['reference'], action = '') {
  const profileId = encodeURIComponent(reference.profileId);
  return `/api/my/tools/${reference.serverId}/profiles/${profileId}/instance${action}` +
    `?instanceId=${reference.instanceId}`;
}

function changeUrl(reference: Awaited<ReturnType<typeof start>>['reference'], changeRef: string) {
  const query = new URLSearchParams(reference);
  return `/api/my/tools/changes/${changeRef}?${query.toString()}`;
}

async function readsWithoutEffects() {
  const fixture = await start();
  const append = vi.spyOn(nats.store, 'append');
  try {
    const status = await app.inject({ url: instanceUrl(fixture.reference), headers: headers() });
    expect(status.statusCode).toBe(200);
    expect(status.headers['cache-control']).toBe('no-store');
    expect(status.json()).toMatchObject({ state: 'waking', runGeneration: 1,
      sequence: fixture.sequence, changeRef: fixture.data.changeRef });
    expect(status.body).not.toMatch(/podUid|imageDigest|workloadSpecDigest|connectionId/u);
    const original = await app.inject({ url: changeUrl(fixture.reference, fixture.data.changeRef),
      headers: headers() });
    expect(original.statusCode).toBe(200);
    expect(original.json()).toMatchObject({ status: 'applied', sequence: fixture.sequence });
    const missing = await app.inject({ url: changeUrl(fixture.reference, 'missing'),
      headers: headers() });
    expect(missing.statusCode).toBe(200);
    expect(missing.json()).toEqual({ status: 'unknown' });
    const absent = { ...fixture.reference, instanceId: 'f'.repeat(64) };
    const unknown = await app.inject({ url: changeUrl(absent, 'missing'), headers: headers() });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual({ status: 'unknown' });
    expect(append).not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
  }
}
it('reads safe status and original intent without waking, releasing or making 404 terminal',
  readsWithoutEffects);

const foreignCases = ['silo', 'user', 'profile', 'server', 'renamed profile'] as const;
async function refusesForeign(field: (typeof foreignCases)[number]) {
  const fixture = await start(field === 'silo' ? 'foreign' : 'test');
  const reference = { ...fixture.reference };
  if (field === 'profile') reference.profileId = 'foreign';
  if (field === 'server') reference.serverId = 'foreign';
  if (field === 'renamed profile') reference.profileId = 'My renamed profile';
  const caller = headers(field === 'user' ? 'bob' : 'alice');
  const requests = [
    { method: 'GET' as const, url: instanceUrl(reference), headers: caller },
    { method: 'GET' as const, url: changeUrl(reference, fixture.data.changeRef), headers: caller },
    { method: 'POST' as const, url: instanceUrl(reference, '/stop'), headers: caller,
      payload: fixture.stop },
  ];
  for (const request of requests) {
    const response = await app.inject(request);
    expect([400, 404]).toContain(response.statusCode);
    expect(response.headers['cache-control']).toBe('no-store');
  }
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it.each(foreignCases)('refuses a foreign %s over HTTP', refusesForeign);

async function refusesStaleAndChanged() {
  const fixture = await start();
  const url = instanceUrl(fixture.reference, '/stop');
  const stale = { ...fixture.stop, expectedSequence: 0 };
  const response = await app.inject({ method: 'POST', url, headers: headers(), payload: stale });
  expect(response.statusCode).toBe(409);
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
  const request = { method: 'POST' as const, url, headers: headers(), payload: fixture.stop };
  const saved = await app.inject(request);
  expect(saved.statusCode).toBe(200);
  const retry = await app.inject(request);
  expect(retry.json()).toEqual(saved.json());
  const changed = { ...fixture.stop, expectedSequence: 0 };
  const conflict = await app.inject({ ...request, payload: changed });
  expect(conflict.statusCode).toBe(409);
  const rows = await history(nats.store, fixture.event.subject, 'test');
  expect(rows).toHaveLength(2);
  expect(rows[1]?.event.type).toBe('mcp.instance_stop_requested');
  expect(rows[1]?.event.principal).toEqual({ kind: 'human', id: 'alice' });
  const original = await app.inject({ url: changeUrl(fixture.reference, fixture.stop.changeRef),
    headers: headers() });
  expect(original.json()).toEqual(saved.json());
}
it('refuses stale revisions, stale runs and changed duplicate payloads over HTTP',
  refusesStaleAndChanged);

async function refusesWakeAndForgedInput() {
  const fixture = await start();
  const wake = await app.inject({ method: 'POST', url: instanceUrl(fixture.reference, '/wake'),
    headers: headers(), payload: fixture.stop });
  expect(wake.statusCode).toBe(409);
  expect(wake.json()).toEqual({ status: 'refused', reason: 'profile_or_admission_unavailable' });
  for (const extra of [{ userId: 'bob' }, { siloId: 'foreign' },
    { profileId: 'foreign' }, { serverId: 'foreign' }, { startupAccessGeneration: 2 },
    { runGeneration: 2 }, { action: 'wake' }]) {
    const payload = { ...fixture.stop, ...extra };
    const response = await app.inject({ method: 'POST',
      url: instanceUrl(fixture.reference, '/stop'), headers: headers(), payload });
    expect(response.statusCode).toBe(400);
  }
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it('keeps wake closed and refuses caller-selected identity or action', refusesWakeAndForgedInput);

async function refusesUntrustedSessions() {
  const fixture = await start();
  const url = instanceUrl(fixture.reference, '/stop');
  const cases = [
    { headers: {}, code: 401 },
    { headers: headers('alice', 'foreign'), code: 403 },
    { headers: headers('unmapped'), code: 403 },
    { headers: { ...headers(), origin: 'https://foreign.example' }, code: 403 },
    { headers: { cookie: headers().cookie }, code: 403 },
  ];
  for (const testCase of cases) {
    const response = await app.inject({ method: 'POST', url, headers: testCase.headers,
      payload: fixture.stop });
    expect(response.statusCode).toBe(testCase.code);
    expect(response.headers['cache-control']).toBe('no-store');
  }
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it('requires a mapped member in this organisation and same-origin writes',
  refusesUntrustedSessions);

async function refusesMissingSetup() {
  const fixture = await start();
  const unavailableApp = buildServer(config);
  try {
    const response = await unavailableApp.inject({ url: instanceUrl(fixture.reference),
      headers: headers() });
    expect(response.statusCode).toBe(503);
    expect(response.headers['cache-control']).toBe('no-store');
  } finally {
    await unavailableApp.close();
  }
}
it('reports missing instance dependencies as unavailable', refusesMissingSetup);

async function retainsOriginalRun() {
  const fixture = await start();
  const observation = { instanceId: fixture.reference.instanceId, runGeneration: 1,
    startChangeRef: fixture.data.changeRef, podUid: 'original-pod',
    workloadSpecDigest: fixture.data.workloadSpecDigest, state: 'starting' };
  const observed = envelope('test', fixture.event.subject, 'mcp.instance_observed', observation);
  const result = await nats.store.append({ event: observed, expectedSequence: fixture.sequence });
  if (result.status !== 'appended') throw new Error('Observation fixture failed');
  const payload = { ...fixture.stop, expectedSequence: result.sequence };
  const request = { method: 'POST' as const, url: instanceUrl(fixture.reference, '/stop'),
    headers: headers(), payload };
  const saved = await app.inject(request);
  expect(saved.statusCode).toBe(200);
  const stopReceipt = saved.json<{ sequence: number }>();
  const absent = envelope('test', fixture.event.subject, 'mcp.instance_observed',
    { ...observation, state: 'absent' });
  const stopped = await nats.store.append({ event: absent, expectedSequence: stopReceipt.sequence });
  if (stopped.status !== 'appended') throw new Error('Absence fixture failed');
  const next = envelope('test', fixture.event.subject, 'mcp.instance_start_requested',
    { ...fixture.data, runGeneration: 2, changeRef: `next-${counter}` });
  await nats.store.append({ event: next, expectedSequence: stopped.sequence });
  const retry = await app.inject(request);
  expect(retry.statusCode).toBe(200);
  expect(retry.json()).toEqual(saved.json());
  const original = await app.inject({ url: changeUrl(fixture.reference, payload.changeRef),
    headers: headers() });
  expect(original.json()).toEqual(saved.json());
  const stale = { ...payload, changeRef: `stale-${counter}` };
  const refused = await app.inject({ ...request, payload: stale });
  expect(refused.statusCode).toBe(409);
  expect(await history(nats.store, fixture.event.subject, 'test')).toHaveLength(5);
}
it('derives the run and keeps the original receipt after a later run starts', retainsOriginalRun);

async function refusesMalformedBodies() {
  const fixture = await start();
  const caller = { ...headers(), 'content-type': 'application/json' };
  for (const payload of ['{', JSON.stringify({ padding: 'x'.repeat(4096) })]) {
    const response = await app.inject({ method: 'POST',
      url: instanceUrl(fixture.reference, '/stop'), headers: caller, payload });
    expect([400, 413]).toContain(response.statusCode);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ status: 'refused' });
  }
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it('refuses malformed and oversized bodies without caching parser errors', refusesMalformedBodies);

async function sanitisesUnavailableReads() {
  const fixture = await start();
  const originalRead = nats.store.readStream.bind(nats.store);
  function unavailable(subject: string, fromSequence?: number, deadline?: number) {
    if (subject === fixture.event.subject) {
      throw new Error('Private upstream response with sensitive details');
    }
    return originalRead(subject, fromSequence, deadline);
  }
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(unavailable);
  try {
    const response = await app.inject({ url: changeUrl(fixture.reference, fixture.data.changeRef),
      headers: headers() });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
    expect(response.headers['cache-control']).toBe('no-store');
  } finally {
    read.mockRestore();
  }
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it('keeps an unavailable read unknown and hides internal response details', sanitisesUnavailableReads);

async function refusesRemovalDuringRead() {
  const fixture = await start();
  const originalRead = nats.store.readStream.bind(nats.store);
  const originalAppend = nats.store.append.bind(nats.store);
  const subjects: string[] = [];
  async function* removeDuringRead(subject: string, fromSequence?: number, deadline?: number) {
    subjects.push(subject);
    for await (const row of originalRead(subject, fromSequence, deadline)) {
      yield row;
    }
    if (subject === fixture.event.subject) {
      const removed = envelope('test', 'member-alice', 'member.removed',
        { memberId: 'alice', removedBy: 'admin' });
      const expectedSequence = await nats.store.head('member-alice');
      await originalAppend({ event: removed, expectedSequence });
    }
  }
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(removeDuringRead);
  try {
    const response = await app.inject({ url: instanceUrl(fixture.reference), headers: headers() });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
    for (const subject of subjects) {
      expect(subject).not.toMatch(/^conversation-/u);
    }
  } finally {
    read.mockRestore();
  }
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it('checks membership after loading status without reading a conversation', refusesRemovalDuringRead);

async function memberCannotObserve() {
  const fixture = await start();
  const payload = { changeRef: 'observe', expectedSequence: fixture.sequence, state: 'starting' };
  const request = { method: 'POST' as const,
    url: `/internal/mcp/instances/${fixture.reference.instanceId}/observations`,
    headers: headers(), payload };
  const response = await app.inject(request);
  expect(response.statusCode).toBe(403);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it('registers observations but refuses a member session without a worker pass', memberCannotObserve);

function adminUrl(reference: Awaited<ReturnType<typeof start>>['reference'], action: string) {
  return `/api/org/integrations/${reference.serverId}/instances/${reference.instanceId}${action}`;
}

async function adminRoutes() {
  const fixture = await start('test', 'bob');
  const url = adminUrl(fixture.reference, '/stop');
  const payload = { ...fixture.stop, profileId: fixture.reference.profileId };
  const request = { method: 'POST' as const, url, headers: headers('carol'), payload };
  const saved = await app.inject(request);
  expect(saved.statusCode).toBe(200);
  expect(saved.headers['cache-control']).toBe('no-store');
  expect(saved.json()).toEqual({ status: 'applied', changeRef: payload.changeRef,
    sequence: fixture.sequence + 1, runGeneration: 1, reason: 'admin_stop' });
  const ownerStatus = await app.inject({ url: instanceUrl(fixture.reference),
    headers: headers('bob') });
  expect(ownerStatus.json()).toMatchObject({ state: 'stopping', reason: 'admin_stop' });
  const change = adminUrl(fixture.reference,
    `/changes/${payload.changeRef}?profileId=${fixture.reference.profileId}`);
  expect((await app.inject({ url: change, headers: headers('carol') })).json())
    .toEqual(saved.json());
  const missing = adminUrl(fixture.reference,
    `/changes/${fixture.data.changeRef}?profileId=${fixture.reference.profileId}`);
  expect((await app.inject({ url: missing, headers: headers('carol') })).json())
    .toEqual({ status: 'unknown' });
  const absent = { ...fixture.reference, instanceId: 'f'.repeat(64) };
  const absentChange = adminUrl(absent,
    `/changes/${payload.changeRef}?profileId=${fixture.reference.profileId}`);
  const unknown = await app.inject({ url: absentChange, headers: headers('carol') });
  expect(unknown.statusCode).toBe(404);
  expect(unknown.json()).toEqual({ status: 'unknown' });
  expect((await app.inject(request)).json()).toEqual(saved.json());
  expect((await app.inject({ ...request, payload: { ...payload,
    expectedSequence: fixture.sequence + 1 } })).statusCode).toBe(409);
  expect(await history(nats.store, fixture.event.subject, 'test')).toHaveLength(2);
}
it('lets an admin stop another member’s instance and read only their change', adminRoutes);

async function adminMemberRefusals() {
  const fixture = await start();
  const url = adminUrl(fixture.reference, '/stop');
  const payload = { ...fixture.stop, profileId: fixture.reference.profileId };
  const read = vi.spyOn(nats.store, 'readStream');
  try {
    for (const memberId of ['alice', 'bob']) {
      const response = await app.inject({ method: 'POST', url,
        headers: headers(memberId), payload });
      expect(response.statusCode).toBe(403);
    }
    const otherOrganisation = await app.inject({ method: 'POST', url,
      headers: headers('carol', 'foreign'), payload });
    expect(otherOrganisation.statusCode).toBe(403);
    expect(read).not.toHaveBeenCalledWith(fixture.event.subject,
      expect.anything(), expect.anything());
  } finally {
    read.mockRestore();
  }
  for (const action of ['', '/stop', '/wake']) {
    const requestUrl = instanceUrl(fixture.reference, action);
    let response;
    if (action) {
      response = await app.inject({ method: 'POST', url: requestUrl,
        headers: headers('carol'), payload: fixture.stop });
    } else {
      response = await app.inject({ method: 'GET', url: requestUrl,
        headers: headers('carol') });
    }
    expect(response.statusCode).toBe(404);
  }
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it('refuses members before reading history and hides owner routes from admins',
  adminMemberRefusals);

async function memberCannotReadAdminStop() {
  const fixture = await start();
  const url = adminUrl(fixture.reference,
    `/changes/${fixture.stop.changeRef}?profileId=${fixture.reference.profileId}`);
  const read = vi.spyOn(nats.store, 'readStream');
  try {
    const request = { method: 'GET' as const, url, headers: headers('alice') };
    const response = await app.inject(request);
    expect(response.statusCode).toBe(403);
    expect(response.headers['cache-control']).toBe('no-store');
    function readsInstance(call: unknown[]) {
      return call[0] === fixture.event.subject;
    }
    expect(read.mock.calls.some(readsInstance)).toBe(false);
  } finally {
    read.mockRestore();
  }
  expect(await nats.store.head(fixture.event.subject)).toBe(fixture.sequence);
}
it('refuses a plain member’s admin stop GET before reading instance history',
  memberCannotReadAdminStop);
