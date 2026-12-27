import { strictEqual } from 'node:assert/strict';

import { afterAll, assert, beforeAll, expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth-sessions';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/nats-broker-fixture';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import * as projections from '@opencrane/projections-memory-key-custody';

import { buildServer } from '../../../src/server.ts';
import {
  app, append, cleanup, config, forget, forgetTarget, get, keys, memory, nats, nextNumber,
  path, projection, remember, runner, setup, useApp, write,
} from '../../support/memory/http/server.ts';
import {
  EventSample, FactSample, MemberSample, OutcomeSample, Scenario, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setup, 120_000);
afterAll(cleanup);

async function forgetReceipt()
{
  const memoryId = await forgetTarget('forget-receipt');
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  keys.delete({ silo: 'acme', scopeId, scopeKind: ScopeSample.Person, ownerId: 'bob', memoryId, revision: 1 });
  function refuseKeys(): never
  {
    throw new Error('Forget must not open custody');
  }
  const keySpy = vi.spyOn(projections, 'memoryKeys');
  keySpy.mockImplementation(refuseKeys);
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const appendSpy = vi.spyOn(nats.store, 'append');
  let response: Awaited<ReturnType<typeof forget>>;
  try {
    response = await forget(memoryId, 'forget-receipt');
    strictEqual(response.statusCode, 200);
    const appendSpyCallCount = expect(appendSpy);
    appendSpyCallCount.toHaveBeenCalledTimes(1);
    const fetchSpyCalls = expect(fetchSpy);
    fetchSpyCalls.not.toHaveBeenCalled();
  } finally {
    appendSpy.mockRestore();
    fetchSpy.mockRestore();
    keySpy.mockRestore();
  }
  const receipt = response.json<{ changeId: string }>();
  const receiptShape = expect(receipt);
  receiptShape.toMatchObject({ operation: Scenario.Forget, outcome: OutcomeSample.Accepted, memoryId,
    scopeId, audience: { kind: ScopeSample.Person, ownerId: 'bob' }, revision: 2,
    hidden: true, cleanupStatus: OutcomeSample.Pending });
  const receiptFields = expect(receipt);
  receiptFields.toHaveProperty('acceptedAt');
  for (const field of ['text', 'ciphertext', 'keyId']) {
    const receiptFields = expect(receipt);
    receiptFields.not.toHaveProperty(field);
  }
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(`scope-${scopeId}`)) {
    if (row.event.id === receipt.changeId) {
      rows.push(row);
    }
  }
  const rowsSize = expect(rows);
  rowsSize.toHaveLength(1);
  const eventShape = expect(rows[0]?.event);
  eventShape.toMatchObject({ type: EventSample.MemoryForgotten,
    data: { schemaVersion: 1, memoryId, expectedRevision: 1, revision: 2 } });
  await runner.run(projection);
  const detail = await get(`${path('bob')}/facts/${memoryId}`);
  strictEqual(detail.statusCode, 200);
  const detailBodyShape = expect(detail.json());
  detailBodyShape.toMatchObject({ status: OutcomeSample.Unavailable, reason: FactSample.Forgotten });
  const statusPath = `${path('bob')}/changes/forget-receipt`;
  for (const [changeId, outcome, expected, ownerId = MemberSample.Bob] of [
    ['another-change', 'completed', 'pending'],
    [receipt.changeId, 'completed', 'pending', 'admin'],
    [receipt.changeId, 'unavailable', 'unavailable'],
    [receipt.changeId, 'completed', 'forgotten'],
    [receipt.changeId, 'unavailable', 'forgotten'],
  ]) {
    const id = `cleanup-http-${nextNumber()}`;
    const data = { schemaVersion: 1, scopeId, scopeKind: ScopeSample.Person, ownerId,
      changeId, outcome, ...(outcome === OutcomeSample.Unavailable ? { failureCode: 'retry_exhausted' } : {}) };
    const record = { ...event(id, `scope-${scopeId}`, 'memory.cleanup_recorded'),
      silo: 'acme', source: 'opencrane-worker', commandId: id,
      principal: { kind: MemberSample.System, id: 'opencrane-worker' }, data };
    await nats.store.append({ event: record, expectedSequence: await nats.store.head(record.subject) });
    const withoutCustody: MemoryOptions = { ...memory };
    delete withoutCustody.keyDirectory;
    await app.close();
    useApp(buildServer(config, { memory: withoutCustody }));
    const status = await get(statusPath);
    strictEqual(status.statusCode, 200);
    const statusBodyShape = expect(status.json());
    statusBodyShape.toMatchObject({ ...receipt, hidden: true, cleanupStatus: expected });
    if (expected === FactSample.Forgotten) {
      const statusBodyFields = expect(status.json());
      statusBodyFields.toHaveProperty('forgottenAt');
    }
  }
  await app.close();
  useApp(buildServer(config, { memory }));
}

it('forgets from metadata after key destruction and reports terminal cleanup without custody',
  forgetReceipt);

async function retryForget(mode: string)
{
  const memoryId = await forgetTarget(`forget-${mode}`);
  const commandId = `forget-${mode}`;
  const original = nats.store.append.bind(nats.store);
  let delayed: Parameters<typeof original>[0] | undefined;
  async function lose(command: Parameters<typeof original>[0])
  {
    delayed = command;
    if (mode !== Scenario.Delayed) {
      await original(command);
    }
    if (mode === Scenario.ThrowError) {
      throw new Error('Lost reply');
    }
    return { status: OutcomeSample.Unavailable, cause: new Error('Lost reply') };
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(lose);
  try {
    const forgetReply = await forget(memoryId, commandId);
    const forgetReplyBodyShape = expect(forgetReply.json());
    forgetReplyBodyShape.toMatchObject({ outcome: OutcomeSample.Unknown });
    await app.close();
    useApp(buildServer(config, { memory }));
    await app.ready();
    const retry = await forget(memoryId, commandId);
    const retryBodyShape = expect(retry.json());
    retryBodyShape.toMatchObject({ outcome: mode === Scenario.Delayed ? OutcomeSample.Unknown : OutcomeSample.Accepted });
    const spyCallCount = expect(spy);
    spyCallCount.toHaveBeenCalledTimes(1);
    strictEqual((await forget(memoryId, commandId, 2)).statusCode, 409);
    strictEqual((await forget('own', commandId)).statusCode, 409);
    strictEqual((await remember('bob', 'person', commandId)).statusCode, 409);
    if (mode === Scenario.Delayed) {
      // Commit the publish already waiting at NATS after the caller has timed out.
      const { deadline: _deadline, ...serverCommand } = delayed!;
      strictEqual((await original(serverCommand)).status, 'appended');
    }
    const status = await get(`${path('bob')}/changes/${commandId}`);
    const statusBodyShape = expect(status.json());
    statusBodyShape.toMatchObject({ outcome: OutcomeSample.Accepted, hidden: true });
    const forgetReply2 = await forget(memoryId, commandId);
    const forgetReplyBodyValue = expect(forgetReply2.json());
    forgetReplyBodyValue.toEqual(status.json());
    const spyCallCount2 = expect(spy);
    spyCallCount2.toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
}

it.each(['lost', 'delayed', 'throw'])(
  'recovers a %s forget reply across restart without another append', retryForget);

async function forgetConflicts()
{
  const memoryId = await forgetTarget('forget-conflict');
  const otherId = await forgetTarget('forget-other');
  const spy = vi.spyOn(nats.store, 'append');
  try {
    strictEqual((await forget(memoryId, 'forget-stale', 2)).statusCode, 409);
    strictEqual((await forget(memoryId, 'store-forget-conflict')).statusCode, 409);
    const spyCalls = expect(spy);
    spyCalls.not.toHaveBeenCalled();
    strictEqual((await forget(memoryId, 'forget-conflict')).statusCode, 200);
    strictEqual((await forget(memoryId, 'forget-again')).statusCode, 409);
    strictEqual((await forget(otherId, 'forget-conflict')).statusCode, 409);
    const spyCallCount = expect(spy);
    spyCallCount.toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
}

it('refuses stale, reused and hidden forget targets without appending', forgetConflicts);

async function forgetDenials()
{
  const original = nats.store.readStream.bind(nats.store);
  async function* checked(subject: string, from?: number, deadline?: number)
  {
    strictEqual(subject.startsWith('scope-'), false);
    yield* original(subject, from, deadline);
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(checked);
  const appendSpy = vi.spyOn(nats.store, 'append');
  try {
    for (const [owner, member, memoryId] of [
      ['owner', 'bob', 'private'], ['bob', 'admin', 'own'], ['bob', 'owner', 'own'],
      ['unknown', 'bob', 'own'], ['bob', 'bob', 'unknown'], ['bob', 'bob', 'foreign'],
      ['bob', 'bob', 'bad.id'],
    ] as const) {
      strictEqual((await forget(memoryId, 'denied-forget', 1, owner, { member })).statusCode, 404);
    }
    const appendSpyCalls = expect(appendSpy);
    appendSpyCalls.not.toHaveBeenCalled();
  } finally {
    readSpy.mockRestore();
    appendSpy.mockRestore();
  }
}

it('refuses foreign and malformed forget targets before reading scope history', forgetDenials);

async function forgetRights()
{
  await runner.run(projection);
  const response = await get('/api/memory/scopes?groupId=sales&assistantId=personal');
  const scopes = response.json<{ scopes: { scopeKind: string; canForget: boolean }[] }>().scopes;
  for (const scope of scopes) {
    strictEqual(scope.canForget, scope.scopeKind === ScopeSample.Person);
  }
  const detail = await get(`${path('bob')}/facts/own`);
  const detailBodyFields = expect(detail.json());
  detailBodyFields.toHaveProperty('canForget', true);
}

it('exposes forget rights only for permitted scopes', forgetRights);

async function forgetBoundary()
{
  const memoryId = await forgetTarget('forget-validation');
  strictEqual((await forget(memoryId, 'invalid-forget', 1, 'bob', { extra: { text: 'private' } })).statusCode, 422);
  strictEqual((await forget(memoryId, 'invalid-forget', 1, 'bob', { extra: { text: 'a'.repeat(17000) } }))
    .statusCode, 422);
  const url = `${path('bob')}/facts/${memoryId}/forget`;
  const payload = { commandId: 'invalid-forget', expectedRevision: 1 };
  strictEqual((await app.inject({ method: 'POST', url, payload })).statusCode, 401);
  const session = { sub: 'idp-bob', orgId: 'org-acme', roles: [], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`, origin: 'https://wrong.test' };
  strictEqual((await app.inject({ method: 'POST', url, payload, headers })).statusCode, 403);
  headers.origin = new URL(config.redirectUri).origin;
  for (const prefix of [path('sales', 'group'), path('personal', 'assistant_notes'), '/api/memory/bad']) {
    const deniedUrl = `${prefix}/facts/${memoryId}/forget`;
    strictEqual((await app.inject({ method: 'POST', url: deniedUrl, payload, headers })).statusCode, 404);
  }
  const outage = vi.spyOn(memory.db, 'query');
  outage.mockRejectedValue(new Error('Private upstream detail'));
  try {
    const response = await forget(memoryId, 'forget-outage');
    strictEqual(response.statusCode, 503);
    assert.notInclude(response.body, 'Private upstream detail');
  } finally {
    outage.mockRestore();
  }
}

it('validates forget input and refuses missing sessions and foreign origins', forgetBoundary);

async function forgetRace()
{
  const memoryId = await forgetTarget('forget-race');
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  const child = await remember('bob', 'person', 'forget-dependent', 'bob',
    { extra: { dependsOn: [{ scopeId, memoryId, revision: 1 }] } });
  await runner.run(projection);
  const childId = child.json<{ memoryId: string }>().memoryId;
  const first = forget(memoryId, 'forget-race-one');
  const second = forget(memoryId, 'forget-race-two');
  const replies = await Promise.all([first, second]);
  function code(reply: Awaited<ReturnType<typeof forget>>)
  {
    return reply.statusCode;
  }
  function accepted(code: number)
  {
    return code === 200;
  }
  const outcomes = replies.map(code);
  const acceptedOutcomes = outcomes.filter(accepted);
  const outcomesCheck = expect(outcomes);
  outcomesCheck.toContain(200);
  const acceptedOutcomesSize = expect(acceptedOutcomes);
  acceptedOutcomesSize.toHaveLength(1);
  const position = await nats.store.head(`scope-${scopeId}`);
  strictEqual((await forget(childId, 'forget-dependent-hidden')).statusCode, 409);
  strictEqual(await nats.store.head(`scope-${scopeId}`), position);
  let tombstones = 0;
  for await (const row of nats.store.readStream(`scope-${scopeId}`)) {
    if (row.event.type === EventSample.MemoryForgotten &&
      (row.event.commandId === Scenario.ForgetRaceOne || row.event.commandId === Scenario.ForgetRaceTwo)) {
      tombstones++;
    }
  }
  strictEqual(tombstones, 1);
}

it('keeps forgotten dependents hidden and accepts only one competing forget', forgetRace);

async function forgetRecheck(change: typeof MemberSample.Other | typeof FactSample.Original | typeof Scenario.Removed | typeof Scenario.RemovedLate)
{
  const memoryId = await forgetTarget(`forget-recheck-${change}`);
  const commandId = `forget-recheck-${change}`;
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  const original = nats.store.readStream.bind(nats.store);
  let changed = false;
  async function* read(subject: string, from?: number, deadline?: number)
  {
    yield* original(subject, from, deadline);
    if (subject !== `scope-${scopeId}` || changed) {
      return;
    }
    if (change === Scenario.RemovedLate) {
      return;
    }
    changed = true;
    if (change === MemberSample.Other) {
      await write('bob', 'person', 'forget-concurrent-write');
    } else if (change === FactSample.Original) {
      const response = await forget(memoryId, commandId);
      strictEqual(response.statusCode, 200);
    } else {
      await append('member-bob', 'member.removed', { memberId: 'bob', removedBy: 'owner' });
    }
  }
  const originalHead = nats.store.head.bind(nats.store);
  async function head(subject?: string, deadline?: number)
  {
    const position = await originalHead(subject, deadline);
    if (change === Scenario.RemovedLate && subject === `scope-${scopeId}` && !changed) {
      changed = true;
      await append('member-bob', 'member.removed', { memberId: 'bob', removedBy: 'owner' });
    }
    return position;
  }
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(head);
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(read);
  const appendSpy = vi.spyOn(nats.store, 'append');
  try {
    const response = await forget(memoryId, commandId);
    const expected = { other: 409, original: 200, removed: 404, 'removed-late': 503 };
    strictEqual(response.statusCode, expected[change]);
    const appendSpyCallCount = expect(appendSpy);
    appendSpyCallCount.toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
    headSpy.mockRestore();
    appendSpy.mockRestore();
    if (change === Scenario.Removed || change === Scenario.RemovedLate) {
      await append('member-bob', 'member.joined', { memberId: 'bob', role: MemberSample.Member,
        email: 'bob@example.test', displayName: 'Bob' });
    }
  }
}

it.each(['other', 'original', 'removed', 'removed-late'] as const)(
  'rechecks a %s event saved after forget history', forgetRecheck);
