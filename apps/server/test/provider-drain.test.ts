/** @file Check pausing calls and permanently switching to managed providers. */

import assert from 'node:assert/strict';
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
import { providerDrainStatusSchema } from '@opencrane/protocol-models-chat-default';
import type { ProviderSwitchOnCommand } from '@opencrane/protocol-models-chat-default/types';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { messageObjectSchema } from '@opencrane/protocol-json';
import {
  providerChangeReceiptSchema, providerDetailsSchema,
} from '@opencrane/protocol-models-providers/registry';

import { buildServer } from '../src/server.ts';
import { chatModel, chatVerification } from './support/conversations/chat-default.ts';
import type { ProviderCaller, ProviderFixtureEvent } from './models/providers/provider.types.ts';
import {
  AccessRole, ActorId, AssistantKind, HttpMethod, SharedEvent,
} from './conversations/examples.ts';
import { AuditEvent, Principal } from './audit/choices.ts';
import { ProviderEvent, ProviderExample } from './models/providers/examples.ts';
import { IntegrationExample } from './tools/integrations/support/examples.ts';
import { readFailure } from './tools/integrations/support/access-replies.ts';

const fixtureTimeoutMs = 120_000;
const switchOnTimeoutMs = 60_000;
const providerDrain = 'drain';
const startDrain = 'start';
const cancelDrain = 'cancel';
const enableCalls = 'enable';
const computerReady = 'computer.ready';
const administrator = { sub: AccessRole.Admin };

type DrainCommand = ProviderSwitchOnCommand & {
  /** Include an invalid action so the route must reject unsupported operations. */
  action: string;
  /** Test that a client cannot redirect the command to a different silo. */
  silo?: string;
};
type Method = typeof HttpMethod[keyof typeof HttpMethod];

const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let auth: ReturnType<typeof memberAuthorisation>;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let counter = 0;

/** Append a checked event and apply its access change when requested. */
async function appendAndAuthorise(
  { subject, type, data, apply = true }: ProviderFixtureEvent,
)
{
  const { event: record } = await appendEvent(nats.store, {
    id: `binding-${++counter}`, subject, type, silo: IntegrationExample.Silo, data,
    principal: { kind: Principal.Human, id: AccessRole.Owner },
  });
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(dbs.queue));
  }
}

/** Create a provider at a chosen stage of verification and model selection. */
async function connection(providerId: string, verified = true, apply = true,
  models = [chatModel])
{
  const common = { providerId, changedBy: AccessRole.Owner };
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.Created,
    data: { ...common, revision: 1, provider: ProviderExample.Service, name: providerId }, apply,
  });
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.KeySaved,
    data: { ...common, revision: 2,
      secretRef: providerSecretRef(IntegrationExample.Silo, providerId, `binding-${counter + 1}`) },
  });
  if (verified) {
    await appendAndAuthorise({
      subject: `provider-${providerId}`, type: ProviderEvent.Verified,
      data: {
        ...common, revision: 2, kind: ProviderExample.Reachability,
        attemptId: 'check', outcome: ProviderExample.Pass,
      },
    });
  }
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.ModelsSelected,
    data: { ...common, revision: 3, models },
  });
}

/** Complete the chat test for a connection before opening the settings page. */
async function readyConnection(providerId: string, models = [chatModel])
{
  await connection(providerId, true, true, models);
  const verification = chatVerification(providerId);
  await appendAndAuthorise(verification);
}

/** Start a local settings service with connections in different states of readiness. */
async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  binding = await createStore(fga.apiUrl, IntegrationExample.Silo);
  auth = memberAuthorisation(binding);
  const participants = [
    [AccessRole.Owner, AccessRole.Owner],
    [AccessRole.Admin, AccessRole.Admin],
    [ActorId.Bob, AccessRole.Member],
  ] as const;
  for (const [memberId, role] of participants)
  {
    await appendAndAuthorise({
      subject: `member-${memberId}`, type: SharedEvent.MemberJoined,
      data: { memberId, role,
        email: `${memberId}@example.test`, displayName: memberId, invitationId: 'invite' },
    });
  }
  for (const assistantId of ['one', 'two']) {
    await appendAndAuthorise({
      subject: `assistant-${assistantId}`, type: SharedEvent.AssistantCreated,
      data: { assistantId, ownerId: ActorId.Bob, kind: AssistantKind.Personal },
    });
  }
  await readyConnection(ProviderExample.Primary);
  await readyConnection(ProviderExample.Secondary);
  await readyConnection('lost-reachability');
  await readyConnection('no-enabled-models', []);
  await connection('unverified', false);
  await connection('untested');
  await connection('unapplied', true, false);

  /** Use the signed session subject as the candidate member for the permission checks. */
  function memberId(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub);
  }
  const options = { silo: IntegrationExample.Silo, binding, store: nats.store, db: pgDb(dbs.queue),
    feed: { memberId } };
  app = buildServer(config, { providers: options });
  runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader,
    createLogger('provider-drain', { level: 'silent' }));
  await runner.initialise(providers);
}
beforeAll(initialise, fixtureTimeoutMs);
afterEach(vi.restoreAllMocks);

/** Close the HTTP service before releasing the permission and event stores. */
async function close()
{
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
afterAll(close);

/** Send a signed settings request with the selected caller, connection and path. */
function request(
  method: Method,
  providerId: string = ProviderExample.Primary,
  payload?: DrainCommand,
  caller: ProviderCaller = {},
  suffix: string = providerDrain,
)
{
  const {
    sub = AccessRole.Owner,
    origin = IntegrationExample.Origin,
    orgId = IntegrationExample.Organisation,
  } = caller;
  const session = { sub, orgId, roles: [AccessRole.Owner], authTime: 1, exp: 2000000000 };
  const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  const headers = { origin, 'content-type': 'application/json', cookie };
  const route = `/api/org/providers/${providerId}`;
  const url = suffix ? `${route}/${suffix}` : route;
  const options = {
    method, url, headers,
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
  };
  return app.inject(options);
}

/** Preserve every reply field so a repeated command must return the same receipt. */
function receipt(response: Awaited<ReturnType<typeof request>>)
{
  const body = messageObjectSchema.parse(response.json());
  providerChangeReceiptSchema.parse(body);
  return body;
}

/** Check that a later read agrees with the saved pause and switch-on state. */
async function checkDrain(draining: boolean, enabled?: boolean)
{
  const reply = await request(HttpMethod.Read);
  const status = providerDrainStatusSchema.parse(reply.json());
  assert.equal(status.draining, draining);
  if (enabled !== undefined)
    assert.equal(status.enabled, enabled);
}

/** Use the reviewed revision and both stream positions unless a case overrides them. */
async function input(action: string = startDrain, overrides: Partial<DrainCommand> = {},
  providerId: string = ProviderExample.Primary): Promise<DrainCommand>
{
  const response = await request(HttpMethod.Read, providerId);
  assert.equal(response.statusCode, 200);
  const current = providerDrainStatusSchema.parse(response.json());
  return {
    commandId: `drain-${++counter}`, action, expectedRevision: current.revision,
    expectedProviderSequence: current.expectedProviderSequence,
    expectedDrainSequence: current.sequence, ...overrides,
  };
}

/** Recover a saved change without another append and verify the rebuilt settings. */
async function recordsAndRecovers()
{
  const command = await input();
  const before = await nats.store.head();
  const saved = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(saved.statusCode, 200);
  const savedReceipt = receipt(saved);
  assert.equal(savedReceipt['operation'], ProviderEvent.DrainChanged);
  assert.equal(await nats.store.head(), before + 1);
  const position = await nats.store.head();
  await checkDrain(true, false);
  const repeated = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.deepEqual(receipt(repeated), savedReceipt);
  const adminWrite = await request(HttpMethod.Write, ProviderExample.Primary, command, administrator);
  assert.equal(adminWrite.statusCode, 409);
  const path = `changes/${command.commandId}`;
  const status = await request(HttpMethod.Read, ProviderExample.Primary, undefined, {}, path);
  assert.equal(status.statusCode, 200);
  const recovered = expect(receipt(status));
  recovered.toMatchObject(savedReceipt);
  assert.equal(await nats.store.head(), position);
  const changed = { ...command, action: cancelDrain };
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, changed)).statusCode, 409);
  const cancelOverrides = {};
  const cancel = await input(cancelDrain, cancelOverrides, 'unverified');
  const cancelled = await request(HttpMethod.Write, 'unverified', cancel, administrator);
  assert.equal(cancelled.statusCode, 200);
  assert.equal(await nats.store.head(), position + 1);
  await checkDrain(false, false);
  // Recover the original start without silently starting another drain.
  const replay = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.deepEqual(receipt(replay), savedReceipt);
  await checkDrain(false);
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
  assert.deepEqual(rebuilt.rows, original.rows);
  assert.equal(await nats.store.head(), position + 1);
}

it('records one event per drain change and recovers old replies without repeating a change',
  recordsAndRecovers);

/** Refuse a pause on an unready connection without changing the event log. */
async function refusesUnreadyStart(providerId: string)
{
  const overrides = {};
  const command = await input(startDrain, overrides, providerId);
  const before = await nats.store.head();
  const refused = await request(HttpMethod.Write, providerId, command);
  const read = await request(HttpMethod.Read, providerId);
  try {
    assert.equal(refused.statusCode, 403);
    const failure = expect(readFailure(refused));
    failure.toMatchObject({ status: ProviderExample.Refused, reason: ProviderExample.NotReady });
    assert.equal(await nats.store.head(), before);
    const status = expect(providerDrainStatusSchema.parse(read.json()));
    status.toMatchObject({ draining: false, enabled: false });
  } finally {
    // Clear a drain saved by a regression so the next test starts with calls open.
    if (refused.statusCode === 200) {
      const cancel = await input(cancelDrain, overrides, providerId);
      const cancelled = await request(HttpMethod.Write, providerId, cancel);
      assert.equal(cancelled.statusCode, 200);
    }
  }
}
const unreadyConnections = ['unverified', 'untested', 'no-enabled-models'];
it.each(unreadyConnections)('refuses to start a drain from %s', refusesUnreadyStart);

/** Recheck connection availability after the administrator reads its status. */
async function refusesAfterLostReachability()
{
  const providerId = 'lost-reachability';
  await runner.run(providers);
  const page = await request(HttpMethod.Read, providerId, undefined, {}, '');
  assert.equal(page.statusCode, 200);
  const savedDetails = expect(providerDetailsSchema.parse(page.json()));
  savedDetails.toMatchObject({ rows: [{ providerId, status: ProviderExample.Ready }] });

  const failedCheck = { kind: ProviderExample.Reachability, outcome: ProviderExample.Fail } as const;
  const verification = chatVerification(providerId, failedCheck);
  await appendAndAuthorise(verification);
  // Use the new drain positions, as the page does when the owner clicks Pause.
  await refusesUnreadyStart(providerId);
}

it('refuses to pause when reachability fails after the page reads a ready connection',
  refusesAfterLostReachability);

/** Reject a stale or malformed request without appending anything. */
async function refuses(overrides: Partial<DrainCommand>, code: number)
{
  const command = await input(startDrain, overrides);
  const before = await nats.store.head();
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, code);
  assert.equal(await nats.store.head(), before);
}

it.each([
  [{ expectedRevision: 2 }, 409], [{ expectedProviderSequence: 0 }, 409],
  [{ expectedDrainSequence: 999999 }, 409], [{ action: cancelDrain }, 409],
  [{ action: enableCalls }, 400], [{ silo: IntegrationExample.Foreign }, 400],
] as const)('refuses a stale or invalid drain change %j', refuses);

/** Refuse a caller or connection without sufficient access. */
async function denied(sub: string, origin: string, orgId: string, providerId: string)
{
  const command = await input();
  const before = await nats.store.head();
  const caller = { sub, origin, orgId };
  const response = await request(HttpMethod.Write, providerId, command, caller);
  assert.equal(response.statusCode, 403);
  assert.equal(await nats.store.head(), before);
}

it.each([
  [ActorId.Bob, IntegrationExample.Origin, IntegrationExample.Organisation, ProviderExample.Primary],
  [AccessRole.Owner, 'https://foreign.test', IntegrationExample.Organisation, ProviderExample.Primary],
  [AccessRole.Owner, IntegrationExample.Origin, IntegrationExample.Foreign, ProviderExample.Primary],
  [AccessRole.Owner, IntegrationExample.Origin, IntegrationExample.Organisation, 'unapplied'],
  [AccessRole.Owner, IntegrationExample.Origin, IntegrationExample.Organisation, IntegrationExample.Foreign],
])('checks current authority, Origin and the connection receipt', denied);

/** Read the saved receipt after a failure interrupts the original reply. */
async function recoversLostAppendReply()
{
  const command = await input();
  const before = await nats.store.head();
  const appendOriginal = nats.store.append.bind(nats.store);

  /** Lose the acknowledgement only after the store accepts the command. */
  async function loseReply(request: Parameters<typeof appendOriginal>[0]): Promise<never>
  {
    await appendOriginal(request);
    throw new Error('Test lost append reply');
  }
  const fault = vi.spyOn(nats.store, 'append');
  fault.mockImplementationOnce(loseReply);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 503);
  assert.equal(await nats.store.head(), before + 1);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 200);
  assert.equal(await nats.store.head(), before + 1);
  const cancel = await input(cancelDrain);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, cancel)).statusCode, 200);
}

it('recovers a saved drain after the append reply is lost without another append',
  recoversLostAppendReply);

/** Order competing pauses from separate connections using the shared positions. */
async function concurrentStarts()
{
  const primary = await input();
  const secondary = { ...primary, commandId: `drain-${++counter}` };
  const before = await nats.store.head();
  const responses = await Promise.all([
    request(HttpMethod.Write, ProviderExample.Primary, primary),
    request(HttpMethod.Write, ProviderExample.Secondary, secondary),
  ]);

  /** Read each competing HTTP result without depending on arrival order. */
  function status(response: (typeof responses)[number])
  {
    return response.statusCode;
  }
  const statuses = responses.map(status);
  statuses.sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(await nats.store.head(), before + 1);
  const cancel = await input(cancelDrain);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, cancel)).statusCode, 200);
}

it('orders concurrent drain starts across different provider connections', concurrentStarts);

/** Allow an unrelated readiness update while saving exactly one pause. */
async function toleratesComputerReadiness()
{
  const command = await input();
  const before = await nats.store.head();
  const originalAppend = nats.store.append.bind(nats.store);
  let injected = false;

  /** Append the readiness event immediately before the pending pause. */
  async function makeComputerReady(change: Parameters<typeof originalAppend>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.DrainChanged && !injected) {
      injected = true;
      const data = { assistantId: 'one', computerId: 'computer-one', generation: 1,
        podUid: 'readiness-pod', sandboxUid: 'readiness-sandbox' };
      await appendAndAuthorise({
        subject: 'computer-one', type: computerReady, data, apply: false,
      });
    }
    return originalAppend(change);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(makeComputerReady);
  const response = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(injected, true);
  assert.equal(response.statusCode, 200);
  assert.equal(await nats.store.head(), before + 2);
  await checkDrain(true, false);
  const repeated = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.deepEqual(receipt(repeated), receipt(response));
  assert.equal(await nats.store.head(), before + 2);
  const cancel = await input(cancelDrain);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, cancel)).statusCode, 200);
}

it('drains once when computer readiness arrives immediately before the append',
  toleratesComputerReadiness);

/** Require a fresh review when the provider changes during a write. */
async function refusesProviderChange()
{
  const command = await input();
  const before = await nats.store.head();
  const originalAppend = nats.store.append.bind(nats.store);
  let injected = false;

  /** Save another reachability check before the pause can commit. */
  async function changeProvider(change: Parameters<typeof originalAppend>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.DrainChanged && !injected) {
      injected = true;
      const data = { providerId: ProviderExample.Primary, revision: 3, changedBy: AccessRole.Owner,
        kind: ProviderExample.Reachability, attemptId: 'concurrent-check', outcome: ProviderExample.Pass };
      await appendAndAuthorise({
        subject: 'provider-primary', type: ProviderEvent.Verified, data,
      });
    }
    return originalAppend(change);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changeProvider);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 409);
  assert.equal(injected, true);
  assert.equal(await nats.store.head(), before + 1);
  await checkDrain(false, false);
}

it('refuses a provider change immediately before the drain append', refusesProviderChange);

/** Require the original deadline to survive an unrelated conflict. */
async function keepsOriginalDeadline()
{
  const command = await input();
  const before = await nats.store.head();
  const originalAppend = nats.store.append.bind(nats.store);
  let injected = false;

  /** Advance the test clock beyond the original deadline after a conflict. */
  async function expireAfterConflict(change: Parameters<typeof originalAppend>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.DrainChanged && !injected) {
      injected = true;
      const data = { assistantId: 'one', computerId: 'computer-one', generation: 1,
        podUid: 'deadline-pod', sandboxUid: 'deadline-sandbox' };
      await appendAndAuthorise({
        subject: 'computer-one', type: computerReady, data, apply: false,
      });
      const result = await originalAppend(change);
      assert.equal(result.status, IntegrationExample.Conflict);
      assert.ok(change.deadline);
      const clock = vi.spyOn(performance, 'now');
      clock.mockReturnValue(change.deadline + 1);
      return result;
    }
    return originalAppend(change);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(expireAfterConflict);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 503);
  vi.restoreAllMocks();
  assert.equal(injected, true);
  assert.equal(await nats.store.head(), before + 1);
  await checkDrain(false, false);
}

it('does not renew the drain deadline after an unrelated conflict', keepsOriginalDeadline);

/** Check that a second attempt cannot outlive the administrator’s access. */
async function refusesRemovedCallerOnRetry()
{
  const command = await input();
  const before = await nats.store.head();
  const originalAppend = nats.store.append.bind(nats.store);
  let injected = false;

  /** Save the caller’s removal just before the pending append. */
  async function removeCaller(change: Parameters<typeof originalAppend>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.DrainChanged && !injected) {
      injected = true;
      const data = { memberId: AccessRole.Admin, removedBy: AccessRole.Owner };
      await appendAndAuthorise({
        subject: 'member-admin', type: AuditEvent.Removed, data, apply: false,
      });
    }
    return originalAppend(change);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(removeCaller);
  const adminWrite = await request(HttpMethod.Write, ProviderExample.Primary, command, administrator);
  assert.equal(adminWrite.statusCode, 503);
  assert.equal(injected, true);
  assert.equal(await nats.store.head(), before + 1);
  await checkDrain(false, false);
}

it('rechecks the original caller access before retrying a drain', refusesRemovedCallerOnRetry);

/** Keep managed calls enabled even when a new pause is requested. */
async function refusesSilentRollback()
{
  const start = await input();
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, start)).statusCode, 200);
  const data = { providerId: ProviderExample.Primary, revision: 3, changedBy: AccessRole.Owner,
    expectedProviderSequence: await nats.store.head(ProviderExample.All) };
  await appendAndAuthorise({
    subject: 'budget-acme', type: ProviderEvent.Enabled, data,
  });
  const command = await input();
  const before = await nats.store.head();
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 403);
  assert.equal(await nats.store.head(), before);
  await checkDrain(false, true);
}

it('refuses drain commands after switch-on rather than returning to the deployment key',
  refusesSilentRollback);

/** Prevent a concurrent pause from reversing the final switch. */
async function refusesSwitchOnBetweenCheckAndAppend()
{
  await close();
  await initialise();
  const command = await input();
  const before = await nats.store.head();
  const appendOriginal = nats.store.append.bind(nats.store);
  let switched = false;

  /** Enable managed calls between the last access check and the append. */
  async function switchBeforeAppend(change: Parameters<typeof appendOriginal>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.DrainChanged && !switched) {
      switched = true;
      const data = { providerId: ProviderExample.Primary, revision: 3, changedBy: AccessRole.Owner,
        expectedProviderSequence: await nats.store.head(ProviderExample.All) };
      await appendAndAuthorise({
        subject: 'budget-acme', type: ProviderEvent.Enabled, data,
      });
    }
    return appendOriginal(change);
  }
  const fault = vi.spyOn(nats.store, 'append');
  fault.mockImplementation(switchBeforeAppend);
  try {
    assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 409);
    assert.equal(await nats.store.head(), before + 1);
    await checkDrain(false, true);
  } finally {
    fault.mockRestore();
  }
}

it('refuses a drain append when switch-on arrives after its final check',
  refusesSwitchOnBetweenCheckAndAppend, switchOnTimeoutMs);
