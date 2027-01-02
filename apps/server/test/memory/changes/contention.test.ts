import { strictEqual } from 'node:assert/strict';

import { Pool } from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { memoryWrittenEventSchema } from '@opencrane/events-memory-records';
import * as memoryAdmission from '@opencrane/memory-write-admission/admission';
import { computers } from '@opencrane/projections-computers';
import { groups } from '@opencrane/projections-people-groups';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { pgDb } from '@opencrane/projections-database/postgres';

import { buildServer } from '../../../src/server.ts';
import {
  app, append, auth, cleanup, config, get, memory, nats, path, projection, remember, runner,
  setup, storage, useApp, writeGrant,
} from '../../support/memory/http/server.ts';
import type { FactReference } from '../../support/memory/http/server.types.ts';
import {
  MemberSample, OutcomeSample, ReasonSample, Scenario, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setup, 120_000);
afterAll(cleanup);

it.each(['permission history', 'OpenFGA', 'append', 'same-scope append'] as const)(
  'keeps other queries available with more slow %s requests than pool slots',
  async function slowMemoryWrites(stage)
  {
    const commandStage = stage.replaceAll(' ', '-');
    const isAppend = stage.endsWith('append');
    const assistants = [1, 2, 3, 4].map(assistantName);
    function assistantName(index: number)
    {
      return `pool-${commandStage}-${index}`;
    }
    const assistantSubjects = new Set<string>();
    for (const assistantId of assistants) {
      await append(`assistant-${assistantId}`, 'assistant.created',
        { assistantId, kind: ScopeSample.Personal, ownerId: 'bob' });
      await writeGrant(assistantId);
      assistantSubjects.add(`assistant-${assistantId}`);
    }
    await runner.run(computers);
    const poolOptions = { ...storage.queue.options, max: 2, connectionTimeoutMillis: 300 };
    const pool = new Pool(poolOptions);
    const limitedMemory = { ...memory, db: pgDb(pool) };
    const previousApp = app;
    useApp(buildServer(config, { memory: limitedMemory }));
    await app.ready();
    function noop()
    {}
    let release: () => void = noop;
    function captureRelease(resolve: () => void)
    {
      release = resolve;
    }
    const released = new Promise<void>(captureRelease);
    let notify: () => void = noop;
    function captureNotification(resolve: () => void)
    {
      notify = resolve;
    }
    const stalled = new Promise<void>(captureNotification);
    let delayed = 0;
    let completed = 0;
    async function pause()
    {
      delayed++;
      if (delayed === 1) {
        notify();
      }
      await released;
    }
    const reads = new Map<string, number>();
    const originalRead = nats.store.readStream.bind(nats.store);
    async function* slowRead(subject: string, from?: number, deadline?: number)
    {
      if (stage === Scenario.PermissionHistory && assistantSubjects.has(subject)) {
        const visits = (reads.get(subject) ?? 0) + 1;
        reads.set(subject, visits);
        // Stall the final permission check, after the first check has allowed the writer.
        if (visits === 2) {
          await pause();
        }
      }
      yield* originalRead(subject, from, deadline);
    }
    const permissionCalls = new Map<string, number>();
    const originalPermission = auth.actsFor.bind(auth);
    async function slowPermission(requester: string, assistantId: string)
    {
      if (stage === Scenario.OpenFGA && assistants.includes(assistantId)) {
        const visits = (permissionCalls.get(assistantId) ?? 0) + 1;
        permissionCalls.set(assistantId, visits);
        if (visits === 2) {
          await pause();
        }
      }
      return originalPermission(requester, assistantId);
    }
    const originalAppend = nats.store.append.bind(nats.store);
    async function slowAppend(command: Parameters<typeof originalAppend>[0])
    {
      if (isAppend) {
        await pause();
      }
      return originalAppend(command);
    }
    const readSpy = vi.spyOn(nats.store, 'readStream');
    readSpy.mockImplementation(slowRead);
    const permissionSpy = vi.spyOn(auth, 'actsFor');
    permissionSpy.mockImplementation(slowPermission);
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementation(slowAppend);
    function finished(response: Awaited<ReturnType<typeof remember>>)
    {
      completed++;
      return response;
    }
    function send(assistantId: string)
    {
      let ownerId = assistantId;
      if (stage === Scenario.SameScopeAppend) {
        ownerId = assistants[0]!;
      }
      const commandId = `pool-${commandStage}-${assistantId}`;
      const request = remember(ownerId, 'assistant_notes', commandId);
      return request.then(finished);
    }
    const requests = assistants.map(send);
    function allRequestsReachedSlowWorkOrFinished()
    {
      strictEqual(delayed + completed, assistants.length);
    }
    function poolClientsReleased()
    {
      let expectedBusyClients = 0;
      if (isAppend) {
        expectedBusyClients = 1;
      }
      strictEqual(pool.totalCount - pool.idleCount, expectedBusyClients);
    }
    try {
      await stalled;
      await vi.waitFor(allRequestsReachedSlowWorkOrFinished, { timeout: 1500 });
      const result = await pool.query('SELECT 1 AS available');
      const resultRowsValue = expect(result.rows);
      resultRowsValue.toEqual([{ available: 1 }]);
      // Wait for lock cleanup while the slow work still blocks every delayed request.
      await vi.waitFor(poolClientsReleased, { timeout: 1500 });
      if (isAppend) {
        strictEqual(delayed, 1);
        strictEqual(pool.totalCount - pool.idleCount, 1);
      } else {
        strictEqual(delayed, assistants.length);
        strictEqual(pool.totalCount - pool.idleCount, 0);
      }
    } finally {
      release();
      await Promise.all(requests);
      readSpy.mockRestore();
      permissionSpy.mockRestore();
      appendSpy.mockRestore();
      await app.close();
      useApp(previousApp);
      await pool.end();
    }
    // Prove that a completed or refused batch releases its write slots.
    strictEqual((await remember('bob', 'person', `after-pool-${commandStage}`)).statusCode, 200);
  });

async function prepareFairWriteServices()
{
  // Give each case its own services. NATS fixtures stop when their test finishes.
  // Keep earlier histories and recovery records out of the timed flood.
  await cleanup();
  await setup();
}

async function fairWrites(stage: typeof Scenario.ScopeHistory | typeof OutcomeSample.Append)
{
  await prepareFairWriteServices();
  const commandStage = stage.replaceAll(' ', '-');
  const assistantId = `fair-${commandStage}`;
  await append(`assistant-${assistantId}`, 'assistant.created',
    { assistantId, kind: ScopeSample.Personal, ownerId: 'bob' });
  await writeGrant(assistantId);
  await runner.run(computers);
  const poolOptions = { ...storage.queue.options, max: 2, connectionTimeoutMillis: 300 };
  const pool = new Pool(poolOptions);
  const previousApp = app;
  const limitedMemory = { ...memory, db: pgDb(pool) };
  useApp(buildServer(config, { memory: limitedMemory }));
  await app.ready();
  const gate = Promise.withResolvers<void>();
  const stalled = Promise.withResolvers<void>();
  const bobScope = memoryScopeId('acme', 'person', 'bob');
  let delayed = 0;
  let completed = 0;
  async function pause()
  {
    delayed++;
    stalled.resolve();
    await gate.promise;
  }
  const originalRead = nats.store.readStream.bind(nats.store);
  async function* slowHistory(subject: string, from?: number, deadline?: number)
  {
    if (stage === Scenario.ScopeHistory && subject === `scope-${bobScope}`) {
      await pause();
    }
    yield* originalRead(subject, from, deadline);
  }
  const originalAppend = nats.store.append.bind(nats.store);
  async function slowAppend(command: Parameters<typeof originalAppend>[0])
  {
    const record = memoryWrittenEventSchema.safeParse(command.event);
    if (stage === OutcomeSample.Append && record.success && record.data.principal?.id === MemberSample.Bob) {
      await pause();
    }
    return originalAppend(command);
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(slowHistory);
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(slowAppend);
  function finished(response: Awaited<ReturnType<typeof remember>>)
  {
    completed++;
    return response;
  }
  const first = remember('bob', 'person', `fair-first-${commandStage}`);
  const requests = [first.then(finished)];
  const floodCount = 12;
  let otherMemoryId = '';
  let responses: Awaited<ReturnType<typeof remember>>[];
  try {
    await stalled.promise;
    for (let index = 0; index < floodCount; index++) {
      const commandId = `fair-flood-${commandStage}-${index}`;
      let request: ReturnType<typeof remember>;
      if (stage === OutcomeSample.Append && index === 0) {
        request = remember(assistantId, 'assistant_notes', commandId);
      } else {
        request = remember('bob', 'person', commandId);
      }
      requests.push(request.then(finished));
    }
    const start = performance.now();
    const response = await remember('owner', 'person', `fair-other-${commandStage}`, 'owner');
    strictEqual(response.statusCode, 200);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ outcome: OutcomeSample.Saved });
    otherMemoryId = response.json<{ memoryId: string }>().memoryId;
    const resultCheck = expect(performance.now() - start);
    resultCheck.toBeLessThan(1500);
    const query = await pool.query('SELECT 1 AS available');
    const queryRowsValue = expect(query.rows);
    queryRowsValue.toEqual([{ available: 1 }]);
    if (stage === OutcomeSample.Append) {
      function allFloodWritesReachedAppendOrFinished()
      {
        strictEqual(delayed + completed, floodCount + 1);
      }
      await vi.waitFor(allFloodWritesReachedAppendOrFinished, { timeout: 1500 });
      strictEqual(delayed, 1);
      strictEqual(pool.totalCount - pool.idleCount, 1);
      // Keep permission refusals private even while this member's write slot is full.
      const forbidden = await remember('owner', 'person', 'fair-forbidden');
      strictEqual(forbidden.statusCode, 404);
    }
  } finally {
    gate.resolve();
    responses = await Promise.all(requests);
    readSpy.mockRestore();
    appendSpy.mockRestore();
    await app.close();
    useApp(previousApp);
    await pool.end();
  }
  if (stage === OutcomeSample.Append) {
    for (const response of responses) {
      if (response.statusCode === 503) {
        const responseBodyValue = expect(response.json());
        responseBodyValue.toEqual({ status: OutcomeSample.Unavailable, reason: ReasonSample.MemoryBusy });
        strictEqual(response.headers['retry-after'], '1');
      }
    }
  }
  await runner.run(projection);
  const facts = await get(`${path('owner')}/facts`, 'owner');
  const result = facts.json<{ facts: { memoryId: string; text: string }[] }>();
  function savedForOtherMember(fact: FactReference)
  {
    return fact.memoryId === otherMemoryId;
  }
  const saved = result.facts.find(savedForOtherMember);
  const savedShape = expect(saved);
  savedShape.toMatchObject({ memoryId: otherMemoryId, text: 'A human statement' });
}

it.each(['scope history', 'append'] as const)(
  'lets another member save while one member floods slow %s writes', fairWrites);

async function fairQueueAcrossScopesAndSessions()
{
  await prepareFairWriteServices();
  const floodScopes = new Set<string>();
  const groupsToWrite: string[] = [];
  for (let index = 0; index < 8; index++) {
    const groupId = `queue-flood-${index}`;
    groupsToWrite.push(groupId);
    floodScopes.add(memoryScopeId('acme', 'group', groupId));
    await append(`team-${groupId}`, 'team.created',
      { teamId: groupId, name: 'Memory writers', createdBy: 'owner' });
    await append(`team-${groupId}`, 'team.member_added',
      { teamId: groupId, memberId: 'bob', addedBy: 'owner' });
  }
  await runner.run(groups);
  const heldSlots: (() => void)[] = [];
  for (const memberId of ['queue-carol', 'queue-dave', 'queue-eve']) {
    const release = await memoryAdmission.acquireMemoryWrite('acme', memberId, 'personal');
    heldSlots.push(release);
  }
  const appendGate = Promise.withResolvers<void>();
  const stalled = Promise.withResolvers<void>();
  const floodReady = Promise.withResolvers<void>();
  const floodGate = Promise.withResolvers<void>();
  const floodAdmitted = Promise.withResolvers<void>();
  const ownerReady = Promise.withResolvers<void>();
  const ownerGate = Promise.withResolvers<void>();
  const ownerAdmitted = Promise.withResolvers<void>();
  let readyCount = 0;
  let admittedCount = 0;
  const originalAcquire = memoryAdmission.acquireMemoryWrite;
  async function coordinatedAdmission(silo: string, memberId: string, scopeId: string)
  {
    const isFlood = memberId === MemberSample.Bob && floodScopes.has(scopeId);
    if (isFlood) {
      readyCount++;
      if (readyCount === 8) {
        floodReady.resolve();
      }
      await floodGate.promise;
    }
    if (memberId === MemberSample.Owner) {
      ownerReady.resolve();
      await ownerGate.promise;
    }
    const admission = originalAcquire(silo, memberId, scopeId);
    if (isFlood) {
      admittedCount++;
      if (admittedCount === 8) {
        floodAdmitted.resolve();
      }
    }
    if (memberId === MemberSample.Owner) {
      ownerAdmitted.resolve();
    }
    return admission;
  }
  const originalAppend = nats.store.append.bind(nats.store);
  async function slowAppend(command: Parameters<typeof originalAppend>[0])
  {
    const record = memoryWrittenEventSchema.safeParse(command.event);
    if (record.success && record.data.commandId === Scenario.QueueBobActive) {
      stalled.resolve();
      await appendGate.promise;
    }
    return originalAppend(command);
  }
  const admissionSpy = vi.spyOn(memoryAdmission, 'acquireMemoryWrite');
  admissionSpy.mockImplementation(coordinatedAdmission);
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(slowAppend);
  const requests = [remember('bob', 'person', 'queue-bob-active')];
  let otherMemoryId: string;
  try {
    await stalled.promise;
    for (let index = 0; index < groupsToWrite.length; index++) {
      const commandId = `queue-bob-${index}`;
      const expiry = 2000000001 + index;
      const request = remember(groupsToWrite[index]!, 'group', commandId, 'bob', { sessionExpiry: expiry });
      requests.push(request);
    }
    const otherRequest = remember('owner', 'person', 'queue-owner', 'owner');
    requests.push(otherRequest);
    // Finish permission work before starting the shared 100 ms admission waits.
    await floodReady.promise;
    await ownerReady.promise;
    floodGate.resolve();
    await floodAdmitted.promise;
    ownerGate.resolve();
    await ownerAdmitted.promise;
    const releaseSlot = heldSlots.pop()!;
    releaseSlot();
    const response = await otherRequest;
    strictEqual(response.statusCode, 200);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ outcome: OutcomeSample.Saved });
    otherMemoryId = response.json<{ memoryId: string }>().memoryId;
    // Keep Bob's first write stalled while every further request receives its busy reply.
    const floodRequests = requests.slice(1, 9);
    const responses = await Promise.all(floodRequests);
    for (const busy of responses) {
      strictEqual(busy.statusCode, 503);
      const busyBodyValue = expect(busy.json());
      busyBodyValue.toEqual({ status: OutcomeSample.Unavailable, reason: ReasonSample.MemoryBusy });
      strictEqual(busy.headers['retry-after'], '1');
    }
  } finally {
    floodGate.resolve();
    ownerGate.resolve();
    appendGate.resolve();
    for (const release of heldSlots) {
      release();
    }
    await Promise.all(requests);
    admissionSpy.mockRestore();
    appendSpy.mockRestore();
  }
  await runner.run(projection);
  const detail = await get(`${path('owner')}/facts/${otherMemoryId}`, 'owner');
  strictEqual(detail.statusCode, 200);
  const detailBodyShape = expect(detail.json());
  detailBodyShape.toMatchObject({ fact: { memoryId: otherMemoryId,
    text: 'A human statement' } });
}

it('lets another member save with four occupied slots and a flood across scopes and sessions',
  fairQueueAcrossScopesAndSessions);
