import { mkdtemp, rename, rm } from 'node:fs/promises';
import type {
  memoryCorrectedEventSchema,
  memoryForgottenDataSchema,
  memoryWrittenDataSchema,
} from '@opencrane/events-memory-records';
import { databases } from '@opencrane/authz-fixture';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { history } from '@opencrane/event-store/event-history';
import { createLogger } from '@opencrane/observability';
import { memoryKeys, memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { expect, it, onTestFinished } from 'vitest';
import { listFacts, memorySnapshot } from '@opencrane/memory-history';
import { recallReferences } from '@opencrane/memory-recall';

type CorrectedData = ReturnType<typeof memoryCorrectedEventSchema.parse>['data'];
type FixtureChanges = {
  'memory.written': ReturnType<typeof memoryWrittenDataSchema.parse>;
  'memory.corrected': Extract<CorrectedData, { schemaVersion: 1 }>;
  'memory.forgotten': ReturnType<typeof memoryForgottenDataSchema.parse>;
};

const silo = 'test';
const scopeId = memoryScopeId(silo, 'person', 'alice');
const scope = { scopeId, scopeKind: 'person' as const, ownerId: 'alice' };
const subject = `scope-${scopeId}`;
const expiry = '2030-05-01T00:00:00Z';

function ref(memoryId: string, revision = 1) {
  return { scopeId, memoryId, revision };
}

async function fixture(time?: string) {
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const storage = await databases();
  onTestFinished(storage.close.bind(storage));
  const keyDirectory = await mkdtemp('/tmp/recall-links-');
  async function clean() {
    await rm(keyDirectory, { recursive: true, force: true });
  }
  onTestFinished(clean);
  const keys = memoryKeys(keyDirectory);
  const db = pgDb(storage.queue);
  const projection = memoryProjection({ decrypt: keys.decrypt });
  const runner = new ProjectionRunner(db, nats.reader, createLogger('recall-links'));
  await runner.initialise(projection);
  const options = { silo, store: nats.store, db, keyDirectory };
  let sequence = 0;
  /** Check that every test event carries the fields for its own operation. */
  async function append<Name extends keyof FixtureChanges>(type: Name, data: FixtureChanges[Name])
  {
    const envelope = { ...event(`record-${sequence}`, subject, type), data };
    if (time) envelope.time = time;
    const result = await nats.store.append({ event: envelope, expectedSequence: sequence });
    if (result.status !== 'appended') throw new Error('Append failed');
    sequence = result.sequence;
  }
  /** First writes start at revision one. A correction must name the revision it replaced. */
  async function write(memoryId: string, dependsOn: ReturnType<typeof ref>[] = [],
    revision = 1, expiresAt: string | null = null) {
    const identity = { silo, ...scope, memoryId, revision };
    const keyFile = keys.provision(identity).slice(4);
    const encrypted = keys.encrypt(identity, 'Synthetic');
    const data = { schemaVersion: 1 as const, ...scope, memoryId, dependsOn,
      kind: 'fact' as const, pinned: false, expiresAt, sources: [], ...encrypted };
    if (revision === 1)
    {
      const written: FixtureChanges['memory.written'] = { ...data, revision };
      await append('memory.written', written);
    }
    else
    {
      const supersedes = { memoryId, revision: revision - 1 };
      const corrected: FixtureChanges['memory.corrected'] = {
        ...data, revision, reason: 'human', supersedes, expectedRevision: revision - 1,
      };
      await append('memory.corrected', corrected);
    }
    return `${keyDirectory}/${keyFile}`;
  }
  async function checks(facts: ReturnType<typeof ref>[]) {
    await runner.run(projection);
    const snapshot = await memorySnapshot(options, scope);
    const rows = await history(nats.store, subject, silo);
    const saved = memoryReferences(rows, silo, scopeId, keys);
    const projected = await recallReferences(options, scope, snapshot, facts, performance.now() + 10000);
    return [saved, projected];
  }
  return { db, keys, write, checks, append, options };
}

async function corrections() {
  const test = await fixture();
  const source = ref('source');
  const current = ref('result', 2);
  const key = await test.write('source', [], 1, expiry);
  await test.write('middle', [source]);
  await test.write('result', [ref('middle')]);
  await test.write('result', [], 2);
  const checks = await test.checks([current]);
  const before = Date.parse(expiry) - 1;
  for (const check of checks) {
    expect(check.current(current, before)).toBe('current');
    expect(check.current(ref('result'), before)).toBe('superseded');
    expect(check.current(current, Date.parse(expiry))).toBe('invalid');
  }
  await rename(key, key + '-aside');
  for (const check of checks) {
    function unavailable() {
      return check.current(current, before);
    }
    expect(unavailable).toThrow('Memory custody unavailable');
  }
  await rename(key + '-aside', key);
  test.keys.delete({ silo, ...scope, ...source });
  for (const check of checks) expect(check.current(current, before)).toBe('invalid');
}
it('matches saved history across corrections, transitive expiry and live keys', corrections);

async function invalidReferences() {
  const test = await fixture();
  await test.write('source');
  await test.write('derived', [ref('source')]);
  await test.write('source', [], 2);
  await test.write('a', [ref('b')]);
  await test.write('b', [ref('a')]);
  await test.write('gone');
  await test.append('memory.forgotten', { schemaVersion: 1, ...scope, memoryId: 'gone',
    expectedRevision: 1, revision: 2 });
  const checks = await test.checks([ref('derived'), ref('a'), ref('gone')]);
  for (const check of checks) {
    expect(check.current(ref('derived'))).toBe('invalid');
    expect(check.current(ref('a'))).toBe('invalid');
    expect(check.current(ref('gone'))).toBe('erased');
  }
}
it('rejects replaced sources, cycles and forgotten facts like saved history', invalidReferences);

async function incomplete() {
  const test = await fixture();
  await test.write('source');
  await test.write('result', [ref('source')]);
  const roots = [ref('result')];
  await test.checks(roots);
  await test.db.query("UPDATE memory_facts SET owner_id='bob' WHERE memory_id='source'");
  await expect(test.checks(roots)).rejects.toThrow();
  await test.db.query("UPDATE memory_facts SET owner_id='alice', dependency_count=NULL WHERE memory_id='source'");
  await expect(test.checks(roots)).rejects.toThrow();
  await test.db.query("UPDATE memory_facts SET dependency_count=0 WHERE memory_id='source'");
  await test.db.query("DELETE FROM memory_dependencies WHERE memory_id='result'");
  await expect(test.checks(roots)).rejects.toThrow();
}
it('refuses mixed ownership, pre-rebuild rows and gaps in saved links', incomplete);

/** Cross both page limits and check that a missing key affects only its dependants. */
async function batchedLinks() {
  const test = await fixture();
  const sources: ReturnType<typeof ref>[] = [];
  for (let index = 0; index < 65; index += 1) {
    const id = `source-${index}`;
    sources.push(ref(id));
    await test.write(id);
  }
  const roots: ReturnType<typeof ref>[] = [];
  for (let index = 0; index < 9; index += 1) {
    const id = `derived-${index}`;
    const offset = Math.min(index * 8, sources.length - 32);
    await test.write(id, sources.slice(offset, offset + 32));
    roots.push(ref(id));
  }
  const checks = await test.checks(roots);
  for (const check of checks) {
    for (const root of roots) expect(check.current(root)).toBe('current');
  }
  test.keys.delete({ silo, ...scope, ...ref('source-64') });
  for (const check of checks) {
    expect(check.current(ref('derived-8'))).toBe('invalid');
    expect(check.current(ref('derived-0'))).toBe('current');
  }
}
it('checks all 288 links and 65 supporting facts across multiple batches', batchedLinks, 60_000);

async function changedScope() {
  const test = await fixture();
  await test.write('selected');
  const selected = [ref('selected')];
  await test.checks(selected);
  const snapshot = await memorySnapshot(test.options, scope);
  await test.write('later');
  await test.checks(selected);
  const deadline = performance.now() + 10000;
  await expect(recallReferences(test.options, scope, snapshot, selected, deadline))
    .rejects.toThrow('Memory changed during preparation');
  const now = await memorySnapshot(test.options, scope);
  const rebuilt = { ...now, generation: 'older' };
  await expect(recallReferences(test.options, scope, rebuilt, selected, deadline))
    .rejects.toThrow('Memory changed during preparation');
}
it('refuses a later scope position or rebuild between the page and its references', changedScope);

async function expiredHistory() {
  const test = await fixture('0000-01-01T00:00:00.000Z');
  await test.write('ancient', [], 1, '0000-01-01T00:00:00.12345Z');
  await test.write('current');
  await test.checks([ref('current')]);
  const settings = { secret: 'local-page' };
  for (const q of ['', 'Synthetic']) {
    const result = await listFacts(test.options, 'alice', scope, { q }, settings);
    expect(result.page).toMatchObject({ returnedCount: 1, nextCursor: null,
      facts: [{ memoryId: 'current' }] });
  }
}
it('keeps browsing and search available beside an expired year-zero fact', expiredHistory);
