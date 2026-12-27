/** @file Check publication retries, rejected files and download access before and after chat closure. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { it, vi } from 'vitest';
import { WebSocket } from 'ws';

import { encodeSession } from '@opencrane/auth/session';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { agentFileChangedDataSchema } from '@opencrane/events-files/changes';
import { fileUploadedDataSchema } from '@opencrane/events-files';
import { conversations } from '@opencrane/projections-conversations-feed';
import { files } from '@opencrane/projections-files';

import { computerChannel } from '../../../../computer/test/support/bridge/channel.ts';
import { recordReport } from '../../../src/chat/reports/reports.ts';
import { pullArtifact } from '../../../src/files/artifacts.ts';
import { uploadFile } from '../../../src/files/inspection/upload.ts';
import { buildServer } from '../../../src/server.ts';
import { ActorId, SessionFrame } from '../../conversations/examples.ts';
import {
  assistantArtifact, completionReport, isCard, isUpload, publicationCard,
  publicationTimeoutMs, unavailableDesktop, unavailablePath,
} from '../../support/uploads/assistant-publication.ts';
import { uploadServices } from '../../support/uploads/upload-services.ts';
import { viewFixture } from '../../support/viewing/view-fixture.ts';

const maxChunkBytes = 32 * 1024;
const maxArtifactBytes = 20 * 1024 * 1024;
const credentialLifetimeMs = 120_000;
const sessionLifetimeSeconds = 300;
const millisecondsPerSecond = 1_000;
const unsupported = 'unsupported_type';
const infected = 'infected';
const removed = 'deleted';
const raceName = 'race.txt';
const person = { silo: 'test', memberId: ActorId.Alice };
const bytes = Buffer.from('A sample assistant report.');
const refusals = [
  { name: 'unsafe.exe', bytes: Buffer.from('Not a supported file'),
    reason: unsupported },
  { name: 'infected.txt', bytes: Buffer.from(
    'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'), reason: infected },
];

type Fixture = Awaited<ReturnType<typeof viewFixture>>;
type FileServices = Awaited<ReturnType<typeof uploadServices>>;

/** Serve the current bytes in chunks on the same WebSocket used by the Computer. */
async function openBridge(directory: string)
{
  let currentBytes: Buffer = bytes;

  /** Simulate a file disappearing or being replaced after the first delivery. */
  function replace(content: Buffer)
  {
    currentBytes = content;
  }

  /** Return a bounded portion of the currently available file. */
  function readChunk(_id: string, offset: number)
  {
    return Promise.resolve(currentBytes.subarray(offset, offset + maxChunkBytes));
  }

  /** The test bridge has no external provider that needs an access token. */
  function grant()
  {
    return Promise.resolve();
  }

  /** Acknowledge control messages without starting a model. */
  function rpc()
  {
    return Promise.resolve({});
  }

  /** Give the local bridge an unexpired fixture credential. */
  function credential()
  {
    return { value: 'fixture', expiresAt: Date.now() + credentialLifetimeMs };
  }

  const driver = { journal: `${directory}/reports`, readArtifact: readChunk, grant, rpc, credential };
  const { server, channel, listen } = computerChannel(driver);
  const address = await listen();
  const socketOptions = { headers: { 'x-bridge-token': 'fixture' } };
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/bridge`, socketOptions);
  await once(socket, 'open');
  const resume = { type: SessionFrame.Resume, since: 0 };
  socket.send(JSON.stringify(resume));
  const readArtifact = pullArtifact.bind(undefined, socket);

  /** Close the connection before removing the report journal. */
  async function close()
  {
    socket.terminate();
    await channel.close();
    server.close();
  }

  return { readArtifact, replace, close };
}

/** Use the chat's own authorisation and the scanner connected to the temporary object store. */
function fileOptions(fixture: Fixture, services: FileServices)
{
  return {
    silo: person.silo, store: fixture.nats.store, db: fixture.db,
    feed: fixture.feed, binding: fixture.binding, ...services,
  };
}

type Options = ReturnType<typeof fileOptions>;
type Bridge = Awaited<ReturnType<typeof openBridge>>;

/** Stop after storage, recover from the saved upload and publish only a single file card. */
async function publishAfterInterruption(options: Options, bridge: Bridge)
{
  const context = {
    silo: person.silo, computerId: 'desktop', assistantId: 'assistant',
    files: options, readArtifact: bridge.readArtifact,
  };
  const message = { id: 'request', conversationId: 'chat', text: 'Create a report' };
  await chatCommand(options.store, person, message);
  const report = completionReport(assistantArtifact(bytes));
  const append = options.store.append.bind(options.store);

  /** Interrupt only the card, after the file has already been uploaded. */
  async function interruptCard(command: Parameters<typeof append>[0])
  {
    if (publicationCard(command))
      throw new Error('Interrupted publication');
    return append(command);
  }

  const appends = vi.spyOn(options.store, 'append');
  appends.mockImplementation(interruptCard);
  try {
    await assert.rejects(recordReport(options.store, context, report), /Interrupted publication/u);
  } finally {
    appends.mockRestore();
  }
  bridge.replace(Buffer.alloc(0));
  assert.equal(await recordReport(options.store, context, report), 'recorded');
  assert.equal(await recordReport(options.store, context, report), 'duplicate');
  const rows = await chatHistory(options.store, person.silo, 'chat');
  const cards = rows.filter(isCard);
  assert.equal(cards.length, 1);
  const data = agentFileChangedDataSchema.parse(cards[0]?.event.data);
  const saved = JSON.stringify(rows);
  assert.equal(saved.includes(bytes.toString()), false);
  return { context, report, path: data.path };
}

/** Allow the original requester to download the file and deny a different member. */
async function checkDownloads(
  app: ReturnType<typeof buildServer>, fixture: Fixture, path: string,
)
{
  await fixture.runner.run(conversations);
  for (const memberId of [ActorId.Alice, ActorId.Bob]) {
    const now = Math.floor(Date.now() / millisecondsPerSecond);
    const session = {
      sub: memberId, orgId: 'org-test', roles: [], authTime: now, exp: now + sessionLifetimeSeconds,
    };
    const cookie = encodeSession(fixture.config, session);
    const request = {
      url: `/api/conversations/chat/files/view?path=${path}`,
      headers: { cookie: `${fixture.config.cookieName}=${cookie}` },
    };
    const response = await app.inject(request);
    assert.equal(response.statusCode, memberId === ActorId.Alice ? 200 : 403);
    if (memberId === ActorId.Alice)
      assert.deepEqual(response.rawPayload, bytes);
  }
}

/** Refuse unsupported, infected and oversized files without publishing another download. */
async function checkRefusals(
  bridge: Bridge, publication: Awaited<ReturnType<typeof publishAfterInterruption>>,
)
{
  const { context, report } = publication;
  const { store } = context.files;
  let sequence = 1;
  for (const refusal of refusals) {
    bridge.replace(refusal.bytes);
    const changed = assistantArtifact(refusal.bytes, refusal.name);
    const turnId = `refusal-${sequence}`;
    const request = { id: turnId, conversationId: 'chat', text: 'Create another file' };
    await chatCommand(store, person, request);
    const previousSequence = sequence;
    sequence += 1;
    const refused = { ...report, previousSequence, sequence, turnId, artifacts: [changed] };
    assert.equal(await recordReport(store, context, refused), 'recorded');
    const saved = await chatHistory(store, person.silo, 'chat');
    const cards = saved.filter(isCard);
    const data = agentFileChangedDataSchema.parse(cards.at(-1)?.event.data);
    assert.equal(data.path, unavailablePath);
    assert.equal(data.changeType, removed);
    assert.equal(data.reason, refusal.reason);
  }
  const oversized = { ...assistantArtifact(bytes), size: maxArtifactBytes + 1 };
  const tooLarge = {
    ...report, previousSequence: sequence, sequence: sequence + 1, artifacts: [oversized],
  };
  await assert.rejects(recordReport(store, context, tooLarge));
}

/** Close the chat during inspection and verify the late upload never enters the event log. */
async function closeDuringScan(fixture: Fixture, options: Options)
{
  const scanned = Promise.withResolvers<void>();
  const releaseScan = Promise.withResolvers<void>();

  /** Isolate the access failure by marking the bytes clean. */
  function cleanVerdict()
  {
    return 'clean' as const;
  }

  /** Hold the scan while the closing event is saved. */
  async function scanDuringClose()
  {
    scanned.resolve();
    await releaseScan.promise;
    return cleanVerdict;
  }

  const racingOptions = { ...options, scan: scanDuringClose };
  const input = { key: 'racing-upload', name: raceName, bytes: Buffer.from('Race file') };
  const racingUpload = uploadFile(racingOptions, person.memberId, 'chat', input);
  await scanned.promise;
  const closed = { conversationId: 'chat', closedBy: person.memberId };
  await fixture.append('conversation-chat', 'conversation.closed', closed);
  releaseScan.resolve();
  await assert.rejects(racingUpload);
  const closedRows = await chatHistory(options.store, person.silo, 'chat');
  for (const row of closedRows.filter(isUpload)) {
    const data = fileUploadedDataSchema.parse(row.event.data);
    assert.notEqual(data.name, raceName);
  }
}

/** Recheck access to the original file after a refusal and a concurrent chat closure. */
async function publishesAssistantFiles()
{
  const fixture = await viewFixture(unavailableDesktop);
  const services = await uploadServices();
  const options = fileOptions(fixture, services);
  const app = buildServer(fixture.config, { files: options });
  const directory = await mkdtemp(`${tmpdir()}/artifact-bridge-`);
  const bridge = await openBridge(directory);
  try {
    const publication = await publishAfterInterruption(options, bridge);
    await fixture.runner.initialise(files);
    await fixture.runner.run(files);
    await checkDownloads(app, fixture, publication.path);
    await checkRefusals(bridge, publication);
    await closeDuringScan(fixture, options);
    await checkDownloads(app, fixture, publication.path);
  } finally {
    await bridge.close();
    await rm(directory, { recursive: true, force: true });
    await app.close();
    await services.close();
    await fixture.close();
  }
}

it('publishes an assistant file once and downloads it only with conversation access',
  publishesAssistantFiles, publicationTimeoutMs);
