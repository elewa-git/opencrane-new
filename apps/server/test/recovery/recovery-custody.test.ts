/** @file Check current Memory custody before an isolated recovery can expose restored data. */

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { until } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/event-store/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { MemoryIdentity } from '@opencrane/events/memory';
import { HandlerRuntime } from '@opencrane/handlers/queue';
import * as projections from '@opencrane/projections/memory-keys';
import * as postgres from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { provisionDisposableObjectTarget } from '../../../../infra/package/disposable-object-target.ts';
import { collectEventBackup } from '../../../../infra/package/event-backup.ts';
import * as native from '../../../../infra/package/event-restore.ts';
import * as custody from '../../../../infra/package/memory-restore-check.ts';
import { collectObjectBackup } from '../../../../infra/package/object-backup.ts';
import * as objects from '../../../../infra/package/object-restore.ts';
import { provisionRecoveryEventTarget } from '../../../../infra/package/recovery-event-target.ts';
import { restoreRecoveryBackup } from '../../../../infra/package/recovery-restore.ts';
import { recoveryEffectProbes } from '../../../../infra/package/upgrade-recovery-files-effects.ts';
import { seedRecoveryFiles } from '../../../../infra/package/upgrade-recovery-files-fixture.ts';
import { recoveryHomes } from '../support/recovery/recovery-homes.ts';
import { restoreStorage } from '../support/recovery/restore-storage.ts';

/** Reproduce each storage and source-history failure independently. */
const Damage = {
  Stale: 'stale',
  MissingFolder: 'missing-folder',
  Empty: 'empty',
  Missing: 'missing',
  NextMarker: 'next-marker',
  OrphanMarker: 'orphan-marker',
  Inventory: 'inventory',
  WrongSilo: 'wrong-silo',
  WrongSource: 'wrong-source',
  NonPrefix: 'non-prefix',
  SourceMovement: 'source-movement',
} as const;
const faults = Object.values(Damage);
type Fault = typeof faults[number];
const historyFaults: Fault[] = [Damage.WrongSilo, Damage.NonPrefix, Damage.SourceMovement];

const person = 'person';
const storedFact = 'fact';
const written = 'memory.written';
const forgotten = 'memory.forgotten';
const completed = 'events-objects-and-custody-only';
const streamInfo = '$JS.API.STREAM.INFO.EVENTS';
const eventRead = '$JS.API.STREAM.MSG.GET.EVENTS';
const offlineActivity = 'Offline activity probe';
const restoreLimitMs = 3000;
const expectedStartMs = 2500;
const cancellationLimitMs = 4000;

/** Only change the intended field in a copy of a genuine JetStream reply. */
const jsonValue = z.json();
const streamReply = z.record(z.string(), jsonValue);
const encodedMessage = z.object({ data: z.string() });
const storedMessage = encodedMessage.catchall(jsonValue);
const eventFields = z.object({ id: z.string(), silo: z.string() });
const storedEvent = eventFields.catchall(jsonValue);

/** Bound a single restore or let the caller interrupt it. */
interface RestoreBounds
{
  /** Cancel every phase of the same recovery attempt. */
  signal?: AbortSignal;
  /** Stop waiting after this many milliseconds. */
  timeoutMs?: number;
}

let directory: string;
let frozen: Awaited<ReturnType<typeof natsFixture>>;
let current: Awaited<ReturnType<typeof natsFixture>>;
let storage: Awaited<ReturnType<typeof restoreStorage>>;
let options: Omit<Parameters<typeof restoreRecoveryBackup>[4], 'memory'>;
const keys = projections.memoryKeys;
const identities = new Map<string, MemoryIdentity>();
const references = new Map<string, string>();
const values = new Map<string, { keyId: string; ciphertext: string }>();
const refused = new Error('Recovery restore refused; keep both targets isolated');

/** Save a synthetic encrypted fact with the dependencies the archive must retain. */
function fact(memoryId: string, dependsOn: string[] = []): EventEnvelope
{
  const scopeId = projections.memoryScopeId('test', person, 'alice');
  const identity: MemoryIdentity = { silo: 'test', scopeId, scopeKind: person,
    ownerId: 'alice', memoryId, revision: 1 };
  identities.set(memoryId, identity);
  const store = keys(join(directory, 'original'));
  const reference = store.provision(identity);
  references.set(memoryId, reference.slice(4));
  const encrypted = store.encrypt(identity, `Synthetic private ${memoryId}`);
  values.set(memoryId, encrypted);
  /** Keep the identity of the exact revision that supplied a derived fact. */
  function dependency(id: string)
  {
    return { scopeId, memoryId: id, revision: 1 };
  }
  const dependencies = dependsOn.map(dependency);
  const data = { schemaVersion: 1, scopeId, scopeKind: person, ownerId: 'alice',
    memoryId, revision: 1, kind: storedFact, pinned: false, expiresAt: null,
    sources: [{ memberId: 'alice', commandId: memoryId }], dependsOn: dependencies, ...encrypted };
  return { ...event(memoryId), subject: `scope-${scopeId}`, type: written, data };
}

/** Freeze a backup before erasure and retain the later state for custody checks. */
async function prepare()
{
  directory = await mkdtemp(join(tmpdir(), 'recovery-custody-'));
  await mkdir(join(directory, 'original'), { mode: 0o700 });
  frozen = await natsFixture();
  current = await natsFixture();
  storage = await restoreStorage();
  await seedRecoveryFiles(frozen, storage.client);
  await frozen.seed([fact('healthy'), fact('survivor'), fact('forgotten'),
    fact('derived', ['forgotten'])]);
  await cp(join(directory, 'original'), join(directory, 'stale'), { recursive: true });
  for (let sequence = 1; sequence <= await frozen.reader.head(); sequence++) {
    const stored = await frozen.reader.readEvent(sequence);
    await current.seed([stored.event]);
  }
  const root = identities.get('forgotten')!;
  const { silo: _silo, ...fields } = root;
  const data = { schemaVersion: 1, ...fields, expectedRevision: 1, revision: 2 };
  await current.seed([{ ...event('forget'), subject: `scope-${root.scopeId}`,
    type: forgotten, data }]);
  const store = keys(join(directory, 'original'));
  for (const name of ['forgotten', 'derived']) {
    const identity = identities.get(name)!;
    store.delete(identity);
    const next = { ...identity, revision: 2 };
    const reference = store.provision(next);
    references.set(`${name}-next`, reference.slice(4));
    store.delete(next);
  }
  const orphan = { ...root, memoryId: 'unpublished' };
  const orphanReference = store.provision(orphan);
  references.set('orphan', orphanReference.slice(4));
  store.delete(orphan);
  const collectHomes = await recoveryHomes(frozen, []);
  const volumeDirectory = join(directory, 'homes');
  const eventDirectory = join(directory, 'events');
  const objectDirectory = join(directory, 'objects');
  const backupKeyFile = join(directory, 'backup-key');
  await writeFile(backupKeyFile, randomBytes(32), { mode: 0o600 });
  await collectEventBackup(frozen.connection,
    { silo: 'test', attempt: 'old', destination: eventDirectory });
  const scratch = await natsFixture({ provision: false });
  try {
    await collectObjectBackup(frozen.connection, scratch.connection, storage.client,
      { directory: eventDirectory, destination: objectDirectory, backupKeyFile,
        silo: 'test', attempt: 'old', writersStopped: true, disposable: true });
  } finally {
    await scratch.close();
  }
  options = { volumeDirectory, directory: objectDirectory, eventDirectory, backupKeyFile, silo: 'test',
    targetSilo: 'test', attempt: 'old', stopped: true, exclusive: true, disposable: true,
    effectsDisabled: true };
  await collectHomes({ ...options, volumeDirectory });
}
beforeAll(prepare, 120_000);
/** Close disposable stores before deleting their private directories. */
async function cleanup()
{
  await current?.close();
  await frozen?.close();
  await storage?.close();
  if (directory) {
    await rm(directory, { recursive: true, force: true });
  }
}
afterAll(cleanup);

/** Compare key directories by file names and digests without printing private bytes. */
async function inventory(path: string)
{
  const result: Record<string, string> = {};
  const names = await readdir(path);
  for (const name of names) {
    result[name] = digest(await readFile(join(path, name)));
  }
  return result;
}

/** Identify file changes without exposing the contents of a key. */
function digest(bytes: Buffer)
{
  const hash = createHash('sha256');
  hash.update(bytes);
  return hash.digest('hex');
}

/** Prepare independent restore targets and record every attempt to resume live work. */
async function fixture(fault?: Fault)
{
  const target = await provisionRecoveryEventTarget('test');
  onTestFinished(target.close);
  const objectTarget = await provisionDisposableObjectTarget('test');
  onTestFinished(objectTarget.close);
  onTestFinished(restoreMocks);
  const sourceDirectory = join(directory, 'current');
  const candidateDirectory = join(directory, 'candidate');
  for (const path of [sourceDirectory, candidateDirectory]) {
    await rm(path, { recursive: true, force: true });
    await cp(join(directory, 'original'), path, { recursive: true });
  }
  const memory = { source: current.connection, sourceDirectory, candidateDirectory };
  const effects = recoveryEffectProbes();
  const probes = [vi.spyOn(postgres, 'connectProjectionDb'),
    vi.spyOn(ProjectionRunner.prototype, 'run'),
    vi.spyOn(HandlerRuntime.prototype, 'start')];
  /** Fail immediately on an operation forbidden during offline validation. */
  function forbidden(): never
  {
    throw new Error(offlineActivity);
  }
  for (const probe of probes) {
    probe.mockImplementation(forbidden);
    /** Prove that the installed spy traps its target before testing recovery. */
    function exercise()
    {
      Reflect.apply(probe, undefined, []);
    }
    const attempt = expect(exercise);
    attempt.toThrow(offlineActivity);
    assert.equal(probe.mock.calls.length, 1);
    probe.mockClear();
  }
  const decrypt = vi.fn<(...args: Parameters<ReturnType<typeof keys>['decrypt']>) => void>();
  const mutate = vi.fn(forbidden);
  /** Observe allowed reads while refusing all mutations of the key store. */
  function guardedKeys(path: string)
  {
    const store = keys(path);
    /** Count each attempt before using the actual decryption implementation. */
    function guardedDecrypt(...args: Parameters<typeof store.decrypt>)
    {
      decrypt(...args);
      return store.decrypt(...args);
    }
    /** Insert an unexpected file only for the inventory change test. */
    function status(identity: MemoryIdentity)
    {
      const result = store.status(identity);
      if (fault === Damage.Inventory) {
        writeFileSync(join(candidateDirectory, 'f'.repeat(64)), Buffer.alloc(0), { mode: 0o600 });
      }
      return result;
    }
    return { ...store, status, decrypt: guardedDecrypt, provision: mutate, delete: mutate,
      discardUnpublished: mutate, encrypt: mutate };
  }
  const openKeys = vi.spyOn(projections, 'memoryKeys');
  openKeys.mockImplementation(guardedKeys);
  /** Require all writers and online services to stay idle during recovery. */
  function quiet()
  {
    effects();
    for (const probe of probes) {
      assert.equal(probe.mock.calls.length, 0);
    }
    assert.equal(mutate.mock.calls.length, 0);
  }
  onTestFinished(quiet);
  const checked = vi.spyOn(custody, 'checkMemoryRestore');
  const eventRestore = vi.spyOn(native, 'restoreEventBackup');
  const objectRestore = vi.spyOn(objects, 'restoreObjectBackup');
  const request = vi.spyOn(target.connection, 'request');
  /** Restore to the disposable targets with the selected cancellation settings. */
  async function restore(overrides: RestoreBounds = {})
  {
    return restoreRecoveryBackup(frozen.connection, target.connection, storage.client,
      objectTarget.client, { ...options, memory, ...overrides });
  }
  return { target, objectTarget, memory, decrypt, checked, eventRestore, objectRestore,
    request, restore };
}
/** Remove all storage and transport probes after each test. */
function restoreMocks()
{
  vi.restoreAllMocks();
}

/** Check a past archive against current custody without recovering forgotten facts. */
async function oldArchive()
{
  const setup = await fixture();
  const before = await inventory(setup.memory.candidateDirectory);
  assert.deepEqual(await setup.restore(), { kind: completed });
  const validation = expect(setup.checked);
  validation.toHaveBeenCalledExactlyOnceWith(current.connection,
    setup.target.connection, { silo: 'test', sourceDirectory: setup.memory.sourceDirectory,
      candidateDirectory: setup.memory.candidateDirectory, stopped: true,
      signal: setup.eventRestore.mock.calls[0]![2].signal });
  const validationOrder = setup.checked.mock.invocationCallOrder[0];
  const restoreOrder = setup.objectRestore.mock.invocationCallOrder[0];
  assert.ok(validationOrder && restoreOrder && validationOrder > restoreOrder);
  assert.equal(setup.checked.mock.calls[0]![2].signal, setup.objectRestore.mock.calls[0]![3].signal);
  assert.equal(setup.decrypt.mock.calls.length, 2);
  for (const name of ['forgotten', 'derived']) {
    const store = keys(setup.memory.candidateDirectory);
    assert.equal(store.decrypt(identities.get(name)!, values.get(name)!), null);
  }
  assert.deepEqual(await inventory(setup.memory.candidateDirectory), before);
  assert.deepEqual(await inventory(setup.memory.sourceDirectory), before);
}
it('checks current custody after restoring an old archive without reviving forgotten facts', oldArchive);

/** Change one key, marker or source while retaining all unrelated evidence. */
async function damageCustody(setup: Awaited<ReturnType<typeof fixture>>, fault: Fault)
{
  const { sourceDirectory, candidateDirectory } = setup.memory;
  if (fault === Damage.Stale) {
    await rm(candidateDirectory, { recursive: true });
    await cp(join(directory, 'stale'), candidateDirectory, { recursive: true });
  }
  if (fault === Damage.MissingFolder) {
    setup.memory.candidateDirectory = join(directory, 'absent');
  }
  for (const path of [sourceDirectory, candidateDirectory]) {
    if (fault === Damage.Empty) {
      await writeFile(join(path, references.get('survivor')!), Buffer.alloc(0));
    }
    if (fault === Damage.Missing) {
      await rm(join(path, references.get('survivor')!));
    }
    if (fault === Damage.NextMarker) {
      await rm(join(path, references.get('forgotten-next')!));
    }
  }
  if (fault === Damage.OrphanMarker) {
    await rm(join(candidateDirectory, references.get('orphan')!));
  }
  if (fault === Damage.WrongSource) {
    setup.memory.source = setup.target.connection;
  }
}

/** Intercept the real NATS response and alter only the selected history field. */
function changeHistory(fault: Fault)
{
  const originalRequest = current.connection.request.bind(current.connection);
  let reads = 0;
  let injected = 0;
  /** Return the original reply with the intended fault visible to its JSON reader. */
  async function changed(...args: Parameters<typeof originalRequest>)
  {
    const reply = await originalRequest(...args);
    if (args[0] === streamInfo) {
      reads++;
    }
    const saved = streamReply.parse(reply.json());
    if (fault === Damage.SourceMovement && reads === 2) {
      saved['created'] = '2000-01-01T00:00:00.000Z';
      injected++;
    }
    if ((fault === Damage.WrongSilo || fault === Damage.NonPrefix) &&
        args[0] === eventRead) {
      const message = storedMessage.parse(saved['message']);
      const payload = Buffer.from(message.data, 'base64');
      const envelope = storedEvent.parse(JSON.parse(payload.toString()));
      if (fault === Damage.WrongSilo) {
        envelope.silo = 'foreign';
      } else {
        envelope.id = 'different';
      }
      const changedEvent = Buffer.from(JSON.stringify(envelope));
      message.data = changedEvent.toString('base64');
      saved['message'] = message;
      injected++;
    }
    const json = vi.spyOn(reply, 'json');
    json.mockReturnValue(saved);
    return reply;
  }
  const request = vi.spyOn(current.connection, 'request');
  request.mockImplementation(changed);
  /** Fail if a history test never reached the intended NATS request. */
  function assertInjection()
  {
    if (historyFaults.includes(fault)) {
      assert.ok(injected > 0);
    }
  }
  return assertInjection;
}

/** Refuse inconsistent recovery inputs before opening data or starting live services. */
async function invalid(fault: Fault)
{
  const setup = await fixture(fault);
  const { sourceDirectory, candidateDirectory } = setup.memory;
  await damageCustody(setup, fault);
  const assertInjection = changeHistory(fault);
  const before = await inventory(sourceDirectory);
  const candidateBefore = await inventory(candidateDirectory);
  if (fault === Damage.Inventory) {
    candidateBefore['f'.repeat(64)] = digest(Buffer.alloc(0));
  }
  await assert.rejects(setup.restore(), refused);
  assert.equal(setup.checked.mock.calls.length, 1);
  assertInjection();
  assert.equal(setup.decrypt.mock.calls.length, 0);
  assert.deepEqual(await inventory(sourceDirectory), before);
  assert.deepEqual(await inventory(candidateDirectory), candidateBefore);
  assert.equal(await setup.objectTarget.client.bucketExists('files'), true);
  for (const [subject] of setup.request.mock.calls) {
    assert.doesNotMatch(subject, /DELETE|PURGE/u);
  }
  await assert.rejects(setup.restore(), refused);
  assert.equal(setup.checked.mock.calls.length, 1);
  assert.equal(setup.eventRestore.mock.calls.length, 1);
  assert.equal(setup.objectRestore.mock.calls.length, 1);
}
it.each(faults)('refuses %s before any decryption, replay or database opening', invalid);

/** Keep an authentication failure distinct from a missing key or erasure marker. */
async function wrongKey()
{
  const setup = await fixture();
  for (const path of [setup.memory.sourceDirectory, setup.memory.candidateDirectory]) {
    await writeFile(join(path, references.get('survivor')!), Buffer.alloc(32, 7));
  }
  await assert.rejects(setup.restore(), refused);
  assert.equal(setup.decrypt.mock.calls.length, 2);
}
it('keeps wrong-key authentication separate from custody refusals', wrongKey);

/** Check cancellation and timeout close the target without modifying either key store. */
async function cancel(deadline: boolean)
{
  const setup = await fixture();
  const before = await inventory(setup.memory.candidateDirectory);
  const controller = new AbortController();
  const blocked = Promise.withResolvers<never>();
  /** Keep a source request pending until the test releases it. */
  function stalled()
  {
    return blocked.promise;
  }
  const request = vi.spyOn(current.connection, 'request');
  request.mockImplementation(stalled);
  const started = performance.now();
  const pending = setup.restore({ signal: controller.signal, timeoutMs: restoreLimitMs });
  const rejection = expect(pending).rejects;
  const rejected = rejection.toEqual(refused);
  void rejected.catch(ignoreFailure);
  void blocked.promise.catch(ignoreFailure);
  /** Wait for the request to begin before cancelling its parent. */
  function entered()
  {
    return request.mock.calls.length > 0;
  }
  try {
    await until(entered, expectedStartMs);
    if (!deadline) {
      controller.abort();
    }
    await rejected;
  } finally {
    blocked.reject(new Error('Private custody path canary'));
  }
  assert.ok(performance.now() - started < cancellationLimitMs);
  assert.equal(setup.target.connection.isClosed(), true);
  assert.deepEqual(await inventory(setup.memory.candidateDirectory), before);
  assert.deepEqual(await inventory(setup.memory.sourceDirectory), before);
  assert.equal(setup.decrypt.mock.calls.length, 0);
  assert.equal(await setup.objectTarget.client.bucketExists('files'), true);
  assert.equal(setup.checked.mock.calls[0]![2].signal, setup.eventRestore.mock.calls[0]![2].signal);
  await assert.rejects(setup.restore(), refused);
  assert.equal(setup.checked.mock.calls.length, 1);
  assert.equal(setup.eventRestore.mock.calls.length, 1);
  assert.equal(setup.objectRestore.mock.calls.length, 1);
  for (const [subject] of setup.request.mock.calls) {
    assert.doesNotMatch(subject, /DELETE|PURGE/u);
  }
}
it.each([false, true])('cancels custody validation with shared deadline=%s', cancel);

/** Observe deliberately interrupted work until the test joins it. */
function ignoreFailure()
{
  // The original rejection remains observable through the awaited assertion.
}
