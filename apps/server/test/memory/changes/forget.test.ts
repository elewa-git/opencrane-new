import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth/session';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/event-store/testing';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import * as projections from '@opencrane/projections/memory-keys';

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

async function forgetReceipt() {
  const memoryId = await forgetTarget('forget-receipt');
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  keys.delete({ silo: 'acme', scopeId, scopeKind: ScopeSample.Person, ownerId: 'bob', memoryId, revision: 1 });
  function refuseKeys(): never {
    throw new Error('Forget must not open custody');
  }
  const keySpy = vi.spyOn(projections, 'memoryKeys').mockImplementation(refuseKeys);
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const appendSpy = vi.spyOn(nats.store, 'append');
  let response: Awaited<ReturnType<typeof forget>>;
  try {
    response = await forget(memoryId, 'forget-receipt');
    expect(response.statusCode).toBe(200);
    expect(appendSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    appendSpy.mockRestore();
    fetchSpy.mockRestore();
    keySpy.mockRestore();
  }
  const receipt = response.json<{ changeId: string }>();
  expect(receipt).toMatchObject({ operation: Scenario.Forget, outcome: OutcomeSample.Accepted, memoryId,
    scopeId, audience: { kind: ScopeSample.Person, ownerId: 'bob' }, revision: 2,
    hidden: true, cleanupStatus: OutcomeSample.Pending });
  expect(receipt).toHaveProperty('acceptedAt');
  for (const field of ['text', 'ciphertext', 'keyId']) expect(receipt).not.toHaveProperty(field);
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(`scope-${scopeId}`)) {
    if (row.event.id === receipt.changeId) rows.push(row);
  }
  expect(rows).toHaveLength(1);
  expect(rows[0]?.event).toMatchObject({ type: EventSample.MemoryForgotten,
    data: { schemaVersion: 1, memoryId, expectedRevision: 1, revision: 2 } });
  await runner.run(projection);
  const detail = await get(`${path('bob')}/facts/${memoryId}`);
  expect(detail.statusCode).toBe(200);
  expect(detail.json()).toMatchObject({ status: OutcomeSample.Unavailable, reason: FactSample.Forgotten });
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
    expect(status.statusCode).toBe(200);
    expect(status.json()).toMatchObject({ ...receipt, hidden: true, cleanupStatus: expected });
    if (expected === FactSample.Forgotten) expect(status.json()).toHaveProperty('forgottenAt');
  }
  await app.close();
  useApp(buildServer(config, { memory }));
}

it('forgets from metadata after key destruction and reports terminal cleanup without custody',
  forgetReceipt);

async function retryForget(mode: string) {
  const memoryId = await forgetTarget(`forget-${mode}`);
  const commandId = `forget-${mode}`;
  const original = nats.store.append.bind(nats.store);
  let delayed: Parameters<typeof original>[0] | undefined;
  async function lose(command: Parameters<typeof original>[0]) {
    delayed = command;
    if (mode !== Scenario.Delayed) await original(command);
    if (mode === Scenario.ThrowError) throw new Error('Lost reply');
    return { status: OutcomeSample.Unavailable, cause: new Error('Lost reply') };
  }
  const spy = vi.spyOn(nats.store, 'append').mockImplementation(lose);
  try {
    expect((await forget(memoryId, commandId)).json()).toMatchObject({ outcome: OutcomeSample.Unknown });
    await app.close();
    useApp(buildServer(config, { memory }));
    await app.ready();
    const retry = await forget(memoryId, commandId);
    expect(retry.json()).toMatchObject({ outcome: mode === Scenario.Delayed ? OutcomeSample.Unknown : OutcomeSample.Accepted });
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await forget(memoryId, commandId, 2)).statusCode).toBe(409);
    expect((await forget('own', commandId)).statusCode).toBe(409);
    expect((await remember('bob', 'person', commandId)).statusCode).toBe(409);
    if (mode === Scenario.Delayed) {
      // Commit the publish already waiting at NATS after the caller has timed out.
      const { deadline: _deadline, ...serverCommand } = delayed!;
      expect((await original(serverCommand)).status).toBe('appended');
    }
    const status = await get(`${path('bob')}/changes/${commandId}`);
    expect(status.json()).toMatchObject({ outcome: OutcomeSample.Accepted, hidden: true });
    expect((await forget(memoryId, commandId)).json()).toEqual(status.json());
    expect(spy).toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
}

it.each(['lost', 'delayed', 'throw'])(
  'recovers a %s forget reply across restart without another append', retryForget);

async function forgetConflicts() {
  const memoryId = await forgetTarget('forget-conflict');
  const otherId = await forgetTarget('forget-other');
  const spy = vi.spyOn(nats.store, 'append');
  try {
    expect((await forget(memoryId, 'forget-stale', 2)).statusCode).toBe(409);
    expect((await forget(memoryId, 'store-forget-conflict')).statusCode).toBe(409);
    expect(spy).not.toHaveBeenCalled();
    expect((await forget(memoryId, 'forget-conflict')).statusCode).toBe(200);
    expect((await forget(memoryId, 'forget-again')).statusCode).toBe(409);
    expect((await forget(otherId, 'forget-conflict')).statusCode).toBe(409);
    expect(spy).toHaveBeenCalledTimes(1);
  } finally { spy.mockRestore(); }
}

it('refuses stale, reused and hidden forget targets without appending', forgetConflicts);

async function forgetDenials() {
  const original = nats.store.readStream.bind(nats.store);
  async function* checked(subject: string, from?: number, deadline?: number) {
    expect(subject.startsWith('scope-')).toBe(false);
    yield* original(subject, from, deadline);
  }
  const readSpy = vi.spyOn(nats.store, 'readStream').mockImplementation(checked);
  const appendSpy = vi.spyOn(nats.store, 'append');
  try {
    for (const [owner, member, memoryId] of [
      ['owner', 'bob', 'private'], ['bob', 'admin', 'own'], ['bob', 'owner', 'own'],
      ['unknown', 'bob', 'own'], ['bob', 'bob', 'unknown'], ['bob', 'bob', 'foreign'],
      ['bob', 'bob', 'bad.id'],
    ] as const) {
      expect((await forget(memoryId, 'denied-forget', 1, owner, { member })).statusCode).toBe(404);
    }
    expect(appendSpy).not.toHaveBeenCalled();
  } finally {
    readSpy.mockRestore();
    appendSpy.mockRestore();
  }
}

it('refuses foreign and malformed forget targets before reading scope history', forgetDenials);

async function forgetRights() {
  await runner.run(projection);
  const response = await get('/api/memory/scopes?groupId=sales&assistantId=personal');
  const scopes = response.json<{ scopes: { scopeKind: string; canForget: boolean }[] }>().scopes;
  for (const scope of scopes) expect(scope.canForget).toBe(scope.scopeKind === ScopeSample.Person);
  const detail = await get(`${path('bob')}/facts/own`);
  expect(detail.json()).toHaveProperty('canForget', true);
}

it('exposes forget rights only for permitted scopes', forgetRights);

async function forgetBoundary() {
  const memoryId = await forgetTarget('forget-validation');
  expect((await forget(memoryId, 'invalid-forget', 1, 'bob', { extra: { text: 'private' } })).statusCode)
    .toBe(422);
  expect((await forget(memoryId, 'invalid-forget', 1, 'bob', { extra: { text: 'a'.repeat(17000) } }))
    .statusCode).toBe(422);
  const url = `${path('bob')}/facts/${memoryId}/forget`;
  const payload = { commandId: 'invalid-forget', expectedRevision: 1 };
  expect((await app.inject({ method: 'POST', url, payload })).statusCode).toBe(401);
  const session = { sub: 'idp-bob', orgId: 'org-acme', roles: [], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`, origin: 'https://wrong.test' };
  expect((await app.inject({ method: 'POST', url, payload, headers })).statusCode).toBe(403);
  headers.origin = new URL(config.redirectUri).origin;
  for (const prefix of [path('sales', 'group'), path('personal', 'assistant_notes'), '/api/memory/bad']) {
    const deniedUrl = `${prefix}/facts/${memoryId}/forget`;
    expect((await app.inject({ method: 'POST', url: deniedUrl, payload, headers })).statusCode).toBe(404);
  }
  const outage = vi.spyOn(memory.db, 'query').mockRejectedValue(new Error('Private upstream detail'));
  try {
    const response = await forget(memoryId, 'forget-outage');
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain('Private upstream detail');
  } finally { outage.mockRestore(); }
}

it('validates forget input and refuses missing sessions and foreign origins', forgetBoundary);

async function forgetRace() {
  const memoryId = await forgetTarget('forget-race');
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  const child = await remember('bob', 'person', 'forget-dependent', 'bob',
    { extra: { dependsOn: [{ scopeId, memoryId, revision: 1 }] } });
  await runner.run(projection);
  const childId = child.json<{ memoryId: string }>().memoryId;
  const first = forget(memoryId, 'forget-race-one');
  const second = forget(memoryId, 'forget-race-two');
  const replies = await Promise.all([first, second]);
  function code(reply: Awaited<ReturnType<typeof forget>>) {
    return reply.statusCode;
  }
  function accepted(code: number) {
    return code === 200;
  }
  const outcomes = replies.map(code);
  const acceptedOutcomes = outcomes.filter(accepted);
  expect(outcomes).toContain(200);
  expect(acceptedOutcomes).toHaveLength(1);
  const position = await nats.store.head(`scope-${scopeId}`);
  expect((await forget(childId, 'forget-dependent-hidden')).statusCode).toBe(409);
  expect(await nats.store.head(`scope-${scopeId}`)).toBe(position);
  let tombstones = 0;
  for await (const row of nats.store.readStream(`scope-${scopeId}`)) {
    if (row.event.type === EventSample.MemoryForgotten &&
      (row.event.commandId === Scenario.ForgetRaceOne || row.event.commandId === Scenario.ForgetRaceTwo)) {
      tombstones++;
    }
  }
  expect(tombstones).toBe(1);
}

it('keeps forgotten dependents hidden and accepts only one competing forget', forgetRace);

async function forgetRecheck(change: typeof MemberSample.Other | typeof FactSample.Original | typeof Scenario.Removed | typeof Scenario.RemovedLate) {
  const memoryId = await forgetTarget(`forget-recheck-${change}`);
  const commandId = `forget-recheck-${change}`;
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  const original = nats.store.readStream.bind(nats.store);
  let changed = false;
  async function* read(subject: string, from?: number, deadline?: number) {
    yield* original(subject, from, deadline);
    if (subject !== `scope-${scopeId}` || changed) return;
    if (change === Scenario.RemovedLate) return;
    changed = true;
    if (change === MemberSample.Other) {
      await write('bob', 'person', 'forget-concurrent-write');
    } else if (change === FactSample.Original) {
      const response = await forget(memoryId, commandId);
      expect(response.statusCode).toBe(200);
    } else {
      await append('member-bob', 'member.removed', { memberId: 'bob', removedBy: 'owner' });
    }
  }
  const originalHead = nats.store.head.bind(nats.store);
  async function head(subject?: string, deadline?: number) {
    const position = await originalHead(subject, deadline);
    if (change === Scenario.RemovedLate && subject === `scope-${scopeId}` && !changed) {
      changed = true;
      await append('member-bob', 'member.removed', { memberId: 'bob', removedBy: 'owner' });
    }
    return position;
  }
  const headSpy = vi.spyOn(nats.store, 'head').mockImplementation(head);
  const spy = vi.spyOn(nats.store, 'readStream').mockImplementation(read);
  const appendSpy = vi.spyOn(nats.store, 'append');
  try {
    const response = await forget(memoryId, commandId);
    const expected = { other: 409, original: 200, removed: 404, 'removed-late': 503 };
    expect(response.statusCode).toBe(expected[change]);
    expect(appendSpy).toHaveBeenCalledTimes(1);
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
