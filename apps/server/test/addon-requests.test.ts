import { randomUUID } from 'node:crypto';
import { readEventAt } from '@opencrane/event-store';
import { connectMcpCatalogue, addonRequests, members, ProjectionRunner }
  from '@opencrane/projections';
import { addonRequestsSchema } from '@opencrane/protocol';
import { createLogger } from '@opencrane/observability';
import { expect, it, onTestFinished } from 'vitest';
import { buildServer } from '../src/server.ts';
import { personalKeyFixture } from './support/personal-key.ts';
import { integrationSessionHeaders } from './support/integration-session.ts';
import { testAuthConfig } from './support/test-auth-config.ts';

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const sessionHeaders = integrationSessionHeaders(config);
function headers(member: string) {
  return { ...sessionHeaders(member), origin: new URL(config.redirectUri).origin };
}

async function fixture() {
  const setup = await personalKeyFixture();
  if (!setup.databaseUrl) throw new Error('Missing fixture database URL');
  const catalogue = connectMcpCatalogue(setup.databaseUrl);
  onTestFinished(catalogue.close);
  const logger = createLogger('addon-requests-test', { level: 'silent' });
  const runner = new ProjectionRunner(setup.db, setup.nats.reader, logger);
  await runner.initialise(members);
  await runner.initialise(addonRequests);
  await runner.run(members);
  function memberId(_silo: string, _issuer: string, subject: string) {
    return Promise.resolve(subject);
  }
  const memberReads = { silo: 'test', store: setup.nats.store, binding: setup.binding,
    db: setup.db, feed: { memberId } };
  const app = buildServer(config, { memberReads, integrations: { ...memberReads, catalogue } });
  async function closeApp() {
    await app.close();
  }
  onTestFinished(closeApp);
  async function project() {
    await runner.initialise(addonRequests);
    await runner.run(addonRequests);
  }
  async function submit(member: string, overrides: Record<string, unknown> = {}) {
    const payload = { requestId: randomUUID(), name: 'Calendar', purpose: 'Plan my week',
      link: 'https://example.test/calendar', ...overrides };
    const reply = await app.inject({ method: 'POST', url: '/api/my/addon-requests',
      headers: headers(member), payload });
    return { reply, payload };
  }
  async function decide(member: string, requestId: string, payload: Record<string, unknown>) {
    return app.inject({ method: 'POST', url: `/api/org/addon-requests/${requestId}/decision`,
      headers: headers(member), payload });
  }
  async function list(member: string, admin = false) {
    const url = admin ? '/api/org/addon-requests' : '/api/my/addon-requests';
    return app.inject({ url, headers: headers(member) });
  }
  return { setup, app, project, submit, decide, list };
}

async function requestJourney() {
  const { setup, project, submit, decide, list } = await fixture();
  const { reply, payload } = await submit('alice');
  expect(reply.statusCode, reply.body).toBe(201);
  const subject = `addon-${payload.requestId}`;
  const position = await setup.nats.store.head(subject);
  const saved = await readEventAt(setup.nats.store, subject, position, performance.now() + 10_000);
  expect(saved?.event).toMatchObject({ type: 'addon.requested',
    principal: { kind: 'human', id: 'alice' }, data: { ...payload, requestedBy: 'alice' } });
  const forbidden = await decide('bob', payload.requestId,
    { outcome: 'declined', reason: 'No thanks' });
  expect(forbidden.statusCode, forbidden.body).toBe(403);
  expect(forbidden.json<unknown>()).toMatchObject({ reason: 'admin_required' });
  expect(await setup.nats.store.head(subject)).toBe(position);
  const second = await submit('alice', { name: 'Stock' });
  expect(second.reply.statusCode).toBe(201);
  await project();
  const own = await list('alice');
  expect(own.headers['cache-control']).toBe('no-store');
  expect(addonRequestsSchema.parse(own.json<unknown>()).rows).toHaveLength(2);
  expect(addonRequestsSchema.parse((await list('bob')).json<unknown>()).rows).toEqual([]);
  expect((await list('bob', true)).statusCode).toBe(403);
  const queue = await list('admin', true);
  expect(addonRequestsSchema.parse(queue.json<unknown>()).rows[0]).toMatchObject({ requesterName: 'alice',
    decision: null });
  const unreviewed = await decide('admin', payload.requestId,
    { outcome: 'added', serverId: setup.serverId });
  expect(unreviewed.statusCode).toBe(409);
  expect(unreviewed.json<unknown>()).toMatchObject({ status: 'unreviewed_tool' });
  await setup.review('none');
  await setup.project();
  const added = await decide('admin', payload.requestId,
    { outcome: 'added', serverId: setup.serverId });
  expect(added.statusCode, added.body).toBe(200);
  const declined = await decide('admin', second.payload.requestId,
    { outcome: 'declined', reason: 'Already provided by Calendar' });
  expect(declined.statusCode, declined.body).toBe(200);
  const duplicate = await decide('admin', payload.requestId,
    { outcome: 'declined', reason: 'Changed my mind' });
  expect(duplicate.statusCode).toBe(409);
  await project();
  const outcomes = addonRequestsSchema.parse((await list('alice')).json<unknown>()).rows;
  expect(outcomes).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'Calendar',
      decision: { outcome: 'added', serverId: setup.serverId } }),
    expect.objectContaining({ name: 'Stock',
      decision: { outcome: 'declined', reason: 'Already provided by Calendar' } }),
  ]));
  await addonRequests.drop(setup.db);
  await addonRequests.create(setup.db);
  await setup.db.query('DELETE FROM projection_events WHERE projection = $1', [addonRequests.name]);
  await setup.db.query('DELETE FROM projection_checkpoints WHERE name = $1', [addonRequests.name]);
  await project();
  expect(addonRequestsSchema.parse((await list('alice')).json<unknown>()).rows).toEqual(outcomes);
}

it('records private requests, checks admin decisions and replays both outcomes',
  requestJourney, 120_000);

async function refusedInput() {
  const { app, submit, decide, list } = await fixture();
  expect((await app.inject({ url: '/api/my/addon-requests' })).statusCode).toBe(401);
  const wrongOrg = await app.inject({ url: '/api/my/addon-requests',
    headers: sessionHeaders('alice', 'foreign') });
  expect(wrongOrg.statusCode).toBe(403);
  expect((await submit('missing')).reply.statusCode).toBe(403);
  expect((await submit('alice', { requestedBy: 'bob' })).reply.statusCode).toBe(400);
  expect((await submit('alice', { purpose: ' ' })).reply.statusCode).toBe(400);
  expect((await submit('alice', { purpose: '\u0000' })).reply.statusCode).toBe(400);
  expect((await submit('alice', { name: '\ud800' })).reply.statusCode).toBe(400);
  expect((await submit('alice', { link: 'javascript:alert(1)' })).reply.statusCode).toBe(400);
  const wrongOrigin = await app.inject({ method: 'POST', url: '/api/my/addon-requests',
    headers: { ...headers('alice'), origin: 'https://foreign.example.test' },
    payload: { requestId: randomUUID(), name: 'Calendar', purpose: 'Plan my week' } });
  expect(wrongOrigin.statusCode).toBe(403);
  const privateQuery = await app.inject({ url: '/api/my/addon-requests?memberId=alice',
    headers: headers('bob') });
  expect(privateQuery.statusCode).toBe(400);
  const { payload } = await submit('alice');
  const blank = await decide('admin', payload.requestId, { outcome: 'declined', reason: ' ' });
  expect(blank.statusCode).toBe(400);
  const unsafeReason = { outcome: 'declined', reason: '\u0000' };
  expect((await decide('admin', payload.requestId, unsafeReason)).statusCode).toBe(400);
  expect(addonRequestsSchema.parse((await list('bob')).json<unknown>()).rows).toEqual([]);
}

it('refuses forged owners, unsafe input, foreign origins and private-list filters',
  refusedInput, 120_000);
