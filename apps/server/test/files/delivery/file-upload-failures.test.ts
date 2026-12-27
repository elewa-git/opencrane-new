import { once } from 'node:events';
import { z } from 'zod';
import { createServer } from 'node:net';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz-fixture';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { connectMemberFeed, pgDb } from '@opencrane/projections-database/postgres';
import { conversations } from '@opencrane/projections-conversations-feed';
import { files } from '@opencrane/projections-files';
import { members } from '@opencrane/projections-people-members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { Client } from 'minio/dist/esm/minio.mjs';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { chatDisplayData } from '@opencrane/conversations-history-public/display';
import { sha256Hex, sha256HexOfJson } from '@opencrane/events-digest';
import { publishArtifacts } from '../../../src/files/artifacts.ts';
import { fileCommand } from '@opencrane/files-submission/commands';
import { FileRefusal, FileUnavailable } from '@opencrane/files/refusals';
import { uploadFile } from '../../../src/files/inspection/upload.ts';
import type { FileOptions } from '../../../src/files/routes.types.ts';
import { scanFile as scanDaemon } from '../../support/uploads/clamd.ts';
import { scanFile } from '@opencrane/files-scanning';
import { buildServer } from '../../../src/server.ts';
import { refusalReasons, refusedFile } from '../../support/requests/refused-files.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

const config = { ...testAuthConfig(), expectedOrgId: 'org' };
const bytes = Buffer.from('Meeting at ten.');
const logRecord = z.record(z.string(), z.unknown());
let options: FileOptions;
let app: ReturnType<typeof buildServer>;
const cleanup: (() => Promise<unknown>)[] = [];
let runner: ProjectionRunner;

async function cleanScan() {
  await Promise.resolve();
  function validate() {
    return 'clean' as const;
  }
  return validate;
}

async function seedUploadHistory(
  store: EventStore,
  auth: ReturnType<typeof memberAuthorisation>,
  db: ReturnType<typeof pgDb>,
) {
  const invitedMember = {
    memberId: 'alice', invitationId: 'invite', email: 'a@example.test', role: 'member',
    invitedBy: 'owner', invitedIdentity: { issuer: config.issuerUrl, sub: 'alice' },
  };
  const joinedMember = {
    memberId: 'alice', invitationId: 'invite', email: 'a@example.test', role: 'member',
    displayName: 'Alice',
  };
  const personalAssistant = { assistantId: 'assistant', ownerId: 'alice', kind: 'personal' };
  const conversation = {
    conversationId: 'conversation', assistantId: 'assistant', createdBy: 'alice',
    mode: 'agent_session',
  };
  const events = [
    envelope('test', 'member-alice', 'member.invited', invitedMember),
    envelope('test', 'member-alice', 'member.joined', joinedMember),
    envelope('test', 'assistant-assistant', 'assistant.created', personalAssistant),
    envelope('test', 'conversation-conversation', 'conversation.created', conversation),
  ];
  let memberSequence = 0;
  for (const event of events) {
    event.principal = { id: 'alice', kind: 'human' };
    let expectedSequence = 0;
    if (event.subject === 'member-alice') {
      expectedSequence = memberSequence;
    }
    const command = { event, expectedSequence };
    const result = await store.append(command);
    if (result.status !== 'appended') {
      throw new Error('Fixture event was not appended');
    }
    if (event.subject === 'member-alice') {
      memberSequence = result.sequence;
    }
    if (event.type !== 'member.invited') {
      await auth.handler.handle(event, db);
    }
  }
}

async function startUploadFixture() {
  const nats = await natsFixture();
  cleanup.push(nats.close.bind(nats));
  const dbs = await databases();
  cleanup.push(dbs.close.bind(dbs));
  const fga = await openfga();
  cleanup.push(fga.close.bind(fga));
  const binding = await createStore(fga.apiUrl, 'test');
  const db = pgDb(dbs.queue);
  const auth = memberAuthorisation(binding);
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  cleanup.push(feed.close.bind(feed));
  const objectOptions = { endPoint: '127.0.0.1', useSSL: false };
  const objects = new Client(objectOptions);
  options = { silo: 'test', store: nats.store, db, binding, feed, objects, scan: cleanScan };

  await seedUploadHistory(nats.store, auth, db);
  const loggerOptions = { level: 'silent' as const };
  const logger = createLogger('upload-failures', loggerOptions);
  runner = new ProjectionRunner(db, nats.store, logger);
  await runner.initialise(members);
  await runner.run(members);
  const file = {
    conversationId: 'conversation', fileId: 'file', name: 'notes.txt', mime: 'text/plain',
    size: bytes.length, sha256: 'a'.repeat(64), objectKey: 'test/file', uploadedBy: 'alice',
  };
  await fileCommand(nats.store, { silo: 'test', memberId: 'alice', eventId: 'uploaded-file',
    type: 'file.uploaded', value: file });
  // Build the read tables used by access checks and file downloads before testing outages.
  await runner.initialise(conversations);
  await runner.run(conversations);
  await runner.initialise(files);
  await runner.run(files);
  const serverOptions = { files: options };
  app = buildServer(config, serverOptions);
  cleanup.push(app.close.bind(app));
}
beforeAll(startUploadFixture, 30_000);

function restoreUploadDependencies() {
  vi.restoreAllMocks();
  options.scan = cleanScan;
}
afterEach(restoreUploadDependencies);

async function closeUploadFixture() {
  for (const close of cleanup.reverse()) {
    await close();
  }
}
afterAll(closeUploadFixture);

function uploadRequest(key: string, payload: Buffer = bytes) {
  const now = Math.floor(Date.now() / 1000);
  const session = {
    sub: 'alice', orgId: 'org', roles: [], authTime: now, exp: now + 300,
  };
  const cookie = encodeSession(config, session);
  const headers = {
    origin: new URL(config.redirectUri).origin,
    'content-type': 'application/octet-stream',
    'x-file-name': 'notes.txt',
    'idempotency-key': key,
    cookie: `${config.cookieName}=${cookie}`,
  };
  return {
    method: 'POST' as const,
    url: '/api/conversations/conversation/files',
    headers,
    payload,
  };
}

function viewRequest() {
  const upload = uploadRequest('view');
  return {
    url: `${upload.url}/view?path=uploads/conversation/file/notes.txt`,
    headers: upload.headers,
  };
}

function failObjectStore(boundary: string, failure: Error) {
  if (boundary === 'upload') {
    const putObject = vi.spyOn(options.objects, 'putObject');
    putObject.mockRejectedValue(failure);
    return putObject;
  }
  const getObject = vi.spyOn(options.objects, 'getObject');
  getObject.mockRejectedValue(failure);
  return getObject;
}

async function reportsRefusalWithoutPrivateDetails(reason: string) {
  const lines: string[] = [];
  function write(line: string) {
    lines.push(line);
  }
  vi.stubEnv('LOG_LEVEL', 'info');
  const serverOptions = { files: options, logDestination: { write } };
  const server = buildServer(config, serverOptions);
  try {
    const file = refusedFile(reason);
    const request = uploadRequest(reason, file.bytes);
    request.headers['x-file-name'] = file.name;
    const response = await server.inject(request);
    const statusCode = reason === 'unsafe_name' ? 400 : 415;
    expect(response.statusCode).toBe(statusCode);
    expect(response.json()).toEqual({ status: 'refused',
      error: reason === 'unsafe_name' ? 'Invalid request' : 'Unsupported or unsafe file content',
      reason });
    function isRefusal(line: string) {
      return line.includes('"reason"');
    }
    const refusals = lines.filter(isRefusal);
    expect(refusals).toHaveLength(1);
    const raw: unknown = JSON.parse(refusals[0]!);
    const log = logRecord.parse(raw);
    const metadata = ['level', 'time', 'pid', 'hostname', 'name', 'request_id',
      'trace_id', 'span_id'];
    for (const field of metadata) {
      delete log[field];
    }
    expect(log).toEqual({ reason, msg: 'Upload refused' });
    const output = lines.join('');
    expect(output).not.toContain(file.name);
    expect(output).not.toContain('presentation.xml');
    expect(output).not.toContain('example.test/sample');
    expect(output).not.toContain('Sample');
    expect(output).not.toContain('cause');
    expect(output).not.toContain('stack');
  } finally {
    await server.close();
    vi.unstubAllEnvs();
  }
}
it.each(refusalReasons)('returns and logs only the fixed refusal reason %s',
  reportsRefusalWithoutPrivateDetails);

async function unexpectedStoreFailure(boundary: string) {
  const failure = new TypeError('Private object-store diagnostic');
  const dependency = failObjectStore(boundary, failure);
  let request;
  if (boundary === 'view') {
    request = viewRequest();
  } else {
    request = uploadRequest('object-type-error');
  }
  const response = await app.inject(request);
  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({ status: 'failed', error: 'Unexpected failure' });
  expect(dependency).toHaveBeenCalledOnce();
}
it.each(['upload', 'view'])(
  'returns a sanitised 500 for an unexpected object-store TypeError during %s',
  unexpectedStoreFailure,
);

async function confirmedStoreOutage(code: string) {
  const failure = Object.assign(new Error('Private storage diagnostic'), { code });
  const putObject = vi.spyOn(options.objects, 'putObject');
  putObject.mockRejectedValue(failure);
  const upload = uploadFile(options, 'alice', 'conversation', { key: code, name: 'notes.txt', bytes });
  await expect(upload).rejects.toBeInstanceOf(FileUnavailable);
  await expect(upload).rejects.toMatchObject({ kind: 'object_store', statusCode: 503 });
  const request = uploadRequest(code);
  const response = await app.inject(request);
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ status: 'unavailable', error: 'Dependency unavailable' });
  expect(putObject).toHaveBeenCalledTimes(2);
  const getObject = vi.spyOn(options.objects, 'getObject');
  getObject.mockRejectedValue(failure);
  const view = viewRequest();
  const download = await app.inject(view);
  expect(download.statusCode).toBe(503);
  expect(download.json()).toEqual({ status: 'unavailable', error: 'Dependency unavailable' });
  expect(getObject).toHaveBeenCalledOnce();
}
it.each(['ECONNREFUSED', 'ETIMEDOUT', 'ServiceUnavailable'])(
  'marks a confirmed object-store %s outage with typed 503',
  confirmedStoreOutage,
);

async function invalidScannerResponse() {
  function invalidScan(content: Buffer, binding: { silo: string; fileId: string }) {
    const settings = { url: 'https://scanner.invalid/scan/upload', silo: 'test',
      caFile: undefined, privateKeyPath: undefined, issuer: undefined };
    return scanFile(settings, content, binding);
  }
  const scanner = vi.fn(invalidScan);
  options.scan = scanner;
  const request = uploadRequest('invalid-scanner-response');
  const response = await app.inject(request);
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ status: 'unavailable', error: 'Dependency unavailable' });
  expect(scanner).toHaveBeenCalledOnce();
}
it(
  'returns a sanitised 503 when scanner trust is missing',
  invalidScannerResponse,
);

function validatedVerdict(verdict: 'clean' | 'infected' | 'outdated') {
  function validate() {
    return verdict;
  }
  return validate;
}

async function refusedScannerConnection() {
  const unusedPort = createServer();
  unusedPort.listen(0, '127.0.0.1');
  await once(unusedPort, 'listening');
  const address = unusedPort.address();
  if (!address || typeof address === 'string') {
    throw new Error('Scanner outage fixture has no port');
  }
  unusedPort.close();
  await once(unusedPort, 'close');
  const port = address.port;
  function unavailableScan(content: Buffer) {
    return scanDaemon('127.0.0.1', port, content).then(validatedVerdict);
  }
  const scanner = vi.fn(unavailableScan);
  options.scan = scanner;
  const scan = unavailableScan(bytes);
  await expect(scan).rejects.toBeInstanceOf(FileUnavailable);
  await expect(scan).rejects.toMatchObject({ kind: 'scanner', statusCode: 503 });
  const request = uploadRequest('scanner-outage');
  const response = await app.inject(request);
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ status: 'unavailable', error: 'Dependency unavailable' });
  expect(scanner).toHaveBeenCalledOnce();
}
it('marks a refused scanner connection with typed 503', refusedScannerConnection);

async function emptyUpload() {
  const empty = Buffer.alloc(0);
  const upload = uploadFile(options, 'alice', 'conversation',
    { key: 'empty', name: 'notes.txt', bytes: empty });
  await expect(upload).rejects.toBeInstanceOf(FileRefusal);
  await expect(upload).rejects.toMatchObject({ kind: 'invalid_request', statusCode: 400 });
  const request = uploadRequest('empty', empty);
  const response = await app.inject(request);
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({ status: 'refused', error: 'Invalid request' });
}
it('refuses an empty upload with typed 400 at the upload and HTTP boundaries', emptyUpload);

it('reports an upload still applying instead of returning an incomplete list',
  listsUploadAfterProjectionCatchesUp);

async function warnsOnRetryAndReload() {
  const putObject = vi.spyOn(options.objects, 'putObject');
  putObject.mockResolvedValue({ etag: 'fixture', versionId: null });
  const validate = validatedVerdict('outdated');
  const scanner = vi.fn().mockResolvedValue(validate);
  options.scan = scanner;
  const request = uploadRequest('overdue-list');
  const upload = await app.inject(request);
  expect(upload.statusCode, upload.body).toBe(201);
  const receipt = upload.json<{ fileId: string; sequence: number }>();
  expect(receipt).toMatchObject({ status: 'appended', scanWarning: 'outdated' });

  const retry = await app.inject(request);
  expect(retry.statusCode).toBe(201);
  expect(retry.json()).toEqual(receipt);
  expect(scanner).toHaveBeenCalledOnce();
  expect(putObject).toHaveBeenCalledOnce();

  const saved = await options.store.readEvent(receipt.sequence);
  const display = chatDisplayData(saved.event.type, saved.event.data);
  const file = { fileId: receipt.fileId, scanWarning: 'outdated' };
  expect(display).toMatchObject(file);
  expect(display).not.toHaveProperty('objectKey');
  await runner.run(conversations);
  await runner.run(files);
  const list = await app.inject({ url: request.url, headers: request.headers });
  expect(list.statusCode).toBe(200);
  const result = list.json<{ rows: unknown[] }>();
  expect(result.rows).toContainEqual(expect.objectContaining(file));
}
it('keeps the virus list warning on retry, in chat and in Files', warnsOnRetryAndReload);

async function returnsCommittedWarning(first: 'outdated' | 'clean') {
  const putObject = vi.spyOn(options.objects, 'putObject');
  putObject.mockResolvedValue({ etag: 'fixture', versionId: null });
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  async function delayedCheck() {
    started.resolve();
    await resume.promise;
    return first;
  }
  const other = first === 'clean' ? 'outdated' : 'clean';
  const scanner = vi.fn();
  scanner.mockResolvedValueOnce(delayedCheck);
  scanner.mockResolvedValueOnce(validatedVerdict(other));
  options.scan = scanner;
  const key = `overlap-${first}`;
  const pending = Promise.resolve(app.inject(uploadRequest(key)));
  await started.promise;
  const saved = await app.inject(uploadRequest(key));
  resume.resolve();
  const delayed = await pending;
  expect(saved.statusCode).toBe(201);
  const receipt = saved.json<{ scanWarning?: string }>();
  expect(receipt.scanWarning).toBe(other === 'outdated' ? other : undefined);
  expect(delayed.statusCode, delayed.body).toBe(201);
  expect(delayed.json()).toEqual(saved.json());
  const changed = await app.inject(uploadRequest(key, Buffer.from('Meeting at six.')));
  expect(changed.statusCode).toBe(409);
}
it.each(['clean', 'outdated'] as const)(
  'returns the committed receipt when a concurrent scan is %s', returnsCommittedWarning);

async function refusesCrossSourceReceipt() {
  const putObject = vi.spyOn(options.objects, 'putObject');
  putObject.mockResolvedValue({ etag: 'fixture', versionId: null });
  options.scan = vi.fn().mockResolvedValue(validatedVerdict('outdated'));
  const turnId = 'turn_publication';
  const id = 'a'.repeat(64);
  const key = `artifact-${sha256HexOfJson(['conversation', turnId, id])}`;
  const upload = await app.inject(uploadRequest(key));
  expect(upload.statusCode).toBe(201);
  expect(upload.json()).toMatchObject({ scanWarning: 'outdated' });

  const input = { key, name: 'notes.txt', bytes, turnId };
  const retry = uploadFile(options, 'alice', 'conversation', input);
  await expect(retry).rejects.toMatchObject({ kind: 'id_reused' });
  const artifact = { id, name: input.name, size: bytes.length, sha256: sha256Hex(bytes) };
  const context = { files: options, readArtifact: vi.fn() };
  const publish = publishArtifacts(context, 'alice', 'conversation', turnId, [artifact]);
  await expect(publish).rejects.toMatchObject({ kind: 'id_reused' });
  expect(context.readArtifact).not.toHaveBeenCalled();
  expect(putObject).toHaveBeenCalledOnce();
}
it('keeps member receipts separate from assistant publication', refusesCrossSourceReceipt);

async function recoversMatchingPublication() {
  const putObject = vi.spyOn(options.objects, 'putObject');
  putObject.mockResolvedValue({ etag: 'fixture', versionId: null });
  const turnId = 'turn_interrupted';
  const id = 'b'.repeat(64);
  const key = `artifact-${sha256HexOfJson(['conversation', turnId, id])}`;
  const input = { key, name: 'notes.txt', bytes, turnId };
  const upload = await uploadFile(options, 'alice', 'conversation', input);
  expect(upload.status).toBe('appended');
  const member = await app.inject(uploadRequest(key));
  expect(member.statusCode).toBe(409);

  const artifact = { id, name: input.name, size: bytes.length, sha256: sha256Hex(bytes) };
  const context = { files: options, readArtifact: vi.fn() };
  await publishArtifacts(context, 'alice', 'conversation', turnId, [artifact]);
  expect(context.readArtifact).not.toHaveBeenCalled();
  expect(putObject).toHaveBeenCalledOnce();
}
it('only resumes a saved publication for its original source', recoversMatchingPublication);

async function listsUploadsWithoutReplayingProjectedHistory() {
  const conversationId = 'projected-history';
  const createdData = {
    conversationId, assistantId: 'assistant', createdBy: 'alice', mode: 'agent_session',
  };
  const created = envelope('test', `conversation-${conversationId}`,
    'conversation.created', createdData);
  const creation = { event: created, expectedSequence: 0 };
  expect((await options.store.append(creation)).status).toBe('appended');
  await memberAuthorisation(options.binding).handler.handle(created, options.db);
  await runner.run(files);
  const file = {
    conversationId, fileId: 'projected-upload', name: 'notes.txt', mime: 'text/plain',
    size: bytes.length, sha256: 'a'.repeat(64), objectKey: 'test/projected-upload',
    uploadedBy: 'alice',
  };
  await fileCommand(options.store, { silo: 'test', memberId: 'alice', eventId: 'projected-upload',
    type: 'file.uploaded', value: file });
  await runner.run(conversations);
  const projectedThrough = await runner.checkpoint(conversations);
  const readStream = options.store.readStream.bind(options.store);
  async function* refuseProjectedHistory(subject: string, fromSequence = 1,
    deadline = Infinity, includeConversationCloses = false) {
    for await (const row of readStream(subject, fromSequence, deadline,
      includeConversationCloses)) {
      // Keep the creation available for access checks, but refuse a replay of old content.
      if (subject === `conversation-${conversationId}` && row.sequence <= projectedThrough &&
          row.event.type !== 'conversation.created') {
        throw new Error('Projected chat history must not be replayed for a file list');
      }
      yield row;
    }
  }
  vi.spyOn(options.store, 'readStream').mockImplementation(refuseProjectedHistory);
  const upload = uploadRequest('projected-history');
  const request = { url: `/api/conversations/${conversationId}/files`, headers: upload.headers };
  const applying = await app.inject(request);
  expect(applying.statusCode, applying.body).toBe(425);
  expect(applying.json()).toEqual({ status: 'applying' });
  await runner.run(files);
  const available = await app.inject(request);
  expect(available.statusCode, available.body).toBe(200);
  expect(available.json()).toMatchObject({ rows: [{ fileId: 'projected-upload' }] });
}
it('checks unapplied uploads without replaying projected chat history',
  listsUploadsWithoutReplayingProjectedHistory);

async function keepsMissingWorkerCheckpointApplying(name: string) {
  const checkpoint = await options.db.query<{ sequence: string }>(
    'SELECT sequence FROM projection_checkpoints WHERE name = $1', [name]);
  const sequence = checkpoint.rows[0]?.sequence;
  expect(sequence).toBeDefined();
  await options.db.query('DELETE FROM projection_checkpoints WHERE name = $1', [name]);
  try {
    const upload = uploadRequest('missing-checkpoint');
    const request = { url: upload.url, headers: upload.headers };
    const response = await app.inject(request);
    expect(response.statusCode, response.body).toBe(425);
    expect(response.json()).toEqual({ status: 'applying' });
    expect(response.headers['cache-control']).toBe('no-store');
  } finally {
    await options.db.query('INSERT INTO projection_checkpoints (name, sequence) VALUES ($1, $2)',
      [name, sequence]);
  }
}
it.each(['files', 'conversations'])('keeps a missing %s worker checkpoint applying',
  keepsMissingWorkerCheckpointApplying);

async function refusesFilesAfterRemovalAndInvitation() {
  const store = options.store;
  const removal = { memberId: 'alice', removedBy: 'owner' };
  const invitation = {
    memberId: 'alice', invitationId: 'later-invite', email: 'a@example.test',
    role: 'member', invitedBy: 'owner',
  };
  const removed = envelope('test', 'member-alice', 'member.removed', removal);
  const invited = envelope('test', 'member-alice', 'member.invited', invitation);
  // Leave SQL and OpenFGA unchanged to prove that stored removal stops access.
  for (const event of [removed, invited]) {
    const expectedSequence = await store.head(event.subject);
    const command = { event, expectedSequence };
    const result = await store.append(command);
    expect(result.status).toBe('appended');
  }
  const upload = uploadRequest('after-removal');
  const list = { url: upload.url, headers: upload.headers };
  const download = viewRequest();
  const refusedResponse = { status: 'refused', error: 'Conversation refused' };
  for (const request of [list, download, upload]) {
    const response = await app.inject(request);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual(refusedResponse);
  }
  const before = await store.head('conversation-conversation');
  const file = {
    conversationId: 'conversation', fileId: 'after-removal', name: 'notes.txt',
    mime: 'text/plain', size: bytes.length, sha256: 'a'.repeat(64),
    objectKey: 'test/after-removal', uploadedBy: 'alice',
  };
  const command = fileCommand(store, { silo: 'test', memberId: 'alice', eventId: 'after-removal',
    type: 'file.uploaded', value: file });
  const refusedCommand = { kind: 'conversation_refused', statusCode: 403 };
  await expect(command).rejects.toMatchObject(refusedCommand);
  expect(await store.head('conversation-conversation')).toBe(before);
}
it('refuses file reads, uploads and commands after removal followed by an invitation',
  refusesFilesAfterRemovalAndInvitation);

async function listsUploadAfterProjectionCatchesUp() {
  const created = envelope('test', 'conversation-lagged', 'conversation.created', {
    conversationId: 'lagged', assistantId: 'assistant', createdBy: 'alice',
    mode: 'agent_session',
  });
  const command = { event: created, expectedSequence: 0 };
  expect((await options.store.append(command)).status).toBe('appended');
  await memberAuthorisation(options.binding).handler.handle(created, options.db);
  await runner.run(conversations);
  await runner.run(files);
  const putObject = vi.spyOn(options.objects, 'putObject');
  putObject.mockResolvedValue({ etag: 'fixture', versionId: null });
  const request = { ...uploadRequest('projection-lag'),
    url: '/api/conversations/lagged/files' };
  const listRequest = { url: request.url, headers: request.headers };
  const empty = await app.inject(listRequest);
  expect(empty.statusCode).toBe(200);
  expect(empty.json()).toEqual({ rows: [] });
  const upload = await app.inject(request);
  expect(upload.statusCode).toBe(201);
  const saved = upload.json<{ sequence: number; fileId: string }>();
  const checkpoint = await runner.checkpoint(files);
  expect(checkpoint).toBeLessThan(saved.sequence);
  const stored = await options.store.readEvent(saved.sequence);
  expect(stored.event.type).toBe('file.uploaded');

  const applying = await app.inject(listRequest);
  expect(applying.statusCode, applying.body).toBe(425);
  expect(applying.json()).toEqual({ status: 'applying' });
  expect(applying.headers['cache-control']).toBe('no-store');

  await runner.run(files);
  const available = await app.inject(listRequest);
  expect(available.statusCode).toBe(200);
  expect(available.json()).toMatchObject({ rows: [{ fileId: saved.fileId }] });

  function infectedScan() {
    const validate = validatedVerdict('infected');
    return Promise.resolve(validate);
  }
  options.scan = infectedScan;
  const infectedRequest = { ...request,
    headers: { ...request.headers, 'idempotency-key': 'rejected-after-upload' } };
  const infected = await app.inject(infectedRequest);
  expect(infected.statusCode).toBe(422);
  const stillAvailable = await app.inject(listRequest);
  expect(stillAvailable.statusCode).toBe(200);
  expect(stillAvailable.json()).toMatchObject({ rows: [{ fileId: saved.fileId }] });
}
