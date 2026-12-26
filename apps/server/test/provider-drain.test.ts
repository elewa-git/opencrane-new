import type { EventPayload } from '@opencrane/events-definitions/types';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { parseEventByType } from '@opencrane/events/parse';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, natsFixture } from '@opencrane/event-store/testing';
import { pgDb } from '@opencrane/projections/postgres';
import { providers } from '@opencrane/projections/providers';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildProviderProjection } from '@opencrane/projections/provider-rebuild';
import { createLogger } from '@opencrane/observability';
import { providerSecretRef } from '@opencrane/models/providers';
import { buildServer } from '../src/server.ts';
import { chatModel, chatVerification } from './support/conversations/chat-default.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
afterEach(vi.restoreAllMocks);
const config = testAuthConfig({ expectedOrgId: 'org-acme' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let auth: ReturnType<typeof memberAuthorisation>;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let counter = 0;
export interface FixtureAppendOptions {
  subject: string;
  type: string;
  data: EventPayload;
  apply?: boolean;
}

async function appendAndAuthorise(
  { subject, type, data, apply = true }: FixtureAppendOptions,
) {
  const { event: record } = await appendEvent(nats.store, {
    id: `binding-${++counter}`, subject, type, silo: 'acme', data,
    principal: { kind: 'human' as const, id: 'owner' },
  });
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(dbs.queue));
  }
}
async function connection(providerId: string, verified = true, apply = true,
  models = [chatModel]) {
  const common = { providerId, changedBy: 'owner' };
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: 'provider.created',
    data: { ...common, revision: 1, provider: 'openai', name: providerId }, apply,
  });
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: 'provider.key_saved',
    data: { ...common, revision: 2,
      secretRef: providerSecretRef('acme', providerId, `binding-${counter + 1}`) },
  });
  if (verified) {
    await appendAndAuthorise({
      subject: `provider-${providerId}`, type: 'provider.verification_recorded',
      data: { ...common, revision: 2, kind: 'reachability', attemptId: 'check', outcome: 'pass' },
    });
  }
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: 'provider.models_selected',
    data: { ...common, revision: 3, models },
  });
}
async function readyConnection(providerId: string, models = [chatModel]) {
  await connection(providerId, true, true, models);
  const verification = chatVerification(providerId);
  await appendAndAuthorise(verification);
}
async function initialise() {
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  binding = await createStore(fga.apiUrl, 'acme');
  auth = memberAuthorisation(binding);
  for (const [memberId, role] of [['owner', 'owner'], ['admin', 'admin'], ['bob', 'member']]) {
    await appendAndAuthorise({
      subject: `member-${memberId}`, type: 'member.joined',
      data: { memberId, role,
        email: `${memberId}@example.test`, displayName: memberId, invitationId: 'invite' },
    });
  }
  for (const assistantId of ['one', 'two']) {
    await appendAndAuthorise({
      subject: `assistant-${assistantId}`, type: 'assistant.created',
      data: { assistantId, ownerId: 'bob', kind: 'personal' },
    });
  }
  await readyConnection('primary');
  await readyConnection('secondary');
  await readyConnection('lost-reachability');
  await readyConnection('no-enabled-models', []);
  await connection('unverified', false);
  await connection('untested');
  await connection('unapplied', true, false);
  function memberId(_silo: string, _issuer: string, sub: string) {
    return Promise.resolve(sub);
  }
  const options = { silo: 'acme', binding, store: nats.store, db: pgDb(dbs.queue),
    feed: { memberId } };
  app = buildServer(config, { providers: options });
  runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader,
    createLogger('provider-drain', { level: 'silent' }));
  await runner.initialise(providers);
}
beforeAll(initialise, 120_000);
async function close() {
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
afterAll(close);
function request(method: 'GET' | 'POST', providerId = 'primary', payload?: unknown,
  sub = 'owner', origin = 'https://app.example.test', orgId = 'org-acme', suffix = 'drain') {
  const session = { sub, orgId, roles: ['owner'], authTime: 1, exp: 2000000000 };
  const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  const headers = { origin, 'content-type': 'application/json', cookie };
  const route = `/api/org/providers/${providerId}`;
  const url = suffix ? `${route}/${suffix}` : route;
  const options = { method, url, headers,
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }) };
  return app.inject(options);
}
async function input(action = 'start', overrides: Record<string, unknown> = {},
  providerId = 'primary') {
  const response = await request('GET', providerId);
  expect(response.statusCode).toBe(200);
  const current = response.json<{ revision: number; sequence: number;
    expectedProviderSequence: number }>();
  return {
    commandId: `drain-${++counter}`, action, expectedRevision: current.revision,
    expectedProviderSequence: current.expectedProviderSequence,
    expectedDrainSequence: current.sequence, ...overrides,
  };
}
async function recordsAndRecovers() {
  const command = await input();
  const before = await nats.store.head();
  const saved = await request('POST', 'primary', command);
  expect(saved.statusCode).toBe(200);
  expect(saved.json()).toMatchObject({ operation: 'provider.managed_calls_drain_set' });
  expect(await nats.store.head()).toBe(before + 1);
  const position = await nats.store.head();
  expect((await request('GET')).json()).toMatchObject({ draining: true, enabled: false });
  expect((await request('POST', 'primary', command)).json()).toEqual(saved.json());
  expect((await request('POST', 'primary', command, 'admin')).statusCode).toBe(409);
  const status = await request('GET', 'primary', undefined, 'owner',
    'https://app.example.test', 'org-acme', `changes/${command.commandId}`);
  expect(status.statusCode).toBe(200);
  expect(status.json()).toMatchObject(saved.json());
  expect(await nats.store.head()).toBe(position);
  const changed = { ...command, action: 'cancel' };
  expect((await request('POST', 'primary', changed)).statusCode).toBe(409);
  const cancelOverrides = {};
  const cancel = await input('cancel', cancelOverrides, 'unverified');
  const cancelled = await request('POST', 'unverified', cancel, 'admin');
  expect(cancelled.statusCode).toBe(200);
  expect(await nats.store.head()).toBe(position + 1);
  expect((await request('GET')).json()).toMatchObject({ draining: false, enabled: false });
  // Recover the original start without silently starting another drain.
  expect((await request('POST', 'primary', command)).json()).toEqual(saved.json());
  expect((await request('GET')).json()).toMatchObject({ draining: false });
  await runner.run(providers);
  // Reorder physical storage to check replay without relying on the order of stored rows.
  await dbs.queue.query(`CREATE INDEX provider_drain_test_order
    ON providers (silo DESC, provider_id DESC)`);
  await dbs.queue.query('CLUSTER providers USING provider_drain_test_order');
  await dbs.queue.query('DROP INDEX provider_drain_test_order');
  const providerRows = 'SELECT * FROM providers ORDER BY silo, provider_id';
  const original = await dbs.queue.query(providerRows);
  const options = { verify: true };
  await rebuildProviderProjection(pgDb(dbs.queue), nats.reader,
    createLogger('provider-drain-replay', { level: 'silent' }), options);
  const rebuilt = await dbs.queue.query(providerRows);
  expect(rebuilt.rows).toEqual(original.rows);
  expect(await nats.store.head()).toBe(position + 1);
}
it('records one event per drain change and recovers old replies without repeating a change',
  recordsAndRecovers);

async function refusesUnreadyStart(providerId: string) {
  const overrides = {};
  const command = await input('start', overrides, providerId);
  const before = await nats.store.head();
  const refused = await request('POST', providerId, command);
  const read = await request('GET', providerId);
  try {
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ status: 'refused', reason: 'connection_not_ready' });
    expect(await nats.store.head()).toBe(before);
    expect(read.json()).toMatchObject({ draining: false, enabled: false });
  } finally {
    // Clear a drain saved by a regression so the next test starts with calls open.
    if (refused.statusCode === 200) {
      const cancel = await input('cancel', overrides, providerId);
      const cancelled = await request('POST', providerId, cancel);
      expect(cancelled.statusCode).toBe(200);
    }
  }
}
const unreadyConnections = ['unverified', 'untested', 'no-enabled-models'];
it.each(unreadyConnections)('refuses to start a drain from %s', refusesUnreadyStart);

async function refusesAfterLostReachability() {
  const providerId = 'lost-reachability';
  await runner.run(providers);
  const page = await request('GET', providerId, undefined, 'owner',
    'https://app.example.test', 'org-acme', '');
  expect(page.statusCode).toBe(200);
  expect(page.json()).toMatchObject({ rows: [{ providerId, status: 'ready' }] });

  const failedCheck = { kind: 'reachability', outcome: 'fail' } as const;
  const verification = chatVerification(providerId, failedCheck);
  await appendAndAuthorise(verification);
  // Use the new drain positions, as the page does when the owner clicks Pause.
  await refusesUnreadyStart(providerId);
}
it('refuses to pause when reachability fails after the page reads a ready connection',
  refusesAfterLostReachability);

async function refuses(overrides: Record<string, unknown>, code: number) {
  const command = await input('start', overrides);
  const before = await nats.store.head();
  expect((await request('POST', 'primary', command)).statusCode).toBe(code);
  expect(await nats.store.head()).toBe(before);
}
it.each([
  [{ expectedRevision: 2 }, 409], [{ expectedProviderSequence: 0 }, 409],
  [{ expectedDrainSequence: 999999 }, 409], [{ action: 'cancel' }, 409],
  [{ action: 'enable' }, 400], [{ silo: 'foreign' }, 400],
] as const)('refuses a stale or invalid drain change %j', refuses);

async function denied(sub: string, origin: string, orgId: string, providerId: string) {
  const command = await input();
  const before = await nats.store.head();
  const response = await request('POST', providerId, command, sub, origin, orgId);
  expect(response.statusCode).toBe(403);
  expect(await nats.store.head()).toBe(before);
}
it.each([
  ['bob', 'https://app.example.test', 'org-acme', 'primary'],
  ['owner', 'https://foreign.test', 'org-acme', 'primary'],
  ['owner', 'https://app.example.test', 'foreign', 'primary'],
  ['owner', 'https://app.example.test', 'org-acme', 'unapplied'],
  ['owner', 'https://app.example.test', 'org-acme', 'foreign'],
])('checks current authority, Origin and the connection receipt', denied);

async function recoversLostAppendReply() {
  const command = await input();
  const before = await nats.store.head();
  const appendOriginal = nats.store.append.bind(nats.store);
  async function loseReply(request: Parameters<typeof appendOriginal>[0]): Promise<never> {
    await appendOriginal(request);
    throw new Error('Test lost append reply');
  }
  const fault = vi.spyOn(nats.store, 'append');
  fault.mockImplementationOnce(loseReply);
  expect((await request('POST', 'primary', command)).statusCode).toBe(503);
  expect(await nats.store.head()).toBe(before + 1);
  expect((await request('POST', 'primary', command)).statusCode).toBe(200);
  expect(await nats.store.head()).toBe(before + 1);
  const cancel = await input('cancel');
  expect((await request('POST', 'primary', cancel)).statusCode).toBe(200);
}
it('recovers a saved drain after the append reply is lost without another append',
  recoversLostAppendReply);

async function concurrentStarts() {
  const primary = await input();
  const secondary = { ...primary, commandId: `drain-${++counter}` };
  const before = await nats.store.head();
  const responses = await Promise.all([
    request('POST', 'primary', primary), request('POST', 'secondary', secondary),
  ]);
  function status(response: (typeof responses)[number]) {
    return response.statusCode;
  }
  const statuses = responses.map(status);
  statuses.sort();
  expect(statuses).toEqual([200, 409]);
  expect(await nats.store.head()).toBe(before + 1);
  const cancel = await input('cancel');
  expect((await request('POST', 'primary', cancel)).statusCode).toBe(200);
}
it('orders concurrent drain starts across different provider connections', concurrentStarts);

async function toleratesComputerReadiness() {
  const command = await input();
  const before = await nats.store.head();
  const originalAppend = nats.store.append.bind(nats.store);
  let injected = false;
  async function makeComputerReady(change: Parameters<typeof originalAppend>[0]) {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === 'provider.managed_calls_drain_set' && !injected) {
      injected = true;
      const data = { assistantId: 'one', computerId: 'computer-one', generation: 1,
        podUid: 'readiness-pod', sandboxUid: 'readiness-sandbox' };
      await appendAndAuthorise({
        subject: 'computer-one', type: 'computer.ready', data, apply: false,
      });
    }
    return originalAppend(change);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(makeComputerReady);
  const response = await request('POST', 'primary', command);
  expect(injected).toBe(true);
  expect(response.statusCode).toBe(200);
  expect(await nats.store.head()).toBe(before + 2);
  expect((await request('GET')).json()).toMatchObject({ draining: true, enabled: false });
  expect((await request('POST', 'primary', command)).json()).toEqual(response.json());
  expect(await nats.store.head()).toBe(before + 2);
  const cancel = await input('cancel');
  expect((await request('POST', 'primary', cancel)).statusCode).toBe(200);
}
it('drains once when computer readiness arrives immediately before the append',
  toleratesComputerReadiness);

async function refusesProviderChange() {
  const command = await input();
  const before = await nats.store.head();
  const originalAppend = nats.store.append.bind(nats.store);
  let injected = false;
  async function changeProvider(change: Parameters<typeof originalAppend>[0]) {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === 'provider.managed_calls_drain_set' && !injected) {
      injected = true;
      const data = { providerId: 'primary', revision: 3, changedBy: 'owner',
        kind: 'reachability', attemptId: 'concurrent-check', outcome: 'pass' };
      await appendAndAuthorise({
        subject: 'provider-primary', type: 'provider.verification_recorded', data,
      });
    }
    return originalAppend(change);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(changeProvider);
  expect((await request('POST', 'primary', command)).statusCode).toBe(409);
  expect(injected).toBe(true);
  expect(await nats.store.head()).toBe(before + 1);
  expect((await request('GET')).json()).toMatchObject({ draining: false, enabled: false });
}
it('refuses a provider change immediately before the drain append', refusesProviderChange);

async function keepsOriginalDeadline() {
  const command = await input();
  const before = await nats.store.head();
  const originalAppend = nats.store.append.bind(nats.store);
  let injected = false;
  async function expireAfterConflict(change: Parameters<typeof originalAppend>[0]) {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === 'provider.managed_calls_drain_set' && !injected) {
      injected = true;
      const data = { assistantId: 'one', computerId: 'computer-one', generation: 1,
        podUid: 'deadline-pod', sandboxUid: 'deadline-sandbox' };
      await appendAndAuthorise({
        subject: 'computer-one', type: 'computer.ready', data, apply: false,
      });
      const result = await originalAppend(change);
      expect(result.status).toBe('conflict');
      vi.spyOn(performance, 'now').mockReturnValue(change.deadline! + 1);
      return result;
    }
    return originalAppend(change);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(expireAfterConflict);
  expect((await request('POST', 'primary', command)).statusCode).toBe(503);
  vi.restoreAllMocks();
  expect(injected).toBe(true);
  expect(await nats.store.head()).toBe(before + 1);
  expect((await request('GET')).json()).toMatchObject({ draining: false, enabled: false });
}
it('does not renew the drain deadline after an unrelated conflict', keepsOriginalDeadline);

async function refusesRemovedCallerOnRetry() {
  const command = await input();
  const before = await nats.store.head();
  const originalAppend = nats.store.append.bind(nats.store);
  let injected = false;
  async function removeCaller(change: Parameters<typeof originalAppend>[0]) {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === 'provider.managed_calls_drain_set' && !injected) {
      injected = true;
      const data = { memberId: 'admin', removedBy: 'owner' };
      await appendAndAuthorise({
        subject: 'member-admin', type: 'member.removed', data, apply: false,
      });
    }
    return originalAppend(change);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(removeCaller);
  expect((await request('POST', 'primary', command, 'admin')).statusCode).toBe(503);
  expect(injected).toBe(true);
  expect(await nats.store.head()).toBe(before + 1);
  expect((await request('GET')).json()).toMatchObject({ draining: false, enabled: false });
}
it('rechecks the original caller access before retrying a drain', refusesRemovedCallerOnRetry);

async function refusesSilentRollback() {
  const start = await input();
  expect((await request('POST', 'primary', start)).statusCode).toBe(200);
  const data = { providerId: 'primary', revision: 3, changedBy: 'owner',
    expectedProviderSequence: await nats.store.head('provider-*') };
  await appendAndAuthorise({
    subject: 'budget-acme', type: 'provider.managed_calls_enabled', data,
  });
  const command = await input();
  const before = await nats.store.head();
  expect((await request('POST', 'primary', command)).statusCode).toBe(403);
  expect(await nats.store.head()).toBe(before);
  expect((await request('GET')).json()).toMatchObject({ enabled: true, draining: false });
}
it('refuses drain commands after switch-on rather than returning to the deployment key',
  refusesSilentRollback);

async function refusesSwitchOnBetweenCheckAndAppend() {
  await close();
  await initialise();
  const command = await input();
  const before = await nats.store.head();
  const appendOriginal = nats.store.append.bind(nats.store);
  let switched = false;
  async function switchBeforeAppend(change: Parameters<typeof appendOriginal>[0]) {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === 'provider.managed_calls_drain_set' && !switched) {
      switched = true;
      const data = { providerId: 'primary', revision: 3, changedBy: 'owner',
        expectedProviderSequence: await nats.store.head('provider-*') };
      await appendAndAuthorise({
        subject: 'budget-acme', type: 'provider.managed_calls_enabled', data,
      });
    }
    return appendOriginal(change);
  }
  const fault = vi.spyOn(nats.store, 'append').mockImplementation(switchBeforeAppend);
  try {
    expect((await request('POST', 'primary', command)).statusCode).toBe(409);
    expect(await nats.store.head()).toBe(before + 1);
    expect((await request('GET')).json()).toMatchObject({ enabled: true, draining: false });
  } finally {
    fault.mockRestore();
  }
}
it('refuses a drain append when switch-on arrives after its final check',
  refusesSwitchOnBetweenCheckAndAppend, 60_000);
