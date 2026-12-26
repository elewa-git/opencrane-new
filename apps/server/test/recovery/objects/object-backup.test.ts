/** @file Check that backup and recovery preserve the original file references. */

import assert from 'node:assert/strict';
import {
  createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID,
} from 'node:crypto';
import {
  chmod, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile,
} from 'node:fs/promises';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { AssumeRoleProvider } from 'minio/dist/esm/AssumeRoleProvider.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { storageClient } from '@opencrane/files-storage';
import { natsFixture } from '@opencrane/event-store/testing';
import { envelope } from '@opencrane/event-store/model-event';

import { collectEventBackup } from '../../../../../infra/package/event-backup.ts';
import { readBackupObject } from '../../../../../infra/package/event-restore.ts';
import { stalledStorage } from '../../support/recovery/stalled-storage.ts';
import { collectObjectBackup } from '../../../../../infra/package/object-backup.ts';
import { uploadServices } from '../../support/uploads/upload-services.ts';
import { MessageField } from '../../conversations/examples.ts';

/** Select a single fault in the event log, storage or local backup directory. */
const BackupFault = {
  None: '',
  ForeignAddress: 'foreign-address',
  WrongCount: 'wrong-count',
  WrongHash: 'wrong-hash',
  ForeignSubject: 'foreign-subject',
  Duplicate: 'duplicate',
  ObjectLimit: 'object-limit',
  MixedAttempt: 'mixed-attempt',
  WrongSilo: 'wrong-silo',
  ActiveWriters: 'active-writers',
  CorruptArchive: 'corrupt-archive',
  Denied: 'denied',
  Truncated: 'truncated',
  ChangedBytes: 'changed-bytes',
  ChangedLog: 'changed-log',
  ChangedArchive: 'changed-archive',
  Cancelled: 'cancelled',
  LateError: 'late-error',
  Timeout: 'timeout',
  OverObjectLimit: 'over-object-limit',
  ByteLimit: 'byte-limit',
  OversizeLimit: 'oversize-limit',
  OverlongLimit: 'overlong-limit',
  Existing: 'existing',
  Symlink: 'symlink',
  UnsafeParent: 'unsafe-parent',
  Relative: 'relative',
  AncestorSymlink: 'ancestor-symlink',
  Missing: 'missing',
  Public: 'public',
  Short: 'short',
  Long: 'long',
  Nonce: 'nonce',
  Tag: 'tag',
  Ciphertext: 'ciphertext',
  Identity: 'identity',
  Hash: 'hash',
  Key: 'key',
  Headers: 'headers',
  ErrorLarge: 'error-large',
  ErrorEndless: 'error-endless',
  RegionLarge: 'region-large',
  RegionEndless: 'region-endless',
} as const;

type Fault = typeof BackupFault[keyof typeof BackupFault];

let services: Awaited<ReturnType<typeof uploadServices>>;

/** Start isolated object storage for the test installation. */
async function startServices()
{
  services = await uploadServices();
}

/** Release the storage and scanner after the final backup. */
async function stopServices()
{
  await services.close();
}
beforeAll(startServices, 180_000);
afterAll(stopServices);

/** Calculate the expected file checksum independently of the backup code. */
function digest(bytes: Buffer)
{
  const hash = createHash('sha256');
  hash.update(bytes);
  return hash.digest('hex');
}

/** Set up a source upload and a disposable target for one backup attempt. */
async function fixture(fault: Fault = BackupFault.None)
{
  const source = await natsFixture();
  onTestFinished(source.close);
  const target = await natsFixture({ provision: false });
  onTestFinished(target.close);
  const directory = await mkdtemp(join(tmpdir(), 'object-backup-'));

  /** Delete only this test’s temporary archive and key. */
  async function cleanDirectory()
  {
    await rm(directory, { recursive: true, force: true });
  }
  onTestFinished(cleanDirectory);
  const backupKeyFile = join(directory, 'backup-key');
  await writeFile(backupKeyFile, randomBytes(32), { mode: 0o600 });
  const archiveDirectory = join(directory, 'events');
  const destination = join(directory, 'objects');
  const conversationId = randomUUID();
  const bytes = Buffer.from('private-object-canary');
  const data = {
    conversationId, fileId: 'file-one', uploadedBy: 'member', name: 'private-name.txt',
    size: bytes.length, sha256: digest(bytes), mime: 'text/plain',
    objectKey: `test/${conversationId}/file-one/${digest(bytes)}`,
  };
  if (fault === BackupFault.ForeignAddress)
    data.objectKey = 'foreign/conversation/file/hash';
  if (fault === BackupFault.WrongCount)
    data.size++;
  if (fault === BackupFault.WrongHash)
    data.sha256 = 'a'.repeat(64);
  if (fault === BackupFault.WrongHash) {
    data.objectKey = `test/${conversationId}/file-one/${data.sha256}`;
  }
  const uploaded = envelope('test', `conversation-${conversationId}`, 'file.uploaded', data);
  uploaded.principal = { id: 'member', kind: MessageField.Human };
  if (fault === BackupFault.ForeignSubject)
    uploaded.subject = 'conversation-foreign';
  const published = await source.connection.request(
    `ev.conversation.${uploaded.subject.slice('conversation-'.length)}`, JSON.stringify(uploaded));
  const savedPosition = z.object({ seq: z.number() });
  const receipt = savedPosition.parse(published.json());
  assert.equal(receipt.seq, 1);

  /** Capture the source event log before copying its referenced files. */
  async function archive()
  {
    await collectEventBackup(source.connection,
      { silo: 'test', attempt: 'copy', destination: archiveDirectory });
  }
  const options = {
    directory: archiveDirectory, destination, silo: 'test', attempt: 'copy',
    writersStopped: true, disposable: true, backupKeyFile,
  };

  /** Remove all storage interceptors after the attempt. */
  function restoreMocks()
  {
    vi.restoreAllMocks();
  }
  onTestFinished(restoreMocks);

  /** Back up only the objects named by the saved events. */
  async function capture()
  {
    await collectObjectBackup(source.connection, target.connection, services.objects, options);
  }
  return { source, target, directory, destination, data, uploaded, bytes, archive, options, capture };
}

/** Compare the public failure without exposing the original storage error. */
async function expectRefused(capture: Promise<void>)
{
  const result = expect(capture);
  await result.rejects.toEqual(new Error('Object backup refused'));
}

async function refusesMissingObject()
{
  const setup = await fixture();
  await setup.archive();
  await expectRefused(setup.capture());
  const readdirCheck = expect(await readdir(setup.directory));
  readdirCheck.toEqual(['backup-key', 'events']);
}
it('refuses completion when an archived upload has no object', refusesMissingObject);

const objectDescriptor = z.object({
  silo: z.string(), attempt: z.string(), eventArchiveSha256: z.string(),
  eventDescriptorSha256: z.string(),
  objects: z.array(z.object({ identity: z.string(), byteCount: z.number(), sha256: z.string() })),
});

/** Require a file entry before asking the restore path to read it. */
function firstObject(description: string)
{
  const descriptor = objectDescriptor.parse(JSON.parse(description));
  const entry = descriptor.objects[0];
  assert.ok(entry);
  return entry;
}

/** Read the backup format independently of the restore implementation. */
function decryptObject(bytes: Buffer, key: Buffer, associatedData?: Buffer)
{
  const nonce = bytes.subarray(0, 12);
  const ciphertext = bytes.subarray(12, bytes.length - 16);
  const tag = bytes.subarray(bytes.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  if (associatedData)
    decipher.setAAD(associatedData);
  decipher.setAuthTag(tag);
  const plaintext = decipher.update(ciphertext);
  const final = decipher.final();
  return Buffer.concat([plaintext, final]);
}

async function checksEncryptedFormat()
{
  const setup = await fixture();
  await services.objects.putObject('files', setup.data.objectKey, setup.bytes);
  await setup.archive();
  await setup.capture();
  const description = await readFile(join(setup.destination, 'descriptor.json'), 'utf8');
  const entry = firstObject(description);
  const bytes = await readFile(join(setup.destination, entry.identity));
  const key = await readFile(setup.options.backupKeyFile);
  const requiredData = Buffer.from(JSON.stringify([entry.identity, entry.sha256]));
  const decryptObjectCheck = expect(decryptObject(bytes, key, requiredData));
  decryptObjectCheck.toEqual(setup.bytes);

  /** Check that the saved bytes require the associated data. */
  function withoutAssociatedData()
  {
    return decryptObject(bytes, key);
  }

  /** Require the exact file checksum in the saved identity. */
  function withoutContentHash()
  {
    const identityOnly = Buffer.from(JSON.stringify([entry.identity]));
    return decryptObject(bytes, key, identityOnly);
  }
  assert.throws(withoutAssociatedData);
  assert.throws(withoutContentHash);
}
it('uses AES-256-GCM with the object identity and content hash', checksEncryptedFormat);

async function refusesAuthenticatedWrongChecksum()
{
  const setup = await fixture();
  const reference = { identity: 'a'.repeat(64), sha256: digest(setup.bytes),
    byteCount: setup.bytes.length };
  const plaintext = Buffer.alloc(reference.byteCount, 65);
  assert.notEqual(digest(plaintext), reference.sha256);
  const key = await readFile(setup.options.backupKeyFile);
  const nonce = randomBytes(12);
  const associatedData = Buffer.from(JSON.stringify([reference.identity, reference.sha256]));
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(associatedData);
  const ciphertext = cipher.update(plaintext);
  const final = cipher.final();
  const encrypted = Buffer.concat([nonce, ciphertext, final, cipher.getAuthTag()]);
  const decryptObjectCheck = expect(decryptObject(encrypted, key, associatedData));
  decryptObjectCheck.toEqual(plaintext);
  await writeFile(join(setup.directory, reference.identity), encrypted, { mode: 0o600 });

  /** Attempt to read the deliberately changed backup file. */
  function restore()
  {
    return readBackupObject(setup.directory, setup.options.backupKeyFile, reference);
  }
  const restored = expect(restore);
  restored.toThrow('Object restore refused');
}
it('refuses authenticated plaintext with the wrong checksum', refusesAuthenticatedWrongChecksum);

async function savesReferencedBytes()
{
  const setup = await fixture();
  const expected = new Map<string, Buffer>();
  for (let index = 0; index < 3; index++) {
    let bytes = Buffer.from(`private bytes ${index}`);
    if (index === 2) {
      bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAA' +
        'AAC0lEQVR42mP8/x8AAwMCAO+aO1sAAAAASUVORK5CYII=', 'base64');
    }
    let conversationId: string = setup.data.conversationId;
    if (index === 2)
      conversationId = 'second-conversation';
    const fileId = `file-${index}`;
    const data = { ...setup.data, conversationId, fileId, size: bytes.length,
      sha256: digest(bytes), objectKey: `test/${conversationId}/${fileId}/${digest(bytes)}` };
    const screenshot = { computerId: 'computer', generation: 1,
      capturedAt: '2026-10-01T00:00:00Z', width: 1, height: 1 };
    let uploadData: EventPayload = data;
    if (index === 2)
      uploadData = { ...data, mime: 'image/png', screenshot };
    const uploaded = envelope('test', `conversation-${conversationId}`, 'file.uploaded', uploadData);
    uploaded.principal = { id: 'member', kind: MessageField.Human };
    await setup.source.connection.request(`ev.conversation.${conversationId}`,
      JSON.stringify(uploaded));
    await services.objects.putObject('files', data.objectKey, bytes);
    expected.set(digest(bytes), bytes);
  }
  await services.objects.putObject('files', setup.data.objectKey, setup.bytes);
  expected.set(digest(setup.bytes), setup.bytes);
  const delivered = envelope('test', `conversation-${setup.data.conversationId}`, 'file.delivered', {
    conversationId: setup.data.conversationId, fileId: setup.data.fileId,
    computerId: 'computer', sha256: setup.data.sha256,
  });
  await setup.source.connection.request(`ev.conversation.${setup.data.conversationId}`,
    JSON.stringify(delivered));
  const duplicate = { ...setup.uploaded, id: randomUUID(), commandId: randomUUID() };
  await setup.source.connection.request(`ev.conversation.${setup.data.conversationId}`,
    JSON.stringify(duplicate));
  await services.objects.putObject('files', 'unreferenced-garbage', Buffer.from('ignored'));
  await setup.archive();
  await setup.capture();
  const description = await readFile(join(setup.destination, 'descriptor.json'), 'utf8');
  const descriptor = objectDescriptor.parse(JSON.parse(description));
  const descriptorCheck = expect(descriptor);
  descriptorCheck.toMatchObject({ silo: 'test', attempt: 'copy' });
  assert.equal(descriptor.eventArchiveSha256, digest(await readFile(join(setup.options.directory,
    'events.snapshot'))));
  assert.equal(descriptor.eventDescriptorSha256, digest(await readFile(join(setup.options.directory,
    'descriptor.json'))));
  assert.equal(descriptor.objects.length, 4);
  const nonces = new Set<string>();
  for (const entry of descriptor.objects) {
    assert.match(entry.identity, /^[a-f0-9]{64}$/);
    const bytes = await readFile(join(setup.destination, entry.identity));
    const nonce = bytes.subarray(0, 12);
    nonces.add(nonce.toString('hex'));
    const original = expected.get(entry.sha256);
    assert.ok(original);
    assert.notDeepEqual(bytes, original);
    assert.equal(bytes.includes(original), false);
    assert.equal(bytes.length, entry.byteCount + 28);
    const restored = readBackupObject(setup.destination, setup.options.backupKeyFile, entry);
    assert.deepEqual(restored, original);
  }
  assert.equal(nonces.size, 4);
  assert.ok(!description.includes(setup.options.backupKeyFile));
  assert.doesNotMatch(description, /private|conversation|objectKey|screenshot/);
  assert.equal((await stat(setup.destination)).mode & 0o777, 0o700);
  for (const name of await readdir(setup.destination)) {
    assert.equal((await stat(join(setup.destination, name))).mode & 0o777, 0o600);
  }
  assert.equal((await readdir(setup.destination)).length, 5);
}
it('keeps delivered files, two conversations and a screenshot, without garbage', savesReferencedBytes);

const faults = [BackupFault.Denied, BackupFault.Truncated, BackupFault.ChangedBytes,
  BackupFault.WrongCount, BackupFault.WrongHash,
  BackupFault.ForeignAddress, BackupFault.ForeignSubject, BackupFault.Duplicate,
    BackupFault.MixedAttempt, BackupFault.ChangedLog,
  BackupFault.ChangedArchive, BackupFault.CorruptArchive, BackupFault.Cancelled, BackupFault.LateError,
    BackupFault.Timeout, BackupFault.ActiveWriters,
  BackupFault.ObjectLimit, BackupFault.ByteLimit, BackupFault.OversizeLimit, BackupFault.OverlongLimit,
    BackupFault.OverObjectLimit,
  BackupFault.WrongSilo] as const;
async function refusesFault(fault: typeof faults[number])
{
  const setup = await fixture(fault);
  await services.objects.putObject('files', setup.data.objectKey, setup.bytes);
  if (fault === BackupFault.Duplicate || fault === BackupFault.ObjectLimit) {
    const data = { ...setup.data, size: setup.data.size + 1 };
    if (fault === BackupFault.ObjectLimit) {
      data.size = setup.bytes.length;
      data.fileId = 'second';
      data.objectKey = `test/${data.conversationId}/second/${data.sha256}`;
      await services.objects.putObject('files', data.objectKey, setup.bytes);
    }
    const duplicate = { ...setup.uploaded, id: randomUUID(), commandId: randomUUID(), data };
    await setup.source.connection.request(`ev.conversation.${data.conversationId}`,
      JSON.stringify(duplicate));
  }
  await setup.archive();
  const controller = new AbortController();
  const options = { ...setup.options, signal: controller.signal };
  if (fault === BackupFault.MixedAttempt)
    options.attempt = 'different';
  if (fault === BackupFault.WrongSilo)
    options.silo = 'foreign';
  if (fault === BackupFault.ActiveWriters)
    options.writersStopped = false;
  if (fault === BackupFault.CorruptArchive) {
    await writeFile(join(options.directory, 'events.snapshot'), 'private corruption');
  }
  let objects = services.objects;
  if (fault === BackupFault.Denied) {
    const signed = await services.client.presignedGetObject('files', setup.data.objectKey);
    const endpoint = new URL(signed).origin;
    const policy = { Version: '2012-10-17', Statement: [{ Effect: 'Allow',
      Action: ['s3:GetObject'], Resource: ['arn:aws:s3:::files/another-object'] }] };
    const provider = new AssumeRoleProvider({ stsEndpoint: endpoint, accessKey: 'upload-test',
      secretKey: 'disposable-upload-test', durationSeconds: 900, policy: JSON.stringify(policy) });
    const lease = await provider.getCredentials();
    const leaseFile = join(setup.directory, 'lease');
    await writeFile(leaseFile, JSON.stringify({ ...lease, expiresAt: Date.now() + 840_000 }),
      { mode: 0o600 });
    objects = storageClient(endpoint, leaseFile);
  }
  if (fault === BackupFault.Truncated || fault === BackupFault.ChangedBytes) {
    let bytes = Buffer.alloc(setup.bytes.length, 65);
    if (fault === BackupFault.Truncated)
      bytes = setup.bytes.subarray(0, -1);
    await services.objects.putObject('files', setup.data.objectKey, bytes);
  }
  const getObject = objects.getObject.bind(objects);

  /** Change one input while the archive is downloading from storage. */
  async function intercept(bucket: string, address: string)
  {
    const response = await getObject(bucket, address);
    if (fault === BackupFault.ChangedLog) {
      const added = { ...setup.uploaded, id: randomUUID(), commandId: randomUUID() };
      await setup.source.connection.request(`ev.conversation.${setup.data.conversationId}`,
        JSON.stringify(added));
    }
    if (fault === BackupFault.ChangedArchive) {
      await writeFile(join(options.directory, 'events.snapshot'), 'private corruption');
    }
    if (fault === BackupFault.Cancelled)
      controller.abort();
    if (fault === BackupFault.LateError || fault === BackupFault.Timeout) {
      response.destroy();

      /** Send the original bytes before ending the download with a failure. */
      async function* interrupted()
      {
        yield setup.bytes;

        /** Delay the error beyond the test’s download limit. */
        function pause(resolve: () => void)
        {
          setTimeout(resolve, 500);
        }
        if (fault === BackupFault.Timeout)
          await new Promise<void>(pause);
        throw new Error('private diagnostic, private-name.txt, private-object-canary');
      }
      return Readable.from(interrupted());
    }
    return response;
  }
  const download = vi.spyOn(objects, 'getObject');
  download.mockImplementation(intercept);
  let maxObjects = 1_000;
  let maxBytes = 64 * 1024 * 1024;
  let timeoutMs = 60_000;
  if (fault === BackupFault.ObjectLimit)
    maxObjects = 1;
  if (fault === BackupFault.OverObjectLimit)
    maxObjects++;
  if (fault === BackupFault.ByteLimit)
    maxBytes = 1;
  if (fault === BackupFault.OversizeLimit)
    maxBytes++;
  if (fault === BackupFault.OverlongLimit)
    timeoutMs++;
  if (fault === BackupFault.Timeout)
    timeoutMs = 300;
  const limits = { ...options, maxObjects, maxBytes, timeoutMs };
  await expectRefused(collectObjectBackup(setup.source.connection, setup.target.connection,
    objects, limits));
  if (fault === BackupFault.LateError || fault === BackupFault.Timeout)
    assert.ok(download.mock.calls.length > 0);
  if (fault === BackupFault.Denied)
    await rm(join(setup.directory, 'lease'));
  const readdirCheck = expect(await readdir(setup.directory));
  readdirCheck.toEqual(['backup-key', 'events']);
}
it.each(faults)('refuses %s without publishing a descriptor', refusesFault);

const destinations = [BackupFault.Existing, BackupFault.Symlink, BackupFault.UnsafeParent,
  BackupFault.Relative, BackupFault.AncestorSymlink] as const;
async function refusesDestination(fault: typeof destinations[number])
{
  const setup = await fixture();
  await setup.archive();
  const sentinel = join(setup.directory, 'keep');
  await writeFile(sentinel, 'keep');
  if (fault === BackupFault.Existing)
    await writeFile(setup.destination, 'keep');
  if (fault === BackupFault.Symlink)
    await symlink(sentinel, setup.destination);
  if (fault === BackupFault.UnsafeParent)
    await chmod(setup.directory, 0o755);
  if (fault === BackupFault.Relative)
    setup.options.destination = 'unsafe-relative-output';
  if (fault === BackupFault.AncestorSymlink) {
    const alias = join(setup.directory, 'alias');
    await symlink(setup.directory, alias);
    setup.options.destination = join(alias, 'output');
  }
  await expectRefused(setup.capture());
  assert.equal(await readFile(sentinel, 'utf8'), 'keep');
  if (fault === BackupFault.Existing || fault === BackupFault.Symlink) {
    assert.equal(await readFile(setup.destination, 'utf8'), 'keep');
  }
}
it.each(destinations)('preserves foreign output at a %s destination', refusesDestination);

const keyFaults = [BackupFault.Missing, BackupFault.Public, BackupFault.Short, BackupFault.Long,
  BackupFault.Symlink] as const;
async function refusesKey(fault: typeof keyFaults[number])
{
  const setup = await fixture();
  await services.objects.putObject('files', setup.data.objectKey, setup.bytes);
  await setup.archive();
  const keyFile = setup.options.backupKeyFile;
  if (fault === BackupFault.Missing)
    await rm(keyFile);
  if (fault === BackupFault.Public)
    await chmod(keyFile, 0o644);
  if (fault === BackupFault.Short)
    await writeFile(keyFile, randomBytes(31));
  if (fault === BackupFault.Long)
    await writeFile(keyFile, randomBytes(33));
  if (fault === BackupFault.Symlink) {
    setup.options.backupKeyFile = join(setup.directory, 'alias');
    await symlink(keyFile, setup.options.backupKeyFile);
  }
  await expectRefused(setup.capture());
  const output = expect(stat(setup.destination));
  await output.rejects.toMatchObject({ code: 'ENOENT' });
}
it.each(keyFaults)('refuses a %s backup key before capture', refusesKey);

const encryptedFaults = [BackupFault.Ciphertext, BackupFault.Nonce, BackupFault.Tag,
  BackupFault.Identity, BackupFault.Hash, BackupFault.Key] as const;
async function refusesEncryptedChange(fault: typeof encryptedFaults[number])
{
  const setup = await fixture();
  await services.objects.putObject('files', setup.data.objectKey, setup.bytes);
  await setup.archive();
  await setup.capture();
  const description = await readFile(join(setup.destination, 'descriptor.json'), 'utf8');
  const entry = firstObject(description);
  const file = join(setup.destination, entry.identity);
  const bytes = await readFile(file);
  let offset = 12;
  if (fault === BackupFault.Nonce)
    offset = 0;
  if (fault === BackupFault.Tag)
    offset = bytes.length - 1;
  if (fault === BackupFault.Ciphertext || fault === BackupFault.Nonce || fault === BackupFault.Tag) {
    const originalByte = bytes[offset];
    assert.ok(originalByte !== undefined);
    bytes[offset] = originalByte ^ 1;
    await writeFile(file, bytes);
  }
  if (fault === BackupFault.Identity) {
    entry.identity = 'b'.repeat(64);
    await writeFile(join(setup.destination, entry.identity), bytes, { mode: 0o600 });
  }
  if (fault === BackupFault.Hash)
    entry.sha256 = 'b'.repeat(64);
  if (fault === BackupFault.Key)
    await writeFile(setup.options.backupKeyFile, randomBytes(32));

  /** Attempt to read the deliberately changed backup file. */
  function restore()
  {
    return readBackupObject(setup.destination, setup.options.backupKeyFile, entry);
  }
  const restored = expect(restore);
  restored.toThrow('Object restore refused');
}
it.each(encryptedFaults)('refuses changed encrypted %s without returning bytes',
  refusesEncryptedChange);

const transportFaults = [BackupFault.Headers, BackupFault.ErrorLarge, BackupFault.ErrorEndless,
  BackupFault.RegionLarge,
  BackupFault.RegionEndless] as const;
async function closesFailedRequest(fault: typeof transportFaults[number])
{
  const setup = await fixture();
  await setup.archive();
  const storage = await stalledStorage(fault);
  onTestFinished(storage.close);
  const options = { ...setup.options, timeoutMs: 1_000 };
  const started = performance.now();
  await expectRefused(collectObjectBackup(setup.source.connection, setup.target.connection,
    storage.client, options));
  const deadline = { timeout: 500 };
  const closed = expect.poll(storage.closed, deadline);
  await closed.toBe(true);
  assert.ok(performance.now() - started < 1_500);
  assert.ok(storage.requests() > 0);
  const output = expect(stat(setup.destination));
  await output.rejects.toMatchObject({ code: 'ENOENT' });
}
it.each(transportFaults)('closes %s requests and removes incomplete output', closesFailedRequest);
