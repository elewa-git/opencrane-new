import { access, readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth/session';
import {
  memoryCorrectedEventSchema, memoryWrittenEventSchema, type MemoryIdentity,
} from '@opencrane/events/memory';
import { memoryCleanupHandler } from '@opencrane/memory-changes/cleanup';
import { commandReference } from '@opencrane/memory-changes/command-history';
import { reconcileCommands } from '@opencrane/memory-changes/commands';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { memoryProjection } from '@opencrane/projections/memory';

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

describe('personal HTTP correction', function correctionCases() {

  function correct(memoryId: string, commandId: string, expectedRevision = 3,
    extra: FactInput = {}, caller: CorrectionCaller = {}) {
    const { prefix = path('bob'), member = MemberSample.Bob } = caller;
    const session = { sub: `idp-${member}`, orgId: 'org-acme', roles: ['owner'],
      authTime: 1790856000, exp: 2000000000 };
    const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
      origin: new URL(config.redirectUri).origin };
    const payload = { commandId, expectedRevision, text: 'Correct replacement', kind: FactSample.Fact,
      pinned: true, expiresAt: null, ...extra };
    return app.inject({ method: 'POST', url: `${prefix}/facts/${memoryId}/correct`, headers, payload });
  }
  async function correctionTarget(label: string) {
    const memoryId = `correct-${label}`;
    const sources = [{ memberId: 'bob', commandId: `source-${label}` }];
    const written = await write('bob', 'person', memoryId, 'Old fact', { sources });
    const saved = memoryWrittenEventSchema.parse(written);
    if (!('schemaVersion' in saved.data)) throw new Error('Expected versioned fact');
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
    async function correctAndReplay() {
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
      expect(before.json()).toHaveProperty('canCorrect', true);
      const response = await correct(memoryId, 'correct-receipt');
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const receipt = response.json<{ changeId: string }>();
      expect(receipt).toMatchObject({ operation: Scenario.Correct, outcome: OutcomeSample.Accepted, memoryId,
        revision: 4, scopeId, contentStatus: FactSample.Current, cleanupStatus: OutcomeSample.Pending });
      expect(JSON.stringify(receipt)).not.toMatch(/Correct replacement|ciphertext|keyId/);
      await runner.run(projection);
      expect((await get(`${path('bob')}/facts/${memoryId}`)).json()).toMatchObject({
        fact: { revision: 4, text: 'Correct replacement', pinned: true }, canCorrect: true });
      expect((await get(`${path('bob')}/facts/${childId}`)).json()).toMatchObject({
        status: OutcomeSample.Unavailable, canCorrect: false });
      for await (const row of nats.store.readStream(`scope-${scopeId}`)) {
        if (row.event.id === receipt.changeId) {
          expect(row.event.data).toMatchObject({ sources: [{ memberId: 'bob', commandId: 'source-receipt' }] });
          await memoryCleanupHandler(nats.store, keys, memory.db).handle(row.event, memory.db);
        }
      }
      expect(keys.status(identity)).toBe('destroyed');
      expect(keys.status({ ...identity, revision: 4 })).toBe('available');
      const position = await nats.store.head();
      function currentOnly(target: MemoryIdentity, value: EncryptedFact) {
        if (target.memoryId === memoryId) expect(target.revision).toBe(4);
        expect(target.memoryId).not.toBe(childId);
        expect(target.memoryId).not.toBe(derivedId);
        return keys.decrypt(target, value);
      }
      await runner.rebuild(memoryProjection({ decrypt: currentOnly }));
      expect(await nats.store.head()).toBe(position);
      expect((await get(`${path('bob')}/changes/correct-receipt`)).json()).toMatchObject({
        ...receipt, cleanupStatus: OutcomeSample.Completed });
    });

  const recoveryModes = ['saved', 'concurrent', 'delayed', 'forgotten'] as const;
  it.each(recoveryModes)('recovers a %s correction across restart without resending',
    async function correctionRecovery(mode) {
      const identity = await correctionTarget(`recovery-${mode}`);
      const commandId = `recovery-${mode}`;
      const saved = mode === OutcomeSample.Saved || mode === Scenario.Concurrent;
      const recoveryEntered = Promise.withResolvers<void>();
      const originalLock = memory.db.lock!;
      let recoveryLock: MockInstance<typeof originalLock> | undefined;
      let recoveryHeld = false;
      const recoveryFinished = Promise.withResolvers<void>();
      const holdRecovery: typeof originalLock = async function holdRecovery(name, work, options) {
        if (recoveryHeld || !name.startsWith('memory-command:')) {
          return originalLock(name, work, options);
        }
        recoveryHeld = true;
        async function heldWork(db: Parameters<typeof work>[0]) {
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
      async function lose(command: Parameters<typeof original>[0]) {
        attempted = command;
        if (saved) {
          const savedResult = await original(command);
          expect(savedResult.status).toBe('appended');
        }
        return { status: OutcomeSample.Unavailable, cause: new Error('Lost reply') };
      }
      const spy = vi.spyOn(nats.store, 'append').mockImplementation(lose);
      try {
        expect((await correct(identity.memoryId, commandId)).json()).toEqual({ outcome: OutcomeSample.Unknown });
        const attemptedEvent = memoryCorrectedEventSchema.parse(attempted!.event);
        const journalPath = `${directory}/command-${attemptedEvent.id}.json`;
        const reservationId = commandReference('acme', identity.scopeId, 'bob', identity.memoryId);
        const reservationPath = `${directory}/command-fact-${reservationId}.json`;
        await expect(access(reservationPath)).resolves.toBeUndefined();
        const raw = await readFile(journalPath, 'utf8');
        expect(raw).not.toMatch(/Correct replacement|ciphertext|keyId/);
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
        if (mode === Scenario.Concurrent) await recoveryEntered.promise;
        await reconcileCommands(memory);
        const statusUrl = `${path('bob')}/changes/${commandId}`;
        if (saved) {
          await expect(access(journalPath)).rejects.toMatchObject({ code: 'ENOENT' });
          await expect(access(reservationPath)).rejects.toMatchObject({ code: 'ENOENT' });
        } else {
          await expect(access(reservationPath)).resolves.toBeUndefined();
        }
        if (mode === FactSample.Forgotten) {
          spy.mockRestore();
          const response = await forget(identity.memoryId, 'forget-uncertain', 3);
          expect(response.statusCode).toBe(200);
          await runner.run(projection);
          for await (const row of nats.store.readStream(`scope-${identity.scopeId}`)) {
            if (row.event.id === response.json<{ changeId: string }>().changeId) {
              await memoryCleanupHandler(nats.store, keys, memory.db).handle(row.event, memory.db);
            }
          }
          await expect(access(reservationPath)).rejects.toMatchObject({ code: 'ENOENT' });
          const { deadline: _deadline, ...late } = attempted!;
          expect((await original(late)).status).toBe('conflict');
          await reconcileCommands(memory);
          expect(keys.status({ ...identity, revision: 4 })).toBe('destroyed');
          expect((await correct(identity.memoryId, 'restore-uncertain')).statusCode).toBe(409);
          return;
        }

        if (mode === Scenario.Delayed) {
          expect((await get(statusUrl)).json()).toEqual({ outcome: OutcomeSample.Unknown });
          expect((await correct(identity.memoryId, `${commandId}-other`)).statusCode).toBe(409);
          expect(keys.status({ ...identity, revision: 4 })).toBe('available');
          const { deadline: _deadline, ...delayed } = attempted!;
          expect((await original(delayed)).status).toBe('appended');
          await rm(journalPath);
          await reconcileCommands(memory);
          await expect(access(reservationPath)).rejects.toMatchObject({ code: 'ENOENT' });
        }
        const status = await get(statusUrl);
        expect(status.json()).toMatchObject({ operation: Scenario.Correct, revision: 4,
          contentStatus: FactSample.Current, cleanupStatus: OutcomeSample.Pending });
        expect((await correct(identity.memoryId, commandId)).json()).toEqual(status.json());
        expect((await correct(identity.memoryId, commandId, 3, { text: 'Changed input' })).statusCode)
          .toBe(409);
        expect((await forget(identity.memoryId, commandId, 4)).statusCode).toBe(409);
        expect((await remember('bob', 'person', commandId)).statusCode).toBe(409);
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        if (recoveryHeld) await recoveryFinished.promise;
        recoveryLock?.mockRestore();
        spy.mockRestore();
      }
      keys.delete({ ...identity, revision: 4 });
      expect((await get(`${path('bob')}/changes/${commandId}`)).json()).toMatchObject({
        revision: 4, contentStatus: OutcomeSample.Unavailable });
      expect((await forget(identity.memoryId, `${commandId}-forget`, 4)).statusCode).toBe(200);
      expect((await get(`${path('bob')}/changes/${commandId}`)).json()).toMatchObject({
        revision: 4, contentStatus: FactSample.Erased });
    });

  it.each(['correct', 'forget'] as const)('allows one change when correction races %s',
    async function correctionRace(operation) {
      const identity = await correctionTarget(`race-${operation}`);
      const original = nats.store.append.bind(nats.store);
      const read = nats.store.readStream.bind(nats.store);
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let appends = 0;
      async function held(command: Parameters<typeof original>[0]) {
        appends++;
        if (appends === 1) {
          entered.resolve();
          await release.promise;
        }
        return original(command);
      }
      async function* secondHistory(subject: string, from?: number, deadline?: number) {
        yield* read(subject, from, deadline);
        if (subject === `scope-${identity.scopeId}` && from === 1) {
          // Keep the old revision, then finish the first write before checking for a conflict.
          // Otherwise Forget can correctly refuse the still-occupied write slot as busy.
          release.resolve();
          await firstResult;
        }
      }
      const appendSpy = vi.spyOn(nats.store, 'append').mockImplementation(held);
      const first = correct(identity.memoryId, `race-${operation}-first`);
      const firstResult = first.then();
      await entered.promise;
      const readSpy = vi.spyOn(nats.store, 'readStream').mockImplementation(secondHistory);
      try {
        let second: ReturnType<typeof correct>;
        if (operation === Scenario.Forget) second = forget(identity.memoryId, 'race-forget-second', 3);
        else second = correct(identity.memoryId, 'race-correct-second');
        const replies = await Promise.all([firstResult, second]);
        expect(replies[0].statusCode).toBe(200);
        expect(replies[1].statusCode, replies[1].body).toBe(409);
        expect(keys.status({ ...identity, revision: 4 })).toBe('available');
        expect(appends).toBe(1);
      } finally { release.resolve(); readSpy.mockRestore(); appendSpy.mockRestore(); }
      expect((await forget(identity.memoryId, `race-${operation}-final`, 4)).statusCode).toBe(200);
      expect((await correct(identity.memoryId, `race-${operation}-restore`, 4)).statusCode).toBe(409);
    });

  it('returns conflict when another correction still occupies the write slot',
    async function occupiedCorrectionSlot() {
      const identity = await correctionTarget('occupied-correction');
      const append = nats.store.append.bind(nats.store);
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let appends = 0;
      async function holdFirstWrite(command: Parameters<typeof append>[0]) {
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
        expect(second.statusCode, second.body).toBe(409);
        expect(appends).toBe(1);
        release.resolve();
        const accepted = await firstResult;
        expect(accepted.statusCode, accepted.body).toBe(200);
        expect(keys.status({ ...identity, revision: 4 })).toBe('available');
      } finally {
        release.resolve();
        await firstResult;
        appendSpy.mockRestore();
      }
    });

  it('retains a refused correction candidate for a later checked command', async function candidate() {
    const identity = await correctionTarget('candidate');
    const original = nats.store.append.bind(nats.store);
    async function competing(command: Parameters<typeof original>[0]) {
      const saved = memoryCorrectedEventSchema.parse(command.event);
      const unrelated = { ...saved, id: 'unrelated-change', commandId: 'unrelated-change',
        type: EventSample.MemoryCleanupRecorded, source: 'opencrane-worker',
        principal: { kind: MemberSample.System, id: 'opencrane-worker' },
        data: { schemaVersion: 1, scopeId: identity.scopeId, scopeKind: ScopeSample.Person, ownerId: 'bob',
          changeId: 'older-change', outcome: OutcomeSample.Completed } };
      const competingCommand = { event: unrelated, expectedSequence: command.expectedSequence };
      expect((await original(competingCommand)).status).toBe('appended');
      return original(command);
    }
    const spy = vi.spyOn(nats.store, 'append').mockImplementation(competing);
    try { expect((await correct(identity.memoryId, 'candidate-refused')).statusCode).toBe(409); }
    finally { spy.mockRestore(); }
    const candidate = { ...identity, revision: 4 };
    expect(keys.status(candidate)).toBe('available');
    const reference = keys.provision(candidate);
    const before = await readFile(`${directory}/${reference.slice(4)}`);
    await reconcileCommands(memory);
    expect((await correct(identity.memoryId, 'candidate-refused')).statusCode).toBe(409);
    expect((await correct(identity.memoryId, 'candidate-checked')).statusCode).toBe(200);
    expect(await readFile(`${directory}/${reference.slice(4)}`)).toEqual(before);
    expect(keys.status(identity)).toBe('available');
  });

  it('checks correction rights, input and stale revisions without leaking unavailable targets',
    async function correctionRefusals() {
      const identity = await correctionTarget('refusals');
      const scopes = await get('/api/memory/scopes?groupId=sales&assistantId=personal');
      for (const scope of scopes.json<{ scopes: { scopeKind: string; canCorrect: boolean }[] }>().scopes) {
        expect(scope.canCorrect).toBe(scope.scopeKind === ScopeSample.Person);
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
        expect(reply.statusCode).toBe(status);
        expect(reply.headers['cache-control']).toBe('no-store');
        expect(reply.json()).toEqual({ status: OutcomeSample.Refused });
      }
    });

  it('reads complete correction history before starting the short access check',
    async function correctionHistory() {
      const identity = await correctionTarget('history');
      const original = nats.store.readStream.bind(nats.store);
      async function* checked(subject: string, from?: number, deadline?: number) {
        expect(subject.startsWith('conversation-')).toBe(false);
        if (subject === `scope-${identity.scopeId}` && from === 1) {
          expect(deadline! - performance.now()).toBeGreaterThan(2000);
        }
        yield* original(subject, from, deadline);
      }
      const spy = vi.spyOn(nats.store, 'readStream').mockImplementation(checked);
      try { expect((await correct(identity.memoryId, 'correct-history')).statusCode).toBe(200); }
      finally { spy.mockRestore(); }
    });

  async function correctionAvailability(mode: typeof OutcomeSample.Expired | typeof FactSample.Destroyed) {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const parentId = `availability-parent-${mode}`;
    await write('bob', 'person', parentId, 'Supporting fact', { expiresAt });
    const scopeId = memoryScopeId('acme', 'person', 'bob');
    const dependency = { scopeId, memoryId: parentId, revision: 1 };
    const child = await remember('bob', 'person', `availability-child-${mode}`, 'bob',
      { extra: { dependsOn: [dependency] } });
    expect(child.statusCode).toBe(200);
    const childId = child.json<{ memoryId: string }>().memoryId;
    const plain = await correctionTarget(`availability-plain-${mode}`);
    await runner.run(projection);
    expect((await get(`${path('bob')}/facts/${childId}`)).json()).toHaveProperty('canCorrect', true);
    const identity = { silo: 'acme', scopeKind: ScopeSample.Person, ownerId: 'bob', ...dependency };
    let clock: MockInstance<typeof Date.now> | undefined;
    if (mode === OutcomeSample.Expired) {
      clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(expiresAt) + 1);
    } else {
      keys.delete(identity);
    }
    try {
      const detail = await get(`${path('bob')}/facts/${childId}`);
      expect(detail.statusCode).toBe(200);
      expect(detail.json()).toHaveProperty('canCorrect', false);
      expect((await correct(childId, `unavailable-${mode}`, 1)).statusCode).toBe(409);
      expect((await get(`${path('bob')}/facts/${plain.memoryId}`)).json())
        .toHaveProperty('canCorrect', true);
      expect((await correct(plain.memoryId, `available-${mode}`)).statusCode).toBe(200);
    } finally {
      clock?.mockRestore();
    }
  }
  it.each(['expired', 'destroyed'] as const)(
    'advertises correction only while the target and its dependencies are available: %s',
    correctionAvailability);

  async function interruptedProvision(mode: typeof Scenario.Recovery | typeof Scenario.SubsequentRequest) {
    const label = `interrupted-${mode}`;
    const identity: MemoryIdentity = { silo: 'acme', scopeId: memoryScopeId('acme', 'person', 'bob'),
      scopeKind: ScopeSample.Person, ownerId: 'bob', memoryId: `correct-${label}`, revision: 3 };
    const filesystem = memoryKeyFiles(directory, identity);
    try {
      await correctionTarget(label);
      filesystem.interrupt();
      const interrupted = await correct(identity.memoryId, `${label}-first`);
      expect(interrupted.statusCode).toBe(503);
      expect(filesystem.pending()).toBe(true);
      expect(keys.status({ ...identity, revision: 4 })).toBe('missing');
      expect((await get(`${path('bob')}/facts/${identity.memoryId}`)).json())
        .toMatchObject({ fact: { revision: 3, text: 'Old revision 3' } });
      if (mode === Scenario.Recovery) {
        await reconcileCommands(memory);
        expect(filesystem.pending()).toBe(false);
        expect(keys.status({ ...identity, revision: 4 })).toBe('missing');
      }
      const corrected = await correct(identity.memoryId, `${label}-checked`);
      expect(corrected.statusCode).toBe(200);
      expect(filesystem.pending()).toBe(false);
      expect(keys.status({ ...identity, revision: 4 })).toBe('available');
      await runner.run(projection);
      expect((await get(`${path('bob')}/facts/${identity.memoryId}`)).json())
        .toMatchObject({ fact: { revision: 4, text: 'Correct replacement' } });
    } finally {
      filesystem.restore();
    }
  }
  it.each(['recovery', 'later-command'] as const)(
    'repairs interrupted key provisioning through %s without destroying the revision slot',
    interruptedProvision);
});
