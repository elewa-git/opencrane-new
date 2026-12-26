/** @file Check revision history, search results and key deletion after a correction. */
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { event, natsFixture } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import {
  memoryCorrectedEventSchema,
  memoryCleanupRecordedDataSchema,
  memoryValueEventSchema,
  type MemoryIdentity,
  memoryWrittenDataSchema,
} from '@opencrane/events/memory';
import { HandlerRuntime } from '@opencrane/handlers/queue';
import type { Handler } from '@opencrane/handlers/registration';
import { memoryCleanupHandler, recoverMemoryCleanup } from '@opencrane/memory-cleanup/memory-cleanup';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { createLogger } from '@opencrane/observability';
import { memoryKeys, memoryScopeId } from '@opencrane/projections/memory-keys';
import { memoryProjection, readMemoryFactIds } from '@opencrane/projections/memory';
import { memoryErasureHistory } from '@opencrane/projections/memory-erasure';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { database } from '@opencrane/projections/testing';

import { scanNightlyMemory } from '../../src/nightly-memory.ts';
import { MemoryActor, MemoryRecord } from './records.ts';

const scope = memoryWrittenDataSchema.shape.scopeKind.enum;
const fact = memoryWrittenDataSchema.shape.kind.enum.fact;
const cleanupOutcome = memoryCleanupRecordedDataSchema.shape.outcome.enum;

/** Pin the append response independently from the store that sends it. */
const AppendResult = {
  Accepted: 'appended',
  Rejected: 'rejected',
  InvalidEvent: 'invalid_event',
} as const;

const manualCorrection = 'human';

type SavedMemory = ReturnType<typeof memoryWrittenDataSchema.parse>;
type ProjectedCorrection = {
  revision: string;
  sources: SavedMemory['sources'];
  search_text: string;
};

const sourceId = 'source';
const rootId = 'root';
const freshChildId = 'fresh-child';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let storage: Awaited<ReturnType<typeof database>>;
let directory: string;
let keys: ReturnType<typeof memoryKeys>;
let runner: ProjectionRunner;
const scopeId = memoryScopeId('test', scope.person, 'alice');
const root: MemoryIdentity = { silo: 'test', scopeId, scopeKind: scope.person,
  ownerId: 'alice', memoryId: rootId, revision: 1 };
const logger = createLogger('correction-test');

beforeEach(async function setup()
{
  nats = await natsFixture();
  storage = await database('pg');
  directory = await mkdtemp('/tmp/memory-correction-');
  vi.stubEnv('MEMORY_KEY_DIRECTORY', directory);
  keys = memoryKeys(directory);
  runner = new ProjectionRunner(storage.db, nats.reader, logger);
  await runner.initialise(memoryProjection(keys));
});
afterEach(async function cleanup()
{
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await storage?.close();
  await nats?.close();
  if (directory)
    await rm(directory, { recursive: true, force: true });
});

function memoryRecord(memoryId: string, revision = 1,
  dependsOn: SavedMemory['dependsOn'] = [])
{
  const identity = { ...root, memoryId, revision };
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, `Private ${memoryId} revision ${revision}`);
  const data = { schemaVersion: 1, scopeId, scopeKind: scope.person, ownerId: 'alice',
    memoryId, revision, kind: fact, pinned: false, expiresAt: null,
    sources: [{ memberId: 'alice', commandId: 'statement' }], dependsOn, ...encrypted };
  let type: EventEnvelope['type'] = MemoryRecord.Written;
  let payload: EventPayload = data;
  if (revision > 1) {
    type = MemoryRecord.Corrected;
    payload = { ...data, expectedRevision: revision - 1,
      supersedes: { memoryId, revision: revision - 1 }, reason: manualCorrection };
  }
  const record = { ...event(`${memoryId}-${revision}`), type,
    subject: `scope-${scopeId}`, data: payload };
  return record;
}

async function save(memoryId: string, revision = 1,
  dependsOn: SavedMemory['dependsOn'] = [])
{
  const record = memoryRecord(memoryId, revision, dependsOn);
  await nats.seed([record]);
  return record;
}

const invalidBindings = [
  { ownerId: 'bob' },
  { keyId: `key:${'a'.repeat(64)}` },
];
it.each(invalidBindings)('refuses a correction with an unrelated identity %j before append',
  async function refusedCorrection(patch)
  {
    await save(rootId);
    const before = await history();
    const correction = memoryRecord(rootId, 2);
    const parsed = memoryCorrectedEventSchema.parse(correction);
    const invalid = { ...parsed, data: { ...parsed.data, ...patch } };
    const result = await nats.store.append({ event: invalid, expectedSequence: 1 });
    const refusal = expect(result);
    refusal.toEqual({ status: AppendResult.Rejected, reason: AppendResult.InvalidEvent });
    const unchangedHistory = expect(await history());
    unchangedHistory.toEqual(before);
    const position = expect(await nats.store.head(correction.subject));
    position.toBe(1);
  });

it('appends a correction whose scope, owner and revision key agree', async function validAppend()
{
  await save(rootId);
  const correction = memoryRecord(rootId, 2);
  const result = await nats.store.append({ event: correction, expectedSequence: 1 });
  const accepted = expect(result);
  accepted.toEqual({ status: AppendResult.Accepted, sequence: 2 });
  const rows = await history();
  const revisionCount = expect(rows);
  revisionCount.toHaveLength(2);
  const savedCorrection = expect(rows[1]?.event);
  savedCorrection.toEqual(correction);
});

async function history()
{
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(`scope-${scopeId}`)) {
    rows.push(row);
  }
  return rows;
}

function cleanupRuntime(reaction: Handler)
{
  const options = { db: storage.db, logger, silo: 'test', handlers: [reaction] };
  return new HandlerRuntime(options);
}

async function correctedChain()
{
  await save(sourceId);
  const sources = [{ scopeId, memoryId: sourceId, revision: 1 }];
  await save(rootId, 1, sources);
  await save(rootId, 2, sources);
  await save(rootId, 3, sources);
  await save('child', 1, [{ scopeId, memoryId: rootId, revision: 3 }]);
  await save('grandchild', 1, [{ scopeId, memoryId: 'child', revision: 1 }]);
  await runner.run(memoryProjection(keys));
  return save(rootId, 4, sources);
}

it('publishes only revision four, preserves its links and erases the old dependent chain',
  async function correctedReplay()
  {
    const correction = await correctedChain();
    await save(freshChildId, 1, [{ scopeId, memoryId: rootId, revision: 4 }]);
    const before = await readdir(directory);
    function visibleOnly(identity: MemoryIdentity, value: Parameters<typeof keys.decrypt>[1])
    {
      if (identity.memoryId !== sourceId && identity.memoryId !== freshChildId &&
          (identity.memoryId !== rootId || identity.revision !== 4)) {
        throw new Error('Hidden content was decrypted');
      }
      return keys.decrypt(identity, value);
    }
    const projection = memoryProjection({ decrypt: visibleOnly });
    await runner.run(projection);
    await storage.reopen();
    runner = new ProjectionRunner(storage.db, nats.reader, logger);
    await runner.rebuild(projection);
    const keysAfterReplay = expect(await readdir(directory));
    keysAfterReplay.toEqual(before);
    const refs = memoryReferences(await history(), 'test', scopeId, keys);
    const latestRevision = expect(refs.current({ ...root, revision: 4 }));
    latestRevision.toBe('current');
    const earlierRevision = expect(refs.current({ ...root, revision: 3 }));
    earlierRevision.toBe('superseded');
    const grandchildReference = expect(refs.current({ ...root, memoryId: 'grandchild' }));
    grandchildReference.not.toBe('current');
    const reaction = memoryCleanupHandler(nats.store, keys, storage.db);
    const supportedChanges = expect(reaction.eventTypes);
    supportedChanges.toContain(MemoryRecord.Corrected);
    await reaction.handle(correction, storage.db);
    await reaction.handle(correction, storage.db);
    const oldRootKey = expect(keys.status({ ...root, revision: 3 }));
    oldRootKey.toBe('destroyed');
    const newRootKey = expect(keys.status({ ...root, revision: 4 }));
    newRootKey.toBe('available');
    const childKey = expect(keys.status({ ...root, memoryId: 'child' }));
    childKey.toBe('destroyed');
    const grandchildKey = expect(keys.status({ ...root, memoryId: 'grandchild' }));
    grandchildKey.toBe('destroyed');
    await runner.rebuild(projection);
    const visibleIds = expect(await readMemoryFactIds(storage.db, 'test', scopeId));
    visibleIds.toEqual([
      { memory_id: sourceId }, { memory_id: rootId }, { memory_id: freshChildId },
    ]);
    const result = await storage.db.query<ProjectedCorrection>(`SELECT revision, sources, search_text
      FROM memory_facts WHERE memory_id='root'`);
    const projectedRevision = expect(result.rows);
    projectedRevision.toEqual([{ revision: '4',
      sources: [{ memberId: 'alice', commandId: 'statement' }],
      search_text: 'Private root revision 4' }]);
    const sourceChange = await save(sourceId, 2);
    await runner.run(memoryProjection(keys));
    await reaction.handle(sourceChange, storage.db);
    const rootAfterSourceChange = expect(keys.status({ ...root, revision: 4 }));
    rootAfterSourceChange.toBe('destroyed');
    const freshChildAfterSourceChange = expect(keys.status({ ...root, memoryId: freshChildId }));
    freshChildAfterSourceChange.toBe('destroyed');
  });

it('recovers correction cleanup, records exhaustion and keeps later revision keys',
  async function recovery()
  {
    const correction = await correctedChain();
    await save(rootId, 5, [{ scopeId, memoryId: sourceId, revision: 1 }]);
    const candidate = { ...root, revision: 6 };
    keys.provision(candidate);
    const reaction = memoryCleanupHandler(nats.store, keys, storage.db);
    const beforeProjection = expect(reaction.handle(correction, storage.db));
    await beforeProjection.rejects.toThrow();
    const runtime = cleanupRuntime(reaction);
    try {
      await runtime.start();
      const checkpoint = await nats.reader.head();
      const pendingJobs = expect(await recoverMemoryCleanup(runtime, nats.reader, checkpoint));
      pendingJobs.toBe(4);
      await storage.db.query("UPDATE pgboss.job SET state='failed' " +
        "WHERE name='cleanup-memory' AND data->>'id'=$1", [correction.id]);
      const rescheduledJobs = expect(await recoverMemoryCleanup(runtime, nats.reader, checkpoint));
      rescheduledJobs.toBe(1);
      await runner.run(memoryProjection(keys));
      await storage.db.query("UPDATE memory_facts SET revision=4 WHERE memory_id='root'");
      const supersededRow = expect(reaction.handle(correction, storage.db));
      await supersededRow.rejects.toThrow(
        'Superseded memory remains projected');
      await runner.rebuild(memoryProjection(keys));
      await reaction.handle(correction, storage.db);
      const oldKey = expect(keys.status({ ...root, revision: 4 }));
      oldKey.toBe('destroyed');
      const nextKey = expect(keys.status({ ...root, revision: 5 }));
      nextKey.toBe('available');
      const candidateKey = expect(keys.status(candidate));
      candidateKey.toBe('available');
      const records: EventEnvelope[] = [];
      for (const row of await history()) {
        if (row.event.type === MemoryRecord.Cleanup)
          records.push(row.event);
      }
      const completions = expect(records);
      completions.toHaveLength(2);
      const recordedFields = expect(JSON.stringify(records));
      recordedFields.not.toMatch(/Private|ciphertext|keyId/);
    } finally {
      await runtime.stop();
    }
  });

it('keeps a later forget permanent and removes the current and candidate keys',
  async function forgottenAfterCorrection()
  {
    const correction = await correctedChain();
    const candidate = { ...root, revision: 5 };
    keys.provision(candidate);
    const forgotten: EventEnvelope = { ...event('forget'), subject: `scope-${scopeId}`,
      type: MemoryRecord.Forgotten, data: { schemaVersion: 1, scopeId, scopeKind: scope.person,
        ownerId: 'alice', memoryId: rootId, expectedRevision: 4, revision: 5 } };
    await nats.seed([forgotten]);
    await runner.run(memoryProjection(keys));
    const cleanup = memoryCleanupHandler(nats.store, keys, storage.db);
    await cleanup.handle(correction, storage.db);
    const forgottenKey = expect(keys.status({ ...root, revision: 4 }));
    forgottenKey.toBe('destroyed');
    const candidateKey = expect(keys.status(candidate));
    candidateKey.toBe('destroyed');
    await save(rootId, 6);
    await runner.rebuild(memoryProjection(keys));
    const remainingIds = expect(await readMemoryFactIds(storage.db, 'test', scopeId));
    remainingIds.toEqual([{ memory_id: sourceId }]);
    const refs = memoryReferences(await history(), 'test', scopeId, 'event-only');
    const forgottenReference = expect(refs.current({ ...root, revision: 6 }));
    forgottenReference.toBe('erased');
  });


it('selects the current correction for nightly review without opening old text', async function night()
{
  const binding: EventEnvelope = { ...event('binding'), subject: `scope-${scopeId}`,
    source: 'opencrane-server', principal: { kind: MemoryActor.Human, id: 'alice' },
    type: MemoryRecord.Bound, data: { scopeId, scopeKind: scope.person, ownerId: 'alice',
      memberId: 'alice', assistantId: 'assistant', payingGroupId: 'team', enabled: true,
      acceptedCapCents: 100, revision: 1 } };
  await nats.seed([binding]);
  await correctedChain();
  await runner.run(memoryProjection(keys));
  function clock()
  {
    return new Date('2027-01-01T02:01:00Z');
  }
  await scanNightlyMemory(storage.db, nats.store, 'test', clock(), clock);
  const rows = await history();
  const nightlySelection = expect(rows.at(-1)?.event.data);
  nightlySelection.toMatchObject({
    inputRefs: [{ memoryId: sourceId, revision: 1 }, { memoryId: rootId, revision: 4 }],
  });
});

it('retains the greatest replaced revision when corrections arrive out of order',
  async function reorderedCorrections()
  {
    await save(rootId);
    await save(rootId, 4);
    await save(rootId, 2);
    await save('child', 1, [{ scopeId, memoryId: rootId, revision: 3 }]);
    const erasure = await memoryErasureHistory(await history());
    const superseded = erasure.superseded('test', scopeId);
    const replacedRevision = expect(superseded.get(rootId));
    replacedRevision.toBe(3);
    const hiddenIds = expect(erasure.hidden('test', scopeId));
    hiddenIds.toEqual(new Set(['child']));
  });

it('closes the candidate after the greatest hidden revision in reordered history',
  async function reorderedHiddenRevisions()
  {
    const correction = await save(rootId, 4);
    await save(rootId, 2);
    const candidate = { ...root, revision: 5 };
    keys.provision(candidate);
    const forgotten = { ...event('forget-root'), subject: `scope-${scopeId}`,
      type: MemoryRecord.Forgotten, data: { schemaVersion: 1, scopeId, scopeKind: scope.person,
        ownerId: 'alice', memoryId: rootId, expectedRevision: 4, revision: 5 } };
    await nats.seed([forgotten]);
    await runner.run(memoryProjection(keys));
    const cleanup = memoryCleanupHandler(nats.store, keys, storage.db);
    await cleanup.handle(correction, storage.db);
    const candidateKey = expect(keys.status(candidate));
    candidateKey.toBe('destroyed');
  });

function completion(changeId: string)
{
  const id = 'cleanup-result';
  return { ...event(id), source: 'opencrane-worker', subject: `scope-${scopeId}`,
    principal: { kind: MemoryActor.System, id: 'opencrane-worker' },
    type: MemoryRecord.Cleanup, data: { schemaVersion: 1, scopeId, scopeKind: scope.person,
      ownerId: 'alice', changeId, outcome: cleanupOutcome.completed } };
}

const unrelatedCompletions = [
  { changeId: 'another-change' },
  { scopeId: memoryScopeId('test', scope.person, 'bob') },
  { scopeKind: scope.group },
  { ownerId: 'bob' },
  { outcome: cleanupOutcome.unavailable, failureCode: 'retry_exhausted' },
];
it.each(unrelatedCompletions)('keeps cleanup pending for an unrelated completion %j',
  async function unrelatedCompletion(patch)
  {
    await save(rootId);
    const correction = await save(rootId, 2);
    const record = completion(correction.id);
    const data = { ...record.data, ...patch };
    await nats.seed([{ ...record, subject: `scope-${data.scopeId}`, data }]);
    const reaction = memoryCleanupHandler(nats.store, keys, storage.db);
    const runtime = cleanupRuntime(reaction);
    try {
      await runtime.start();
      const outstandingJobs = expect(await recoverMemoryCleanup(runtime, nats.reader, 2));
      outstandingJobs.toBe(1);
    } finally {
      await runtime.stop();
    }
    const projectionLag = expect(reaction.handle(correction, storage.db));
    await projectionLag
      .rejects.toThrow('Memory projection is behind cleanup');
  });

it.each([{ silo: 'other' }, { subject: 'scope-other' }])(
  'refuses foreign cleanup history %j before deleting keys', async function foreignHistory(patch)
  {
    await save(rootId);
    const correction = await save(rootId, 2);
    const rows = await history();
    const foreign = { ...rows[0]!, event: { ...rows[0]!.event, ...patch } };
    async function* damagedHistory()
    {
      yield foreign;
      for await (const row of nats.reader.readStream(correction.subject, 2)) {
        yield row;
      }
    }
    const stream = vi.spyOn(nats.store, 'readStream');
    stream.mockImplementation(damagedHistory);
    const reaction = memoryCleanupHandler(nats.store, keys, storage.db);
    const invalidHistory = expect(reaction.handle(correction, storage.db));
    await invalidHistory
      .rejects.toThrow('Unsupported memory cleanup history');
    const retainedKey = expect(keys.status(root));
    retainedKey.toBe('available');
  });

it('refuses cleanup when a legacy value has no recorded ownership', async function legacyValue()
{
  await save(rootId);
  const legacy = { ...event('legacy'), subject: `scope-${scopeId}`, type: MemoryRecord.Written,
    data: { scopeId, memoryId: 'legacy', ciphertext: 'ZmFrZS1jaXBoZXJ0ZXh0', keyId: 'key:old' } };
  await nats.seed([legacy]);
  const correction = await save(rootId, 2);
  await runner.run(memoryProjection(keys));
  const cleanup = memoryCleanupHandler(nats.store, keys, storage.db);
  const missingOwner = expect(cleanup.handle(correction, storage.db));
  await missingOwner
    .rejects.toThrow('Memory cleanup requires recorded ownership');
  const retainedKey = expect(keys.status(root));
  retainedKey.toBe('available');
});

it('refuses completion when key deletion returns without a permanent marker',
  async function missingDeletionMarker()
  {
    await save(rootId);
    const correction = await save(rootId, 2);
    await runner.run(memoryProjection(keys));
    function noDeletion()
    {
      // Simulate a key store that acknowledged the request without deleting the key.
    }
    const failedKeys = { ...keys, delete: noDeletion };
    const cleanup = memoryCleanupHandler(nats.store, failedKeys, storage.db);
    const deletionError = expect(cleanup.handle(correction, storage.db));
    await deletionError
      .rejects.toThrow('Memory deletion was not verified');
    const retainedKey = expect(keys.status(root));
    retainedKey.toBe('available');
    const savedEvents = expect(await nats.store.head());
    savedEvents.toBe(2);
  });

const remainingSearchData = [
  "content_status='available'",
  "search_text='leftover'",
  "search_vector=to_tsvector('simple', 'leftover')",
  "ciphertext='leftover'",
  "key_id='leftover'",
];
it.each(remainingSearchData)('refuses correction cleanup while a hidden row retains %s',
  async function incompleteSearchRemoval(assignment)
  {
    const correction = await correctedChain();
    await runner.run(memoryProjection(keys));
    await storage.db.query(`UPDATE memory_facts SET ${assignment} WHERE memory_id='child'`);
    const sequence = await nats.store.head();
    const cleanup = memoryCleanupHandler(nats.store, keys, storage.db);
    const hiddenContent = expect(cleanup.handle(correction, storage.db));
    await hiddenContent
      .rejects.toThrow('Memory search removal was not verified');
    const lastPosition = expect(await nats.store.head());
    lastPosition.toBe(sequence);
  });

it('refuses completion when an affected projected row is missing', async function missingRow()
{
  const correction = await correctedChain();
  await runner.run(memoryProjection(keys));
  await storage.db.query("DELETE FROM memory_facts WHERE memory_id='child'");
  const sequence = await nats.store.head();
  const cleanup = memoryCleanupHandler(nats.store, keys, storage.db);
  const missingProjection = expect(cleanup.handle(correction, storage.db));
  await missingProjection
    .rejects.toThrow('Memory removal has not been projected');
  const lastPosition = expect(await nats.store.head());
  lastPosition.toBe(sequence);
});

/** Change one part of a failed job before asking the handler to report its original event. */
const InvalidOriginal = {
  Handler: 'handler',
  WrongEvent: 'type',
  Silo: 'silo',
  Absent: 'absent',
  Active: 'not-failed',
  Altered: 'altered',
  Callback: 'callback',
} as const;

const invalidRecoveryInputs = ['checkpoint', InvalidOriginal.Silo];
it.each(invalidRecoveryInputs)('refuses recovery with an invalid %s',
  async function invalidRecovery(boundary)
  {
    await save(rootId);
    await save(rootId, 2);
    const reaction = memoryCleanupHandler(nats.store, keys, storage.db);
    let silo = 'test';
    let checkpoint = 3;
    let message = 'Cleanup recovery checkpoint exceeds history';
    if (boundary === InvalidOriginal.Silo) {
      silo = 'other';
      checkpoint = 2;
      message = 'Cleanup recovery silo mismatch';
    }
    const runtime = new HandlerRuntime({ db: storage.db, logger, silo, handlers: [reaction] });
    try {
      await runtime.start();
      const recovery = expect(recoverMemoryCleanup(runtime, nats.reader, checkpoint));
      await recovery.rejects.toThrow(message);
      const deadLetters = expect(await runtime.deadLetters('cleanup-memory'));
      deadLetters.toEqual([]);
      const lastPosition = expect(await nats.store.head());
      lastPosition.toBe(2);
    } finally {
      await runtime.stop();
    }
  });

const invalidOriginals = Object.values(InvalidOriginal);
it.each(invalidOriginals)('refuses an exhaustion report with an invalid %s',
  async function invalidOriginal(boundary)
  {
    await save(rootId);
    const correction = await save(rootId, 2);
    const reaction = memoryCleanupHandler(nats.store, keys, storage.db);
    const runtime = cleanupRuntime(reaction);
    async function enqueue(tx: Parameters<typeof reaction.handle>[1])
    {
      await runtime.enqueue(reaction, correction, tx);
    }
    try {
      await runtime.start();
      await storage.db.transaction(enqueue);
      const jobs = await storage.db.query<{ id: string }>(
        "SELECT id FROM pgboss.job WHERE name='cleanup-memory'");
      const jobId = jobs.rows[0]!.id;
      await storage.db.query("UPDATE pgboss.job SET state='failed' WHERE id=$1", [jobId]);
      let reported = correction;
      let handler: Handler = { ...reaction };
      if (boundary === InvalidOriginal.Handler)
        handler = { ...reaction, name: 'update-members' };
      if (boundary === InvalidOriginal.WrongEvent)
        reported = { ...correction, type: MemberEvent.Joined };
      if (boundary === InvalidOriginal.Silo)
        reported = { ...correction, silo: 'other' };
      if (boundary === InvalidOriginal.Absent) {
        await storage.db.query('DELETE FROM pgboss.job WHERE id=$1', [jobId]);
      }
      if (boundary === InvalidOriginal.Active) {
        await storage.db.query("UPDATE pgboss.job SET state='created' WHERE id=$1", [jobId]);
      }
      if (boundary === InvalidOriginal.Altered)
        reported = { ...correction, time: '2026-10-18T00:00:00Z' };
      if (boundary === InvalidOriginal.Callback) {
        delete handler.exhausted;
      }
      const result = runtime.reportFailedOriginal(handler, reported, jobId);
      const invalidIdentity = boundary === InvalidOriginal.Handler ||
        boundary === InvalidOriginal.WrongEvent || boundary === InvalidOriginal.Silo;
      if (invalidIdentity) {
        const invalidDetails = expect(result);
        await invalidDetails.rejects.toThrow('Invalid cleanup original');
      } else if (boundary === InvalidOriginal.Callback) {
        const missingCallback = expect(result);
        await missingCallback.rejects.toThrow('Cleanup exhaustion handler missing');
      } else {
        const refusedReport = expect(result);
        await refusedReport.resolves.toBe(false);
      }
      const lastPosition = expect(await nats.store.head());
      lastPosition.toBe(2);
    } finally {
      await runtime.stop();
    }
  });

it('ignores duplicate correction delivery without adding a second change',
  async function duplicateCorrection()
  {
    await save(rootId);
    const correction = await save(rootId, 2);
    async function head()
    {
      const sequence = await nats.reader.head();
      return sequence + 1;
    }
    async function* subscribe(fromSequence: number)
    {
      for await (const row of nats.reader.readStream(correction.subject, fromSequence)) {
        yield row;
      }
      if (fromSequence <= 3)
        yield { sequence: 3, event: correction };
    }
    const source = { head, subscribe };
    const replay = new ProjectionRunner(storage.db, source, logger);
    const projection = memoryProjection(keys);
    await replay.run(projection);
    const resumePosition = expect(await replay.checkpoint(projection));
    resumePosition.toBe(3);
    const changes = await storage.db.query<{ position: string }>(
      'SELECT position FROM memory_changes WHERE change_id=$1', [correction.id]);
    const projectedChanges = expect(changes.rows);
    projectedChanges.toEqual([{ position: '2' }]);
    const visibleIds = expect(await readMemoryFactIds(storage.db, 'test', scopeId));
    visibleIds.toEqual([{ memory_id: rootId }]);
  });

it('reuses saved cleanup after a lost reply and preserves another owner with the same memory id',
  async function lostReplyAndOtherOwner()
  {
    const original = await save(rootId);
    const otherScope = memoryScopeId('test', scope.person, 'bob');
    const other = { ...root, scopeId: otherScope, ownerId: 'bob' };
    keys.provision(other);
    const encrypted = keys.encrypt(other, 'Private Bob root');
    const data = { ...memoryValueEventSchema.parse(original).data,
      scopeId: otherScope, ownerId: 'bob', ...encrypted };
    const otherEvent = { ...original, id: 'bob-root', commandId: 'bob-root',
      subject: `scope-${otherScope}`, data };
    await nats.seed([otherEvent]);
    const correction = await save(rootId, 2);
    await runner.run(memoryProjection(keys));
    const append = nats.store.append.bind(nats.store);
    async function lostReply(command: Parameters<typeof append>[0]): Promise<never>
    {
      const result = await append(command);
      const storedReply = expect(result.status);
      storedReply.toBe('appended');
      throw new Error('Reply lost');
    }
    const failing = vi.spyOn(nats.store, 'append');
    failing.mockImplementation(lostReply);
    const reaction = memoryCleanupHandler(nats.store, keys, storage.db);
    const lostResponse = expect(reaction.handle(correction, storage.db));
    await lostResponse.rejects.toThrow('Reply lost');
    failing.mockRestore();
    const sequence = await nats.store.head();
    await reaction.handle(correction, storage.db);
    const lastPosition = expect(await nats.store.head());
    lastPosition.toBe(sequence);
    const oldKey = expect(keys.status(root));
    oldKey.toBe('destroyed');
    const nextKey = expect(keys.status({ ...root, revision: 2 }));
    nextKey.toBe('available');
    const otherKey = expect(keys.status(other));
    otherKey.toBe('available');
    const otherIds = expect(await readMemoryFactIds(storage.db, 'test', otherScope));
    otherIds.toEqual([{ memory_id: rootId }]);
    const privateFact = expect(keys.decrypt(other, encrypted));
    privateFact.toBe('Private Bob root');
  });
