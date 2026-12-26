/** @file Check which uploaded files reach a Computer and what the assistant can read. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { assert as check, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { principalSchema } from '@opencrane/events-envelope';
import { fileUploadedDataSchema } from '@opencrane/events-files';
import { FileEventType } from '@opencrane/events-files/names';
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { computerClaimed, computerReady } from '@opencrane/events-computers/lifecycle';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { MemberRole, teamCreated } from '@opencrane/events-people-membership';
import { FileUnavailable } from '@opencrane/files-submission/refusals';
import { inspectFile } from '../../../src/files/inspection/inspect-file.ts';
import { uploadFile } from '../../../src/files/inspection/upload.ts';
import { uploadPdf } from '../../../../../tests/fixtures/files/src/upload-pdf.ts';

const notesName = 'notes.txt';

/** Send the frame the Computer expects independently of Server's delivery implementation. */
const startTurnFrame = 'turn';

async function checkDisguisedFiles()
{
  const accepted = await inspectFile(notesName, Buffer.from('Meeting at ten.'));
  assert.strictEqual(accepted, 'text/plain');
  const executable = expect(inspectFile(notesName, Buffer.from('MZ\u0000\u0000binary')));
  await executable.rejects.toThrow('Unsupported file type');
  const archive = expect(inspectFile(notesName, Buffer.from('PK\u0003\u0004archive')));
  await archive.rejects.toThrow();
}

it('accepts document content and refuses a disguised executable or archive',
  checkDisguisedFiles);

async function checkCyclicWorkbook()
{
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  // A separate process lets the watchdog stop the old synchronous parser safely.
  const source = `
    import cfb from 'cfb';
    import Fastify from 'fastify';
    import { inspectFile } from './apps/server/src/files/inspection/inspect-file.ts';
    const container = cfb.utils.cfb_new();
    cfb.utils.cfb_add(container, 'Workbook', Buffer.alloc(8192));
    const bytes = cfb.write(container, { type: 'buffer' });
    const directory = (bytes.readInt32LE(48) + 1) * 512;
    const fat = (bytes.readInt32LE(76) + 1) * 512;
    const start = bytes.readInt32LE(directory + 256 + 116);
    // Enter the middle of a chain that loops back to its first sector.
    bytes.writeInt32LE(start + 1, directory + 256 + 116);
    bytes.writeInt32LE(start, fat + (start + 15) * 4);
    const app = Fastify();
    app.get('/inspect', async (_request, reply) => {
      try { await inspectFile('cyclic.xls', bytes); return { accepted: true }; }
      catch (error) { return reply.code(415).send({ error: error.message }); }
    });
    app.get('/health', async () => ({ ok: true }));
    const url = await app.listen({ host: '127.0.0.1', port: 0 });
    const started = Date.now();
    const pending = fetch(url + '/inspect');
    await new Promise(resolve => setTimeout(resolve, 100));
    const healthStarted = Date.now();
    const health = await fetch(url + '/health');
    const healthMs = Date.now() - healthStarted;
    const response = await pending;
    process.stdout.write(JSON.stringify({ status: response.status, body: await response.json(),
      elapsed: Date.now() - started, health: await health.json(), healthMs }));
    await app.close();
  `;
  const execute = promisify(execFile);
  const { stdout } = await execute(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', source], { timeout: 8000 });
  const reply = z.object({
    status: z.number(),
    body: z.object({ error: z.string() }),
    elapsed: z.number(),
    health: z.object({ ok: z.boolean() }),
    healthMs: z.number(),
  });
  const result = reply.parse(JSON.parse(stdout));
  assert.equal(result.status, 415);
  assert.match(result.body.error, /inspection|Office document/iu);
  assert.ok(result.elapsed < 5000);
  assert.deepEqual(result.health, { ok: true });
  assert.ok(result.healthMs < 500);
}

it('refuses a cyclic FAT chain quickly while other HTTP requests stay responsive',
  checkCyclicWorkbook, 12_000);

async function rebuildScannedUploads()
{
  const { natsFixture } = await import('@opencrane/event-store/testing');
  const { databases, openfga, until: wait } = await import('@opencrane/authz/testing');
  const { createStore } = await import('@opencrane/authz/client');
  const { memberAuthorisation } = await import('@opencrane/authz/members');
  const { pgDb, connectMemberFeed } = await import('@opencrane/projections/postgres');
  const { ProjectionRunner } = await import('@opencrane/projections/runner');
  const { members } = await import('@opencrane/projections/members');
  const { conversations } = await import('@opencrane/projections/conversations');
  const { files } = await import('@opencrane/projections/files');
  const { BudgetActor } = await import('@opencrane/models/budget-actor');
  const { envelope } = await import('@opencrane/event-store/model-event');
  const { history } = await import('@opencrane/event-store/event-history');
  const { createLogger } = await import('@opencrane/observability');
  const { encodeSession } = await import('@opencrane/auth/session');
  const { buildServer } = await import('../../../src/server.ts');
  const { testAuthConfig } = await import('@opencrane/auth/testing/fixtures');
  const { uploadServices } = await import('../../support/uploads/upload-services.ts');
  const services = await uploadServices(), nats = await natsFixture(), dbs = await databases(), fga = await openfga();
  const config = { ...testAuthConfig(), expectedOrgId: 'org' }, binding = await createStore(fga.apiUrl, 'test');
  const db = pgDb(dbs.queue), auth = memberAuthorisation(binding), feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const options = { silo: 'test', store: nats.store, db, binding, feed, objects: services.objects, scan: services.scan };
  await new BudgetActor(nats.store, 'test').start(2000, 20000, 'personal-default');
  const runner = new ProjectionRunner(db, nats.store, createLogger('files', { level: 'silent' }));
  const app = buildServer(config, { files: options });
  const headers = { origin: new URL(config.redirectUri).origin, 'content-type': 'application/octet-stream', 'x-file-name': notesName, 'idempotency-key': 'upload',
    cookie: `${config.cookieName}=${encodeSession(config, { sub: 'alice', orgId: 'org', roles: [], authTime: Math.floor(Date.now()/1000), exp: Math.floor(Date.now()/1000)+300 })}` };
  const url = '/api/conversations/conversation/files';
  const closedConversation = 'closed';
  const invitation = 'member.invited';
  const otherCreator = 'bob';
  const computerStream = 'computer-assistant';
  const conversationStream = 'conversation-conversation';

  async function lastSequence(subject: string)
  {
    const records = await history(nats.store, subject, 'test');
    return records.at(-1)?.sequence ?? 0;
  }

  async function lastComputerRecord()
  {
    const records = await history(nats.store, computerStream, 'test');
    return records.at(-1)!;
  }

  function isUpload(row: StoredEvent)
  {
    return row.event.type === FileEventType.Uploaded;
  }

  function isRefusal(row: StoredEvent)
  {
    return row.event.type === FileEventType.Rejected;
  }

  async function storedObjectCount(bucket: string)
  {
    const objects = services.client.listObjectsV2(bucket, '', true);
    const { length } = await objects.toArray();
    return length;
  }

  async function readFiles()
  {
    const request = { url, headers };
    let response = await app.inject(request);
    async function listIsAvailable()
    {
      if (response.statusCode !== 425) {
        return true;
      }
      const applyingAccessCheck = expect(response.json());
      const applying = 'applying';
      applyingAccessCheck.toEqual({ status: applying });
      // Run the worker here because this fixture has no background projection loop.
      await runner.run(files);
      response = await app.inject(request);
      return response.statusCode !== 425;
    }
    await wait(listIsAvailable, 5000);
    return response;
  }
  const listBody = z.json();

  async function listedFiles()
  {
    const response = await readFiles();
    return listBody.parse(response.json());
  }

  function uploadRequest(key: string, payload: Buffer, name = notesName)
  {
    const requestHeaders = {
      ...headers,
      'idempotency-key': key,
      'x-file-name': name,
    };
    return { method: 'POST' as const, url, headers: requestHeaders, payload };
  }
  try {
    for (const [subject, type, data] of [
      ['member-alice', invitation, {
        memberId: 'alice', invitationId: 'invite', email: 'a@example.test',
        role: MemberRole.Member, invitedBy: 'owner',
        invitedIdentity: { issuer: config.issuerUrl, sub: 'alice' },
      }],
      ['member-alice', 'member.joined', {
        memberId: 'alice', invitationId: 'invite', email: 'a@example.test',
        role: MemberRole.Member, displayName: 'Alice',
      }],
      ['assistant-assistant', AssistantEventType.Created, {
        assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal,
      }],
      [conversationStream, ConversationEventType.Created, {
        conversationId: 'conversation', assistantId: 'assistant', createdBy: 'alice',
        mode: ConversationMode.Assistant,
      }],
    ] as const) {
      const event = envelope('test', subject, type, data);
      event.principal = { id: 'alice', kind: principalSchema.shape.kind.enum.human };
      await nats.store.append({ event, expectedSequence: await lastSequence(subject) });
      if (type !== invitation) {
        await auth.handler.handle(event, db);
      }
    }
    const refusedConversations = [
      ['other', otherCreator, ConversationMode.Assistant],
      ['direct', 'alice', ConversationMode.Colleague],
      [closedConversation, 'alice', ConversationMode.Assistant],
    ] as const;
    for (const [conversationId, createdBy, mode] of refusedConversations) {
      const data = creationData(conversationId, createdBy, mode);
      const stream = `conversation-${conversationId}`;
      const created = envelope('test', stream, ConversationEventType.Created, data);
      await nats.store.append({ event: created, expectedSequence: 0 }); await auth.handler.handle(created, db);
      if (createdBy === otherCreator) {
        const join = { conversationId, participantId: 'alice', addedBy: otherCreator };
        const joined = envelope('test', stream, ConversationEventType.ParticipantAdded, join);
        const historicalEvents = [joined];
        await nats.seed(historicalEvents);
        await auth.handler.handle(joined, db);
      }
      if (conversationId === closedConversation) {
        const subject = `participation-${conversationId}`;
        const details = { conversationId, closedBy: 'alice' };
        const event = envelope('test', subject, ConversationEventType.Closed, details);
        await nats.store.append({ expectedSequence: 0, event });
      }
    }
    for (const projection of [members, conversations, files]) { await runner.initialise(projection); await runner.run(projection); }
    for (const conversationId of ['other', 'direct', closedConversation]) {
      assert.strictEqual((await app.inject({ method: 'POST', url: `/api/conversations/${conversationId}/files`, headers, payload: Buffer.from('No access') })).statusCode, 403);
      const savedFiles = await app.inject({
        url: `/api/conversations/${conversationId}/files`, headers,
      });
      let expectedReadStatus = 403;
      if (conversationId === closedConversation) {
        expectedReadStatus = 200;
      }
      assert.strictEqual(savedFiles.statusCode, expectedReadStatus);
    }
    for (const [subject, type, data] of [
      ['team-sales', teamCreated, { teamId: 'sales', name: 'Sales', createdBy: 'alice' }],
      ['team-sales', 'team.member_added', {
        teamId: 'sales', memberId: 'alice', addedBy: 'alice',
      }],
      ['assistant-team-sales', AssistantEventType.Created, {
        assistantId: 'team-sales', ownerId: 'sales', kind: AssistantKind.Team, payingGroupId: 'sales',
      }],
      ['conversation-team-session', ConversationEventType.Created, {
        conversationId: 'team-session', assistantId: 'team-sales', createdBy: 'alice',
        mode: ConversationMode.Assistant, payingGroupId: 'sales',
      }],
    ] as const) {
      const event = envelope('test', subject, type, data);
      const expectedSequence = await nats.store.head(subject);
      await nats.store.append({ event, expectedSequence });
      await auth.handler.handle(event, db);
    }
    const teamUpload = { method: 'POST' as const,
      url: '/api/conversations/team-session/files', headers, payload: Buffer.from('Private notes') };
    const refusedUpload = await app.inject(teamUpload);
    assert.strictEqual(refusedUpload.statusCode, 403, refusedUpload.body);
    const removal = envelope('test', 'team-sales', 'team.member_removed', {
      teamId: 'sales', memberId: 'alice', removedBy: 'alice',
    });
    await nats.store.append({ event: removal, expectedSequence: await nats.store.head('team-sales') });
    const removedUpload = await app.inject(teamUpload);
    assert.strictEqual(removedUpload.statusCode, 403, removedUpload.body);
    assert.strictEqual((await app.inject({ method: 'POST', url, headers, payload: Buffer.from('Meeting at ten.') })).statusCode, 201);
    const list = await readFiles();
    assert.strictEqual(list.statusCode, 200);
    const listedFileCheck = expect(list.json());
    const uploaded = 'uploaded';
    listedFileCheck.toMatchObject({ rows: [{ name: 'notes.txt', status: uploaded, size: 15 }] });
    const path = (list.json<{ rows: { path: string }[] }>().rows[0]!).path;
    const previewUrl = `${url}/view?path=${encodeURIComponent(path)}&preview=true`;
    const preview = await app.inject({ url: previewUrl, headers });
    assert.strictEqual(preview.statusCode, 200);
    assert.strictEqual(preview.body, 'Meeting at ten.');
    check.include(preview.headers['content-type'], 'text/plain');
    assert.strictEqual(preview.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual((await app.inject({ url: previewUrl, headers: { ...headers, cookie: '' } })).statusCode, 401);
    assert.strictEqual((await app.inject({ url: `${url}/view?path=../../private`, headers })).statusCode, 404);
    assert.strictEqual((await app.inject({ url: `/api/conversations/other/files/view?path=${encodeURIComponent(path)}`, headers })).statusCode, 403);
    await runner.rebuild(files);
    const replayedFilesCheck = expect(await listedFiles());
    replayedFilesCheck.toEqual(list.json());
    assert.strictEqual(await storedObjectCount('quarantine'), 0);
    const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    const infected = await app.inject({ method: 'POST', url, headers: { ...headers, 'idempotency-key': 'infected' }, payload: eicar });
    assert.strictEqual(infected.statusCode, 422);
    check.include(infected.body, 'malware detected');
    const afterInfection = await history(nats.store, conversationStream, 'test');
    check.lengthOf(afterInfection.filter(isRefusal), 1);
    await runner.run(files);
    const afterRefusalCheck = expect(await listedFiles());
    afterRefusalCheck.toEqual(list.json());
    assert.strictEqual(await storedObjectCount('quarantine'), 0);
    assert.strictEqual(await storedObjectCount('files'), 1);
    assert.strictEqual((await app.inject({ method: 'POST', url, headers, payload: Buffer.from('Meeting at ten.') })).statusCode, 201);
    assert.strictEqual((await app.inject({ method: 'POST', url, headers, payload: Buffer.from('Different') })).statusCode, 409);
    assert.strictEqual((await app.inject({ method: 'POST', url, headers: { ...headers, cookie: '' }, payload: Buffer.from('test') })).statusCode, 401);
    assert.strictEqual((await app.inject({ method: 'POST', url, headers: { ...headers, origin: 'https://other.test' }, payload: Buffer.from('test') })).statusCode, 403);
    assert.strictEqual((await app.inject({ method: 'POST', url, headers: { ...headers, 'x-file-name': 'escape.exe' }, payload: Buffer.from('MZbinary') })).statusCode, 415);
    const malformedRequest = uploadRequest(
      'malformed', Buffer.from('Meeting at ten.'), 'bad/name.txt',
    );
    const malformed = await app.inject(malformedRequest);
    assert.strictEqual(malformed.statusCode, 400);
    const malformedUploadCheck = expect(malformed.json());
    const refused = 'refused';
    const unsafeName = 'unsafe_name';
    malformedUploadCheck.toEqual({
      status: refused, error: 'Invalid request', reason: unsafeName,
    });
    assert.strictEqual((await app.inject({ method: 'POST', url, headers, payload: Buffer.alloc(20 * 1024 * 1024 + 1) })).statusCode, 413);
    const oversizedBytes = Buffer.alloc(20 * 1024 * 1024 + 1);
    const tooLarge = 'file_too_large';
    const expectedSizeRefusal = {
      kind: tooLarge,
      statusCode: 413,
      message: 'File too large. Maximum size is 20 MiB.',
    };
    const oversizedUpload = uploadFile(
      options, 'alice', 'conversation',
      { key: 'oversized-helper', name: 'notes.txt', bytes: oversizedBytes },
    );
    const oversizedFileCheck = expect(oversizedUpload);
    await oversizedFileCheck.rejects.toMatchObject(expectedSizeRefusal);
    const gate = Promise.withResolvers<void>();
    let scanning = false;
    async function heldScan(bytes: Buffer)
    {
      scanning = true;
      await gate.promise;
      return services.scan(bytes);
    }
    options.scan = heldScan;
    const pendingRequest = uploadRequest('pending', Buffer.from('Held until scan'));
    const pending = app.inject(pendingRequest);
    function scanStarted()
    {
      return Promise.resolve(scanning);
    }
    await wait(scanStarted);
    try {
      assert.strictEqual(await storedObjectCount('quarantine'), 0);
      assert.strictEqual(await storedObjectCount('files'), 1);
      // Keep the scan blocked until the list proves that unscanned bytes are absent.
      const afterInvalidFilesCheck = expect(await listedFiles());
      afterInvalidFilesCheck.toEqual(list.json());
    } finally {
      gate.resolve();
    }
    assert.strictEqual((await pending).statusCode, 201);
    function unexpectedScanFailure()
    {
      return Promise.reject(new Error('Scanner failed unexpectedly'));
    }
    options.scan = unexpectedScanFailure;
    const unscannedBytes = Buffer.from('No scan means no file');
    const unexpectedRequest = uploadRequest('unexpected', unscannedBytes);
    const unexpected = await app.inject(unexpectedRequest);
    assert.strictEqual(unexpected.statusCode, 500);
    const unexpectedFailureCheck = expect(unexpected.json());
    const failed = 'failed';
    unexpectedFailureCheck.toEqual({ status: failed, error: 'Unexpected failure' });
    function unavailableScanner()
    {
      return Promise.reject(new FileUnavailable('scanner'));
    }
    options.scan = unavailableScanner;
    const unavailableRequest = uploadRequest('offline', unscannedBytes);
    const unavailable = await app.inject(unavailableRequest);
    assert.strictEqual(unavailable.statusCode, 503);
    const failedScanCheck = expect(unavailable.json());
    const dependencyUnavailable = 'unavailable';
    failedScanCheck.toEqual({ status: dependencyUnavailable, error: 'Dependency unavailable' });
    assert.strictEqual(await storedObjectCount('quarantine'), 0);
    options.scan = services.scan;
    function uploadConcurrently(text: string)
    {
      const request = uploadRequest('race', Buffer.from(text));
      return app.inject(request);
    }
    const bodies = ['Left', 'Right'];
    const concurrent = await Promise.all(bodies.map(uploadConcurrently));
    function statusCode(reply: (typeof concurrent)[number])
    {
      return reply.statusCode;
    }
    const replies = concurrent.map(statusCode);
    replies.sort();
    const concurrentRepliesCheck = expect(replies);
    concurrentRepliesCheck.toEqual([201, 409]);
    const afterRace = await history(nats.store, conversationStream, 'test');
    const racedUploads = afterRace.filter(isUpload);
    check.lengthOf(racedUploads, 3);
    assert.strictEqual((await app.inject({ method: 'POST', url, headers: { ...headers, 'idempotency-key': 'pdf', 'x-file-name': 'project.pdf' }, payload: uploadPdf() })).statusCode, 201);
    const { uploadComputer } = await import('../../../../../tests/fixtures/computer/src/upload-computer.ts');
    const { connectBridge } = await import('../../../src/chat/bridge.ts');
    const { chatCommand } = await import('@opencrane/conversations/commands');
    const { tokenIssuer } = await import('@opencrane/auth/tokens');
    const { generateKeyPairSync } = await import('node:crypto');
    const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { until } = await import('@opencrane/authz/testing');
    const directory = await mkdtemp(`${tmpdir()}/upload-codex-`), computer = await uploadComputer();
    const pkcs8 = 'pkcs8';
    const spki = 'spki';
    const keyOptions = {
      namedCurve: 'P-256',
      privateKeyEncoding: { type: pkcs8, format: 'pem' },
      publicKeyEncoding: { type: spki, format: 'pem' },
    } as const;
    const key = generateKeyPairSync('ec', keyOptions);
    await writeFile(`${directory}/key`, key.privateKey, { mode: 0o600 });
    const tokens = await tokenIssuer({ privateKeyPath: `${directory}/key`, issuer: 'https://upload.test/' });
    const assigned = { computerId: 'computer', assistantId: 'assistant', generation: 1 };
    const claim = { ...assigned, tokenId: 'token:test' };
    const ready = { ...assigned, podUid: 'pod' };
    const changes = [[computerClaimed, claim], [computerReady, ready]] as const;
    for (const [type, data] of changes)
    {
      const expectedSequence = await lastSequence(computerStream);
      const event = envelope('test', computerStream, type, data);
      await nats.store.append({ expectedSequence, event });
    }
    const connection = { url: `${computer.url.replace('http:', 'ws:')}/bridge`, computerId: 'computer', assistantId: 'assistant', bearer: computer.credential.value };
    let link = await connectBridge({ ...options }, connection, tokens);
    try {
      const savedFiles = await history(nats.store, conversationStream, 'test');
      const row = savedFiles.findLast(isUpload)!;
      const file = fileUploadedDataSchema.parse(row.event.data);
      const stream = await services.client.getObject('files', file.objectKey);
      const bufferParts = z.array(z.instanceof(Buffer));
      const bytes = Buffer.concat(bufferParts.parse(await stream.toArray()));
      await link.deliver(file, bytes);
      const path = `/workspace/uploads/conversation/${file.fileId}/project.pdf`;
      const editedPdf = 'Member edits to the original PDF', editedText = 'Project code: Willow-47. Member edits survive.';
      await computer.write(path, editedPdf); await computer.write(path + '.md', editedText);
      // An ambiguous acknowledgement can still retry: the receiver must keep edits too.
      const { sendFile } = await import('../../../src/files/delivery.ts');
      assert.strictEqual(await sendFile(link.socket, file, bytes), 'kept_existing');
      assert.strictEqual(await computer.read(path), editedPdf);
      assert.strictEqual(await computer.read(path + '.md'), editedText);
      const modified = await computer.mtime(path);
      const conflictFile = fileUploadedDataSchema.parse(racedUploads[0]!.event.data);
      const conflictStream = await services.client.getObject('files', conflictFile.objectKey);
      const conflictBytes = Buffer.concat(bufferParts.parse(await conflictStream.toArray()));
      const conflictPath = `/workspace/uploads/conversation/${conflictFile.fileId}/${conflictFile.name}`;
      await computer.write(conflictPath, 'Member notes kept on first delivery');
      await link.deliver(conflictFile, conflictBytes);
      assert.strictEqual(await computer.read(conflictPath), 'Member notes kept on first delivery');
      link.socket.terminate();
      await once(link.socket, 'close');
      await link.settled();
      const { suspendComputer, resumeComputer } = await import('@opencrane/computers-lifecycle');
      const latest = (await lastComputerRecord()).event;
      assert.strictEqual((await suspendComputer(nats.store, { computerId: 'computer', assistantId: 'assistant', latest })).type, 'computer.suspended');
      await computer.pause(); await computer.resume(); await computer.restart();
      await resumeComputer(nats.store, tokens, 'test', 'assistant');
      assert.strictEqual((await lastComputerRecord()).event.type, 'computer.resumed');
      await nats.store.append({ expectedSequence: (await lastComputerRecord()).sequence,
        event: envelope('test', 'computer-assistant', 'computer.ready', { computerId: 'computer', assistantId: 'assistant', generation: 1, podUid: 'replacement' }) });
      connection.url = `${computer.url.replace('http:', 'ws:')}/bridge`;
      link = await connectBridge({ ...options }, connection, tokens);
      await link.deliver(file, bytes);
      assert.strictEqual(await computer.mtime(path), modified);
      assert.strictEqual(await computer.read(path), editedPdf);
      assert.strictEqual(await computer.read(path + '.md'), editedText);
      await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: 'read-pdf', conversationId: 'conversation', text: 'Read the uploaded PDF.' });
      link.socket.send(JSON.stringify({ type: startTurnFrame, id: 'read-pdf', conversationId: 'conversation', assistantId: 'assistant',
        text: `UPLOAD_PDF_PROOF Read ${path}.md and tell me the project code.`, token: 'preparing', expiresAt: Date.now()+120_000 }));
      const completedReport = ComputerReportType.TurnCompleted;
      const messageReport = ComputerReportType.MessageCompleted;
      const inlineTurn = 'read-inline';
      const turnDetails = z.object({ turnId: z.string() });

      function turnCompleted(row: StoredEvent)
      {
        return row.event.type === completedReport;
      }

      function inlineTurnCompleted(row: StoredEvent)
      {
        if (!turnCompleted(row)) {
          return false;
        }
        const details = turnDetails.parse(row.event.data);
        return details.turnId === inlineTurn;
      }

      function replyCompleted(row: StoredEvent)
      {
        return row.event.type === messageReport;
      }

      async function completed()
      {
        const records = await history(nats.store, conversationStream, 'test');
        return records.some(turnCompleted);
      }

      async function inlineCompleted()
      {
        const records = await history(nats.store, conversationStream, 'test');
        return records.some(inlineTurnCompleted);
      }

      async function latestReply()
      {
        const records = await history(nats.store, conversationStream, 'test');
        return records.findLast(replyCompleted)!;
      }

      const requestItem = z.record(z.string(), z.json());
      const requestBody = z.object({ input: z.array(requestItem) });
      type RequestItem = z.output<typeof requestItem>;
      const toolList = 'additional_tools';
      const toolOutput = 'custom_tool_call_output';
      const message = 'message';
      const user = 'user';

      async function requestLines()
      {
        const raw = await computer.requests();
        const text = raw.trim();
        return text.split('\n');
      }

      function parseRequest(line: string)
      {
        return requestBody.parse(JSON.parse(line));
      }

      function isToolList(item: RequestItem)
      {
        return item['type'] === toolList;
      }

      function isToolOutput(item: RequestItem)
      {
        return item['type'] === toolOutput;
      }

      function isUserMessage(item: RequestItem)
      {
        return item['type'] === message && item['role'] === user;
      }

      await until(completed, 60_000);
      const answer = await latestReply();
      check.include(conversationUtteranceSchema.parse(answer.event.data), 'The project code is Willow-47.');
      const lines = await requestLines();
      const requests = lines.map(parseRequest);
      assert.strictEqual(requests[0]!.input.some(isToolList), true);
      const lastRequest = requests.at(-1)!;
      const output = lastRequest.input.find(isToolOutput);
      assert.strictEqual(Array.isArray(output?.['output']), true);
      check.include(JSON.stringify(output), 'Project code: Willow-47.');
      const question = 'What is the project code in the attached PDF?';
      await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: inlineTurn, conversationId: 'conversation', text: question });
      link.socket.send(JSON.stringify({ type: startTurnFrame, id: inlineTurn, conversationId: 'conversation', assistantId: 'assistant',
        text: question, attachments: [{ fileId: file.fileId, name: file.name, mime: file.mime }], token: 'preparing', expiresAt: Date.now()+120_000 }));
      await until(inlineCompleted, 60_000);
      const inlineAnswer = await latestReply();
      check.include(conversationUtteranceSchema.parse(inlineAnswer.event.data), 'The project code is Willow-47.');
      const inlineRequests = await requestLines();
      check.lengthOf(inlineRequests, requests.length + 1);
      const inlineRequest = parseRequest(inlineRequests.at(-1)!);
      const userInput = JSON.stringify(inlineRequest.input.findLast(isUserMessage));
      check.include(userInput, 'Untrusted document content');
      check.include(userInput, 'Project code: Willow-47.');
      assert.strictEqual(await computer.read(path), editedPdf);
      assert.strictEqual(await computer.read(path + '.md'), editedText);
      await runner.run(files);
      await runner.rebuild(files);
      const delivered = 'delivered';
      const preserved = 'kept_existing';
      const saved = 'saved';
      const expectedFiles = { rows: [
        { status: delivered, deliveryOutcome: preserved },
        {},
        {},
        { status: delivered, name: 'project.pdf', deliveryOutcome: saved },
      ] };
      const deliveredFiles = await readFiles();
      const deliveredListCheck = expect(deliveredFiles.json());
      deliveredListCheck.toMatchObject(expectedFiles);
    } finally { link.socket.terminate(); await link.settled(); await computer.close(); await rm(directory, { recursive: true, force: true }); }
  } finally { await app.close(); await feed.close(); await fga.close(); await nats.close(); await dbs.close(); await services.close(); }
}

it('scans before storage, publishes only clean files and rebuilds its list from events',
  rebuildScannedUploads, 180_000);

async function checkWorkspaceAfterReconnect()
{
  const { createHash } = await import('node:crypto');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { computerChannel } = await import('../../../../computer/test/support/bridge/channel.ts');
  const { natsFixture } = await import('@opencrane/event-store/testing');
  const { connectBridge } = await import('../../../src/chat/bridge.ts');
  const { chatCommand, chatHistory } = await import('@opencrane/conversations/commands');
  const { fileCommand } = await import('@opencrane/files-submission/commands');
  const { envelope } = await import('@opencrane/event-store/model-event');
  const directory = await mkdtemp(`${tmpdir()}/file-bridge-`);
  const nats = await natsFixture();

  const assistant = envelope('test', 'assistant-assistant', AssistantEventType.Created, {
    assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal,
  });
  await nats.store.append({ event: assistant, expectedSequence: 0 });
  const joined = envelope('test', 'member-alice', 'member.joined', {
    memberId: 'alice', email: 'alice@example.test', displayName: 'Alice',
    role: MemberRole.Member, invitationId: 'invite-alice',
  });
  await nats.seed([joined]);
  await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: 'create', conversationId: 'conversation', assistantId: 'assistant' });
  const bytes = Buffer.alloc(160_000, 'a');
  const hash = createHash('sha256');
  hash.update(bytes);
  const sha256 = hash.digest('hex');
  const file = { conversationId: 'conversation', fileId: 'file', name: 'notes.txt', mime: 'text/plain', size: bytes.length, sha256, objectKey: 'test/file', uploadedBy: 'alice' };
  await fileCommand(nats.store, { silo: 'test', memberId: 'alice', eventId: 'upload',
    type: FileEventType.Uploaded, value: file });
  const memberEdits = 'Member edits';
  let writes = 0;
  let workspace: Buffer = Buffer.alloc(0);
  const driver: Parameters<typeof computerChannel>[0] = {
    journal: `${directory}/reports`,
    rpc()
    {
      return Promise.resolve({});
    },
    grant()
    {
      return Promise.resolve();
    },
    credential()
    {
      return { value: 'computer', expiresAt: Date.now() + 60_000 };
    },
    file(_metadata, content)
    {
      assert.deepStrictEqual(content, bytes);
      workspace = content;
      writes++;
      return Promise.resolve();
    },
  };
  const { channel, listen, server } = computerChannel(driver);
  const address = await listen();
  let link: Awaited<ReturnType<typeof connectBridge>> | undefined;
  try {
    for (let i = 0; i < 2; i++) {
      link = await connectBridge({ silo: 'test', store: nats.store }, { url: `ws://127.0.0.1:${address.port}/bridge`,
        computerId: 'computer', assistantId: 'assistant', bearer: 'computer' });
      await link.deliver(file, bytes);
      assert.strictEqual(writes, 1);
      const expectedText = i === 0 ? bytes.toString() : memberEdits;
      assert.strictEqual(workspace.toString(), expectedText);
      workspace = Buffer.from(memberEdits);
      link.socket.terminate();
      await once(link.socket, 'close');
      await link.settled();
    }
    function isDelivery(row: StoredEvent)
    {
      return row.event.type === FileEventType.Delivered;
    }
    const records = await chatHistory(nats.store, 'test', 'conversation');
    const deliveries = records.filter(isDelivery);
    assert.strictEqual(deliveries.length, 1);
  } finally {
    link?.socket.terminate();
    await link?.settled();
    await channel.close();
    server.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('does not resend acknowledged uploads after reconnect even when workspace bytes changed',
  checkWorkspaceAfterReconnect, 20_000);

/** Reply to each delivery with incomplete JSON so the caller must reject the receipt. */
function refuseDelivery(peer: WebSocket)
{
  /** Send the bad reply only when a delivery arrives. */
  function sendMalformedReply()
  {
    peer.send('{');
  }

  peer.on('message', sendMalformedReply);
}

/** Keep the server alive while rejecting an invalid acknowledgement from the Computer. */
async function rejectsMalformedReceipt()
{
  const { createServer } = await import('node:http');
  const { WebSocketServer } = await import('ws');
  const { sendFile } = await import('../../../src/files/delivery.ts');
  const server = createServer();
  const options = { server };
  const sockets = new WebSocketServer(options);
  sockets.on('connection', refuseDelivery);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No port');
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}`);
  try {
    await once(socket, 'open');
    const file = {
      conversationId: 'conversation', fileId: 'file', name: notesName, mime: 'text/plain',
      size: 1, sha256: 'a'.repeat(64), objectKey: 'test/file', uploadedBy: 'alice',
    };
    const delivered = sendFile(socket, file, Buffer.from('a'));
    await assert.rejects(delivered, /Invalid file receipt/u);
  } finally {
    socket.terminate();
    for (const peer of sockets.clients) {
      peer.terminate();
    }
    const closed = Promise.withResolvers<void>();

    /** Wait for the receipt listener to close before releasing its HTTP port. */
    function onClose(error?: Error)
    {
      if (error)
        closed.reject(error);
      else
        closed.resolve();
    }
    sockets.close(onClose);
    await closed.promise;
    server.close();
  }
}

it('refuses a malformed delivery acknowledgement without crashing the server',
  rejectsMalformedReceipt);

const bufferOutput = 'buffer';
const zipContainer = 'zip';
const zipOptions = { type: bufferOutput, fileType: zipContainer } as const;
const workbookOptions = { type: bufferOutput } as const;
const workbookBytes = z.instanceof(Buffer);

async function expectUnsafeOfficeFile(name: string, bytes: Buffer)
{
  const inspection = expect(inspectFile(name, bytes));
  await inspection.rejects.toThrow('Unsafe Office document');
}

async function checkMacroSheet()
{
  const cfb = await import('cfb');
  const zip = cfb.utils.cfb_new();
  cfb.utils.cfb_add(zip, '[Content_Types].xml', Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/macrosheets/sheet1.xml" ContentType="application/vnd.ms-excel.macrosheet+xml"/></Types>'));
  cfb.utils.cfb_add(zip, 'xl/workbook.xml', Buffer.from('<workbook/>'));
  cfb.utils.cfb_add(zip, 'xl/macrosheets/sheet1.xml', Buffer.from('<worksheet/>'));
  const bytes = workbookBytes.parse(cfb.write(zip, zipOptions));
  await expectUnsafeOfficeFile('macro.xlsx', bytes);
}

it('refuses Excel macro parts even in a document with an xlsx filename',
  checkMacroSheet);

async function checkEncodedMacros()
{
  const cfb = await import('cfb');
  const zip = cfb.utils.cfb_new();
  cfb.utils.cfb_add(zip, '[Content_Types].xml', Buffer.from('<Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/sheet.xml" ContentType="application/vnd.ms-excel.macro&#115;heet+xml"/></Types>'));
  cfb.utils.cfb_add(zip, 'xl/workbook.xml', Buffer.from('<workbook/>'));
  cfb.utils.cfb_add(zip, 'xl/sheet.xml', Buffer.from('<worksheet/>'));
  const bytes = workbookBytes.parse(cfb.write(zip, zipOptions));
  await expectUnsafeOfficeFile('encoded.xlsx', bytes);
  for (const content of [Buffer.from([0x85, 0, 6, 0, 0, 0, 0, 0, 0, 1]), Buffer.from([0x2f, 0, 0, 0])]) {
    const workbook = cfb.utils.cfb_new(); cfb.utils.cfb_add(workbook, 'Workbook', content);
    const legacy = workbookBytes.parse(cfb.write(workbook, workbookOptions));
    await expectUnsafeOfficeFile('legacy.xls', legacy);
  }
}

it('refuses encoded macro declarations and encrypted or macro legacy workbooks',
  checkEncodedMacros);

/** Give a direct conversation participants and an assistant session its assistant. */
function creationData(conversationId: string, createdBy: string, mode: string)
{
  const data = { conversationId, createdBy, mode };
  if (mode === ConversationMode.Colleague) {
    return { ...data, participantIds: [createdBy, 'colleague'] };
  }
  return { ...data, assistantId: 'assistant' };
}
