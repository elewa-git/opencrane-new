import { notStrictEqual, strictEqual } from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

import { afterAll, beforeAll, expect, it, type MockInstance, vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/nats-broker-fixture';
import { memoryForgottenEventSchema, type MemoryIdentity } from '@opencrane/events-memory-records';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { until } from '@opencrane/handlers-fixture';
import { memoryCleanupHandler } from '@opencrane/memory-cleanup/memory-cleanup';
import { commandReference } from '@opencrane/memory-command-recovery/command-history';
import { createLogger } from '@opencrane/observability';
import type { Db } from '@opencrane/projections/db';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { pgDb } from '@opencrane/projections-database/postgres';

import { buildServer } from '../../../src/server.ts';
import {
  app, append, auth, cleanup, config, decrypt, directory, get, keys, memory, nats,
  nextNumber, projection, revokeShared, runner, setup, sharedForget, sharedForgetTarget,
  storage, useApp, write,
} from '../../support/memory/http/server.ts';
import type {
  EncryptedFact, LockOptions, SharedForgetKind, SharedForgetTarget,
} from '../../support/memory/http/server.types.ts';
import {
  FactSample, MemberSample, OutcomeSample, Scenario, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setup, 120_000);
afterAll(cleanup);

async function acceptedSharedCleanup(kind: SharedForgetKind, mode: string)
{
  const target = await sharedForgetTarget(kind, `worker-${mode}`);
  const identity: MemoryIdentity = { silo: 'acme', scopeId: target.scopeId,
    scopeKind: target.scopeKind, ownerId: target.ownerId, memoryId: 'target', revision: 1 };
  const candidate = { ...identity, revision: 2 };
  keys.provision(candidate);
  const response = await sharedForget(target);
  strictEqual(response.statusCode, 200);
  const receipt = response.json<{ changeId: string }>();
  const receiptShape = expect(receipt);
  receiptShape.toMatchObject({ outcome: OutcomeSample.Accepted, hidden: true, cleanupStatus: OutcomeSample.Pending });
  let tombstone: StoredEvent['event'] | undefined;
  for await (const row of nats.store.readStream(`scope-${target.scopeId}`)) {
    if (row.event.id === receipt.changeId) {
      tombstone = row.event;
    }
  }
  if (!tombstone) {
    throw new Error('Accepted forget has no saved tombstone');
  }
  await runner.run(projection);
  return { target, identity, candidate, tombstone };
}

it.each(['command', 'fact'] as const)(
  'forgets after a short PostgreSQL %s lock wait', async function delayedForgetLock(kind)
  {
    const target = await sharedForgetTarget('group', `lock-${kind}`);
    const reference = commandReference('acme', target.scopeId, 'bob', 'forget');
    let lockName = `memory-command:${reference}`;
    if (kind === FactSample.Fact) {
      lockName = `memory-fact:acme:${target.scopeId}:target`;
    }
    const databaseLockName = `opencrane:projection:${lockName}`;
    const client = await storage.queue.connect();
    await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [databaseLockName]);
    const attempted = Promise.withResolvers<void>();
    const lock = memory.db.lock!.bind(memory.db);
    async function trackedLock<Result>(name: string, work: (db: Db) => Promise<Result>,
      options?: LockOptions)
    {
      if (name === lockName) {
        attempted.resolve();
      }
      return lock(name, work, options);
    }
    const lockSpy = vi.spyOn(memory.db, 'lock');
    lockSpy.mockImplementation(trackedLock);
    const appendSpy = vi.spyOn(nats.store, 'append');
    const request = sharedForget(target);
    const pending = request.then();
    function requestFinished()
    {
      throw new Error('Forget finished before trying the PostgreSQL lock');
    }
    try {
      await Promise.race([attempted.promise, pending.then(requestFinished)]);
      // Model a slow database reply without exhausting the two-second access check.
      await delay(150);
      await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [databaseLockName]);
      const response = await pending;
      strictEqual(response.statusCode, 200, response.body);
      const responseBodyShape = expect(response.json());
      responseBodyShape.toMatchObject({ outcome: OutcomeSample.Accepted, hidden: true });
      const appendSpyCallCount = expect(appendSpy);
      appendSpyCallCount.toHaveBeenCalledTimes(1);
    } finally {
      await client.query('SELECT pg_advisory_unlock_all()');
      client.release();
      await pending;
      appendSpy.mockRestore();
      lockSpy.mockRestore();
    }
  });

it('refuses Forget when access expires during the database lock work',
  async function expiredForgetLock()
  {
    const target = await sharedForgetTarget('group', 'expired-lock');
    const lock = memory.db.lock!.bind(memory.db);
    async function slowLock<Result>(name: string, work: (db: Db) => Promise<Result>,
      options?: LockOptions)
    {
      async function delayedWork(db: Db)
      {
        if (name.startsWith('memory-fact:')) {
          await delay(2100);
        }
        return work(db);
      }
      return lock(name, delayedWork, options);
    }
    const lockSpy = vi.spyOn(memory.db, 'lock');
    lockSpy.mockImplementation(slowLock);
    const appendSpy = vi.spyOn(nats.store, 'append');
    try {
      const response = await sharedForget(target);
      strictEqual(response.statusCode, 503);
      const appendSpyCalls = expect(appendSpy);
      appendSpyCalls.not.toHaveBeenCalled();
      const identity = { silo: 'acme', scopeId: target.scopeId, scopeKind: target.scopeKind,
        ownerId: target.ownerId, memoryId: 'target', revision: 1 };
      strictEqual(keys.status(identity), 'available');
    } finally {
      appendSpy.mockRestore();
      lockSpy.mockRestore();
    }
  });

async function expectSharedCleanupStatus(target: SharedForgetTarget, cleanupStatus: string)
{
  const status = await get(`${target.url}/changes/forget`);
  strictEqual(status.statusCode, 200);
  const statusBodyShape = expect(status.json());
  statusBodyShape.toMatchObject({ hidden: true, cleanupStatus });
  if (cleanupStatus === FactSample.Forgotten) {
    const statusBodyFields = expect(status.json());
    statusBodyFields.toHaveProperty('forgottenAt');
  }
  const detail = await get(`${target.url}/facts/target`);
  strictEqual(detail.statusCode, 200);
  const detailBodyShape = expect(detail.json());
  detailBodyShape.toMatchObject({ status: OutcomeSample.Unavailable, reason: FactSample.Forgotten });
  const list = await get(`${target.url}/facts`);
  strictEqual(list.statusCode, 200);
  const listBodyShape = expect(list.json());
  listBodyShape.toMatchObject({ facts: [] });
}

for (const kind of ['group', 'personal', 'team'] as const) {
  it.each(['completion', 'exhaustion'] as const)(
    `runs shared cleanup worker for ${kind}: %s`, async function sharedCleanupWorker(mode)
    {
      const { target, identity, candidate, tombstone } = await acceptedSharedCleanup(kind, mode);
      const reaction = memoryCleanupHandler(nats.store, keys, memory.db);
      const logger = createLogger('shared-cleanup-http-test');
      const db = pgDb(storage.queue);
      const options = { db, logger, silo: 'acme', handlers: [reaction], retryLimit: 0 };
      const runtime = new HandlerRuntime(options);
      const keyId = keys.provision(identity);
      const keyFile = `${directory}/${keyId.slice(4)}`;
      const keyBytes = await readFile(keyFile);
      if (mode === Scenario.Exhaustion) {
        await rm(keyFile);
      }
      async function enqueue(transaction: Parameters<typeof reaction.handle>[1])
      {
        await runtime.enqueue(reaction, tombstone, transaction);
      }
      async function completed()
      {
        const status = await get(`${target.url}/changes/forget`);
        return status.json<{ cleanupStatus: string }>().cleanupStatus === FactSample.Forgotten;
      }
      async function unavailable()
      {
        const status = await get(`${target.url}/changes/forget`);
        return status.json<{ cleanupStatus: string }>().cleanupStatus === OutcomeSample.Unavailable;
      }
      try {
        await runtime.start();
        await db.transaction(enqueue);
        await runtime.work(1);
        if (mode === Scenario.Exhaustion) {
          await until(unavailable);
          await runner.run(projection);
          await expectSharedCleanupStatus(target, 'unavailable');
          strictEqual(keys.status(identity), 'missing');
          strictEqual(keys.status(candidate), 'available');
          await runner.rebuild(projection);
          await expectSharedCleanupStatus(target, 'unavailable');
          const failures = await runtime.deadLetters('cleanup-memory');
          function matchesTarget(job: typeof failures[number])
          {
            const saved = memoryForgottenEventSchema.parse(job.data);
            return saved.id === tombstone.id;
          }
          const failed = failures.find(matchesTarget);
          const failedCheck = expect(failed);
          failedCheck.toBeDefined();
          await writeFile(keyFile, keyBytes);
          await runtime.replay('cleanup-memory', failed!.id);
        }
        await until(completed);
        strictEqual(keys.status(identity), 'destroyed');
        strictEqual(keys.status(candidate), 'destroyed');
        await runner.run(projection);
        await expectSharedCleanupStatus(target, 'forgotten');
      } finally {
        await runtime.stop();
      }
    });
}

// Check replay before the other cases build large unrelated histories.
it('loads shared forget history before the write deadline and keeps replay hidden',
  async function sharedHistory()
  {
    const target = await sharedForgetTarget('team', 'history');
    const original = nats.store.readStream.bind(nats.store);
    let delayed = false;
    async function* slow(subject: string, from?: number, deadline?: number)
    {
      if (subject === `scope-${target.scopeId}` && !delayed) {
        delayed = true;
        await new Promise<void>(function pause(resolve)
        {
          setTimeout(resolve, 2100);
        });
      }
      yield* original(subject, from, deadline);
    }
    const spy = vi.spyOn(nats.store, 'readStream');
    spy.mockImplementation(slow);
    let response: Awaited<ReturnType<typeof sharedForget>>;
    try {
      response = await sharedForget(target);
      strictEqual(response.statusCode, 200);
    } finally {
      spy.mockRestore();
    }
    const receipt = response.json<{ changeId: string }>();
    const cleanupId = `shared-cleanup-${nextNumber()}`;
    const data = { schemaVersion: 1, scopeId: target.scopeId, scopeKind: target.scopeKind,
      ownerId: target.ownerId, changeId: receipt.changeId, outcome: OutcomeSample.Unavailable,
      failureCode: 'retry_exhausted' };
    const record = { ...event(cleanupId, `scope-${target.scopeId}`, 'memory.cleanup_recorded'),
      silo: 'acme', source: 'opencrane-worker', commandId: cleanupId,
      principal: { kind: MemberSample.System, id: 'opencrane-worker' }, data };
    await nats.store.append({ event: record, expectedSequence: await nats.store.head(record.subject) });
    const position = await nats.store.head();
    function checkedDecrypt(identity: MemoryIdentity, encrypted: EncryptedFact)
    {
      notStrictEqual(identity.scopeId, target.scopeId);
      return decrypt(identity, encrypted);
    }
    const rebuild = memoryProjection({ decrypt: checkedDecrypt });
    const appendSpy = vi.spyOn(nats.store, 'append');
    try {
      await runner.rebuild(rebuild);
      const appendSpyCalls = expect(appendSpy);
      appendSpyCalls.not.toHaveBeenCalled();
      strictEqual(await nats.store.head(), position);
      const identity = { silo: 'acme', scopeId: target.scopeId, scopeKind: target.scopeKind,
        ownerId: target.ownerId, memoryId: 'target', revision: 1 };
      strictEqual(keys.status(identity), 'available');
      const detail = await get(`${target.url}/facts/target`);
      const detailBodyShape = expect(detail.json());
      detailBodyShape.toMatchObject({ reason: FactSample.Forgotten, canForget: true });
      const status = await get(`${target.url}/changes/forget`);
      const statusBodyShape = expect(status.json());
      statusBodyShape.toMatchObject({ hidden: true, cleanupStatus: OutcomeSample.Unavailable });
      const readReply = await get(`${target.url}/facts`);
      const readReplyBodyShape = expect(readReply.json());
      readReplyBodyShape.toMatchObject({ facts: [] });
    } finally {
      appendSpy.mockRestore();
    }
  });

for (const kind of ['group', 'personal', 'team'] as const) {
  it.each(['both', 'team-grants', 'read', 'write', 'neither', 'admin', 'removed', 'revoked-read',
    'revoked-write', 'unapplied-read', 'unapplied-write', 'iam', 'fga-denied',
    'fga-read', 'fga-write',
    'pending-read', 'pending-write', 'inaccessible-source', 'foreign', 'unknown'])(`checks shared forget ${kind} rights: %s`,
    async function sharedRights(condition)
    {
      const grants: string[] = [
        ScopeSample.Read, ScopeSample.Write, ScopeSample.Neither, ScopeSample.TeamGrants,
      ];
      const rights = grants.includes(condition) ? condition : ScopeSample.Both;
      const target = await sharedForgetTarget(kind, condition, rights);
      const complete: string[] = [ScopeSample.Both, ScopeSample.TeamGrants];
      let expected = complete.includes(condition) ? 200 : 404;
      let permissionSpy: MockInstance<typeof auth.use> | undefined;
      if (condition.startsWith('revoked-') || condition.startsWith('unapplied-')) {
        const operation = condition.endsWith('read') ? ScopeSample.Read : ScopeSample.Write;
        await revokeShared(target, operation, !condition.startsWith('unapplied-'));
        if (condition.startsWith('unapplied-')) {
          expected = 503;
        }
      }
      if (condition.startsWith('pending-')) {
        const resourceType = condition.endsWith('read') ? ScopeSample.MemoryRead : ScopeSample.MemoryWrite;
        await append(grantStream(resourceType, target.scopeId), 'grant.given', {
          resourceType, resourceId: target.scopeId, granteeKind: MemberSample.Member, granteeId: 'bob',
          grantedBy: 'owner' }, false);
        expected = 503;
      }
      if (condition === Scenario.Removed) {
        await append('member-bob', 'member.removed', { memberId: 'bob', removedBy: 'owner' });
      }
      if (condition === Scenario.Iam) {
        const unavailable = { status: OutcomeSample.Unavailable, allowed: false as const,
          error: new Error('Private IAM failure') };
        permissionSpy = vi.spyOn(auth, 'use');
        permissionSpy.mockResolvedValue(unavailable);
        expected = 503;
      }
      if (condition === Scenario.FgaRead || condition === Scenario.FgaWrite) {
        const originalUse = auth.use.bind(auth);
        const deniedOperation = condition === Scenario.FgaRead ? ScopeSample.MemoryRead : ScopeSample.MemoryWrite;
        function use(...args: Parameters<typeof auth.use>)
        {
          if (args[2] === deniedOperation) {
            return Promise.resolve({ status: OutcomeSample.Ok, allowed: false });
          }
          return originalUse(...args);
        }
        permissionSpy = vi.spyOn(auth, 'use');
        permissionSpy.mockImplementation(use);
      }
      if (condition === Scenario.FgaDenied) {
        const denied = { status: OutcomeSample.Ok, allowed: false };
        if (kind === ScopeSample.Group) {
          permissionSpy = vi.spyOn(auth, 'team');
          permissionSpy.mockResolvedValue(denied);
        }
        else {
          permissionSpy = vi.spyOn(auth, 'actsFor');
          permissionSpy.mockResolvedValue(denied);
        }
      }
      if (condition === FactSample.InaccessibleSource) {
        const sources = [{ conversationId: 'private-chat', messageId: 'private-message' }];
        await write(target.ownerId, target.scopeKind, 'target', 'Private source', { sources });
      }
      if (condition === MemberSample.Foreign) {
        await write(target.ownerId, target.scopeKind, 'foreign', 'Foreign private memory',
          { silo: 'foreign' });
      }
      const position = await nats.store.head(`scope-${target.scopeId}`);
      const appendSpy = vi.spyOn(nats.store, 'append');
      try {
        const member = condition === MemberSample.Admin ? MemberSample.Admin : MemberSample.Bob;
        let memoryId = 'target';
        if (condition === MemberSample.Foreign || condition === OutcomeSample.Unknown) {
          memoryId = condition;
        }
        const response = await sharedForget(target, 'forget', member, memoryId);
        strictEqual(response.statusCode, expected);
        const responseBodyPattern = expect(response.body);
        responseBodyPattern.not.toMatch(/Shared private|Foreign private|Private source|ciphertext|keyId|IAM failure/u);
        if (expected === 200) {
          let accepted = response;
          if (response.json<{ outcome: string }>().outcome === OutcomeSample.Unknown) {
            // Check the original result after a lost reply; never send the request again.
            accepted = await get(`${target.url}/changes/forget`);
            strictEqual(accepted.statusCode, 200);
          }
          const acceptedBodyShape = expect(accepted.json());
          acceptedBodyShape.toMatchObject({ hidden: true, cleanupStatus: OutcomeSample.Pending,
            audience: target.audience });
          const appendSpyCallCount = expect(appendSpy);
          appendSpyCallCount.toHaveBeenCalledTimes(1);
        } else {
          const appendSpyCalls = expect(appendSpy);
          appendSpyCalls.not.toHaveBeenCalled();
          if (expected === 404) {
            const responseBodyValue = expect(response.json());
            responseBodyValue.toEqual({ status: OutcomeSample.Refused });
          }
          strictEqual(await nats.store.head(`scope-${target.scopeId}`), position);
        }
      } finally {
        appendSpy.mockRestore();
        permissionSpy?.mockRestore();
        if (condition === Scenario.Removed) {
          await append('member-bob', 'member.joined', { memberId: 'bob', role: MemberSample.Member,
            email: 'bob@example.test', displayName: 'Bob' });
        }
      }
    });

  it.each([['history', 'grant'], ['final', 'grant'],
    ['history', 'audience'], ['final', 'audience']])(`refuses shared forget ${kind} rights lost during %s %s`,
    async function sharedRace(stage, change)
    {
      const target = await sharedForgetTarget(kind, `race-${stage}-${change}`);
      const subject = `scope-${target.scopeId}`;
      const position = await nats.store.head(subject);
      const originalRead = nats.store.readStream.bind(nats.store);
      const originalHead = nats.store.head.bind(nats.store);
      let changed = false;
      async function removeAccess()
      {
        if (change === ScopeSample.Grant) {
          await revokeShared(target);
        } else if (kind === ScopeSample.Personal) {
          await append(`assistant-${target.ownerId}`, 'assistant.settings_changed', {
            assistantId: target.ownerId, active: false, changedBy: 'owner',
            changedFields: ['active'] }, false);
        } else {
          await append(`team-${target.groupId}`, 'team.member_removed', {
            teamId: target.groupId, memberId: 'bob', removedBy: 'owner' }, false);
        }
      }
      async function* read(stream: string, from?: number, deadline?: number)
      {
        yield* originalRead(stream, from, deadline);
        if (stage === Scenario.History && stream === subject && !changed) {
          changed = true;
          await removeAccess();
        }
      }
      async function head(stream?: string, deadline?: number)
      {
        const result = await originalHead(stream, deadline);
        if (stage === Scenario.Final && stream === subject && !changed) {
          changed = true;
          await removeAccess();
        }
        return result;
      }
      const readSpy = vi.spyOn(nats.store, 'readStream');
      readSpy.mockImplementation(read);
      const headSpy = vi.spyOn(nats.store, 'head');
      headSpy.mockImplementation(head);
      try {
        const response = await sharedForget(target);
        strictEqual(response.statusCode, stage === Scenario.History ? 404 : 503);
        strictEqual(changed, true);
        strictEqual(await originalHead(subject), position);
        strictEqual((await sharedForget(target)).statusCode, 404);
      } finally {
        readSpy.mockRestore();
        headSpy.mockRestore();
      }
    });

  it(`recovers shared forget ${kind} across restart with current rights`, async function sharedRetry()
  {
    const target = await sharedForgetTarget(kind, 'retry');
    await write(target.ownerId, target.scopeKind, 'other');
    await runner.run(projection);
    const original = nats.store.append.bind(nats.store);
    async function lostReply(command: Parameters<typeof original>[0]): Promise<never>
    {
      await original(command);
      throw new Error('Lost private reply');
    }
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementation(lostReply);
    try {
      const sharedForgetReply = await sharedForget(target);
      const sharedForgetReplyBodyValue = expect(sharedForgetReply.json());
      sharedForgetReplyBodyValue.toEqual({ outcome: OutcomeSample.Unknown });
      await app.close();
      useApp(buildServer(config, { memory }));
      await app.ready();
      const status = await get(`${target.url}/changes/forget`);
      strictEqual(status.statusCode, 200);
      const statusBodyShape = expect(status.json());
      statusBodyShape.toMatchObject({ hidden: true, audience: target.audience });
      const sharedForgetReply2 = await sharedForget(target);
      const sharedForgetReplyBodyValue2 = expect(sharedForgetReply2.json());
      sharedForgetReplyBodyValue2.toEqual(status.json());
      strictEqual((await sharedForget(target, 'forget', 'bob', 'other')).statusCode, 409);
      const appendSpyCallCount = expect(appendSpy);
      appendSpyCallCount.toHaveBeenCalledTimes(1);
    } finally {
      appendSpy.mockRestore();
    }
    for (const operation of ['read', 'write']) {
      await revokeShared(target, operation);
      strictEqual((await get(`${target.url}/changes/forget`)).statusCode, 404);
      strictEqual((await sharedForget(target)).statusCode, 404);
      await append(grantStream(`memory_${operation}`, target.scopeId), 'grant.given', {
        resourceType: `memory_${operation}`, resourceId: target.scopeId,
        granteeKind: MemberSample.Member, granteeId: 'bob', grantedBy: 'owner' });
    }
  });
}

it.each(['personal', 'team'] as const)('refuses shared forget for inactive %s notes',
  async function inactiveNotes(kind)
  {
    const target = await sharedForgetTarget(kind, 'inactive');
    await append(`assistant-${target.ownerId}`, 'assistant.settings_changed', {
      assistantId: target.ownerId, active: false, changedBy: 'owner', changedFields: ['active'] });
    const position = await nats.store.head(`scope-${target.scopeId}`);
    strictEqual((await sharedForget(target)).statusCode, 404);
    strictEqual(await nats.store.head(`scope-${target.scopeId}`), position);
  });
