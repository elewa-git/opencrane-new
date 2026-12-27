import { notStrictEqual, strictEqual } from 'node:assert/strict';
import { access, readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth-sessions';
import {
  memoryCorrectedEventSchema, memoryWrittenEventSchema, type MemoryIdentity,
} from '@opencrane/events-memory-records';
import { memoryCleanupHandler } from '@opencrane/memory-cleanup/memory-cleanup';
import { commandReference } from '@opencrane/memory-command-recovery/command-history';
import { reconcileCommands } from '@opencrane/memory-changes/recovery';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { memoryProjection } from '@opencrane/projections-memory-facts';

import { journalFields } from '../../support/memory/http/journal.ts';
import { buildServer } from '../../../src/server.ts';
import { memoryKeyFiles } from '../../support/memory/facts/memory-key-files.ts';
import {
  app, append, cleanup, config, directory, forget, get, keys, memory, nats, path, projection,
  remember, runner, setup, useApp, write,
} from '../../support/memory/http/server.ts';
import type { CorrectionCaller, EncryptedFact, FactInput } from '../../support/memory/http/server.types.ts';
import {
  EventSample, FactSample, MemberSample, OutcomeSample, Scenario, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setup, 120_000);
afterAll(cleanup);

describe('personal HTTP correction', function correctionCases()
{

  function correct(memoryId: string, commandId: string, expectedRevision = 3,
    extra: FactInput = {}, caller: CorrectionCaller = {})
  {
    const { prefix = path('bob'), member = MemberSample.Bob } = caller;
    const session = { sub: `idp-${member}`, orgId: 'org-acme', roles: ['owner'],
      authTime: 1790856000, exp: 2000000000 };
    const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
      origin: new URL(config.redirectUri).origin };
    const payload = { commandId, expectedRevision, text: 'Correct replacement', kind: FactSample.Fact,
      pinned: true, expiresAt: null, ...extra };
    return app.inject({ method: 'POST', url: `${prefix}/facts/${memoryId}/correct`, headers, payload });
  }
  async function correctionTarget(label: string)
  {
    const memoryId = `correct-${label}`;
    const sources = [{ memberId: 'bob', commandId: `source-${label}` }];
    const written = await write('bob', 'person', memoryId, 'Old fact', { sources });
    const saved = memoryWrittenEventSchema.parse(written);
    if (!('schemaVersion' in saved.data)) {
      throw new Error('Expected versioned fact');
    }
    const identity: MemoryIdentity = { silo: 'acme', scopeId: saved.data.scopeId,
      scopeKind: ScopeSample.Person, ownerId: 'bob', memoryId, revision: 3 };
    for (const revision of [2, 3]) {
      const next = { ...identity, revision };
      keys.provision(next);
      const encrypted = keys.encrypt(next, `Old revision ${revision}`);
      const data = { ...saved.data, revision, expectedRevision: revision - 1,
        supersedes: { memoryId, revision: revision - 1 }, reason: MemberSample.Human, ...encrypted };
      await append(`scope-${identity.scopeId}`, 'memory.corrected', data);
    }
    await runner.run(projection);
    return identity;
  }
  it('corrects revision three over HTTP, hides dependents and cleans up before safe replay',
    async function correctAndReplay()
    {
      const identity = await correctionTarget('receipt');
      const { memoryId, scopeId } = identity;
      const dependency = { scopeId, memoryId, revision: 3 };
      const child = await remember('bob', 'person', 'correct-child', 'bob', { extra: { dependsOn: [dependency] } });
      const childId = child.json<{ memoryId: string }>().memoryId;
      const grandchild = { scopeId, memoryId: childId, revision: 1 };
      const derived = await remember('bob', 'person', 'correct-grandchild', 'bob', { extra: { dependsOn: [grandchild] } });
      const derivedId = derived.json<{ memoryId: string }>().memoryId;
      await runner.run(projection);
      const before = await get(`${path('bob')}/facts/${memoryId}`);
      const beforeBodyFields = expect(before.json());
      beforeBodyFields.toHaveProperty('canCorrect', true);
      const response = await correct(memoryId, 'correct-receipt');
      strictEqual(response.statusCode, 200);
      strictEqual(response.headers['cache-control'], 'no-store');
      const receipt = response.json<{ changeId: string }>();
      const receiptShape = expect(receipt);
      receiptShape.toMatchObject({ operation: Scenario.Correct, outcome: OutcomeSample.Accepted, memoryId,
        revision: 4, scopeId, contentStatus: FactSample.Current, cleanupStatus: OutcomeSample.Pending });
      const encodedReceiptPattern = expect(JSON.stringify(receipt));
      encodedReceiptPattern.not.toMatch(/Correct replacement|ciphertext|keyId/);
      await runner.run(projection);
      const readReply = await get(`${path('bob')}/facts/${memoryId}`);
      const readReplyBodyShape = expect(readReply.json());
      readReplyBodyShape.toMatchObject({
        fact: { revision: 4, text: 'Correct replacement', pinned: true }, canCorrect: true });
      const readReply2 = await get(`${path('bob')}/facts/${childId}`);
      const readReplyBodyShape2 = expect(readReply2.json());
      readReplyBodyShape2.toMatchObject({
        status: OutcomeSample.Unavailable, canCorrect: false });
      for await (const row of nats.store.readStream(`scope-${scopeId}`)) {
        if (row.event.id === receipt.changeId) {
          const dataShape = expect(row.event.data);
          dataShape.toMatchObject({ sources: [{ memberId: 'bob', commandId: 'source-receipt' }] });
          const cleanupHandler = memoryCleanupHandler(nats.store, keys, memory.db);
          await cleanupHandler.handle(row.event, memory.db);
        }
      }
      strictEqual(keys.status(identity), 'destroyed');
      strictEqual(keys.status({ ...identity, revision: 4 }), 'available');
      const position = await nats.store.head();
      function currentOnly(target: MemoryIdentity, value: EncryptedFact)
      {
        if (target.memoryId === memoryId) {
          strictEqual(target.revision, 4);
        }
        notStrictEqual(target.memoryId, childId);
        notStrictEqual(target.memoryId, derivedId);
        return keys.decrypt(target, value);
      }
      await runner.rebuild(memoryProjection({ decrypt: currentOnly }));
      strictEqual(await nats.store.head(), position);
      const readReply3 = await get(`${path('bob')}/changes/correct-receipt`);
      const readReplyBodyShape3 = expect(readReply3.json());
      readReplyBodyShape3.toMatchObject({
        ...receipt, cleanupStatus: OutcomeSample.Completed });
    });

  const recoveryModes = ['saved', 'concurrent', 'delayed', 'forgotten'] as const;
  it.each(recoveryModes)('recovers a %s correction across restart without resending',
    async function correctionRecovery(mode)
    {
      const identity = await correctionTarget(`recovery-${mode}`);
      const commandId = `recovery-${mode}`;
      const saved = mode === OutcomeSample.Saved || mode === Scenario.Concurrent;
      const recoveryEntered = Promise.withResolvers<void>();
      const originalLock = memory.db.lock!;
      let recoveryLock: MockInstance<typeof originalLock> | undefined;
      let recoveryHeld = false;
      const recoveryFinished = Promise.withResolvers<void>();
      const holdRecovery: typeof originalLock = async function holdRecovery(name, work, options)
      {
        if (recoveryHeld || !name.startsWith('memory-command:')) {
          return originalLock(name, work, options);
        }
        recoveryHeld = true;
        async function heldWork(db: Parameters<typeof work>[0])
        {
          recoveryEntered.resolve();
          try {
            // Keep the real lock longer than a competing scan's 100 ms acquisition limit.
            await delay(1000);
            return await work(db);
          } finally {
            recoveryFinished.resolve();
          }
        }
        return originalLock(name, heldWork, options);
      };
      const original = nats.store.append.bind(nats.store);
      let attempted: Parameters<typeof original>[0] | undefined;
      async function lose(command: Parameters<typeof original>[0])
      {
        attempted = command;
        if (saved) {
          const savedResult = await original(command);
          strictEqual(savedResult.status, 'appended');
        }
        return { status: OutcomeSample.Unavailable, cause: new Error('Lost reply') };
      }
      const spy = vi.spyOn(nats.store, 'append');
      spy.mockImplementation(lose);
      try {
        const correctReply = await correct(identity.memoryId, commandId);
        const correctReplyBodyValue = expect(correctReply.json());
        correctReplyBodyValue.toEqual({ outcome: OutcomeSample.Unknown });
        const attemptedEvent = memoryCorrectedEventSchema.parse(attempted!.event);
        const journalPath = `${directory}/command-${attemptedEvent.id}.json`;
        const reservationId = commandReference('acme', identity.scopeId, 'bob', identity.memoryId);
        const reservationPath = `${directory}/command-fact-${reservationId}.json`;
        const accessReplyCheck = expect(access(reservationPath));
        await accessReplyCheck.resolves.toBeUndefined();
        const raw = await readFile(journalPath, 'utf8');
        const rawPattern = expect(raw);
        rawPattern.not.toMatch(/Correct replacement|ciphertext|keyId/);
        const entry = journalFields.parse(JSON.parse(raw));
        const expiredAttempt = JSON.stringify({ ...entry, appendUntil: 0 });
        await writeFile(journalPath, expiredAttempt);
        await writeFile(reservationPath, expiredAttempt);
        await app.close();
        if (mode === Scenario.Concurrent) {
          recoveryLock = vi.spyOn(memory.db, 'lock');
          recoveryLock.mockImplementation(holdRecovery);
        }
        useApp(buildServer(config, { memory }));
        await app.ready();
        if (mode === Scenario.Concurrent) {
          await recoveryEntered.promise;
        }
        await reconcileCommands(memory);
        const statusUrl = `${path('bob')}/changes/${commandId}`;
        if (saved) {
          const accessReplyShape = expect(access(journalPath));
          await accessReplyShape.rejects.toMatchObject({ code: 'ENOENT' });
          const accessReplyShape2 = expect(access(reservationPath));
          await accessReplyShape2.rejects.toMatchObject({ code: 'ENOENT' });
        } else {
          const accessReplyCheck = expect(access(reservationPath));
          await accessReplyCheck.resolves.toBeUndefined();
        }
        if (mode === FactSample.Forgotten) {
          spy.mockRestore();
          const response = await forget(identity.memoryId, 'forget-uncertain', 3);
          strictEqual(response.statusCode, 200);
          await runner.run(projection);
          for await (const row of nats.store.readStream(`scope-${identity.scopeId}`)) {
            if (row.event.id === response.json<{ changeId: string }>().changeId) {
              const cleanupHandler = memoryCleanupHandler(nats.store, keys, memory.db);
              await cleanupHandler.handle(row.event, memory.db);
            }
          }
          const accessReplyShape = expect(access(reservationPath));
          await accessReplyShape.rejects.toMatchObject({ code: 'ENOENT' });
          const { deadline: _deadline, ...late } = attempted!;
          strictEqual((await original(late)).status, 'conflict');
          await reconcileCommands(memory);
          strictEqual(keys.status({ ...identity, revision: 4 }), 'destroyed');
          strictEqual((await correct(identity.memoryId, 'restore-uncertain')).statusCode, 409);
          return;
        }

        if (mode === Scenario.Delayed) {
          const readReply = await get(statusUrl);
          const readReplyBodyValue = expect(readReply.json());
          readReplyBodyValue.toEqual({ outcome: OutcomeSample.Unknown });
          strictEqual((await correct(identity.memoryId, `${commandId}-other`)).statusCode, 409);
          strictEqual(keys.status({ ...identity, revision: 4 }), 'available');
          const { deadline: _deadline, ...delayed } = attempted!;
          strictEqual((await original(delayed)).status, 'appended');
          await rm(journalPath);
          await reconcileCommands(memory);
          const accessReplyShape = expect(access(reservationPath));
          await accessReplyShape.rejects.toMatchObject({ code: 'ENOENT' });
        }
        const status = await get(statusUrl);
        const statusBodyShape = expect(status.json());
        statusBodyShape.toMatchObject({ operation: Scenario.Correct, revision: 4,
          contentStatus: FactSample.Current, cleanupStatus: OutcomeSample.Pending });
        const correctReply2 = await correct(identity.memoryId, commandId);
        const correctReplyBodyValue2 = expect(correctReply2.json());
        correctReplyBodyValue2.toEqual(status.json());
        strictEqual((await correct(identity.memoryId, commandId, 3, { text: 'Changed input' })).statusCode, 409);
        strictEqual((await forget(identity.memoryId, commandId, 4)).statusCode, 409);
        strictEqual((await remember('bob', 'person', commandId)).statusCode, 409);
        const spyCallCount = expect(spy);
        spyCallCount.toHaveBeenCalledTimes(1);
      } finally {
        if (recoveryHeld) {
          await recoveryFinished.promise;
        }
        recoveryLock?.mockRestore();
        spy.mockRestore();
      }
      keys.delete({ ...identity, revision: 4 });
      const readReply = await get(`${path('bob')}/changes/${commandId}`);
      const readReplyBodyShape = expect(readReply.json());
      readReplyBodyShape.toMatchObject({
        revision: 4, contentStatus: OutcomeSample.Unavailable });
      strictEqual((await forget(identity.memoryId, `${commandId}-forget`, 4)).statusCode, 200);
      const readReply2 = await get(`${path('bob')}/changes/${commandId}`);
      const readReplyBodyShape2 = expect(readReply2.json());
      readReplyBodyShape2.toMatchObject({
        revision: 4, contentStatus: FactSample.Erased });
    });

  it.each(['correct', 'forget'] as const)('allows one change when correction races %s',
    async function correctionRace(operation)
    {
      const identity = await correctionTarget(`race-${operation}`);
      const original = nats.store.append.bind(nats.store);
      const read = nats.store.readStream.bind(nats.store);
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let appends = 0;
      async function held(command: Parameters<typeof original>[0])
      {
        appends++;
        if (appends === 1) {
          entered.resolve();
          await release.promise;
        }
        return original(command);
      }
      async function* secondHistory(subject: string, from?: number, deadline?: number)
      {
        yield* read(subject, from, deadline);
        if (subject === `scope-${identity.scopeId}` && from === 1) {
          // Keep the old revision, then finish the first write before checking for a conflict.
          // Otherwise Forget can correctly refuse the still-occupied write slot as busy.
          release.resolve();
          await firstResult;
        }
      }
      const appendSpy = vi.spyOn(nats.store, 'append');
      appendSpy.mockImplementation(held);
      const first = correct(identity.memoryId, `race-${operation}-first`);
      const firstResult = first.then();
      await entered.promise;
      const readSpy = vi.spyOn(nats.store, 'readStream');
      readSpy.mockImplementation(secondHistory);
      try {
        let second: ReturnType<typeof correct>;
        if (operation === Scenario.Forget) {
          second = forget(identity.memoryId, 'race-forget-second', 3);
        }
        else {
          second = correct(identity.memoryId, 'race-correct-second');
        }
        const replies = await Promise.all([firstResult, second]);
        strictEqual(replies[0].statusCode, 200);
        strictEqual(replies[1].statusCode, 409, replies[1].body);
        strictEqual(keys.status({ ...identity, revision: 4 }), 'available');
        strictEqual(appends, 1);
      } finally {
        release.resolve(); readSpy.mockRestore(); appendSpy.mockRestore();
      }
      strictEqual((await forget(identity.memoryId, `race-${operation}-final`, 4)).statusCode, 200);
      strictEqual((await correct(identity.memoryId, `race-${operation}-restore`, 4)).statusCode, 409);
    });

  it('returns conflict when another correction still occupies the write slot',
    async function occupiedCorrectionSlot()
    {
      const identity = await correctionTarget('occupied-correction');
      const append = nats.store.append.bind(nats.store);
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let appends = 0;
      async function holdFirstWrite(command: Parameters<typeof append>[0])
      {
        appends++;
        if (appends === 1) {
          entered.resolve();
          await release.promise;
        }
        return append(command);
      }
      const appendSpy = vi.spyOn(nats.store, 'append');
      appendSpy.mockImplementation(holdFirstWrite);
      const first = correct(identity.memoryId, 'occupied-correction-first');
      const firstResult = first.then();
      try {
        await entered.promise;
        const second = await correct(identity.memoryId, 'occupied-correction-second');
        strictEqual(second.statusCode, 409, second.body);
        strictEqual(appends, 1);
        release.resolve();
        const accepted = await firstResult;
        strictEqual(accepted.statusCode, 200, accepted.body);
        strictEqual(keys.status({ ...identity, revision: 4 }), 'available');
      } finally {
        release.resolve();
        await firstResult;
        appendSpy.mockRestore();
      }
    });

  it('retains a refused correction candidate for a later checked command', async function candidate()
  {
    const identity = await correctionTarget('candidate');
    const original = nats.store.append.bind(nats.store);
    async function competing(command: Parameters<typeof original>[0])
    {
      const saved = memoryCorrectedEventSchema.parse(command.event);
      const unrelated = { ...saved, id: 'unrelated-change', commandId: 'unrelated-change',
        type: EventSample.MemoryCleanupRecorded, source: 'opencrane-worker',
        principal: { kind: MemberSample.System, id: 'opencrane-worker' },
        data: { schemaVersion: 1, scopeId: identity.scopeId, scopeKind: ScopeSample.Person, ownerId: 'bob',
          changeId: 'older-change', outcome: OutcomeSample.Completed } };
      const competingCommand = { event: unrelated, expectedSequence: command.expectedSequence };
      strictEqual((await original(competingCommand)).status, 'appended');
      return original(command);
    }
    const spy = vi.spyOn(nats.store, 'append');
    spy.mockImplementation(competing);
    try {
      strictEqual((await correct(identity.memoryId, 'candidate-refused')).statusCode, 409);
    }
    finally {
      spy.mockRestore();
    }
    const candidate = { ...identity, revision: 4 };
    strictEqual(keys.status(candidate), 'available');
    const reference = keys.provision(candidate);
    const before = await readFile(`${directory}/${reference.slice(4)}`);
    await reconcileCommands(memory);
    strictEqual((await correct(identity.memoryId, 'candidate-refused')).statusCode, 409);
    strictEqual((await correct(identity.memoryId, 'candidate-checked')).statusCode, 200);
    const readFileReplyValue = expect(await readFile(`${directory}/${reference.slice(4)}`));
    readFileReplyValue.toEqual(before);
    strictEqual(keys.status(identity), 'available');
  });

  it('checks correction rights, input and stale revisions without leaking unavailable targets',
    async function correctionRefusals()
    {
      const identity = await correctionTarget('refusals');
      const scopes = await get('/api/memory/scopes?groupId=sales&assistantId=personal');
      for (const scope of scopes.json<{ scopes: { scopeKind: string; canCorrect: boolean }[] }>().scopes) {
        strictEqual(scope.canCorrect, scope.scopeKind === ScopeSample.Person);
      }
      const cases: [string, string, string, FactInput, number][] = [
        ['unknown', path('bob'), 'bob', {}, 404],
        ['foreign', path('bob'), 'bob', {}, 404],
        ['private', path('owner'), 'bob', {}, 404],
        [identity.memoryId, path('bob'), 'admin', {}, 404],
        ['shared', path('sales', 'group'), 'bob', {}, 404],
        ['note', path('personal', 'assistant_notes'), 'bob', {}, 404],
        [identity.memoryId, path('bob'), 'bob', { text: '' }, 422],
        [identity.memoryId, path('bob'), 'bob', { text: 'é'.repeat(2049) }, 422],
        [identity.memoryId, path('bob'), 'bob', { sources: [] }, 422],
        [identity.memoryId, path('bob'), 'bob', { expectedRevision: 2 }, 409],
        [identity.memoryId, path('bob'), 'bob', { expiresAt: '2000-01-01T00:00:00Z' }, 422],
      ];
      for (const [memoryId, prefix, member, extra, status] of cases) {
        const reply = await correct(memoryId, 'refused-correct', 3, extra, { prefix, member });
        strictEqual(reply.statusCode, status);
        strictEqual(reply.headers['cache-control'], 'no-store');
        const replyBodyValue = expect(reply.json());
        replyBodyValue.toEqual({ status: OutcomeSample.Refused });
      }
    });

  it('reads complete correction history before starting the short access check',
    async function correctionHistory()
    {
      const identity = await correctionTarget('history');
      const original = nats.store.readStream.bind(nats.store);
      async function* checked(subject: string, from?: number, deadline?: number)
      {
        strictEqual(subject.startsWith('conversation-'), false);
        if (subject === `scope-${identity.scopeId}` && from === 1) {
          const resultCheck = expect(deadline! - performance.now());
          resultCheck.toBeGreaterThan(2000);
        }
        yield* original(subject, from, deadline);
      }
      const spy = vi.spyOn(nats.store, 'readStream');
      spy.mockImplementation(checked);
      try {
        strictEqual((await correct(identity.memoryId, 'correct-history')).statusCode, 200);
      }
      finally {
        spy.mockRestore();
      }
    });

  async function correctionAvailability(mode: typeof OutcomeSample.Expired | typeof FactSample.Destroyed)
  {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const parentId = `availability-parent-${mode}`;
    await write('bob', 'person', parentId, 'Supporting fact', { expiresAt });
    const scopeId = memoryScopeId('acme', 'person', 'bob');
    const dependency = { scopeId, memoryId: parentId, revision: 1 };
    const child = await remember('bob', 'person', `availability-child-${mode}`, 'bob',
      { extra: { dependsOn: [dependency] } });
    strictEqual(child.statusCode, 200);
    const childId = child.json<{ memoryId: string }>().memoryId;
    const plain = await correctionTarget(`availability-plain-${mode}`);
    await runner.run(projection);
    const readReply = await get(`${path('bob')}/facts/${childId}`);
    const readReplyBodyFields = expect(readReply.json());
    readReplyBodyFields.toHaveProperty('canCorrect', true);
    const identity = { silo: 'acme', scopeKind: ScopeSample.Person, ownerId: 'bob', ...dependency };
    let clock: MockInstance<typeof Date.now> | undefined;
    if (mode === OutcomeSample.Expired) {
      clock = vi.spyOn(Date, 'now');
      clock.mockReturnValue(Date.parse(expiresAt) + 1);
    } else {
      keys.delete(identity);
    }
    try {
      const detail = await get(`${path('bob')}/facts/${childId}`);
      strictEqual(detail.statusCode, 200);
      const detailBodyFields = expect(detail.json());
      detailBodyFields.toHaveProperty('canCorrect', false);
      strictEqual((await correct(childId, `unavailable-${mode}`, 1)).statusCode, 409);
      const readReply = await get(`${path('bob')}/facts/${plain.memoryId}`);
      const readReplyBodyFields = expect(readReply.json());
      readReplyBodyFields
        .toHaveProperty('canCorrect', true);
      strictEqual((await correct(plain.memoryId, `available-${mode}`)).statusCode, 200);
    } finally {
      clock?.mockRestore();
    }
  }
  it.each(['expired', 'destroyed'] as const)(
    'advertises correction only while the target and its dependencies are available: %s',
    correctionAvailability);

  async function interruptedProvision(mode: typeof Scenario.Recovery | typeof Scenario.SubsequentRequest)
  {
    const label = `interrupted-${mode}`;
    const identity: MemoryIdentity = { silo: 'acme', scopeId: memoryScopeId('acme', 'person', 'bob'),
      scopeKind: ScopeSample.Person, ownerId: 'bob', memoryId: `correct-${label}`, revision: 3 };
    const filesystem = memoryKeyFiles(directory, identity);
    try {
      await correctionTarget(label);
      filesystem.interrupt();
      const interrupted = await correct(identity.memoryId, `${label}-first`);
      strictEqual(interrupted.statusCode, 503);
      strictEqual(filesystem.pending(), true);
      strictEqual(keys.status({ ...identity, revision: 4 }), 'missing');
      const readReply = await get(`${path('bob')}/facts/${identity.memoryId}`);
      const readReplyBodyShape = expect(readReply.json());
      readReplyBodyShape
        .toMatchObject({ fact: { revision: 3, text: 'Old revision 3' } });
      if (mode === Scenario.Recovery) {
        await reconcileCommands(memory);
        strictEqual(filesystem.pending(), false);
        strictEqual(keys.status({ ...identity, revision: 4 }), 'missing');
      }
      const corrected = await correct(identity.memoryId, `${label}-checked`);
      strictEqual(corrected.statusCode, 200);
      strictEqual(filesystem.pending(), false);
      strictEqual(keys.status({ ...identity, revision: 4 }), 'available');
      await runner.run(projection);
      const readReply2 = await get(`${path('bob')}/facts/${identity.memoryId}`);
      const readReplyBodyShape2 = expect(readReply2.json());
      readReplyBodyShape2
        .toMatchObject({ fact: { revision: 4, text: 'Correct replacement' } });
    } finally {
      filesystem.restore();
    }
  }
  it.each(['recovery', 'later-command'] as const)(
    'repairs interrupted key provisioning through %s without destroying the revision slot',
    interruptedProvision);
});
