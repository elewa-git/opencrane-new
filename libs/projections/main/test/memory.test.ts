/** @file Check exact search, erasure and replay when a Memory record cannot be read. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readdir, rename, rm, readFile, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { memoryWrittenEventSchema, type MemoryIdentity } from '@opencrane/events/memory';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { memoryKeys, memoryScopeId } from '../src/memory-keys.ts';
import { memoryProjection, readMemoryFactIds } from '../src/memory.ts';
import { ProjectionRunner } from '../src/runner.ts';
import type { Db, Query } from '../src/db.ts';
import type { Projection } from '../src/runner.ts';
import { database } from './database.ts';

/** Only these columns determine whether a fact can still appear in search. */
type SearchFields = {
  content_status: string;
  search_text: string | null;
  search_vector: string | null;
};

/** PostgreSQL returns stored positions and revisions as decimal text. */
type FactRow = SearchFields & {
  silo: string;
  scope_id: string;
  memory_id: string;
  position: string;
  revision: string | null;
  dependency_count: number | null;
};

/** Keep both revisions when a fact depends on another saved fact. */
type DependencyRow = {
  silo: string;
  scope_id: string;
  memory_id: string;
  revision: string;
  dependency_id: string;
  dependency_revision: string;
};

/** Compare the recorded outcome and its order across rebuilds. */
type ChangeRow = {
  memory_id: string;
  revision: string | null;
  outcome: string;
  position: string;
};

/** Read the fields from a record that predates typed scopes. */
type LegacyRow = SearchFields & {
  scope_kind: string | null;
  owner_id: string | null;
  revision: string | null;
  ciphertext: string;
  key_id: string;
};

/** Keep source references in the database representation used by this fixture. */
type MetadataRow = {
  owner_id: string;
  revision: string;
  kind: string;
  pinned: boolean;
  expires_at: string | null;
  sources: { memberId: string; commandId: string }[];
  content_status: string;
};

type GenerationRow = { name: string; generation: string };
type ProcessedRow = { projection: string; event_id: string };

// Keep these examples independent of the production values checked by replay.
const MemoryExample = {
  Owner: 'alice',
  Text: 'Deliveries café 東京',
  FirstErasureId: 'forget-first',
  Appended: 'appended',
  Written: 'memory.written',
  Forgotten: 'memory.forgotten',
  Person: 'person',
  Fact: 'fact',
} as const;

/** Check the stored search state independently of the operation that produced it. */
const ContentState = {
  Available: 'available',
  Erased: 'erased',
  Unavailable: 'unavailable',
  Quarantined: 'quarantined',
} as const;

/** Distinguish the recorded change from the current availability of the text. */
const ChangeOutcome = {
  Written: 'written',
  Forgotten: 'forgotten',
  Quarantined: 'quarantined',
} as const;

/** Exercise each invalid field, dependency or key independently during replay. */
const Damage = {
  Field: 'invalid',
  RepeatedLink: 'dependencies',
  KeyMismatch: 'key',
  KeyDamage: 'damaged',
  AuthenticationTag: 'tag',
} as const;

const execute = promisify(execFile);
const logger = createLogger('memory-test');

function checkMemoryReplay()
{
  let nats: Awaited<ReturnType<typeof natsFixture>>;
  let storage: Awaited<ReturnType<typeof database>>;
  let directory: string;
  let keys: ReturnType<typeof memoryKeys>;
  let projection: Projection;
  let runner: ProjectionRunner;
  const positions = new Map<string, number>();

  beforeEach(async function setUp()
  {
    nats = await natsFixture();
    storage = await database('pg');
    directory = await mkdtemp('/tmp/memory-projection-');
    keys = memoryKeys(directory);
    const custody = { decrypt: keys.decrypt };
    projection = memoryProjection(custody);
    runner = new ProjectionRunner(storage.db, nats.reader, logger);
    positions.clear();
    await runner.initialise(projection);
  });
  afterEach(async function cleanUp()
  {
    await storage.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
    await rm(`${directory}-away`, { recursive: true, force: true });
  });

  async function append(
    memoryId: string, ownerId: string = MemoryExample.Owner, text: string = MemoryExample.Text,
    dependsOn: { scopeId: string; memoryId: string; revision: number }[] = [],
  )
  {
    const scopeId = memoryScopeId('test', MemoryExample.Person, ownerId);
    const identity: MemoryIdentity = {
      silo: 'test', scopeId, scopeKind: MemoryExample.Person, ownerId, memoryId, revision: 1,
    };
    keys.provision(identity);
    const encrypted = keys.encrypt(identity, text);
    const data = {
      schemaVersion: 1, ...identity, kind: MemoryExample.Fact, pinned: false, expiresAt: null,
      sources: [{ memberId: ownerId, commandId: memoryId }], dependsOn, ...encrypted,
    };
    // Keep silo in the envelope, as required by the saved event contract.
    const { silo: _silo, ...payload } = data;
    const envelope = { ...event(memoryId), subject: `scope-${scopeId}`,
      type: MemoryExample.Written, data: payload };
    const expectedSequence = positions.get(scopeId) ?? 0;
    const result = await nats.store.append({ event: envelope, expectedSequence });
    assert.equal(result.status, MemoryExample.Appended);
    if (result.status !== MemoryExample.Appended) {
      throw new Error('Fixture append failed');
    }
    positions.set(scopeId, result.sequence);
    return identity;
  }


  async function tombstone(identity: MemoryIdentity, changeId: string = MemoryExample.FirstErasureId)
  {
    const { silo: _silo, ...fields } = identity;
    const data = { schemaVersion: 1, ...fields, expectedRevision: 1, revision: 2 };
    const envelope = { ...event(changeId), type: MemoryExample.Forgotten,
      subject: `scope-${identity.scopeId}`, data };
    await nats.seed([envelope]);
  }

  async function hiddenRows()
  {
    const result = await storage.db.query<SearchFields & { memory_id: string }>(`SELECT memory_id, content_status,
      search_text, search_vector FROM memory_facts ORDER BY memory_id`);
    return result.rows;
  }

  it('restarts and rebuilds pending erasure without decrypting hidden text or changing keys',
    async function pendingErasure()
    {
      const root = await append('root');
      const source = [{ scopeId: root.scopeId, memoryId: root.memoryId, revision: 1 }];
      const child = await append('child', MemoryExample.Owner, 'Derived private text', source);
      const childSource = [{ scopeId: child.scopeId, memoryId: child.memoryId, revision: 1 }];
      await append('grandchild', MemoryExample.Owner, 'Another private copy', childSource);
      await append('unrelated', 'bob', 'Independent text');
      await tombstone(root);
      const files = await readdir(directory);
      function decryptVisible(identity: MemoryIdentity, value: Parameters<typeof keys.decrypt>[1])
      {
        if (identity.ownerId === MemoryExample.Owner) {
          throw new Error('Hidden text must never be decrypted');
        }
        return keys.decrypt(identity, value);
      }
      const pending = memoryProjection({ decrypt: decryptVisible });
      await runner.run(pending);
      const expected = [
        { memory_id: 'child', content_status: ContentState.Erased, search_text: null, search_vector: null },
        { memory_id: 'grandchild', content_status: ContentState.Erased, search_text: null, search_vector: null },
        { memory_id: 'root', content_status: ContentState.Erased, search_text: null, search_vector: null },
        { memory_id: 'unrelated', search_text: 'Independent text' },
      ];
      const hiddenCheck = expect(await hiddenRows());
      hiddenCheck.toMatchObject(expected);
      const visibleIdsCheck = expect(await readMemoryFactIds(storage.db, root.silo, root.scopeId));
      visibleIdsCheck.toEqual([]);
      await storage.reopen();
      runner = new ProjectionRunner(storage.db, nats.reader, logger);
      await runner.rebuild(pending);
      const replayedRows = expect(await hiddenRows());
      replayedRows.toMatchObject(expected);
      const keyFilesCheck = expect(await readdir(directory));
      keyFilesCheck.toEqual(files);
      assert.equal(keys.status(root), ContentState.Available);
    });

  it('removes root and dependent search text atomically, then recovers after an index failure',
    async function erasureRollback()
    {
      const root = await append('root');
      const source = [{ scopeId: root.scopeId, memoryId: root.memoryId, revision: 1 }];
      await append('child', MemoryExample.Owner, 'Private copy', source);
      await runner.run(projection);
      const before = await state();
      await tombstone(root);
      async function prepare(envelope: EventEnvelope)
      {
        const apply = await projection.prepare!(envelope);
        async function fail(tx: Query, saved: EventEnvelope, position: number)
        {
          await apply(tx, saved, position);
          throw new Error('Injected index failure');
        }
        return fail;
      }
      const failing = { ...projection, prepare };
      const failedIndex = expect(runner.run(failing));
      await failedIndex.rejects.toThrow('Injected index failure');
      const snapshotCheck = expect(await state());
      snapshotCheck.toEqual(before);
      assert.equal(await runner.checkpoint(projection), 2);
      await runner.run(projection);
      const hiddenCheck = expect(await hiddenRows());
      hiddenCheck.toEqual([
        { memory_id: 'child', content_status: ContentState.Erased, search_text: null, search_vector: null },
        { memory_id: 'root', content_status: ContentState.Erased, search_text: null, search_vector: null },
      ]);
      const changes = (await state()).changes;
      const changesCheck = expect(changes);
      changesCheck.toContainEqual(expect.objectContaining({ outcome: ChangeOutcome.Forgotten, revision: '2' }));
      const encodedChanges = expect(JSON.stringify(changes));
      encodedChanges.not.toContain('Private');
    });

  it('keeps tombstones permanent across duplicate delivery and later writes with historical links',
    async function noResurrection()
    {
      const root = await append('root');
      const source = [{ scopeId: root.scopeId, memoryId: root.memoryId, revision: 1 }];
      await append('child', MemoryExample.Owner, 'Private copy', source);
      await runner.run(projection);
      await tombstone(root);
      await tombstone(root);
      const original = await readEventAt(nats.reader, `scope-${root.scopeId}`, 1, Infinity);
      const child = await readEventAt(nats.reader, `scope-${root.scopeId}`, 2, Infinity);
      const savedChild = memoryWrittenEventSchema.parse(child!.event);
      const changedChild = { ...savedChild, id: 'child-again', commandId: 'child-again',
        data: { ...savedChild.data, dependsOn: [] } };
      const laterRoot = { ...original!.event, id: 'root-again', commandId: 'root-again' };
      await nats.seed([laterRoot, changedChild]);
      await runner.run(projection);
      const visibleIdsCheck = expect(await readMemoryFactIds(storage.db, root.silo, root.scopeId));
      visibleIdsCheck.toEqual([]);
      const before = await state();
      await runner.rebuild(projection);
      const snapshotCheck = expect(await state());
      snapshotCheck.toEqual(before);
      const beforeDependenciesCheck = expect(before.dependencies);
      beforeDependenciesCheck.toContainEqual(expect.objectContaining({
        memory_id: 'child', dependency_id: 'root',
      }));
    });

  it('hides existing dependents when a later write adds a link to an already forgotten fact',
    async function laterDependency()
    {
      const root = await append('root');
      const child = await append('child');
      const childSource = [{ scopeId: child.scopeId, memoryId: child.memoryId, revision: 1 }];
      await append('grandchild', MemoryExample.Owner, 'Existing private copy', childSource);
      await runner.run(projection);
      await tombstone(root);
      await runner.run(projection);
      const saved = await readEventAt(nats.reader, `scope-${root.scopeId}`, 2, Infinity);
      const original = memoryWrittenEventSchema.parse(saved!.event);
      const rootSource = [{ scopeId: root.scopeId, memoryId: root.memoryId, revision: 1 }];
      const data = { ...original.data, dependsOn: rootSource };
      const later = { ...original, id: 'later-link', commandId: 'later-link', data };
      await nats.seed([later]);
      await runner.run(projection);
      const visibleIdsCheck = expect(await readMemoryFactIds(storage.db, root.silo, root.scopeId));
      visibleIdsCheck.toEqual([]);
      const before = await state();
      await runner.rebuild(projection);
      const snapshotCheck = expect(await state());
      snapshotCheck.toEqual(before);
    });

  it('indexes whole invoice numbers and their words across replay', async function invoice()
  {
    const text = 'Send INV-12 to Café Nord';
    const invoice = await append('invoice', MemoryExample.Owner, text);
    await append('longer', MemoryExample.Owner, 'Send INV-12-001 to Café Nord');
    await append('private', 'bob', text);
    const oversized = `${'part-'.repeat(425)}tail`;
    await append('oversized', MemoryExample.Owner, oversized);
    await runner.run(projection);
    async function readExact()
    {
      const result = await storage.db.query<{ memory_id: string; search_text: string | null }>(`SELECT memory_id, search_text FROM memory_facts
        WHERE silo=$1 AND scope_id=$2 AND search_vector @@ $3::tsquery`,
      ['test', invoice.scopeId, "'inv-12'"]);
      return result.rows;
    }
    async function checkInvoice()
    {
      const query = 'inv & 12 & café';
      const matches = await readMemoryFactIds(storage.db, 'test', invoice.scopeId, query);
      const matchesCheck = expect(matches);
      matchesCheck.toEqual([{ memory_id: 'invoice' }, { memory_id: 'longer' }]);
      const exactResultsCheck = expect(await readExact());
      exactResultsCheck.toEqual([{ memory_id: 'invoice', search_text: text }]);
      const longMatch = await readMemoryFactIds(storage.db, 'test', invoice.scopeId, 'tail');
      const longMatchCheck = expect(longMatch);
      longMatchCheck.toEqual([{ memory_id: 'oversized' }]);
    }
    await checkInvoice();
    // Restore the earlier word-only index for already-projected facts before upgrading.
    await storage.db.query(`UPDATE memory_facts
      SET search_vector=to_tsvector('simple', replace(search_text, '-', ' '))
      WHERE silo=$1 AND scope_id=$2`, ['test', invoice.scopeId]);
    const exactResultsCheck = expect(await readExact());
    exactResultsCheck.toEqual([]);
    await runner.rebuild(projection);
    await checkInvoice();
  });

  it('counts retained links once and does not certify old rows until replay',
    async function retainedLinks()
    {
      const origin = await append('source');
      const parent = { scopeId: origin.scopeId, memoryId: 'source', revision: 1 };
      await append('derived', MemoryExample.Owner, 'Earlier order', [parent]);
      await runner.run(projection);
      async function counts()
      {
        const result = await storage.db.query<{ memory_id: string; dependency_count: number }>(
          'SELECT memory_id, dependency_count FROM memory_facts ORDER BY memory_id');
        return result.rows;
      }
      const initial = [{ memory_id: 'derived', dependency_count: 1 },
        { memory_id: 'source', dependency_count: 0 }];
      const countsCheck = expect(await counts());
      countsCheck.toEqual(initial);
      const subject = 'scope-' + origin.scopeId;
      const saved = await readEventAt(nats.reader, subject, 2, Infinity);
      const original = memoryWrittenEventSchema.parse(saved!.event);
      const more = { ...parent, memoryId: 'earlier' };
      const data = { ...original.data, dependsOn: [parent, more] };
      const repeated = { ...original, data, id: 'additional', commandId: 'additional' };
      await nats.seed([repeated]);
      await runner.run(projection);
      const expected = [{ memory_id: 'derived', dependency_count: 2 }, initial[1]];
      const afterAdditionalLink = expect(await counts());
      afterAdditionalLink.toEqual(expected);
      await storage.db.query('ALTER TABLE memory_facts DROP COLUMN dependency_count');
      await runner.initialise(projection);
      const upgraded = [{ memory_id: 'derived', dependency_count: null },
        { memory_id: 'source', dependency_count: null }];
      const afterUpgrade = expect(await counts());
      afterUpgrade.toEqual(upgraded);
      await nats.seed([{ ...repeated, id: 'duplicate', commandId: 'duplicate' }]);
      await runner.run(projection);
      const afterDuplicate = expect(await counts());
      afterDuplicate.toEqual(upgraded);
      await runner.rebuild(projection);
      const replayedCounts = expect(await counts());
      replayedCounts.toEqual(expected);
    });

  it('quarantines earlier control text without stopping replay', async function controls()
  {
    await append('old-controls');
    function decrypt()
    {
      return 'Before\u0001after';
    }
    const earlier = memoryProjection({ decrypt });
    await runner.run(earlier);
    assert.equal(await runner.checkpoint(earlier), 1);
    const rows = await storage.db.query<SearchFields>(
      'SELECT content_status, search_text, search_vector FROM memory_facts');
    const returnedRows = expect(rows.rows);
    returnedRows.toEqual([
      { content_status: ContentState.Quarantined, search_text: null, search_vector: null },
    ]);
    await runner.rebuild(earlier);
    assert.equal(await runner.checkpoint(earlier), 1);
    const rebuilt = await storage.db.query<SearchFields>(
      'SELECT content_status, search_text, search_vector FROM memory_facts');
    const rebuiltRowsCheck = expect(rebuilt.rows);
    rebuiltRowsCheck.toEqual(rows.rows);
  });

  async function state()
  {
    const facts = await storage.db.query<FactRow>('SELECT * FROM memory_facts ORDER BY silo, scope_id, position');
    const dependencies = await storage.db.query<DependencyRow>('SELECT * FROM memory_dependencies ORDER BY memory_id');
    const changes = await storage.db.query<ChangeRow>('SELECT * FROM memory_changes ORDER BY position');
    const indexes = await storage.db.query<{ indexname: string; indexdef: string }>(
      "SELECT indexname, indexdef FROM pg_indexes WHERE tablename LIKE 'memory_%' ORDER BY indexname",
    );
    return { facts: facts.rows, dependencies: dependencies.rows, changes: changes.rows,
      indexes: indexes.rows };
  }

  it('rebuilds identical current rows, search indexes and scope-local order without key writes',
    async function rebuild()
    {
      const first = await append('first');
      await append('foreign', 'bob', 'Private banana');
      const dependencies = [{ scopeId: first.scopeId, memoryId: 'first', revision: 1 }];
      await append('last', MemoryExample.Owner, MemoryExample.Text, dependencies);
      await runner.run(projection);
      const before = await state();
      const beforeFactsCheck = expect(before.facts);
      beforeFactsCheck.toHaveLength(3);
      const beforeChangesCheck = expect(before.changes);
      beforeChangesCheck.toHaveLength(3);
      const beforeDependenciesCheck = expect(before.dependencies);
      beforeDependenciesCheck.toEqual([{ silo: 'test', scope_id: first.scopeId,
        memory_id: 'last', revision: '1', dependency_id: 'first', dependency_revision: '1' }]);
      const metadata = await storage.db.query<MetadataRow>(`SELECT owner_id, revision, kind, pinned,
        expires_at, sources, content_status FROM memory_facts WHERE memory_id = 'first'`);
      const metadataRowsCheck = expect(metadata.rows);
      metadataRowsCheck.toEqual([{ owner_id: MemoryExample.Owner, revision: '1', kind: MemoryExample.Fact,
        pinned: false, expires_at: null, sources: [{ memberId: MemoryExample.Owner, commandId: 'first' }],
        content_status: ContentState.Available }]);
      const encodedChanges = expect(JSON.stringify(before.changes));
      encodedChanges.not.toContain('ciphertext');
      encodedChanges.not.toContain('Deliveries');
      const scopeParameters = [first.silo, first.scopeId];
      const ordered = await readMemoryFactIds(storage.db, first.silo, first.scopeId);
      const orderedCheck = expect(ordered);
      orderedCheck.toEqual([{ memory_id: 'first' }, { memory_id: 'last' }]);
      const search = await storage.db.query<{ memory_id: string }>(`SELECT memory_id FROM memory_facts
        WHERE silo = $1 AND scope_id = $2 AND search_vector @@ to_tsquery('simple', $3)
        ORDER BY position`, [...scopeParameters, 'deliver:* & café']);
      const searchRowsCheck = expect(search.rows);
      searchRowsCheck.toEqual(ordered);
      const excluded = await readMemoryFactIds(storage.db, first.silo, first.scopeId, 'banana');
      const excludedCheck = expect(excluded);
      excludedCheck.toEqual([]);
      const foreignMatchesCheck = expect(await readMemoryFactIds(storage.db, 'other', first.scopeId));
      foreignMatchesCheck.toEqual([]);
      const bobScope = memoryScopeId('test', MemoryExample.Person, 'bob');
      const bobMatchesCheck = expect(await readMemoryFactIds(storage.db, 'test', bobScope, 'banana'));
      bobMatchesCheck
        .toEqual([{ memory_id: 'foreign' }]);
      const indexResult = await storage.db.query<{ indexdef: string }>(
        "SELECT indexdef FROM pg_indexes WHERE indexname = 'memory_facts_search'",
      );
      const indexDefinition = expect(indexResult.rows[0]?.indexdef);
      indexDefinition.toContain('USING gin');
      const beforeIndexesCheck = expect(before.indexes);
      beforeIndexesCheck.toEqual(expect.arrayContaining([
        expect.objectContaining({ indexname: 'memory_facts_order' }),
        expect.objectContaining({ indexname: 'memory_facts_pkey' }),
      ]));
      const keyFiles = await readdir(directory);
      await storage.reopen();
      const databaseName = await storage.db.query<{ name: string }>('SELECT current_database() AS name');
      const url = new URL(process.env['PG_TEST_URL']!);
      url.pathname = `/${String(databaseName.rows[0]?.['name'])}`;
      const env = { ...process.env, ...nats.env('projection'), DATABASE_URL: url.href,
        MEMORY_KEY_DIRECTORY: directory };
      const args = ['--experimental-strip-types', 'apps/ops/src/replay.ts', 'memory'];
      const runCommandCheck = expect(execute(process.execPath, args, { env }));
      await runCommandCheck.rejects.toThrow('stop');
      const confirmedArgs = [...args, '--confirm-memory-stopped'];
      const output = await execute(process.execPath, confirmedArgs, { env });
      const outputStdoutCheck = expect(output.stdout);
      outputStdoutCheck.toContain('PASS: memory rebuilt through event 3');
      const snapshotCheck = expect(await state());
      snapshotCheck.toEqual(before);
      const rebuiltSearch = await storage.db.query<{ memory_id: string }>(`SELECT memory_id FROM memory_facts
        WHERE silo = $1 AND scope_id = $2 AND search_vector @@ to_tsquery('simple', $3)
        ORDER BY position`, [...scopeParameters, 'deliver:* & café']);
      const rebuiltSearchRowsCheck = expect(rebuiltSearch.rows);
      rebuiltSearchRowsCheck.toEqual(search.rows);
      const keyFilesCheck = expect(await readdir(directory));
      keyFilesCheck.toEqual(keyFiles);
      runner = new ProjectionRunner(storage.db, nats.reader, logger);
      assert.equal(await runner.checkpoint(projection), 3);
    });

  it('rolls back rows, processed id and checkpoint after a failure during application',
    async function rollback()
    {
      const first = await append('first');
      await runner.run(projection);
      const before = await state();
      const dependency = [{ scopeId: first.scopeId, memoryId: 'first', revision: 1 }];
      await append('second', MemoryExample.Owner, MemoryExample.Text, dependency);
      async function prepare(envelope: EventEnvelope)
      {
        const apply = await projection.prepare!(envelope);
        async function fail(tx: Query, event: EventEnvelope, position: number)
        {
          await apply(tx, event, position);
          throw new Error('Injected crash after memory writes');
        }
        return fail;
      }
      const crashing = { ...projection, prepare };
      const interruptedWrite = expect(runner.run(crashing));
      await interruptedWrite.rejects.toThrow('Injected crash');
      const snapshotCheck = expect(await state());
      snapshotCheck.toEqual(before);
      assert.equal(await runner.checkpoint(projection), 1);
      const processed = await storage.db.query<{ event_id: string }>(
        "SELECT event_id FROM projection_events WHERE projection = 'memory' ORDER BY event_id",
      );
      const processedRowsCheck = expect(processed.rows);
      processedRowsCheck.toEqual([{ event_id: 'first' }]);
      await storage.reopen();
      runner = new ProjectionRunner(storage.db, nats.reader, logger);
      await runner.run(projection, { attempt: 2 });
      assert.equal(await runner.checkpoint(projection), 2);
    });

  it('keeps destroyed text unavailable and stops before a transaction on transient custody failure',
    async function custody()
    {
      const destroyed = await append('destroyed');
      keys.delete(destroyed);
      await runner.run(projection);
      const unavailable = await storage.db.query<SearchFields>(
        'SELECT content_status, search_text, search_vector FROM memory_facts',
      );
      const unavailableRowsCheck = expect(unavailable.rows);
      unavailableRowsCheck.toEqual([
        { content_status: ContentState.Unavailable, search_text: null, search_vector: null },
      ]);
      const live = await append('live');
      const encrypted = keys.encrypt(live, 'fixture');
      const keyPath = `${directory}/${encrypted.keyId.slice(4)}`;
      await rename(keyPath, `${keyPath}-away`);
      const projectionResult = expect(runner.run(projection));
      await projectionResult.rejects.toThrow('Memory key store unavailable');
      assert.equal(await runner.checkpoint(projection), 1);
      await rename(`${keyPath}-away`, keyPath);
      await rename(directory, `${directory}-away`);
      let transactions = 0;
      const original = storage.db;
      async function transaction<Result>(work: (tx: Query) => Promise<Result>)
      {
        transactions += 1;
        return original.transaction(work);
      }
      const observed: Db = { query: original.query.bind(original), transaction };
      const stopped = new ProjectionRunner(observed, nats.reader, logger);
      const invalidReplay = expect(stopped.run(projection));
      await invalidReplay.rejects.toThrow('Memory key store unavailable');
      assert.equal(transactions, 0);
      assert.equal(await runner.checkpoint(projection), 1);
      await rename(`${directory}-away`, directory);
      await runner.run(projection);
      await runner.rebuild(projection);
      assert.equal(await runner.checkpoint(projection), 2);
      const rows = await storage.db.query<{ memory_id: string; search_text: string | null }>(
        'SELECT memory_id, search_text FROM memory_facts ORDER BY position',
      );
      const returnedRows = expect(rows.rows);
      returnedRows.toEqual([
        { memory_id: 'destroyed', search_text: null },
        { memory_id: 'live', search_text: MemoryExample.Text },
      ]);
    });

  it('quarantines legacy ciphertext without guessing its owner or creating a key',
    async function legacy()
    {
      const data = { scopeId: 'old', memoryId: 'legacy', ciphertext: 'AAAAAAAAAAAAAAAAAAAA',
        keyId: 'key:old' };
      const envelope = { ...event('legacy'), type: MemoryExample.Written, subject: 'scope-old', data };
      await nats.seed([envelope]);
      await runner.run(projection);
      const rows = await storage.db.query<LegacyRow>(`SELECT scope_kind, owner_id, revision, ciphertext,
        key_id, content_status, search_text, search_vector FROM memory_facts`);
      const returnedRows = expect(rows.rows);
      returnedRows.toEqual([{ scope_kind: null, owner_id: null, revision: null,
        ciphertext: data.ciphertext, key_id: 'key:old', content_status: ContentState.Quarantined,
        search_text: null, search_vector: null }]);
      await runner.rebuild(projection);
      const stateChangesCheck = expect((await state()).changes);
      stateChangesCheck.toEqual([
        expect.objectContaining({ outcome: ChangeOutcome.Quarantined }),
      ]);
      const keyFilesCheck = expect(await readdir(directory));
      keyFilesCheck.toEqual([]);
      assert.equal(await runner.checkpoint(projection), 1);
    });

  const oldEntries = it.each(['memory.corrected', MemoryExample.Forgotten, 'memory.consolidated']);
oldEntries(
    '%s stops replay without changing rows or the checkpoint', async function unsupported(type)
    {
      await append('first');
      await runner.run(projection);
      const before = await state();
      const saved = event('unsupported');
      const definition = getEventDefinition(type)!;
      let data = definition.example;
      if (type === MemoryExample.Forgotten) {
        data = { scopeId: 'old', memoryId: 'first' };
      }
      const envelope = { ...saved, type, subject: 'scope-old', data };
      await nats.seed([envelope]);
      const projectionResult = expect(runner.run(projection));
      await projectionResult.rejects.toThrow('Memory change is not supported');
      const snapshotCheck = expect(await state());
      snapshotCheck.toEqual(before);
      assert.equal(await runner.checkpoint(projection), 1);
    });

  it('refuses direct application before writing any rows', async function direct()
  {
    const directApplyCheck = expect(projection.apply(storage.db, event('direct'), 1));
    await directApplyCheck
      .rejects.toThrow('requires ProjectionRunner preparation');
    const stateFactsCheck = expect((await state()).facts);
    stateFactsCheck.toEqual([]);
    assert.equal(await runner.checkpoint(projection), 0);
  });

  const damageCases = Object.values(Damage);
  const damagedEntries = it.each(damageCases);
damagedEntries(
    '%s stops preparation without a transaction or checkpoint advance', async function refused(kind)
    {
      const identity = await append('first');
      const saved = await readEventAt(nats.reader, `scope-${identity.scopeId}`, 1, Infinity);
      const original = memoryWrittenEventSchema.parse(saved!.event);
      const encrypted = keys.encrypt(identity, 'private fixture text');
      const dependency = { scopeId: identity.scopeId, memoryId: 'parent', revision: 1 };
      const data: Record<string, EventPayload[string]> = { ...original.data };
      let message = 'Invalid saved memory event';
      if (kind === Damage.Field) {
        data['pinned'] = 'invalid';
      } else if (kind === Damage.RepeatedLink) {
        data['dependsOn'] = [dependency, dependency];
      } else if (kind === Damage.KeyMismatch) {
        data['keyId'] = `key:${'b'.repeat(64)}`;
        message = 'Memory key identity mismatch';
      } else if (kind === Damage.KeyDamage) {
        await writeFile(`${directory}/${encrypted.keyId.slice(4)}`, Buffer.alloc(31));
        message = 'Memory key store damaged';
      } else {
        const bytes = Buffer.from(original.data.ciphertext, 'base64');
        bytes[12] = bytes[12]! ^ 1;
        data['ciphertext'] = bytes.toString('base64');
        message = 'authenticate';
      }
      const envelope = { ...original, data };
      // Supply raw saved input to exercise the projection's own checks before any SQL work.
      const source = {
        head: () => Promise.resolve(1),
        async *subscribe()
        {
          await Promise.resolve();
          yield { event: envelope, sequence: 1 };
        },
      };
      const before = await state();
      let transactions = 0;
      const originalDb = storage.db;
      async function transaction<Result>(work: (tx: Query) => Promise<Result>)
      {
        transactions += 1;
        return originalDb.transaction(work);
      }
      const observed = { query: originalDb.query.bind(originalDb), transaction };
      const stopped = new ProjectionRunner(observed, source, logger);
      const invalidReplay = expect(stopped.run(projection));
      await invalidReplay.rejects.toThrow(message);
      assert.equal(transactions, 0);
      const snapshotCheck = expect(await state());
      snapshotCheck.toEqual(before);
      assert.equal(await runner.checkpoint(projection), 0);
    });

  it('keeps a newer row and its dependencies when a stale or repeated write arrives',
    async function revisions()
    {
      const scopeId = memoryScopeId('test', MemoryExample.Person, MemoryExample.Owner);
      const dependencies = [{ scopeId, memoryId: 'original-parent', revision: 1 }];
      const first = await append('first', MemoryExample.Owner, 'Original text', dependencies);
      await runner.run(projection);
      const saved = await readEventAt(nats.reader, `scope-${first.scopeId}`, 1, Infinity);
      const original = memoryWrittenEventSchema.parse(saved!.event);
      const encrypted = keys.encrypt(first, 'Replacement text');
      for (const revision of [1, 2]) {
        // Represent a row from a later correction without accepting a new write schema here.
        await storage.db.query('UPDATE memory_facts SET revision=$1', [revision]);
        await storage.db.query('UPDATE memory_dependencies SET revision=$1', [revision]);
        const before = await state();
        const dependency = { scopeId: first.scopeId, memoryId: 'parent', revision: 1 };
        const data = { ...original.data, ...encrypted, dependsOn: [dependency] };
        const envelope = { ...original, id: `repeat-${revision}`,
          commandId: `repeat-${revision}`, data };
        await nats.seed([envelope]);
        await runner.run(projection);
        const after = await state();
        // The additional historical link changes only its count on the retained row.
        const expectedCount = before.dependencies.length + 1;
        const afterFactsCheck = expect(after.facts);
        afterFactsCheck.toEqual([{ ...before.facts[0], dependency_count: expectedCount }]);
        const afterDependenciesCheck = expect(after.dependencies);
        afterDependenciesCheck.toHaveLength(expectedCount);
        afterDependenciesCheck.toEqual(expect.arrayContaining(before.dependencies));
        afterDependenciesCheck.toContainEqual(expect.objectContaining({
          memory_id: 'first', revision: '1', dependency_id: 'parent',
        }));
      }
      assert.equal(await runner.checkpoint(projection), 3);
      const stateChangesCheck = expect((await state()).changes);
      stateChangesCheck.toHaveLength(3);
    });

  it('keeps written change history identical after a key is destroyed and replayed',
    async function outcomes()
    {
      const first = await append('first');
      await runner.run(projection);
      const before = (await state()).changes;
      const beforeCheck = expect(before);
      beforeCheck.toEqual([expect.objectContaining({ outcome: ChangeOutcome.Written })]);
      keys.delete(first);
      await runner.rebuild(projection);
      const stateChangesCheck = expect((await state()).changes);
      stateChangesCheck.toEqual(before);
      const stateFactsCheck = expect((await state()).facts);
      stateFactsCheck.toEqual([
        expect.objectContaining({ content_status: ContentState.Unavailable, search_text: null }),
      ]);
    });

  it('checks later keys before dropping any live tables during rebuild', async function preflight()
  {
    await append('first');
    const later = await append('later');
    await runner.run(projection);
    const before = await state();
    const encrypted = keys.encrypt(later, 'fixture');
    const path = `${directory}/${encrypted.keyId.slice(4)}`;
    const bytes = await readFile(path);
    await writeFile(path, Buffer.alloc(31));
    const generation = await storage.db.query<GenerationRow>('SELECT * FROM projection_generations');
    const processed = await storage.db.query<ProcessedRow>('SELECT * FROM projection_events ORDER BY event_id');
    const rebuildResult = expect(runner.rebuild(projection));
    await rebuildResult.rejects.toThrow('Memory key store damaged');
    const snapshotCheck = expect(await state());
    snapshotCheck.toEqual(before);
    assert.equal(await runner.checkpoint(projection), 2);
    const generationsCheck = expect(await storage.db.query<GenerationRow>('SELECT * FROM projection_generations'));
    generationsCheck.toEqual(generation);
    const processedEventsCheck = expect(await storage.db.query<ProcessedRow>('SELECT * FROM projection_events ORDER BY event_id'));
    processedEventsCheck
      .toEqual(processed);
    await writeFile(path, bytes);
    await runner.rebuild(projection);
    const restoredSnapshot = expect(await state());
    restoredSnapshot.toEqual(before);
  });
}

const withPostgres = describe.skipIf(!process.env['PG_TEST_URL']);
withPostgres('memory with PostgreSQL and NATS', checkMemoryReplay);
