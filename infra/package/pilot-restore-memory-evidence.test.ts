import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import type { EventEnvelope, MemoryIdentity } from '@opencrane/events';
import { exportCurrentMemoryEvidence } from './pilot-memory-evidence.ts';
import { envelope } from '@opencrane/models';
import { memoryKeys, memoryScopeId } from '@opencrane/projections';
import { captureMemoryHistory } from './pilot-memory-history.ts';
import { captureMemberKeys, openMemberKeyArchive, restoreMemberKeys,
  withCurrentMemoryErasures, pilotKeyDirectories,
  currentMemoryArchiveIdentity } from './pilot-member-keys.ts';

function value(identity: MemoryIdentity, directory: string, dependent = false) {
  const keys = memoryKeys(directory);
  const scopeId = identity.scopeId;
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, `Synthetic ${identity.memoryId} fact`);
  const dependsOn = [];
  if (dependent) {
    const dependency = { scopeId, memoryId: 'root', revision: 1 };
    dependsOn.push(dependency);
  }
  const payload = { schemaVersion: 1, scopeId, scopeKind: 'person', ownerId: 'alice',
    memoryId: identity.memoryId, revision: identity.revision, kind: 'fact', pinned: false,
    expiresAt: null, sources: [], dependsOn, ...encrypted };
  let event: EventEnvelope;
  if (identity.revision > 1) {
    const correction = { ...payload, expectedRevision: identity.revision - 1,
      supersedes: { memoryId: identity.memoryId, revision: identity.revision - 1 },
      reason: 'human' };
    event = envelope('dev', `scope-${scopeId}`, 'memory.corrected', correction);
  } else {
    event = envelope('dev', `scope-${scopeId}`, 'memory.written', payload);
  }
  return { ...event, commandId: `${identity.memoryId}-${identity.revision}`,
    principal: { kind: 'human' as const, id: 'alice' } };
}

async function historyFixture() {
  const directory = await mkdtemp('/tmp/pilot-memory-evidence-');
  const source = await natsFixture();
  async function clean() {
    await source.close();
    await rm(directory, { recursive: true, force: true });
  }
  onTestFinished(clean);
  const directories = { personal: join(directory, 'personal'), memory: join(directory, 'memory') };
  await mkdir(directories.personal, { mode: 0o700 });
  await mkdir(directories.memory, { mode: 0o700 });
  const keyFile = join(directory, 'encryption-key');
  await writeFile(keyFile, Buffer.alloc(32, 8), { mode: 0o600 });
  const scopeId = memoryScopeId('dev', 'person', 'alice');
  const root = { silo: 'dev', scopeId, scopeKind: 'person' as const,
    ownerId: 'alice', memoryId: 'root', revision: 1 };
  const child = { ...root, memoryId: 'child' };
  const keys = memoryKeys(directories.memory);
  const childRevision = { ...child, revision: 2 };
  const initialEvents = [value(root, directories.memory),
    value(child, directories.memory, true), value(childRevision, directories.memory)];
  await source.seed(initialEvents);
  const backup = { id: 'older-backup', silo: 'dev', sequence: 3 };
  const destination = join(directory, 'archive');
  await captureMemberKeys(destination, backup, keyFile, directories);
  const bytes = await readFile(destination);
  const archived = openMemberKeyArchive(bytes, backup, keyFile);
  const forget = {
    schemaVersion: 1, scopeId, scopeKind: 'person', ownerId: 'alice', memoryId: 'root',
    expectedRevision: 1, revision: 2,
  };
  const forgotten = envelope('dev', `scope-${scopeId}`, 'memory.forgotten', forget);
  const laterEvents = [forgotten];
  await source.seed(laterEvents);
  const history = await captureMemoryHistory(source.store, 'dev');
  const metadata = Buffer.from(JSON.stringify(history));
  await writeFile(join(directory, 'current-memory-events.json'), metadata,
    { mode: 0o600 });
  const currentArchive = join(directory, 'current-member-keys');
  async function refreshEvidence() {
    await rm(currentArchive, { force: true });
    const identity = currentMemoryArchiveIdentity(history, metadata);
    await captureMemberKeys(currentArchive, identity, keyFile, directories);
  }
  await refreshEvidence();
  const destroyed = [root, { ...root, revision: 2 }, child, childRevision,
    { ...child, revision: 3 }];
  const references = new Map<string, string>();
  async function erase() {
    for (const identity of destroyed) {
      const reference = keys.provision(identity);
      references.set(`${identity.memoryId}-${identity.revision}`, reference.slice(4));
      keys.delete(identity);
    }
    await refreshEvidence();
  }
  return { source, directory, directories, archived, backup, root, child, childRevision,
    keys, erase, references, refreshEvidence, keyFile };
}

async function keepsHistoricalDependantsForgotten() {
  const fixture = await historyFixture();
  await fixture.erase();
  const merged = await withCurrentMemoryErasures(fixture.archived,
    fixture.directory, fixture.backup, fixture.keyFile);
  const target = { personal: join(fixture.directory, 'target-personal'),
    memory: join(fixture.directory, 'target-memory') };
  await mkdir(target.personal, { mode: 0o700 });
  await mkdir(target.memory, { mode: 0o700 });
  await restoreMemberKeys(target, merged);
  const restored = memoryKeys(target.memory);
  for (const identity of [fixture.root, fixture.child, fixture.childRevision]) {
    expect(restored.status(identity)).toBe('destroyed');
  }
  const nextRevision = { ...fixture.child, revision: 3 };
  expect(restored.status(nextRevision)).toBe('destroyed');
}
it('keeps a forgotten root and every historical dependent revision erased',
  keepsHistoricalDependantsForgotten);

async function refusesIncompleteDeletion() {
  const fixture = await historyFixture();
  await expect(withCurrentMemoryErasures(fixture.archived,
    fixture.directory, fixture.backup, fixture.keyFile)).rejects.toThrow('keys are missing');
  expect(fixture.keys.status(fixture.root)).toBe('available');
}
it('refuses a recorded forget whose physical key erasure has not finished', refusesIncompleteDeletion);

async function refusesChangedHistoryWithUnfinishedDeletion() {
  const fixture = await historyFixture();
  fixture.keys.delete(fixture.child);
  await fixture.refreshEvidence();
  await expect(withCurrentMemoryErasures(fixture.archived,
    fixture.directory, fixture.backup, fixture.keyFile)).rejects.toThrow('keys are missing');
  const history = await captureMemoryHistory(fixture.source.store, 'dev');
  function isNotForget(row: typeof history.events[number]) {
    return row.event.type !== 'memory.forgotten';
  }
  const events = history.events.filter(isNotForget);
  const changed = { ...history, events };
  const file = join(fixture.directory, 'current-memory-events.json');
  await writeFile(file, JSON.stringify(changed));
  await expect(withCurrentMemoryErasures(fixture.archived,
    fixture.directory, fixture.backup, fixture.keyFile)).rejects.toThrow('keys are missing');
}
it('refuses changed current history that hides an unfinished deletion',
  refusesChangedHistoryWithUnfinishedDeletion);

async function refusesUnusableEvidence(fault: string) {
  const fixture = await historyFixture();
  await fixture.erase();
  const file = join(fixture.directory, 'current-memory-events.json');
  if (fault === 'missing history') await rm(file);
  if (fault === 'older history') {
    const history = { silo: 'dev', sequence: 2, events: [] };
    await writeFile(file, JSON.stringify(history));
  }
  if (fault === 'another silo') {
    const history = { silo: 'other', sequence: 4, events: [] };
    await writeFile(file, JSON.stringify(history));
  }
  if (fault === 'missing next marker' || fault === 'missing forgotten key') {
    const reference = fault === 'missing next marker' ? 'child-3' : 'root-1';
    const name = fixture.references.get(reference)!;
    await rm(join(fixture.directories.memory, name));
    await fixture.refreshEvidence();
  }
  await expect(withCurrentMemoryErasures(fixture.archived,
    fixture.directory, fixture.backup, fixture.keyFile)).rejects.toThrow('keys are missing');
}
it.each(['missing history', 'older history', 'another silo', 'missing next marker',
  'missing forgotten key'])(
  'refuses %s before installing archived keys', refusesUnusableEvidence);

let sourceRunning = false;
async function stoppedSource(args: string[]) {
  if (args[1] === 'deployments') {
    const replicas = sourceRunning ? 1 : 0;
    const items = [{ spec: { replicas } }, { spec: { replicas } }];
    return JSON.stringify({ items });
  }
  return JSON.stringify({ items: [] });
}
vi.mock('./pilot-restore-kube.ts', function sourceBoundary() {
  return { restoreKube: stoppedSource };
});

async function exportsCurrentEvidenceFromStoppedSource() {
  const fixture = await historyFixture();
  await fixture.erase();
  const output = join(fixture.directory, 'export');
  await mkdir(output, { mode: 0o700 });
  const previous = { ...pilotKeyDirectories };
  pilotKeyDirectories.memory = fixture.directories.memory;
  pilotKeyDirectories.personal = fixture.directories.personal;
  for (const [name, value] of Object.entries(fixture.source.env())) {
    vi.stubEnv(name, value);
  }
  vi.stubEnv('SILO_ID', 'dev');
  try {
    await exportCurrentMemoryEvidence(output, fixture.keyFile);
    const encrypted = await readFile(join(output, 'current-member-keys'));
    const reference = Object.keys(fixture.archived.memory)[0]!;
    expect(encrypted.toString('utf8')).not.toContain(reference);
    const merged = await withCurrentMemoryErasures(fixture.archived,
      output, fixture.backup, fixture.keyFile);
    expect(Object.keys(merged.memory)).toHaveLength(5);
    expect(Object.values(merged.memory)).toEqual(['', '', '', '', '']);
    await expect(exportCurrentMemoryEvidence(output, fixture.keyFile)).rejects.toMatchObject({
      cause: { code: 'EEXIST' },
    });
  } finally {
    pilotKeyDirectories.memory = previous.memory;
    pilotKeyDirectories.personal = previous.personal;
    vi.unstubAllEnvs();
  }
}
it('exports checked current history and markers without changing the stopped source',
  exportsCurrentEvidenceFromStoppedSource);

async function refusesRunningSource() {
  sourceRunning = true;
  try {
    await expect(exportCurrentMemoryEvidence('/unused')).rejects.toThrow();
  } finally {
    sourceRunning = false;
  }
}
it('refuses an evidence export while source admission is active', refusesRunningSource);
