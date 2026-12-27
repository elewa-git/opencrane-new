import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { sharedCertificates } from '../libs/event-store/main/test/certificates.ts';
import { createScannerService } from '../infra/clamav/service.mjs';
import { scanFile } from '@opencrane/files-scanning';
import { uploadFile } from '../apps/server/src/files/inspection/upload.ts';
import { uploadFile as submitFile } from '@opencrane/files-submission/upload';
import { chatHistory } from '@opencrane/conversations/commands';
import { fileCommand, ownConversation } from '@opencrane/files-submission/commands';

async function commands(importOriginal) {
  const actual = await importOriginal();
  return { ...actual, fileCommand: vi.fn(), ownConversation: vi.fn() };
}
vi.mock('@opencrane/files-submission/commands', commands);
function conversation() {
  return { chatHistory: vi.fn() };
}
vi.mock('@opencrane/conversations/commands', conversation);
let directory, server, settings, tls, now, mode, received, requests, options, previous;
let heldReply;
const bytes = Buffer.from('Meeting at ten.');
function hash(value) {
  const digest = createHash('sha256');
  digest.update(value);
  return digest.digest('hex');
}
function facts(input) {
  function database(file) {
    return { file, sha256: 'd'.repeat(64), version: 42, builtAt: new Date(now - 2000).toISOString() };
  }
  return { ...input, verdict: 'clean', imageDigest: `sha256:${'a'.repeat(64)}`,
    manifestDigest: `sha256:${'b'.repeat(64)}`,
    databases: ['main.cvd', 'daily.cld', 'bytecode.cvd'].map(database),
    databaseUpdatedAt: new Date(now - 1000).toISOString(),
    checkedAt: new Date(now).toISOString(), expiresAt: new Date(now + 60000).toISOString() };
}
function response(request, reply) {
  requests.push(request.headers['x-scan-request-id']);
  if (mode === 'timeout') {
    request.on('data', received.push.bind(received));
    server.emit('waiting');
    return;
  }
  if (mode === 'redirect') {
    reply.writeHead(307, { location: settings.url });
    reply.end();
    return;
  }
  reply.writeContinue();
  const chunks = [];
  function receive(chunk) {
    chunks.push(chunk);
  }
  async function finish() {
    const content = Buffer.concat(chunks);
    received.push(content);
    const input = { purpose: 'upload', silo: request.headers['x-scan-silo'],
      requestId: request.headers['x-scan-request-id'], fileId: request.headers['x-scan-file-id'],
      sha256: hash(content), byteCount: content.length };
    let result = facts(input);
    if (mode === 'lost') {
      request.socket.destroy();
      return;
    }
    if (mode === 'copied') {
      result = previous;
    } else if (typeof mode === 'function') {
      mode(result);
    }
    previous = result;
    if (heldReply) {
      server.emit('reply-ready');
      await heldReply;
    }
    reply.setHeader('content-type', 'application/json');
    let body = JSON.stringify(result);
    if (mode === 'large') {
      body = body.padEnd(4097, ' ');
    }
    if (mode === 'malformed') {
      body = 'private-canary';
    }
    reply.end(body);
  }
  request.on('data', receive);
  request.on('end', finish);
}
async function listen() {
  server.listen(0, '0.0.0.0');
  await once(server, 'listening');
  settings.url = `https://127.0.0.1:${server.address().port}/scan/upload`;
}
async function setup() {
  now = Date.now();
  mode = '';
  received = [];
  requests = [];
  heldReply = undefined;
  directory = await mkdtemp(join(tmpdir(), 'upload-https-'));
  await sharedCertificates(directory);
  tls = { key: await readFile(join(directory, 'server.key')),
    cert: await readFile(join(directory, 'server.crt')) };
  settings = { silo: 'test', caFile: join(directory, 'ca.crt'),
    privateKeyPath: join(directory, 'server.key'), issuer: 'https://issuer.invalid',
    manifestDigest: `sha256:${'b'.repeat(64)}` };
  server = createServer(tls);
  server.on('checkContinue', response);
  await listen();
  function scan(content, binding) {
    return scanFile(settings, content, binding);
  }
  const receipt = { etag: 'fixture', versionId: null };
  const putObject = vi.fn();
  putObject.mockResolvedValue(receipt);
  options = { silo: 'test', scan, objects: { putObject } };
  ownConversation.mockResolvedValue([]);
  chatHistory.mockResolvedValue([]);
  function saveReceipt(_store, command) {
    const receipt = { status: 'appended', sequence: 1 };
    if (command.value.scanWarning) receipt.scanWarning = command.value.scanWarning;
    return Promise.resolve(receipt);
  }
  fileCommand.mockImplementation(saveReceipt);
}
async function cleanup() {
  vi.useRealTimers();
  server.closeAllConnections();
  if (server.listening) {
    server.close();
    await once(server, 'close');
  }
  await rm(directory, { recursive: true, force: true });
  vi.clearAllMocks();
}
beforeEach(setup);
afterEach(cleanup);

/** Check refusal before a private parser failure can trigger a scan, read or write. */
async function refusedInspection(failure)
{
  const inspectFile = vi.fn();
  inspectFile.mockRejectedValue(failure);
  const scan = vi.fn();
  const submission = { ...options, inspectFile, scan };
  const input = { key: 'key', name: 'notes.txt', bytes };
  const result = submitFile(submission, 'alice', 'conversation', input);
  const refusal = { kind: 'unsupported_file', reason: 'invalid_file' };
  await expect(result).rejects.toMatchObject(refusal);
  expect(inspectFile).toHaveBeenCalledExactlyOnceWith(input.name, bytes);
  expect(ownConversation).not.toHaveBeenCalled();
  expect(scan).not.toHaveBeenCalled();
  expect(options.objects.putObject).not.toHaveBeenCalled();
  expect(fileCommand).not.toHaveBeenCalled();
}

/** Hide the parser's private error details from the uploader. */
function respectInspectionFailure()
{
  const failure = new Error('private document information');
  return refusedInspection(failure);
}

/** Reject a lookalike cause that did not cross the worker boundary as an Error. */
function rejectImitatedFailure()
{
  const failure = { cause: { reason: 'macros' } };
  return refusedInspection(failure);
}

test('ignore a refusal code supplied by a non-error rejection', rejectImitatedFailure);
test('stop before any read or write when the supplied inspector refuses a file',
  respectInspectionFailure);

function upload(content = bytes, fresh) {
  const input = { key: 'key', name: 'notes.txt', bytes: content, checkAccess: fresh };
  return uploadFile(options, 'alice', 'conversation', input);
}
async function refused(content = bytes, fresh) {
  const pending = upload(content, fresh);
  await expect(pending).rejects.toMatchObject({ kind: 'scanner', statusCode: 503,
    message: 'Dependency unavailable' });
  await expect(pending).rejects.not.toHaveProperty('cause');
  expect(options.objects.putObject).not.toHaveBeenCalled();
  expect(fileCommand).not.toHaveBeenCalled();
}
async function exactUpload() {
  const result = await upload();
  expect(result.status).toBe('appended');
  expect(result).not.toHaveProperty('scanWarning');
  expect(result.fileId).toMatch(/^[a-f0-9]{64}$/);
  expect(received).toEqual([bytes]);
  expect(options.objects.putObject).toHaveBeenCalledOnce();
  const [, saved] = fileCommand.mock.calls[0];
  expect(saved.type).toBe('file.uploaded');
  expect(saved.value).toMatchObject({ sha256: hash(bytes), size: bytes.length });
  const principal = { kind: 'human', id: saved.memberId };
  const event = { id: saved.eventId, type: saved.type, data: saved.value, principal };
  ownConversation.mockResolvedValue([{ sequence: 1, event }]);
  await upload();
  expect(options.objects.putObject).toHaveBeenCalledOnce();
  expect(requests).toHaveLength(1);
}
test('stores exact clean bytes once and preserves the hash upload identity', exactUpload);

async function readsApprovedManifestsPerUpload() {
  const previousDigest = settings.manifestDigest;
  const nextDigest = `sha256:${'c'.repeat(64)}`;
  settings.approvedManifestFile = join(directory, 'approved-manifests');
  await writeFile(settings.approvedManifestFile, `${previousDigest}\n${nextDigest}\n`);
  await upload();
  function useNewManifest(result) {
    result.manifestDigest = nextDigest;
  }
  mode = useNewManifest;
  await upload();
  vi.clearAllMocks();
  await writeFile(settings.approvedManifestFile, `${nextDigest}\n`);
  mode = '';
  await refused();
  await writeFile(settings.approvedManifestFile, `${previousDigest}\ninvalid\n`);
  await refused();
  await rm(settings.approvedManifestFile);
  await refused();
}
test('accepts either approved manifest during a rollout and fails closed without the file',
  readsApprovedManifestsPerUpload);

const approvalChanges = ['replaced', 'removed'];
async function approvalChangesDuringAccess(change) {
  settings.approvedManifestFile = join(directory, 'approved-manifests');
  await writeFile(settings.approvedManifestFile, `${settings.manifestDigest}\n`);
  let changed = false;
  async function changeApproval() {
    if (changed) {
      return;
    }
    changed = true;
    expect(received).toEqual([bytes]);
    if (change === 'removed') {
      await rm(settings.approvedManifestFile);
      return;
    }
    const nextDigest = `sha256:${'c'.repeat(64)}`;
    await writeFile(settings.approvedManifestFile, `${nextDigest}\n`);
  }
  await refused(bytes, changeApproval);
}
test.each(approvalChanges)('refuses when the approval file is %s after the scanner replies',
  approvalChangesDuringAccess);

async function threeApprovedHashesRefuse() {
  const nextDigest = `sha256:${'c'.repeat(64)}`;
  const extraDigest = `sha256:${'e'.repeat(64)}`;
  const hashes = [settings.manifestDigest, nextDigest, extraDigest];
  settings.approvedManifestFile = join(directory, 'approved-manifests');
  await writeFile(settings.approvedManifestFile, `${hashes.join('\n')}\n`);
  await refused();
  expect(received).toEqual([]);
}
test('refuses three otherwise valid manifest hashes before sending bytes', threeApprovedHashesRefuse);
const invalid = [
  ['request', { requestId: randomUUID() }], ['silo', { silo: 'other' }],
  ['purpose', { purpose: 'image' }], ['file', { fileId: randomUUID() }],
  ['hash', { sha256: 'f'.repeat(64) }], ['count', { byteCount: 1 }],
  ['verdict', { verdict: 'CLEAN' }], ['image', { imageDigest: 'latest' }],
  ['age warning supplied by scanner', { verdict: 'outdated' }],
  ['extra scanner detail', { detail: 'unrequested' }],
  ['manifest', { manifestDigest: 'unknown' }], ['databases', { databases: [] }],
  ['database built after update', { databaseUpdatedAt: '2020-01-01T00:00:00.000Z' }],
  ['future', { databaseUpdatedAt: '2099-01-01T00:00:00.000Z' }],
  ['future check', { checkedAt: '2099-01-01T00:00:00.000Z' }],
  ['expired', { expiresAt: '2020-01-01T00:00:00.000Z' }],
  ['invalid database', { databases: [{ file: 'main.cvd', sha256: 'bad',
    version: -1, builtAt: '2099-01-01T00:00:00.000Z' }] }],
  ['long expiry', { expiresAt: '2099-01-01T00:00:00.000Z' }],
];
async function invalidResult(_name, patch) {
  function alter(result) {
    Object.assign(result, patch);
  }
  mode = alter;
  await refused();
}
test.each(invalid)('refuses %s evidence before storage or append', invalidResult);
async function invalidDatabase(field, value) {
  function alter(result) {
    result.databases[0][field] = value;
  }
  mode = alter;
  await refused();
}
test.each([['file', 'daily.cvd'], ['sha256', 'unknown'], ['version', 0],
  ['builtAt', '2099-01-01T00:00:00.000Z']])('checks each database %s', invalidDatabase);
async function transportFailure(failure) {
  mode = failure;
  if (failure === 'ca') {
    settings.caFile = join(directory, 'unknown.crt');
  }
  if (failure === 'hostname') {
    settings.url = settings.url.replace('127.0.0.1', '127.0.0.2');
  }
  if (failure === 'issuance') {
    settings.privateKeyPath = join(directory, 'missing');
  }
  if (failure === 'configuration') {
    settings.url = undefined;
  }
  if (failure === 'outage') {
    server.close();
    await once(server, 'close');
  }
  await refused();
  if (failure !== 'large' && failure !== 'malformed') {
    expect(received).toEqual([]);
  }
}
test.each(['ca', 'hostname', 'issuance', 'configuration', 'redirect', 'large', 'malformed', 'outage'])(
  'fails closed on %s', transportFailure);
async function changedBytes() {
  const content = Buffer.from(bytes);
  async function mutate() {
    content.fill(65);
  }
  await refused(content, mutate);
}
test('checks unchanged bytes after access is rechecked', changedBytes);
async function expiredDuringAccess() {
  async function expire() {
    vi.spyOn(Date, 'now').mockReturnValue(now + 120000);
  }
  try {
    await refused(bytes, expire);
  } finally {
    vi.restoreAllMocks();
  }
}
test('checks expiry again after access is rechecked', expiredDuringAccess);
async function infected() {
  function infect(result) {
    result.verdict = 'infected';
  }
  mode = infect;
  expect((await upload()).status).toBe('infected');
  expect(options.objects.putObject).not.toHaveBeenCalled();
  const [, saved] = fileCommand.mock.calls[0];
  expect(saved.type).toBe('file.rejected');
}
test('preserves a verified infected rejection', infected);
function useOverdueList(result) {
  result.databaseUpdatedAt = new Date(now - 25 * 60 * 60 * 1000).toISOString();
  for (const database of result.databases) {
    database.builtAt = result.databaseUpdatedAt;
  }
}

async function overdueInfection() {
  function detect(result) {
    useOverdueList(result);
    result.verdict = 'infected';
  }
  mode = detect;
  expect((await upload()).status).toBe('infected');
  expect(options.objects.putObject).not.toHaveBeenCalled();
  expect(fileCommand.mock.calls[0][1].type).toBe('file.rejected');
}
test('keeps an infected file out of storage with an overdue list', overdueInfection);

async function automatedFile(source) {
  mode = useOverdueList;
  const input = { key: 'key', name: 'notes.txt', bytes, ...source };
  const pending = uploadFile(options, 'alice', 'conversation', input);
  await expect(pending).rejects.toMatchObject({ kind: 'scanner', statusCode: 503 });
  expect(options.objects.putObject).not.toHaveBeenCalled();
  expect(fileCommand).not.toHaveBeenCalled();
}

async function checkAccess() {
  await Promise.resolve();
}
const screenshot = { computerId: 'pc', generation: 1, width: 1, height: 1,
  capturedAt: new Date().toISOString() };
test.each([{ turnId: 'turn' }, { screenshot, checkAccess }])(
  'keeps the current list requirement for files from the computer %o', automatedFile);

async function retry() {
  mode = 'lost';
  await refused();
  mode = '';
  await upload();
  expect(new Set(requests).size).toBe(2);
}
test('uses a fresh request after losing the response', retry);
async function copied() {
  await upload();
  vi.clearAllMocks();
  mode = 'copied';
  await refused();
}
test('refuses a copied response even for the same bytes and file', copied);
async function copiedAcrossSilos() {
  await upload();
  vi.clearAllMocks();
  options.silo = 'other';
  settings.silo = 'other';
  mode = 'copied';
  await refused();
}
test('refuses a copied clean response in another silo', copiedAcrossSilos);

const changedProofFields = [
  ['silo', { silo: 'other' }],
  ['request', { requestId: randomUUID() }],
  ['bytes', { sha256: 'f'.repeat(64) }],
  ['file id', { fileId: randomUUID() }],
  ['purpose', { purpose: 'image' }],
  ['database generation', { manifestDigest: `sha256:${'c'.repeat(64)}` }],
  ['response expiry', { expiresAt: '2020-01-01T00:00:00.000Z' }],
];
async function oneChangedProofField(_name, patch) {
  function alter(result) {
    Object.assign(result, patch);
  }
  mode = alter;
  await refused();
}
test.each(changedProofFields)('refuses a clean response with only changed %s',
  oneChangedProofField);

async function replyAcrossDatabaseDeadline() {
  const actualNow = Date.now;
  function scriptedNow() {
    return now;
  }
  Date.now = scriptedNow;
  function alter(result) {
    const databaseUpdatedAt = now - 86400000 + 500;
    result.databaseUpdatedAt = new Date(databaseUpdatedAt).toISOString();
    for (const database of result.databases) {
      database.builtAt = new Date(databaseUpdatedAt - 1000).toISOString();
    }
    result.expiresAt = new Date(now + 60000).toISOString();
  }
  mode = alter;
  let releaseReply;
  function hold(resolve) {
    releaseReply = resolve;
  }
  heldReply = new Promise(hold);
  try {
    const ready = once(server, 'reply-ready');
    const pending = upload();
    await ready;
    now += 500;
    releaseReply();
    const saved = await pending;
    expect(saved).toMatchObject({ status: 'appended', scanWarning: 'outdated' });
    const [, command] = fileCommand.mock.calls[0];
    expect(command.type).toBe('file.uploaded');
    expect(command.value).toMatchObject({ scanWarning: 'outdated', sha256: hash(bytes) });
    expect(options.objects.putObject).toHaveBeenCalledOnce();
  } finally {
    releaseReply();
    Date.now = actualNow;
  }
}
test('warns and saves when the list reaches 24 hours while a valid reply is in flight',
  replyAcrossDatabaseDeadline);
async function timeout() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  mode = 'timeout';
  const waiting = once(server, 'waiting');
  const pending = refused();
  await waiting;
  await vi.advanceTimersByTimeAsync(60000);
  await pending;
  expect(received).toEqual([]);
}
test('bounds the complete attempt to sixty seconds', timeout);
async function twoSilos() {
  server.close();
  await once(server, 'close');
  const other = { ...settings, silo: 'other', issuer: 'https://other.invalid' };
  const trust = [];
  for (const config of [settings, other]) {
    const scannerIdentity = { service: 'server', silo: config.silo };
    const tokens = await tokenIssuer({ ...config, scannerIdentity });
    trust.push({ issuer: config.issuer, jwks: tokens.jwks, services: { server: config.silo } });
  }
  async function scan(input) {
    await new Promise(setImmediate);
    expect(input.sha256).toBe(hash(input.bytes));
    const result = facts({ sha256: input.sha256, byteCount: input.byteCount });
    return result;
  }
  const scanner = { scan, signal: new AbortController().signal,
    databaseUpdatedAt: new Date(now - 1000).toISOString() };
  server = createScannerService({ scanner, tls, trust });
  await listen();
  other.url = settings.url;
  const first = { silo: 'test', fileId: 'a'.repeat(64) };
  const second = { silo: 'other', fileId: 'b'.repeat(64) };
  const results = await Promise.all([scanFile(settings, bytes, first),
    scanFile(other, Buffer.from('Other silo'), second)]);
  expect(await results[0]()).toBe('clean');
  expect(await results[1]()).toBe('clean');
}
test('interleaves two trusted silos through the real wrapper with hash file ids', twoSilos);
