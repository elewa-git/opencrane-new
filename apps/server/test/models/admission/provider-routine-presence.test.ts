/** @file Check what provider administrators learn about existing Routines and projection failures. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildRoutineProjection } from '@opencrane/projections/routine-rebuild';
import { routines } from '@opencrane/projections/routines';
import type { Db, Query } from '@opencrane/projections/db';
import { openfga } from '@opencrane/authz/testing';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { database } from '../../../../../libs/projections/main/test/database.ts';
import { buildServer } from '../../../src/server.ts';
import {
  AccessRole, ActorId, MessageField, SharedEvent,
} from '../../conversations/examples.ts';

const bindingRefused = 'refused';
const privateFields = /orders|ciphertext|private-canary/u;
const largeHistoryCount = 2001;
const primaryProvider = 'primary';
const noRoutines = 'absent';
const unsupportedRoutines = 'unsupported';
const legacyRoutine = 'legacy';
const activeRoutine = 'active';
const retiredRoutine = 'retired';
const missingRecord = 'missing';
const readUnavailable = 'unavailable';
const providerInventory = 'provider-*';
const expiredRead = 'expired';
const removedAdmin = 'removed admin';
const missingProvider = 'missing provider';
const permittedAdmin = 'allowed admin';
const rebuildCase = 'rebuild';
const removedCase = 'removal';
const unrelatedChat = 'chat';
const appliedEvent = 'projected insertion';
const routineInventory = 'routine-*';
const installation = 'test';
const createdRoutine = 'routine.created';
const pausedRoutine = 'routine.paused';
const removedRoutine = 'routine.retired';
const serverPrincipal = 'opencrane-server';
const pendingEvent = 'insertion';
const privateFailure = 'private-canary orders ciphertext';
const currentRoutine = 'modern';
const malformedEvent = 'malformed';
const failedRead = 'failed';
const providerCreated = 'provider.created';
const providerStream = 'provider-primary';
const memberRemoved = 'member.removed';

const routineSummary = z.object({
  status: z.enum([noRoutines, unsupportedRoutines]),
  position: z.int(),
});
const visibleBindings = z.object({
  ordinaryCallsAvailable: z.literal(false),
  routines: routineSummary.catchall(z.json()),
});
const bindingResponse = visibleBindings.catchall(z.json());
const config = testAuthConfig({ expectedOrgId: 'org-test' });
const logger = createLogger('provider-presence-test', { level: 'silent' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof database>>;
let db: Db;
let runner: ProjectionRunner;
let app: ReturnType<typeof buildServer>;
let logs: string[];

/** Capture log output to check that the service protects private fields. */
function write(line: string)
{
  logs.push(line);
}

/** Use the test session subject as its member identifier. */
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

/** Create an administrator, a member and an installed provider. */
async function setup()
{
  logs = [];
  storage = await database('pg');
  db = storage.db;
  nats = await natsFixture();
  fga = await openfga();
  const binding = await createStore(fga.apiUrl, installation);
  const auth = memberAuthorisation(binding, nats.store);
  const provider = { ...event('provider-created', providerStream, providerCreated),
    data: { providerId: primaryProvider, provider: 'openai', name: 'Primary',
      revision: 1, changedBy: AccessRole.Admin } };
  for (const saved of [joinedMember(AccessRole.Admin), joinedMember(ActorId.Alice), provider]) {
    await nats.seed([saved]);
    await auth.handler.handle(saved, db);
  }
  runner = new ProjectionRunner(db, nats.reader, logger);
  await runner.initialise(routines);
  await runner.run(routines);
  const providers = { silo: installation, store: nats.store, binding, db, feed: { memberId } };
  app = buildServer(config, { providers, logDestination: { write } });
}

/** Restore the real readers and close all disposable services. */
async function cleanup()
{
  vi.restoreAllMocks();
  await app?.close();
  await fga?.close();
  await nats?.close();
  await storage?.close();
}
beforeEach(setup, 30_000);
afterEach(cleanup);

/** Ask for provider bindings as the selected member. */
function request(actor: string = AccessRole.Admin, providerId: string = primaryProvider)
{
  const session = { sub: actor, orgId: 'org-test', roles: [], authTime: 1, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  return app.inject({ method: 'GET', url: `/api/org/providers/${providerId}/bindings`, headers });
}

/** Read the binding summary and keep all fields for comparison after replay. */
async function result(status: typeof noRoutines | typeof unsupportedRoutines, position: number)
{
  const response = await request();
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const reply = bindingResponse.parse(response.json());
  assert.equal(reply.routines.status, status);
  assert.equal(reply.routines.position, position);
  assert.doesNotMatch(response.body + logs.join(''), privateFields);
  return reply;
}

/** Represent an older Routine using its original pause event. */
function legacy(index = 0): EventEnvelope
{
  const routineId = `legacy-${index}`;
  return { ...event(`paused-${index}`, `routine-${routineId}`, pausedRoutine),
    data: { routineId, pausedBy: AccessRole.Admin } };
}

/** Check that an empty projection reports no Routines before and after a rebuild. */
async function empty()
{
  await result(noRoutines, 0);
  await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  await result(noRoutines, 0);
}
it('reports absence only from an empty caught-up projection, including after replay', empty);

/** Preserve the unsupported status for both old and current Routines after replay. */
async function recorded(kind: string)
{
  let saved = routine(createdRoutine);
  if (kind === legacyRoutine)
    saved = legacy();
  if (kind === activeRoutine) {
    const data = saved.data;
    if (!data || typeof data !== 'object')
      throw new Error('Missing routine fixture');
    saved = { ...saved, data: { ...data, status: activeRoutine } };
  }
  await nats.seed([saved]);
  if (kind === retiredRoutine)
    await nats.seed([routine(removedRoutine)]);
  await runner.run(routines);
  const position = await nats.store.head(routineInventory);
  const before = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  const initial = await result(unsupportedRoutines, position);
  await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  const resultCheck = expect(await result(unsupportedRoutines, position));
  resultCheck.toEqual(initial);
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), before);
}
it.each([currentRoutine, legacyRoutine, activeRoutine, retiredRoutine])(
  'keeps %s records unsupported before and after effect-free replay', recorded);

/** Attach the catalogue data to a Routine with the expected principal. */
function catalogueRoutine(type: string, id: string): EventEnvelope
{
  const data = getEventDefinition(type)?.example;
  if (!data || typeof data !== 'object')
    throw new Error('Missing routine example');
  const actor = data['actorId'];
  const principal = typeof actor === 'string'
    ? { kind: MessageField.Human, id: actor } as const
    : { kind: MessageField.System, id: serverPrincipal } as const;
  return { ...event(id, 'routine-orders', type), source: serverPrincipal, data, principal };
}

/** Check the last saved position even if a duplicate changed no state. */
async function duplicatePosition()
{
  const records = [catalogueRoutine(createdRoutine, 'created'),
    catalogueRoutine('routine.resumed', 'resumed'), catalogueRoutine('routine.due', 'due'),
    catalogueRoutine('routine.due', 'duplicate-due')];
  await nats.seed(records);
  await runner.run(routines);
  const position = await nats.store.head(routineInventory);
  const projected = await db.query('SELECT position FROM routines WHERE silo = $1', [installation]);
  assert.ok(Number(projected.rows[0]?.['position']) < position);
  await result(unsupportedRoutines, position);
}
it('returns the category position when a repeated outcome does not move the routine row',
  duplicatePosition);

/** Require a single bounded lookup even after thousands of events. */
async function volume()
{
  const events: EventEnvelope[] = [];
  for (let index = 0; index < largeHistoryCount; index++)
    events.push(legacy(index));
  await nats.seed(events);
  await runner.run(routines);
  const originalRead = nats.store.readStream.bind(nats.store);

  /** Reject a whole Routine history read during a provider request. */
  async function* boundedRead(subject: string, from?: number, deadline?: number)
  {
    assert.notEqual(subject, routineInventory);
    yield* originalRead(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(boundedRead);
  const originalQuery = db.query.bind(db);
  let lookups = 0;

  /** Inspect the position lookup and its deadline without changing its result. */
  async function boundedQuery<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const read = await originalQuery(sql, values, options);
    if (/FROM routines\b/u.test(sql)) {
      lookups++;
      assert.match(sql, /SELECT position\s+FROM routines/iu);
      assert.match(sql, /WHERE silo = \$1\s+ORDER BY position DESC LIMIT 1/iu);
      const valuesCheck = expect(values);
      valuesCheck.toEqual([installation]);
      assert.equal(read.rows.length, 1);
      const keysCheck = expect(Object.keys(read.rows[0]!));
      keysCheck.toEqual(['position']);
      assert.ok(options);
      assert.ok(options.deadline > performance.now());
    }
    return read;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(boundedQuery);
  await result(unsupportedRoutines, await nats.store.head(routineInventory));
  assert.ok(lookups > 0);
}
it('uses a bounded position lookup for thousands of events without reading routine history',
  volume, 120_000);

/** Refuse to report absence until every saved event has been projected. */
async function lag()
{
  await nats.seed([legacy()]);
  assert.equal((await request()).statusCode, 503);
  await runner.run(routines);
  await result(unsupportedRoutines, await nats.store.head(routineInventory));
}
it('does not report absence while projection work is behind', lag);

/** Make the position lookup fail during request preparation. */
function failLookup(expire = false)
{
  const originalQuery = db.query.bind(db);

  /** Fail the Routine query and optionally advance time past its deadline. */
  async function unavailableQuery<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    if (/FROM routines\b/u.test(sql)) {
      if (expire) {
        assert.ok(options);
        const nowSpy = vi.spyOn(performance, 'now');
        nowSpy.mockReturnValue(options.deadline + 1);
      }
      throw new Error(privateFailure);
    }
    return originalQuery(sql, values, options);
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(unavailableQuery);
}

/** Reject missing or failed projection reads without exposing private details. */
async function unavailable(kind: string)
{
  if (kind === missingRecord) {
    await db.query("DELETE FROM projection_checkpoints WHERE name = 'routines'");
  } else {
    failLookup();
  }
  const response = await request();
  assert.equal(response.statusCode, 503);
  const jsonCheck = expect(response.json());
  jsonCheck.toEqual({ status: readUnavailable });
  assert.doesNotMatch(response.body + logs.join(''), privateFields);
}
it.each([missingRecord, failedRead])('refuses %s projection knowledge without private details', unavailable);

/** Keep the same refusal when the caller lacks permission and a lookup fails. */
async function refusal(actor: string, fail: boolean)
{
  if (actor === AccessRole.Admin) {
    const removed = { ...event('removed', 'member-admin', memberRemoved),
      data: { memberId: AccessRole.Admin, removedBy: AccessRole.Admin } };
    await nats.seed([removed]);
  }
  if (fail)
    failLookup();
  const response = await request(actor);
  assert.equal(response.statusCode, 403);
  const jsonCheck = expect(response.json());
  jsonCheck.toEqual({ status: bindingRefused });
  assert.doesNotMatch(response.body + logs.join(''), privateFields);
}
it.each([[AccessRole.Admin, false], [AccessRole.Admin, true], [ActorId.Alice, false], [ActorId.Alice, true]] as const)(
  'returns the same refusal to %s when lookup fails: %s', refusal);

/** Recheck permission even if request preparation used all the available time. */
async function expiredPreparation(actor: string)
{
  failLookup(true);
  await refusal(actor, false);
}
it.each([AccessRole.Admin, ActorId.Alice])('still checks %s after routine preparation expires', expiredPreparation);

/** Protect information about a provider the caller cannot access. */
async function providerRefusal()
{
  failLookup();
  const response = await request(AccessRole.Admin, missingRecord);
  assert.equal(response.statusCode, 403);
  const jsonCheck = expect(response.json());
  jsonCheck.toEqual({ status: bindingRefused });
}
it('checks provider permission before disclosing a failed lookup', providerRefusal);

/** Simulate a failed, expired or malformed provider catalogue read. */
function failInventory(fault: string)
{
  const originalRead = nats.store.readStream.bind(nats.store);

  /** Pass through every stream except the provider catalogue. */
  async function* unavailableInventory(subject: string, from?: number, deadline?: number)
  {
    if (subject !== providerInventory) {
      yield* originalRead(subject, from, deadline);
      return;
    }
    if (fault === failedRead) {
      throw new Error(privateFailure);
    }
    if (fault === expiredRead) {
      assert.ok(deadline);
      assert.ok(deadline > performance.now());
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockReturnValue(deadline + 1);
      yield* originalRead(subject, from, deadline);
      return;
    }
    for await (const row of originalRead(subject, from, deadline)) {
      const malformed = { ...row.event, data: { name: privateFailure } };
      yield { ...row, event: malformed };
    }
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(unavailableInventory);
}

/** Compare the caller’s visible result before and after catalogue failure. */
async function inventoryAccess(fault: string, caller: string)
{
  await result(noRoutines, 0);
  let actor: string = AccessRole.Admin;
  let providerId: string = primaryProvider;
  if (caller === removedAdmin) {
    const removed = { ...event('removed', 'member-admin', memberRemoved),
      data: { memberId: AccessRole.Admin, removedBy: AccessRole.Admin } };
    await nats.seed([removed]);
  } else if (caller === AccessRole.Member) {
    actor = ActorId.Alice;
  } else if (caller === missingProvider) {
    providerId = missingRecord;
  }
  const before = await nats.store.head();
  const healthy = await request(actor, providerId);
  const expectedCode = caller === permittedAdmin ? 200 : 403;
  assert.equal(healthy.statusCode, expectedCode);
  failInventory(fault);
  const append = vi.spyOn(nats.store, 'append');
  const response = await request(actor, providerId);
  if (caller === permittedAdmin) {
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(response.json());
    jsonCheck.toEqual({ status: readUnavailable });
  } else {
    assert.equal(response.statusCode, 403);
    const jsonCheck = expect(response.json());
    jsonCheck.toEqual(healthy.json());
  }
  assert.doesNotMatch(response.body + logs.join(''), privateFields);
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), before);
}
it.each([
  [failedRead, removedAdmin], [expiredRead, removedAdmin], [malformedEvent, removedAdmin],
  [failedRead, AccessRole.Member], [expiredRead, AccessRole.Member], [malformedEvent, AccessRole.Member],
  [failedRead, missingProvider], [expiredRead, missingProvider], [malformedEvent, missingProvider],
  [failedRead, permittedAdmin], [expiredRead, permittedAdmin], [malformedEvent, permittedAdmin],
])('checks access after %s provider inventory for %s', inventoryAccess);

/** Check for changes during the lookup without blocking unrelated work. */
async function changed(kind: string)
{
  const originalQuery = db.query.bind(db);
  let changed = false;

  /** Insert the requested event immediately after reading the Routine position. */
  async function race<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const read = await originalQuery(sql, values, options);
    if (!changed && /FROM routines\b/u.test(sql)) {
      changed = true;
      if (kind === rebuildCase) {
        await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
      } else if (kind === removedCase) {
        const removed = { ...event('removed', 'member-admin', memberRemoved),
          data: { memberId: AccessRole.Admin, removedBy: AccessRole.Admin } };
        await nats.seed([removed]);
      } else if (kind === unrelatedChat) {
        const data = getEventDefinition(SharedEvent.MessagePosted)?.example;
        if (!data)
          throw new Error('Missing message example');
        const message = { ...event(unrelatedChat, 'conversation-unrelated', SharedEvent.MessagePosted), data };
        await nats.seed([message]);
        await runner.run(routines);
      } else {
        await nats.seed([legacy()]);
        if (kind === appliedEvent)
          await runner.run(routines);
      }
    }
    return read;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(race);
  const response = await request();
  assert.equal(changed, true);
  if (kind === unrelatedChat) {
    assert.equal(response.statusCode, 200);
    const jsonCheck = expect(response.json());
    jsonCheck.toMatchObject({ routines: { status: noRoutines, position: 0 } });
  } else if (kind === removedCase) {
    assert.equal(response.statusCode, 403);
    const jsonCheck = expect(response.json());
    jsonCheck.toEqual({ status: bindingRefused });
  } else {
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(response.json());
    jsonCheck.toEqual({ status: readUnavailable });
  }
}
it.each([rebuildCase, pendingEvent, appliedEvent, unrelatedChat, removedCase])(
  'checks routine movement while preserving unrelated reads: %s', changed);
