import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { budgets } from '@opencrane/budgets-accounting';
import { members } from '@opencrane/projections/members';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { computers } from '@opencrane/projections/computers';
import { conversations } from '@opencrane/projections/conversations';
import { files } from '@opencrane/projections/files';
import { auditTrail } from '@opencrane/projections/audit';
import { personalSettings } from '@opencrane/projections/personal-settings';
import { groups } from '@opencrane/projections/groups';
import { providers } from '@opencrane/projections/providers';
import { modelAccess } from '@opencrane/projections/model-access';
import { egressPolicy } from '@opencrane/projections/egress-policy';
import { connectionProfiles } from '@opencrane/projections-connections-profiles';
import { childRequests } from '@opencrane/projections-conversations-children';
import { routines } from '@opencrane/projections/routines';
import { addonRequests } from '@opencrane/projections/addon-requests';
import { personalToolPermissions } from '@opencrane/projections/tool-permissions';
import {
  backupNamespace, completedWriter, ExamplePhase, ExampleWatch, listServers, watchServer, writerList,
} from './writer-status-fixture.ts';
import { gatewayWriter } from './pilot-writers.ts';
import { observeWriterShutdown } from './writer-shutdown.ts';
import { packageBackupSource } from './scheduled-backup-source.ts';
import { captureScheduledBackup, listBackups, showBackup } from './scheduled-backup.ts';
import { checkPilotBackup } from './pilot-backup-contract.ts';
import { captureMemberKeys, currentMemoryArchiveIdentity } from './pilot-member-keys.ts';

const responseFormat = 'json';
const rawRequest = '--raw';
/** Check which stage stopped a backup without depending on the production error values. */
const backupFailure = {
  Scheduled: 'scheduled_backup',
  Pause: 'pause',
  Parts: 'parts',
} as const;

type CheckpointReader = 'projection' | 'handler';

type HeldDisconnect = {
  reader: CheckpointReader;
  started(): void;
  released: Promise<void>;
};

const storage = vi.hoisted(function storageState() {
  return new Map<string, Buffer>();
});
vi.mock('./pilot-storage.ts', function objectStoreBoundary() {
  function* listObjectsV2() {
    for (const name of storage.keys()) yield { name };
  }
  function getObject(_bucket: string, key: string) {
    const stream = Readable.from([storage.get(key)!]);
    return Promise.resolve(stream);
  }
  function pilotStorage() {
    const client = { listObjectsV2, getObject };
    return Promise.resolve(client);
  }
  return { pilotStorage };
});

const database = vi.hoisted(function databaseState() {
  return { behind: '', clients: '0', names: [] as string[],
    activeReaders: new Set<object>(), heldDisconnect: undefined as HeldDisconnect | undefined,
    countedWhileHeld: false, fileReferences: [] as unknown[] };
});
vi.mock('pg', function databaseBoundary() {
  class Client {
    protected readonly reader: CheckpointReader | undefined;

    constructor(options: { connectionString?: string }) {
      if (options.connectionString?.endsWith('/projection')) this.reader = 'projection';
      if (options.connectionString?.endsWith('/handler')) this.reader = 'handler';
    }

    connect() {
      if (this.reader) database.activeReaders.add(this);
      return Promise.resolve();
    }

    query(sql: string) {
      if (sql.includes('conversation_files')) {
        this.requireReader('projection');
        function asRow(data: unknown) { return { data }; }
        return { rows: database.fileReferences.map(asRow) };
      }
      if (sql.includes('pg_stat_activity')) {
        const count = Number(database.clients) + database.activeReaders.size;
        if (database.heldDisconnect && database.activeReaders.size > 0) {
          database.countedWhileHeld = true;
        }
        return { rows: [{ count: String(count) }] };
      }
      if (sql.includes('FROM pg_database')) {
        return { rows: [{ datname: 'projections' }] };
      }
      if (sql.includes('pg_current_wal_lsn')) {
        return { rows: [{ lsn: '0/123' }] };
      }
      if (sql.includes('projection_checkpoints')) {
        this.requireReader('projection');
        const rows = [];
        for (const name of database.names) {
          let sequence = '1';
          if (database.behind === name) sequence = '0';
          rows.push({ name, sequence });
        }
        return { rows };
      }
      if (sql.includes('handler_dispatcher')) {
        this.requireReader('handler');
        return { rows: [{ sequence: '1' }] };
      }
      throw new Error('Unexpected database query');
    }
    private requireReader(reader: CheckpointReader) {
      expect(this.reader).toBe(reader);
      expect(database.activeReaders.has(this)).toBe(true);
    }

    async end() {
      const held = database.heldDisconnect;
      if (held && held.reader === this.reader) {
        held.started();
        await held.released;
      }
      database.activeReaders.delete(this);
    }
  }
  return { Client, Pool: Client };
});
vi.mock('node:timers/promises', async function pollingClock(importOriginal) {
  const actual = await importOriginal<typeof import('node:timers/promises')>();
  function expireWait() {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 240_001);
    return Promise.resolve();
  }
  return { ...actual, setTimeout: expireWait };
});
const projectionNames = [members.name, mcpCatalogue.name, computers.name, conversations.name,
  files.name, budgets.name, auditTrail.name, personalSettings.name, groups.name, providers.name,
  modelAccess.name, egressPolicy.name, connectionProfiles.name, childRequests.name,
  addonRequests.name, personalToolPermissions.name, routines.name, 'memory'];
const services = ['server', 'admin-api', 'worker-dispatcher', 'worker-members', 'worker-mcp-catalogue',
  'worker-computers', 'worker-conversations', 'worker-files', 'worker-budgets', 'worker-audit',
  'worker-routines', 'openfga'];

afterEach(function reset() {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  database.behind = '';
  database.clients = '0';
  database.activeReaders.clear();
  database.heldDisconnect = undefined;
  database.countedWhileHeld = false;
  database.fileReferences = [];
  storage.clear();
});

async function backupFixture(ready = true, providerMode = false, captureFiles = false) {
  database.names = projectionNames;
  const directory = await mkdtemp(join(tmpdir(), 'backup-adapter-'));
  const nats = await natsFixture();
  await nats.seed([event('backup-event')]);
  const calls = join(directory, 'calls');
  const command = join(directory, 'kubectl');
  const script = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.BACKUP_TEST_CALLS, args.join(' ') + '\\n');
if (args[0] === 'rollout' && process.env.BACKUP_TEST_READY === 'no') process.exit(1);
`;
  await writeFile(command, script);
  await chmod(command, 0o700);
  for (const [name, value] of Object.entries(nats.env())) vi.stubEnv(name, value);
  vi.stubEnv('PATH', `${directory}:${process.env['PATH']}`);
  vi.stubEnv('KUBE_NAMESPACE', backupNamespace);
  vi.stubEnv('BACKUP_TEST_CALLS', calls);
  vi.stubEnv('BACKUP_TEST_READY', ready ? 'yes' : 'no');
  vi.stubEnv('PROJECTION_DATABASE_URL', 'postgres://fixture/projection');
  vi.stubEnv('HANDLER_DATABASE_URL', 'postgres://fixture/handler');
  const backupDirectory = join(directory, 'sets');
  await mkdir(backupDirectory, { mode: 0o700 });
  const options = { directory: backupDirectory, id: 'adapter-backup',
    silo: 'test', images: { server: 'test' }, providerMode };
  const file = join(directory, 'fixture-backup-key');
  await writeFile(file, Buffer.alloc(32, 6), { mode: 0o600 });
  const directories = { personal: join(directory, 'personal'), memory: join(directory, 'memory') };
  await mkdir(directories.personal, { mode: 0o700 });
  await mkdir(directories.memory, { mode: 0o700 });
  const runtime = await packageBackupSource(options, { file, directories });
  const replicas = new Map<string, number>();
  function kube(args: string[]) {
    if (args[1] === rawRequest)
    {
      if (args[2] === listServers)
        return Promise.resolve(JSON.stringify(writerList()));
      assert.equal(args[2], watchServer);
      return Promise.resolve(JSON.stringify(completedWriter()));
    }
    if (args[0] === 'scale') {
      replicas.set(args[1]!.replace('deployment/', ''), 0);
      return Promise.resolve('');
    }
    if (args[1] === 'pods') return Promise.resolve(JSON.stringify({ items: [] }));
    if (args[4] === 'json') return Promise.resolve(JSON.stringify({ spec: { replicas: 1 } }));
    return Promise.resolve(String(replicas.get(args[2]!)));
  }
  async function databasePart(destination: string) {
    await writeFile(destination, 'fixture database', { mode: 0o600 });
    return { databases: ['postgres'], lsn: '0/123',
      access: { storeId: 'saved-store', modelId: 'saved-model' } };
  }
  async function filesPart(destination: string) {
    await writeFile(destination, 'fixture files', { mode: 0o600 });
    return { bucket: 'files', objects: [] };
  }
  vi.spyOn(runtime.source, 'kube').mockImplementation(kube);
  const captureDatabase = runtime.source.parts.database;
  runtime.source.parts.database = databasePart;
  if (!captureFiles) runtime.source.parts.files = filesPart;
  async function close() {
    await runtime.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
  onTestFinished(close);
  return { directory: backupDirectory, options, source: runtime.source,
    calls, kube, nats, captureDatabase, keyStorage: { file, directories } };
}

async function saveCurrentMemoryEvidence(test: Awaited<ReturnType<typeof backupFixture>>) {
  // Seed only a member event, so this source has no Memory changes to export.
  const history = { silo: test.options.silo, sequence: 1, events: [] };
  const metadata = Buffer.from(JSON.stringify(history));
  const historyFile = join(test.directory, 'current-memory-events.json');
  await writeFile(historyFile, metadata, { mode: 0o600 });
  const identity = currentMemoryArchiveIdentity(history, metadata);
  const archiveFile = join(test.directory, 'current-member-keys');
  await captureMemberKeys(archiveFile, identity, test.keyStorage.file, test.keyStorage.directories);
}

async function acceptsScheduledBackupForRestore(providerMode: boolean) {
  const test = await backupFixture(true, providerMode, true);
  database.names = [...projectionNames];
  for (const name of ['server', 'web', 'postgres', 'nats', 'openfga', 'computer',
    'objects', 'scanner']) {
    const image = { [name]: `registry.example.test/${name}@sha256:${'a'.repeat(64)}` };
    Object.assign(test.options.images, image);
  }
  async function captureDatabase(destination: string) {
    await writeFile(destination, '-- stopped database dump', { mode: 0o600 });
    return { databases: ['handlers', 'openfga', 'postgres', 'projections'], lsn: '0/123',
      access: { storeId: 'saved-store', modelId: 'saved-model' } };
  }
  test.source.parts.database = captureDatabase;
  const manifest = await captureScheduledBackup(test.options, test.source);
  expect(await showBackup(test.directory, test.options.id)).toEqual(manifest);
  await saveCurrentMemoryEvidence(test);
  const options = { ...test.options, stateDirectory: join(test.directory, 'restore-state'),
    backupKeyFile: test.keyStorage.file, keyDirectories: test.keyStorage.directories };
  await expect(checkPilotBackup(options)).resolves.toMatchObject({ manifest });
}
it.each([false, true])(
  'accepts the scheduled archive with every installed checkpoint for restore (provider=%s)',
  acceptsScheduledBackupForRestore);

const upload = {
  conversationId: 'conv_1', fileId: 'file_1', uploadedBy: 'mem_1', name: 'notes.txt',
  size: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  mime: 'text/plain', objectKey: 'test/conv_1/file_1',
};

async function publishesMatchingUpload() {
  const test = await backupFixture(true, false, true);
  database.fileReferences.push(upload);
  storage.set(upload.objectKey, Buffer.from('abc'));
  const manifest = await captureScheduledBackup(test.options, test.source);
  const archived = await readFile(join(test.directory, test.options.id, 'files'), 'utf8');
  const file = { key: upload.objectKey, byteCount: 3, sha256: upload.sha256, data: 'YWJj' };
  expect(JSON.parse(archived)).toEqual(file);
  expect(await listBackups(test.directory)).toEqual([manifest]);
}

it('copies a stored upload that matches its event in the projection database',
  publishesMatchingUpload);

for (const mismatch of ['object without event', 'event without object', 'wrong object bytes']) {
  it(`refuses publication with ${mismatch}`, async function refusesFilesMismatch() {
    const test = await backupFixture(true, false, true);
    if (mismatch !== 'object without event') database.fileReferences.push(upload);
    if (mismatch === 'object without event') storage.set(upload.objectKey, Buffer.from('abc'));
    if (mismatch === 'wrong object bytes') storage.set(upload.objectKey, Buffer.from('abd'));
    await expect(captureScheduledBackup(test.options, test.source)).rejects.toMatchObject({
      cause: { kind: backupFailure.Scheduled, reason: backupFailure.Parts },
    });
    expect(await listBackups(test.directory)).toEqual([]);
    expect(await readdir(test.directory)).toEqual([]);
    const calls = await readFile(test.calls, 'utf8');
    expect(calls).toContain('scale deployment/server --replicas=1');
  });
}

async function capturesAndRestarts() {
  const test = await backupFixture();
  await captureScheduledBackup(test.options, test.source);
  expect(await listBackups(test.directory)).toHaveLength(1);
  const calls = await readFile(test.calls, 'utf8');
  for (const name of services) {
    expect(calls).toContain(`scale deployment/${name} --replicas=1`);
    expect(calls).toContain(`rollout status deployment/${name} --timeout=60s`);
  }
}
it('captures through the real pause, verify, event and restart adapter', capturesAndRestarts);

/** Refuse an uncertain stop before capturing any data and still bring back all paused writers. */
async function rejectsFailedShutdown()
{
  const test = await backupFixture();
  const secret = 'untrusted-status-must-stay-private';
  const failed = completedWriter();
  const failure = failed.object.status.containerStatuses[0]!.state.terminated;
  failure.exitCode = 1;
  failure.message = secret;

  /** Return the status of the exact container the backup paused. */
  async function failWatch(args: string[])
  {
    if (args[2] === watchServer)
      return JSON.stringify(failed);
    return test.kube(args);
  }
  const probe = vi.spyOn(test.source, 'kube');
  probe.mockImplementation(failWatch);
  const readEvents = vi.spyOn(test.source, 'eventInfo');
  const capture = captureScheduledBackup(test.options, test.source);
  const refusal = { cause: { kind: backupFailure.Scheduled, reason: backupFailure.Pause } };
  const failedBackup = expect(capture);
  await failedBackup.rejects.toMatchObject(refusal);
  const details = expect(capture);
  await details.rejects.not.toThrow(secret);
  assert.equal(readEvents.mock.calls.length, 0);
  assert.deepEqual(await readdir(test.directory), []);
  const commands = await readFile(test.calls, 'utf8');
  for (const name of ['server', 'admin-api', 'worker-dispatcher'])
    assert.ok(commands.includes(`scale deployment/${name} --replicas=1`));
}
it('does not publish a backup after a failed Gateway shutdown', rejectsFailedShutdown);

/** Exercise only the watch protocol here. The capture tests run the real pause and restart. */
async function observeFixture(history: string, live = JSON.stringify(writerList()))
{
  vi.stubEnv('KUBE_NAMESPACE', backupNamespace);
  const queries: string[][] = [];
  function read(args: string[])
  {
    queries.push(args);
    return Promise.resolve(queries.length === 1 ? live : history);
  }
  const confirm = await observeWriterShutdown(read, gatewayWriter);
  assert.deepEqual(queries, [['get', rawRequest, listServers]]);
  await confirm();
  assert.deepEqual(queries[1], ['get', rawRequest, watchServer]);
}

/** Require one continuous history for the original container, ending in the saved receipt. */
async function checksWriterHistory()
{
  const result = completedWriter();
  const deletion = JSON.stringify(result);
  const draining = { type: ExampleWatch.Modified, object: writerList().items[0] };
  const finalStatus = { type: ExampleWatch.Modified, object: result.object };
  const sequence = [JSON.stringify(draining), JSON.stringify(finalStatus), deletion];
  await observeFixture(sequence.join('\n') + '\n');

  const expired = JSON.stringify({ type: ExampleWatch.Error, object: { code: 410 } });
  await assert.rejects(observeFixture(expired));
  await assert.rejects(observeFixture(''));
  await assert.rejects(observeFixture(JSON.stringify(finalStatus)));
  await assert.rejects(observeFixture(`${deletion}\n${expired}`));
  await assert.rejects(observeFixture(`${deletion}\n${deletion}`));
  await assert.rejects(observeFixture(`${deletion}\nmalformed`));

  const wrongPod = completedWriter();
  wrongPod.object.metadata.uid = 'replacement';
  await assert.rejects(observeFixture(JSON.stringify(wrongPod)));
  const running = completedWriter(ExamplePhase.Running);
  await assert.rejects(observeFixture(JSON.stringify(running)));
  const wrongContainer = completedWriter();
  wrongContainer.object.status.containerStatuses[0]!.containerID = 'replacement';
  await assert.rejects(observeFixture(JSON.stringify(wrongContainer)));
  const restart = completedWriter();
  restart.object.status.containerStatuses[0]!.restartCount++;
  await assert.rejects(observeFixture(JSON.stringify(restart)));

  const status = result.object.status.containerStatuses[0]!;
  status.state.terminated.message = '';
  await assert.rejects(observeFixture(JSON.stringify(result)));
  const killed = completedWriter();
  killed.object.status.containerStatuses[0]!.state.terminated.signal = 9;
  await assert.rejects(observeFixture(JSON.stringify(killed)));
  const absent = JSON.stringify({ metadata: { resourceVersion: '731' }, items: [] });
  await assert.rejects(observeFixture(deletion, absent));
  const duplicate = writerList();
  duplicate.items.push(duplicate.items[0]!);
  await assert.rejects(observeFixture(deletion, JSON.stringify(duplicate)));
}
it('requires a continuous watch on one Pod and a clean exit from the original writer',
  checksWriterHistory);

async function restoresPermissionReplicas()
{
  const test = await backupFixture();
  const settings = 'admin-api';
  const target = 'deployment/admin-api';
  const scale = ['scale', target, '--replicas=0', '--current-replicas=3'];
  async function readDeployment(args: string[])
  {
    if (args[2] === settings && args[4] === responseFormat)
      return JSON.stringify({ spec: { replicas: 3 } });
    return test.kube(args);
  }
  const probe = vi.spyOn(test.source, 'kube');
  probe.mockImplementation(readDeployment);
  await captureScheduledBackup(test.options, test.source);
  const queries = expect(probe);
  queries.toHaveBeenCalledWith(scale);
  const calls = await readFile(test.calls, 'utf8');
  assert.ok(calls.includes('scale deployment/admin-api --replicas=3'));
  assert.ok(calls.includes('rollout status deployment/admin-api --timeout=60s'));
}
it('pauses every setter and restores the Admin API replica count', restoresPermissionReplicas);

for (const reader of ['projection', 'handler'] as const) {
  async function waitsForReader() {
    const test = await backupFixture();
    const started = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const filesPart = test.source.parts.files;
    async function captureFiles(destination: string) {
      const details = await filesPart(destination);
      // Hold this checkpoint reader open during the final verification.
      database.heldDisconnect = { reader, started: started.resolve, released: released.promise };
      return details;
    }
    test.source.parts.files = captureFiles;
    const pending = captureScheduledBackup(test.options, test.source);
    async function finishedBeforeDisconnect() {
      await pending;
      throw new Error('The backup finished before starting the checkpoint disconnect');
    }
    const finished = finishedBeforeDisconnect();
    await Promise.race([started.promise, finished]);
    await new Promise<void>(function allowDatabaseRead(resolve) {
      setImmediate(resolve);
    });
    const countedWhileHeld = database.countedWhileHeld;
    released.resolve();
    const manifest = await pending;
    expect(countedWhileHeld).toBe(false);
    expect(database.activeReaders.size).toBe(0);
    expect(await listBackups(test.directory)).toEqual([manifest]);
  }
  it(`waits for the ${reader} checkpoint reader to disconnect before counting clients`, waitsForReader);
}

for (const brokenPart of [false, true]) {
  it(`retains maintenance after accepted scales with unavailable replacements (part=${brokenPart})`,
    async function unavailableReplacements() {
      const test = await backupFixture(false);
      function failPart() {
        return Promise.reject(new Error('broken part'));
      }
      if (brokenPart) test.source.parts.files = failPart;
      await expect(captureScheduledBackup(test.options, test.source))
        .rejects.toThrow('Maintenance remains active; services could not restart');
      expect(await listBackups(test.directory)).toEqual([]);
      expect(await readFile(join(test.directory, '.lock'), 'utf8')).toContain('adapter-backup');
      const calls = await readFile(test.calls, 'utf8');
      for (const name of services) {
        expect(calls).toContain(`scale deployment/${name} --replicas=1`);
        expect(calls).toContain(`rollout status deployment/${name} --timeout=60s`);
      }
    });
}

/** Vary one observation at a time while keeping a valid backup everywhere else. */
const ChangedObservation = {
  Replicas: 'replicas',
  Pods: 'pods',
  Deployment: 'deployment',
  Created: 'created',
  FirstSequence: 'first_seq',
  LastSequence: 'last_seq',
  Messages: 'messages',
  Clients: 'clients',
  Descriptor: 'descriptor',
} as const;

const violations = [...Object.values(ChangedObservation), ...projectionNames] as const;
for (const violation of violations) {
  it(`refuses an otherwise valid capture with ${violation} changed and recovers`,
    async function refusesViolation()
    {
      const test = await backupFixture();
      const originalInfo = test.source.eventInfo.bind(test.source);
      let infoReads = 0;
      const dispatcher = 'worker-dispatcher';
      const podResource = 'pods';
      const selector = 'jsonpath=';
      const changedDescriptor = violation === ChangedObservation.Descriptor;

      async function eventInfo()
      {
        const info = await originalInfo();
        infoReads += 1;
        if (infoReads === 1)
          return info;
        if (violation === ChangedObservation.Created)
          info.created = '2020-01-01T00:00:00Z';
        if (violation === ChangedObservation.FirstSequence)
          info.state.first_seq += 1;
        if (violation === ChangedObservation.LastSequence)
          info.state.last_seq += 1;
        if (violation === ChangedObservation.Messages)
          info.state.messages += 1;
        return info;
      }
      async function kube(args: string[])
      {
        if (violation === ChangedObservation.Replicas &&
            args[2] === dispatcher && args[4] === responseFormat)
        {
          return JSON.stringify({ spec: { replicas: 2 } });
        }
        if (violation === ChangedObservation.Pods && args[1] === podResource)
          return '{"items":[{}]}';
        if (violation === ChangedObservation.Deployment && args[4]?.startsWith(selector))
          return '1';
        return test.kube(args);
      }
      if (projectionNames.includes(violation))
        database.behind = violation;
      if (violation === ChangedObservation.Clients)
        database.clients = '1';
      const kubeProbe = vi.spyOn(test.source, 'kube');
      kubeProbe.mockImplementation(kube);
      const infoProbe = vi.spyOn(test.source, 'eventInfo');
      infoProbe.mockImplementation(eventInfo);
      if (changedDescriptor)
      {
        const capture = test.source.parts.events;
        async function movedDescriptor(destination: string)
        {
          await test.nats.seed([event('later-event')]);
          return capture(destination);
        }
        test.source.parts.events = movedDescriptor;
      }
      const capture = captureScheduledBackup(test.options, test.source);
      const stage = changedDescriptor ? backupFailure.Parts : backupFailure.Pause;
      await expect(capture).rejects.toMatchObject({
        message: 'Scheduled backup failed',
        cause: { kind: backupFailure.Scheduled, reason: stage },
      });
      if (projectionNames.includes(violation)) {
        expect(kubeProbe.mock.calls).not.toContainEqual(
          [['scale', 'deployment/worker-members', '--replicas=0', '--current-replicas=1']]);
      }
      expect(await listBackups(test.directory)).toEqual([]);
      expect(await readdir(test.directory)).not.toContain('.lock');
      const calls = await readFile(test.calls, 'utf8');
      expect(calls).toContain('scale deployment/server --replicas=1');
      expect(calls).toContain('rollout status deployment/server --timeout=60s');
    });
}

for (const providerMode of [false, true]) {
  async function pausesAndResumesRoutineProjection() {
    const test = await backupFixture(true, providerMode);
    const command = vi.spyOn(test.source, 'kube');
    await test.source.pause();
    expect(command).toHaveBeenCalledWith([
      'scale', 'deployment/worker-routines', '--replicas=0', '--current-replicas=1',
    ]);
    await test.source.resume();
    const calls = await readFile(test.calls, 'utf8');
    expect(calls).toContain('scale deployment/worker-routines --replicas=1');
  }
  const mode = providerMode ? 'provider' : 'stand-in';
  it(`${mode} backups pause and resume the routines projection`,
    pausesAndResumesRoutineProjection);
}

async function refusesLaggingProviderProjection() {
  const test = await backupFixture(true, true);
  database.behind = routines.name;
  await expect(test.source.pause()).rejects.toThrow('Backup deadline');
  const command = vi.spyOn(test.source, 'kube');
  expect(command).not.toHaveBeenCalledWith([
    'scale', 'deployment/worker-routines', '--replicas=0', '--current-replicas=1',
  ]);
}
it('provider backups wait for the routines checkpoint before stopping its reader',
  refusesLaggingProviderProjection);

async function keepsMemorySearchTextInDatabaseBackup() {
  const test = await backupFixture();
  vi.stubEnv('OPENFGA_STORE_ID', 'saved-store');
  vi.stubEnv('OPENFGA_MODEL_ID', 'saved-model');
  const fact = 'synthetic text stored for Memory search';
  const dump = `COPY opencrane_memory.memory_facts (search_text) FROM stdin;\n${fact}\n\\.\n`;
  function runKube(args: string[]) {
    if (args[0] !== 'exec') {
      return test.kube(args);
    }
    expect(args).toEqual(['exec', 'postgres-0', '--', 'pg_dumpall', '-U', 'postgres',
      '--no-role-passwords', '--no-password']);
    return Promise.resolve(dump);
  }
  vi.spyOn(test.source, 'kube').mockImplementation(runKube);
  test.source.parts.database = test.captureDatabase;
  await captureScheduledBackup(test.options, test.source);
  const archived = join(test.directory, test.options.id, 'database');
  expect(await readFile(archived, 'utf8')).toContain(fact);
}
it('includes readable Memory search text in the database backup',
  keepsMemorySearchTextInDatabaseBackup);
