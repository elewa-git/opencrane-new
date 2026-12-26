import { readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

import { afterAll, beforeAll, expect, it, type MockInstance, vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/event-store/testing';
import { memoryForgottenEventSchema, type MemoryIdentity } from '@opencrane/events/memory';
import { HandlerRuntime } from '@opencrane/handlers/queue';
import { until } from '@opencrane/handlers/testing';
import { memoryCleanupHandler } from '@opencrane/memory-changes/cleanup';
import { commandReference } from '@opencrane/memory-changes/command-history';
import { createLogger } from '@opencrane/observability';
import type { Db } from '@opencrane/projections/db';
import { memoryProjection } from '@opencrane/projections/memory';
import { pgDb } from '@opencrane/projections/postgres';

import { buildServer } from '../../../src/server.ts';
import {
  app, append, auth, cleanup, config, decrypt, directory, get, keys, memory, nats,
  nextNumber, projection, revokeShared, runner, setup, sharedForget, sharedForgetTarget,
  storage, useApp, write,
} from '../../support/memory/http/server.ts';
import type {
  EncryptedFact, LockOptions, SharedForgetKind, SharedForgetTarget,
} from '../../support/memory/http/server.types.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setup, 120_000);
afterAll(cleanup);

async function acceptedSharedCleanup(kind: SharedForgetKind, mode: string) {
  const target = await sharedForgetTarget(kind, `worker-${mode}`);
  const identity: MemoryIdentity = { silo: 'acme', scopeId: target.scopeId,
    scopeKind: target.scopeKind, ownerId: target.ownerId, memoryId: 'target', revision: 1 };
  const candidate = { ...identity, revision: 2 };
  keys.provision(candidate);
  const response = await sharedForget(target);
  expect(response.statusCode).toBe(200);
  const receipt = response.json<{ changeId: string }>();
  expect(receipt).toMatchObject({ outcome: 'accepted', hidden: true, cleanupStatus: 'pending' });
  let tombstone: StoredEvent['event'] | undefined;
  for await (const row of nats.store.readStream(`scope-${target.scopeId}`)) {
    if (row.event.id === receipt.changeId) tombstone = row.event;
  }
  if (!tombstone) throw new Error('Accepted forget has no saved tombstone');
  await runner.run(projection);
  return { target, identity, candidate, tombstone };
}

it.each(['command', 'fact'] as const)(
  'forgets after a short PostgreSQL %s lock wait', async function delayedForgetLock(kind) {
    const target = await sharedForgetTarget('group', `lock-${kind}`);
    const reference = commandReference('acme', target.scopeId, 'bob', 'forget');
    let lockName = `memory-command:${reference}`;
    if (kind === 'fact') {
      lockName = `memory-fact:acme:${target.scopeId}:target`;
    }
    const databaseLockName = `opencrane:projection:${lockName}`;
    const client = await storage.queue.connect();
    await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [databaseLockName]);
    const attempted = Promise.withResolvers<void>();
    const lock = memory.db.lock!.bind(memory.db);
    async function trackedLock<Result>(name: string, work: (db: Db) => Promise<Result>,
      options?: LockOptions) {
      if (name === lockName) {
        attempted.resolve();
      }
      return lock(name, work, options);
    }
    const lockSpy = vi.spyOn(memory.db, 'lock').mockImplementation(trackedLock);
    const appendSpy = vi.spyOn(nats.store, 'append');
    const pending = sharedForget(target).then();
    function requestFinished() {
      throw new Error('Forget finished before trying the PostgreSQL lock');
    }
    try {
      await Promise.race([attempted.promise, pending.then(requestFinished)]);
      // Model a slow database reply without exhausting the two-second access check.
      await delay(150);
      await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [databaseLockName]);
      const response = await pending;
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ outcome: 'accepted', hidden: true });
      expect(appendSpy).toHaveBeenCalledTimes(1);
    } finally {
      await client.query('SELECT pg_advisory_unlock_all()');
      client.release();
      await pending;
      appendSpy.mockRestore();
      lockSpy.mockRestore();
    }
  });

it('refuses Forget when access expires during the database lock work',
  async function expiredForgetLock() {
    const target = await sharedForgetTarget('group', 'expired-lock');
    const lock = memory.db.lock!.bind(memory.db);
    async function slowLock<Result>(name: string, work: (db: Db) => Promise<Result>,
      options?: LockOptions) {
      async function delayedWork(db: Db) {
        if (name.startsWith('memory-fact:')) {
          await delay(2100);
        }
        return work(db);
      }
      return lock(name, delayedWork, options);
    }
    const lockSpy = vi.spyOn(memory.db, 'lock').mockImplementation(slowLock);
    const appendSpy = vi.spyOn(nats.store, 'append');
    try {
      const response = await sharedForget(target);
      expect(response.statusCode).toBe(503);
      expect(appendSpy).not.toHaveBeenCalled();
      const identity = { silo: 'acme', scopeId: target.scopeId, scopeKind: target.scopeKind,
        ownerId: target.ownerId, memoryId: 'target', revision: 1 };
      expect(keys.status(identity)).toBe('available');
    } finally {
      appendSpy.mockRestore();
      lockSpy.mockRestore();
    }
  });

async function expectSharedCleanupStatus(target: SharedForgetTarget, cleanupStatus: string) {
  const status = await get(`${target.url}/changes/forget`);
  expect(status.statusCode).toBe(200);
  expect(status.json()).toMatchObject({ hidden: true, cleanupStatus });
  if (cleanupStatus === 'forgotten') expect(status.json()).toHaveProperty('forgottenAt');
  const detail = await get(`${target.url}/facts/target`);
  expect(detail.statusCode).toBe(200);
  expect(detail.json()).toMatchObject({ status: 'unavailable', reason: 'forgotten' });
  const list = await get(`${target.url}/facts`);
  expect(list.statusCode).toBe(200);
  expect(list.json()).toMatchObject({ facts: [] });
}

for (const kind of ['group', 'personal', 'team'] as const) {
  it.each(['completion', 'exhaustion'] as const)(
    `runs shared cleanup worker for ${kind}: %s`, async function sharedCleanupWorker(mode) {
      const { target, identity, candidate, tombstone } = await acceptedSharedCleanup(kind, mode);
      const reaction = memoryCleanupHandler(nats.store, keys, memory.db);
      const logger = createLogger('shared-cleanup-http-test');
      const db = pgDb(storage.queue);
      const options = { db, logger, silo: 'acme', handlers: [reaction], retryLimit: 0 };
      const runtime = new HandlerRuntime(options);
      const keyId = keys.provision(identity);
      const keyFile = `${directory}/${keyId.slice(4)}`;
      const keyBytes = await readFile(keyFile);
      if (mode === 'exhaustion') await rm(keyFile);
      async function enqueue(transaction: Parameters<typeof reaction.handle>[1]) {
        await runtime.enqueue(reaction, tombstone, transaction);
      }
      async function completed() {
        const status = await get(`${target.url}/changes/forget`);
        return status.json<{ cleanupStatus: string }>().cleanupStatus === 'forgotten';
      }
      async function unavailable() {
        const status = await get(`${target.url}/changes/forget`);
        return status.json<{ cleanupStatus: string }>().cleanupStatus === 'unavailable';
      }
      try {
        await runtime.start();
        await db.transaction(enqueue);
        await runtime.work(1);
        if (mode === 'exhaustion') {
          await until(unavailable);
          await runner.run(projection);
          await expectSharedCleanupStatus(target, 'unavailable');
          expect(keys.status(identity)).toBe('missing');
          expect(keys.status(candidate)).toBe('available');
          await runner.rebuild(projection);
          await expectSharedCleanupStatus(target, 'unavailable');
          const failures = await runtime.deadLetters('cleanup-memory');
          function matchesTarget(job: typeof failures[number]) {
            const saved = memoryForgottenEventSchema.parse(job.data);
            return saved.id === tombstone.id;
          }
          const failed = failures.find(matchesTarget);
          expect(failed).toBeDefined();
          await writeFile(keyFile, keyBytes);
          await runtime.replay('cleanup-memory', failed!.id);
        }
        await until(completed);
        expect(keys.status(identity)).toBe('destroyed');
        expect(keys.status(candidate)).toBe('destroyed');
        await runner.run(projection);
        await expectSharedCleanupStatus(target, 'forgotten');
      } finally {
        await runtime.stop();
      }
    });
}

// Check replay before the other cases build large unrelated histories.
it('loads shared forget history before the write deadline and keeps replay hidden',
  async function sharedHistory() {
    const target = await sharedForgetTarget('team', 'history');
    const original = nats.store.readStream.bind(nats.store);
    let delayed = false;
    async function* slow(subject: string, from?: number, deadline?: number) {
      if (subject === `scope-${target.scopeId}` && !delayed) {
        delayed = true;
        await new Promise<void>(function pause(resolve) { setTimeout(resolve, 2100); });
      }
      yield* original(subject, from, deadline);
    }
    const spy = vi.spyOn(nats.store, 'readStream').mockImplementation(slow);
    let response: Awaited<ReturnType<typeof sharedForget>>;
    try {
      response = await sharedForget(target);
      expect(response.statusCode).toBe(200);
    } finally { spy.mockRestore(); }
    const receipt = response.json<{ changeId: string }>();
    const cleanupId = `shared-cleanup-${nextNumber()}`;
    const data = { schemaVersion: 1, scopeId: target.scopeId, scopeKind: target.scopeKind,
      ownerId: target.ownerId, changeId: receipt.changeId, outcome: 'unavailable',
      failureCode: 'retry_exhausted' };
    const record = { ...event(cleanupId, `scope-${target.scopeId}`, 'memory.cleanup_recorded'),
      silo: 'acme', source: 'opencrane-worker', commandId: cleanupId,
      principal: { kind: 'system' as const, id: 'opencrane-worker' }, data };
    await nats.store.append({ event: record, expectedSequence: await nats.store.head(record.subject) });
    const position = await nats.store.head();
    function checkedDecrypt(identity: MemoryIdentity, encrypted: EncryptedFact) {
      expect(identity.scopeId).not.toBe(target.scopeId);
      return decrypt(identity, encrypted);
    }
    const rebuild = memoryProjection({ decrypt: checkedDecrypt });
    const appendSpy = vi.spyOn(nats.store, 'append');
    try {
      await runner.rebuild(rebuild);
      expect(appendSpy).not.toHaveBeenCalled();
      expect(await nats.store.head()).toBe(position);
      const identity = { silo: 'acme', scopeId: target.scopeId, scopeKind: target.scopeKind,
        ownerId: target.ownerId, memoryId: 'target', revision: 1 };
      expect(keys.status(identity)).toBe('available');
      const detail = await get(`${target.url}/facts/target`);
      expect(detail.json()).toMatchObject({ reason: 'forgotten', canForget: true });
      const status = await get(`${target.url}/changes/forget`);
      expect(status.json()).toMatchObject({ hidden: true, cleanupStatus: 'unavailable' });
      expect((await get(`${target.url}/facts`)).json()).toMatchObject({ facts: [] });
    } finally { appendSpy.mockRestore(); }
  });

for (const kind of ['group', 'personal', 'team'] as const) {
  it.each(['both', 'team-grants', 'read', 'write', 'neither', 'admin', 'removed', 'revoked-read',
    'revoked-write', 'unapplied-read', 'unapplied-write', 'iam', 'fga-denied',
    'fga-read', 'fga-write',
    'pending-read', 'pending-write', 'inaccessible-source', 'foreign', 'unknown'])(`checks shared forget ${kind} rights: %s`,
    async function sharedRights(condition) {
      const rights = ['read', 'write', 'neither', 'team-grants'].includes(condition)
        ? condition : 'both';
      const target = await sharedForgetTarget(kind, condition, rights);
      let expected = ['both', 'team-grants'].includes(condition) ? 200 : 404;
      let permissionSpy: MockInstance<typeof auth.use> | undefined;
      if (condition.startsWith('revoked-') || condition.startsWith('unapplied-')) {
        const operation = condition.endsWith('read') ? 'read' : 'write';
        await revokeShared(target, operation, !condition.startsWith('unapplied-'));
        if (condition.startsWith('unapplied-')) expected = 503;
      }
      if (condition.startsWith('pending-')) {
        const resourceType = condition.endsWith('read') ? 'memory_read' : 'memory_write';
        await append(grantStream(resourceType, target.scopeId), 'grant.given', {
          resourceType, resourceId: target.scopeId, granteeKind: 'member', granteeId: 'bob',
          grantedBy: 'owner' }, false);
        expected = 503;
      }
      if (condition === 'removed') {
        await append('member-bob', 'member.removed', { memberId: 'bob', removedBy: 'owner' });
      }
      if (condition === 'iam') {
        const unavailable = { status: 'unavailable' as const, allowed: false as const,
          error: new Error('Private IAM failure') };
        permissionSpy = vi.spyOn(auth, 'use').mockResolvedValue(unavailable);
        expected = 503;
      }
      if (condition === 'fga-read' || condition === 'fga-write') {
        const originalUse = auth.use.bind(auth);
        const deniedOperation = condition === 'fga-read' ? 'memory_read' : 'memory_write';
        function use(...args: Parameters<typeof auth.use>) {
          if (args[2] === deniedOperation) {
            return Promise.resolve({ status: 'ok' as const, allowed: false });
          }
          return originalUse(...args);
        }
        permissionSpy = vi.spyOn(auth, 'use').mockImplementation(use);
      }
      if (condition === 'fga-denied') {
        const denied = { status: 'ok' as const, allowed: false };
        if (kind === 'group') permissionSpy = vi.spyOn(auth, 'team').mockResolvedValue(denied);
        else permissionSpy = vi.spyOn(auth, 'actsFor').mockResolvedValue(denied);
      }
      if (condition === 'inaccessible-source') {
        const sources = [{ conversationId: 'private-chat', messageId: 'private-message' }];
        await write(target.ownerId, target.scopeKind, 'target', 'Private source', false,
          'acme', sources);
      }
      if (condition === 'foreign') {
        await write(target.ownerId, target.scopeKind, 'foreign', 'Foreign private memory',
          false, 'foreign');
      }
      const position = await nats.store.head(`scope-${target.scopeId}`);
      const appendSpy = vi.spyOn(nats.store, 'append');
      try {
        const member = condition === 'admin' ? 'admin' : 'bob';
        let memoryId = 'target';
        if (condition === 'foreign' || condition === 'unknown') memoryId = condition;
        const response = await sharedForget(target, 'forget', member, memoryId);
        expect(response.statusCode).toBe(expected);
        expect(response.body).not.toMatch(/Shared private|Foreign private|Private source|ciphertext|keyId|IAM failure/u);
        if (expected === 200) {
          let accepted = response;
          if (response.json<{ outcome: string }>().outcome === 'unknown') {
            // Check the original result after a lost reply; never send the request again.
            accepted = await get(`${target.url}/changes/forget`);
            expect(accepted.statusCode).toBe(200);
          }
          expect(accepted.json()).toMatchObject({ hidden: true, cleanupStatus: 'pending',
            audience: target.audience });
          expect(appendSpy).toHaveBeenCalledTimes(1);
        } else {
          expect(appendSpy).not.toHaveBeenCalled();
          if (expected === 404) expect(response.json()).toEqual({ status: 'refused' });
          expect(await nats.store.head(`scope-${target.scopeId}`)).toBe(position);
        }
      } finally {
        appendSpy.mockRestore();
        permissionSpy?.mockRestore();
        if (condition === 'removed') {
          await append('member-bob', 'member.joined', { memberId: 'bob', role: 'member',
            email: 'bob@example.test', displayName: 'Bob' });
        }
      }
    });

  it.each([['history', 'grant'], ['final', 'grant'],
    ['history', 'audience'], ['final', 'audience']])(`refuses shared forget ${kind} rights lost during %s %s`,
    async function sharedRace(stage, change) {
      const target = await sharedForgetTarget(kind, `race-${stage}-${change}`);
      const subject = `scope-${target.scopeId}`;
      const position = await nats.store.head(subject);
      const originalRead = nats.store.readStream.bind(nats.store);
      const originalHead = nats.store.head.bind(nats.store);
      let changed = false;
      async function removeAccess() {
        if (change === 'grant') {
          await revokeShared(target);
        } else if (kind === 'personal') {
          await append(`assistant-${target.ownerId}`, 'assistant.settings_changed', {
            assistantId: target.ownerId, active: false, changedBy: 'owner',
            changedFields: ['active'] }, false);
        } else {
          await append(`team-${target.groupId}`, 'team.member_removed', {
            teamId: target.groupId, memberId: 'bob', removedBy: 'owner' }, false);
        }
      }
      async function* read(stream: string, from?: number, deadline?: number) {
        yield* originalRead(stream, from, deadline);
        if (stage === 'history' && stream === subject && !changed) {
          changed = true;
          await removeAccess();
        }
      }
      async function head(stream?: string, deadline?: number) {
        const result = await originalHead(stream, deadline);
        if (stage === 'final' && stream === subject && !changed) {
          changed = true;
          await removeAccess();
        }
        return result;
      }
      const readSpy = vi.spyOn(nats.store, 'readStream').mockImplementation(read);
      const headSpy = vi.spyOn(nats.store, 'head').mockImplementation(head);
      try {
        const response = await sharedForget(target);
        expect(response.statusCode).toBe(stage === 'history' ? 404 : 503);
        expect(changed).toBe(true);
        expect(await originalHead(subject)).toBe(position);
        expect((await sharedForget(target)).statusCode).toBe(404);
      } finally {
        readSpy.mockRestore();
        headSpy.mockRestore();
      }
    });

  it(`recovers shared forget ${kind} across restart with current rights`, async function sharedRetry() {
    const target = await sharedForgetTarget(kind, 'retry');
    await write(target.ownerId, target.scopeKind, 'other');
    await runner.run(projection);
    const original = nats.store.append.bind(nats.store);
    async function lostReply(command: Parameters<typeof original>[0]): Promise<never> {
      await original(command);
      throw new Error('Lost private reply');
    }
    const appendSpy = vi.spyOn(nats.store, 'append').mockImplementation(lostReply);
    try {
      expect((await sharedForget(target)).json()).toEqual({ outcome: 'unknown' });
      await app.close();
      useApp(buildServer(config, { memory }));
      await app.ready();
      const status = await get(`${target.url}/changes/forget`);
      expect(status.statusCode).toBe(200);
      expect(status.json()).toMatchObject({ hidden: true, audience: target.audience });
      expect((await sharedForget(target)).json()).toEqual(status.json());
      expect((await sharedForget(target, 'forget', 'bob', 'other')).statusCode).toBe(409);
      expect(appendSpy).toHaveBeenCalledTimes(1);
    } finally { appendSpy.mockRestore(); }
    for (const operation of ['read', 'write']) {
      await revokeShared(target, operation);
      expect((await get(`${target.url}/changes/forget`)).statusCode).toBe(404);
      expect((await sharedForget(target)).statusCode).toBe(404);
      await append(grantStream(`memory_${operation}`, target.scopeId), 'grant.given', {
        resourceType: `memory_${operation}`, resourceId: target.scopeId,
        granteeKind: 'member', granteeId: 'bob', grantedBy: 'owner' });
    }
  });
}

it.each(['personal', 'team'] as const)('refuses shared forget for inactive %s notes',
  async function inactiveNotes(kind) {
    const target = await sharedForgetTarget(kind, 'inactive');
    await append(`assistant-${target.ownerId}`, 'assistant.settings_changed', {
      assistantId: target.ownerId, active: false, changedBy: 'owner', changedFields: ['active'] });
    const position = await nats.store.head(`scope-${target.scopeId}`);
    expect((await sharedForget(target)).statusCode).toBe(404);
    expect(await nats.store.head(`scope-${target.scopeId}`)).toBe(position);
  });
