import { randomUUID } from 'node:crypto';
import { readEventAt } from '@opencrane/event-store';
import { expect, it, onTestFinished } from 'vitest';
import { buildServer } from '../src/server.ts';
import { personalKeyFixture } from './support/personal-key.ts';
import { integrationSessionHeaders } from './support/integration-session.ts';
import { testAuthConfig } from './support/test-auth-config.ts';

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const headers = integrationSessionHeaders(config);

async function requestJourney() {
  const setup = await personalKeyFixture();
  function memberId(_silo: string, _issuer: string, subject: string) {
    return Promise.resolve(subject);
  }
  const memberReads = { silo: 'test', store: setup.nats.store, binding: setup.binding,
    db: setup.db, feed: { memberId } };
  const app = buildServer(config, { memberReads });
  async function closeApp() {
    await app.close();
  }
  onTestFinished(closeApp);
  const requestId = randomUUID();
  const payload = { requestId, name: 'Calendar', purpose: 'Plan my week',
    link: 'https://example.test/calendar' };
  const reply = await app.inject({ method: 'POST', url: '/api/my/addon-requests',
    headers: headers('alice'), payload });
  expect(reply.statusCode, reply.body).toBe(201);
  const subject = `addon-${requestId}`;
  const position = await setup.nats.store.head(subject);
  const saved = await readEventAt(setup.nats.store, subject, position, performance.now() + 10_000);
  expect(saved?.event).toMatchObject({ type: 'addon.requested',
    principal: { kind: 'human', id: 'alice' }, data: { ...payload, requestedBy: 'alice' } });
  const forbidden = await app.inject({ method: 'POST',
    url: `/api/org/addon-requests/${requestId}/decision`, headers: headers('bob'),
    payload: { outcome: 'declined', reason: 'No thanks' } });
  expect(forbidden.statusCode, forbidden.body).toBe(403);
  expect(await setup.nats.store.head(subject)).toBe(position);
}

it('records a member request and refuses a non-admin decision', requestJourney, 120_000);
