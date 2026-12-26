/** @file Check the reviewed tools, identity and attachments sent with each Computer turn. */

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { Client } from 'minio/dist/esm/minio.mjs';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { envelope } from '@opencrane/event-store/model-event';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import { systemClock } from '@opencrane/event-store/clock';
import { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import type { TurnDelivery } from '@opencrane/conversations/tool-delivery';
import { agentSessionData } from '@opencrane/conversations-turns/agent-session';
import { messageJsonSchema } from '@opencrane/protocol-json';

import { personalMemoryKeysFixture } from '../../../support/memory/delivery/personal-memory-keys.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import { processConversation, assistantSnapshot,
  type WatchOptions } from '../../../../src/chat/turns/bridge-conversation.ts';
import { issueTokens } from '../../../support/bridge/connection/issuer.ts';
import {
  AccessRole, AssistantKind, Execution, GrantResource, MessageField, SessionContext, SessionFrame,
  SharedEvent,
} from '../../examples.ts';

const permitTool = 'allow';
const askBeforeUse = 'ask';
const blockedTool = 'block';
const remoteServer = 'remote';
const remoteSource = 'remote_url';
const privateReview = 'PRIVATE_REVIEW_TEXT';
const noAccount = 'none';
const assistantId = 'assistant';
const toolStream = 'mcp-fixture';
const unavailableServer = 'unavailable';
const catalogueReady = 'ready';
const chatHistory = 'conversation-chat';
const memberHistory = 'member-person';
const toolName = 'read';
const serverId = 'fixture';
const wrongProtocol = 'Old computer cannot parse Ask';
const privateFailure = 'PRIVATE_PROVIDER_FAILURE';
const discoveryResult = 'PRIVATE_DISCOVERY_RESULT';

const catalogueLifetimeMs = 300_000;
const slowGrantMs = 600;
const toolDeadlineMs = 1000;
const afterDeadlineMs = toolDeadlineMs + 1;
const twoSlowGrantsMs = 2 * slowGrantMs + 1;
const chatText = z.string();
const enabledMode = z.enum([permitTool, askBeforeUse]);
const toolFields = z.object({
  serverId: chatText,
  definitions: z.array(chatText),
  modes: z.record(chatText, enabledMode),
});
const offeredTool = toolFields.catchall(messageJsonSchema);
const support = z.object({ type: chatText, tools: z.optional(z.array(offeredTool)) });
const frameSchema = support.catchall(messageJsonSchema);
type Frame = z.infer<typeof frameSchema>;
type OfferedTool = z.infer<typeof offeredTool>;
type SavedKind = typeof AssistantKind[keyof typeof AssistantKind];
type ToolMode = typeof permitTool | typeof askBeforeUse;
type OpenLink = Parameters<typeof processConversation>[5];
type TurnLink = Awaited<ReturnType<OpenLink>>;
type BridgeOptions = {
  kind?: SavedKind;
  binding?: boolean;
  memoryFree?: boolean;
  ask?: boolean;
  approvalWaiting?: boolean;
};

let tokens: Awaited<ReturnType<typeof issueTokens>>;

/** Use the real issuer contract without keeping the signing key on disk during the tests. */
async function prepareIssuer()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-tools-`);
  try
  {
    tokens = await issueTokens(directory);
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}
beforeAll(prepareIssuer);

type Member = ReturnType<typeof import('@opencrane/authz/members').memberAuthorisation>;
type Grant = Pick<Awaited<ReturnType<Member['use']>>, 'allowed'>;
type CheckGrant = (...input: Parameters<Member['use']>) => Promise<Grant>;

/** Let each test control grant timing and failures without a live OpenFGA instance. */
function prepareGrant()
{
  return vi.fn<CheckGrant>();
}

const use = vi.hoisted(prepareGrant);

/** Supply the grant check used by the turn reader. */
function memberAuthorisation()
{
  return { use };
}

/** Preserve the other member operations, including membership and stream checks. */
async function memberModule()
{
  const original = await vi.importActual<typeof import('@opencrane/authz/members')>(
    '@opencrane/authz/members');
  return { ...original, memberAuthorisation };
}

vi.mock('@opencrane/authz/members', memberModule);

const parsedDefinition = losslessJson('{"name":"read","inputSchema":{"type":"object"}}');
const definition = parsedDefinition.canonical;
const revision = parsedDefinition.digest;
const schemaDigest = catalogueDigest([{ name: toolName, revision }]);

afterEach(vi.restoreAllMocks);

/** Keep the append position with each event read by the conversation processor. */
function storedEvent(sequence: number, event: EventEnvelope): StoredEvent
{
  return { sequence, event };
}

/** Publish an enabled tool with review text that must stay private. */
function serverEvents(modeValue: ToolMode = permitTool)
{
  const registration = envelope('test', toolStream, 'mcp.server_registered', {
    serverId, kind: remoteServer, locator: 'https://fixture.example.test/mcp',
    registeredBy: 'person',
  });
  const checked = new Date();
  const expiry = new Date(checked.getTime() + catalogueLifetimeMs);
  const checkedAt = checked.toISOString();
  const expiresAt = expiry.toISOString();
  const tool = { name: toolName, revision, reviewed: true, costCents: 0,
    definition, review: { action: privateReview, consequence: 'Private detail',
      targetArgument: 'id', fields: ['id'], stepUp: false } };
  const discovery = envelope('test', toolStream, 'mcp.server_discovered', {
    checkedAt, expiresAt,
    serverId, connectionId: 'connection', accountMode: noAccount,
    schemaDigest, toolCount: 1,
    discoverResult: discoveryResult,
    tools: [tool],
  });
  const choice = { name: toolName, revision, reviewDigest: toolReviewDigest(tool),
    mode: blockedTool };
  const review = envelope('test', toolStream, 'mcp.server_reviewed', {
    serverId, catalogueDigest: schemaDigest, policyRevision: 2,
    connectionId: 'connection', accountMode: noAccount, reviewedBy: 'person', tools: [choice],
  });
  review.principal = { kind: MessageField.Human, id: 'person' };
  const publication = envelope('test', toolStream, 'mcp.server_published', {
    serverId, publishedBy: 'person',
  });
  const mode = envelope('test', toolStream, 'mcp.tool_mode_set', {
    serverId, connectionId: 'connection', toolName,
    toolRevision: revision, mode: modeValue, setBy: 'person',
  });
  const events = [registration, discovery, review, mode, publication];

  /** Number the provider changes in the same order as the saved history. */
  function withPosition(event: EventEnvelope, index: number)
  {
    return storedEvent(index + 1, event);
  }
  return events.map(withPosition);
}

/** Start a saved conversation with its member’s chosen execution mode. */
function conversationEvents(memoryFree = false)
{
  const created = envelope('test', chatHistory, SharedEvent.ConversationCreated, {
    conversationId: 'chat', assistantId, createdBy: 'person',
    mode: SessionContext.Agent,
  });
  const message = envelope('test', chatHistory, SharedEvent.MessagePosted, {
    conversationId: 'chat', authorId: 'person', authorKind: MessageField.Human,
    contentType: MessageField.Text, utterance: 'Saved conversation prose',
      ...(memoryFree ? { executionMode: Execution.MemoryFree } : {}),
  });
  return [storedEvent(1, created), storedEvent(2, message)];
}

/** Keep object reads observable without contacting an external storage server. */
function readableFilesFixture()
{
  const objects = new Client({ endPoint: '127.0.0.1', useSSL: false });
  const fileBytes = Buffer.from('x');

  /** Produce a fresh stream each time the assistant fetches the file. */
  function readObject()
  {
    return Promise.resolve(Readable.from([fileBytes]));
  }
  const objectReads = vi.spyOn(objects, 'getObject');
  objectReads.mockImplementation(readObject);
  return { objects, objectReads, fileBytes };
}

/** Supply the event positions and stream reader used by each test connection. */
function testStore(head: EventStore['head'], readStream: EventStore['readStream'])
{
  const store: EventStore = vi.mockObject(EventStore.prototype);
  store.head = head;
  store.readStream = readStream;
  Object.defineProperty(store, 'clock', { value: systemClock });
  return store;
}

/** Give the processor a controlled set of conversation, member and tool changes. */
function savedHistory(options: BridgeOptions)
{
  const rowsBySubject = new Map<string, StoredEvent[]>([
    [chatHistory, conversationEvents(options.memoryFree)],
    [toolStream, serverEvents(options.ask ? askBeforeUse : permitTool)],
  ]);
  const joined = envelope('test', memberHistory, SharedEvent.MemberJoined, {
    memberId: 'person', role: AccessRole.Member, email: 'person@example.test',
    displayName: 'Person', invitationId: 'invite-person',
  });
  rowsBySubject.set(memberHistory, [storedEvent(1, joined)]);
  const reads: string[] = [];

  /** Read the last available position of the requested history. */
  function head(subject?: string)
  {
    const events = subject === undefined ? [] : rowsBySubject.get(subject) ?? [];
    return Promise.resolve(events.at(-1)?.sequence ?? 0);
  }

  /** Record each read before delivering the saved events for that subject. */
  async function* readStream(subject: string)
  {
    await Promise.resolve();
    reads.push(subject);
    yield* rowsBySubject.get(subject) ?? [];
  }

  const store = testStore(head, readStream);
  return { store, reads, rowsBySubject };
}

/** Provide a typed Computer socket that captures outgoing turn frames. */
function testLink(options: BridgeOptions)
{
  const sent: string[] = [];
  const sentTurns: TurnLink['sentTurns'] = new Map<string, TurnDelivery>();
  const socket = vi.mockObject(WebSocket.prototype);

  /** Retain the exact text sent to the Computer for privacy and replay checks. */
  function send(value: string | number | object)
  {
    if (typeof value !== 'string')
      throw new Error('Expected a text turn');
    sent.push(value);
  }
  const writer = vi.spyOn(socket, 'send');
  writer.mockImplementation(send);
  const link: TurnLink = {
    connectionId: 1,
    approvalWaiting: options.approvalWaiting === true,
    socket,
    delivered: new Set<string>(),
    sentTurns,
    sentStops: new Map<string, number>(),
    deliver: vi.fn<TurnLink['deliver']>(),
  };
  return { link, sent, sentTurns };
}

/** Connect the turn processor to local histories, tools and file storage. */
function bridgeFixture(options: BridgeOptions = {})
{
  use.mockReset();
  const { store, reads, rowsBySubject } = savedHistory(options);
  const files = readableFilesFixture();
  const { link, sent, sentTurns } = testLink(options);
  const catalogueRow: IntegrationRow = {
    serverId, name: 'Fixture',
    source: { kind: remoteSource, label: 'Remote URL', detail: 'fixture.example.test' },
    version: '1', accountModel: 'Not provided', toolsAllowed: 1, toolsTotal: 1,
    status: { kind: catalogueReady, label: 'Ready', detail: 'Ready' },
  };

  /** List the reviewed server with its saved connection status. */
  function readCatalogueRows()
  {
    return Promise.resolve([catalogueRow]);
  }
  const rows = vi.fn(readCatalogueRows);

  /** Fail if delivery consults a projection instead of the supplied history. */
  function unexpectedQuery(): never
  {
    throw new Error('Turn delivery must use the saved history');
  }
  const binding = {
    silo: 'test', apiUrl: 'https://iam.invalid', storeId: 'store', authorizationModelId: 'model',
  };
  const watchOptions: WatchOptions = {
    silo: 'test', store, objects: files.objects,
    db: { query: unexpectedQuery },
    ...(options.binding ? { binding } : {}),
    catalogue: { rows },
  };
  const conversationDetails = agentSessionData({
    conversationId: 'chat', assistantId, createdBy: 'person',
    mode: SessionContext.Agent,
  });
  const conversation: AgentSession = {
    ...conversationDetails,
    conversationId: 'chat',
    createdAt: new Date().toISOString(),
    assistantKind: undefined,
  };
  const ready = envelope('test', 'computer-assistant', SharedEvent.ComputerReady, {
    assistantId, computerId: 'computer', generation: 1,
  });
  const assistant = assistantSnapshot([storedEvent(1, ready)],
    options.kind ?? AssistantKind.Personal, 'test');

  /** Open the same connection for repeated deliveries of the queued turn. */
  function openLink()
  {
    return Promise.resolve(link);
  }

  /** Deliver the current conversation with the selected Computer and member grants. */
  function process()
  {
    return processConversation(watchOptions, tokens, conversation, assistant,
      new Set<string>(), openLink);
  }
  return { process, sent, reads, rows, link, sentTurns, watchOptions, rowsBySubject, ...files };
}

/** Keep the owner’s personal instructions out of team turns. */
async function deliversOnlyPersonalIdentity(kind: SavedKind, memoryFree: boolean)
{
  const fixture = bridgeFixture({ kind, memoryFree });

  /** Supply the instructions approved by the owner of the personal assistant. */
  function readApprovedPersona()
  {
    return Promise.resolve('Your name is Willow.');
  }
  const read = vi.fn(readApprovedPersona);
  fixture.watchOptions.readApprovedPersona = read;
  try {
    personalMemoryKeysFixture();
    await fixture.process();
    assert.equal(fixture.sent.length, 1);
    const turn = reportObject(fixture.sent[0]);
    assert.equal(turn['assistantKind'], kind);
    assert.equal(turn['executionMode'], memoryFree ? Execution.MemoryFree : Execution.Restricted);
    if (kind === AssistantKind.Personal) {
      assert.equal(turn['approvedPersona'], 'Your name is Willow.');
      const readCheck = expect(read);
      readCheck.toHaveBeenCalledWith('person', assistantId);
    } else {
      const turnCheck = expect(turn);
      turnCheck.not.toHaveProperty('approvedPersona');
      const readCheck = expect(read);
      readCheck.not.toHaveBeenCalled();
    }
  } finally {
    vi.restoreAllMocks();
  }
}

/** Check the sent frame and retain any additional fields for the privacy checks. */
function reportObject(value: string | undefined)
{
  assert.ok(value, 'Expected a turn on the Computer socket');
  return frameSchema.parse(JSON.parse(value));
}

/** Count only reads of the saved tool server. */
function toolHistory(subject: string)
{
  return subject === toolStream;
}

it.each([[AssistantKind.Personal, true], [AssistantKind.Personal, false], [AssistantKind.Team, true],
  [AssistantKind.Team, false]] as const)(
  'delivers only the owner personal persona: kind=%s, Memory-free=%s', deliversOnlyPersonalIdentity);

/** Choose attachments from the saved assistant kind when the projection is missing. */
async function keepsAttachmentsForSavedPersonalKind(kind: SavedKind)
{
  const fixture = bridgeFixture({ kind });
  personalMemoryKeysFixture();
  const history = fixture.rowsBySubject.get(chatHistory);
  const created = history?.[0];
  assert.ok(created);
  const uploaded = envelope('test', chatHistory, 'file.uploaded', {
    conversationId: 'chat', fileId: 'pdf', uploadedBy: 'person', name: 'project.pdf',
    mime: 'application/pdf', size: 1, sha256: 'a'.repeat(64), objectKey: 'chat/pdf',
  });
  const posted = envelope('test', chatHistory, SharedEvent.MessagePosted, {
    conversationId: 'chat', authorId: 'person', authorKind: MessageField.Human,
    contentType: MessageField.Text, utterance: 'Read the attached PDF.', attachmentIds: ['pdf'],
  });
  const conversationRows = [created, storedEvent(2, uploaded), storedEvent(3, posted)];
  fixture.rowsBySubject.set(chatHistory, conversationRows);
  await fixture.process();
  assert.equal(fixture.sent.length, 1);
  const turn = reportObject(fixture.sent[0]);
  assert.equal(turn['assistantKind'], kind);
  assert.equal(turn['executionMode'], Execution.Restricted);
  if (kind === AssistantKind.Personal) {
    const expectedAttachments = [
      { fileId: 'pdf', name: 'project.pdf', mime: 'application/pdf' },
    ];
    const responseCheck = expect(turn['attachments']);
    responseCheck.toEqual(expectedAttachments);
    const objectRead = expect(fixture.objectReads);
    objectRead.toHaveBeenCalledExactlyOnceWith('files', 'chat/pdf');
    const delivered = expect(fixture.link.deliver);
    delivered.toHaveBeenCalledExactlyOnceWith(
      uploaded.data, fixture.fileBytes, expect.any(Function));
  } else {
    const responseCheck = expect(turn['attachments']);
    responseCheck.toEqual([]);
    const deliverCheck = expect(fixture.link.deliver);
    deliverCheck.not.toHaveBeenCalled();
    const objectReadsCheck = expect(fixture.objectReads);
    objectReadsCheck.not.toHaveBeenCalled();
  }
}

it.each([AssistantKind.Personal, AssistantKind.Team] as const)(
  'uses the saved %s assistant kind for Memory-turn attachments without a projected kind',
  keepsAttachmentsForSavedPersonalKind);

/** Send no tools when the caller’s grants cannot be checked. */
async function refusesFailedGrant()
{
  const fixture = bridgeFixture({ binding: true });
  use.mockRejectedValueOnce(new Error('OpenFGA offline'));
  vi.useFakeTimers();
  try {
    await fixture.process();
    await vi.advanceTimersByTimeAsync(afterDeadlineMs);
    await fixture.process();

    assert.equal(fixture.sent.length, 2);
    const parseCheck = expect(reportObject(fixture.sent[0]));
    parseCheck.not.toHaveProperty('tools');
    const parseCheckAgain = expect(reportObject(fixture.sent[1]));
    parseCheckAgain.not.toHaveProperty('tools');
    const catalogueReads = expect(fixture.rows);
    catalogueReads.toHaveBeenCalledTimes(1);
    assert.equal(fixture.reads.filter(toolHistory).length, 1);
    const callsCheck = expect(use.mock.calls);
    callsCheck.toEqual([
      ['person', 'person', GrantResource.ToolServer, serverId],
      [assistantId, assistantId, GrantResource.ToolServer, serverId],
    ]);
  } finally {
    vi.useRealTimers();
  }
}

it('sends a waiting turn without tools when OpenFGA cannot check a grant', refusesFailedGrant);

/** Allow independent permission reads to complete together inside the deadline. */
async function offersToolsWithIndependentSlowGrantChecks()
{
  const fixture = bridgeFixture({ binding: true });

  /** Delay the grant result using the simulated timer. */
  async function slowGrant()
  {
    const delay = Promise.withResolvers<void>();
    setTimeout(delay.resolve, slowGrantMs);
    await delay.promise;
    return { allowed: true };
  }
  use.mockImplementation(slowGrant);
  vi.useFakeTimers();
  try {
    const processing = fixture.process();
    await vi.advanceTimersByTimeAsync(twoSlowGrantsMs);
    await processing;
    assert.equal(fixture.sent.length, 1);
    const parseCheck = expect(reportObject(fixture.sent[0]));
    parseCheck.toMatchObject({
      tools: [{ definitions: [definition] }],
    });
    const grantReads = expect(use);
    grantReads.toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
}

it('offers reviewed tools when independent grant reads each take 600 ms',
  offersToolsWithIndependentSlowGrantChecks);

/** Keep the first empty offer when a late grant finally arrives. */
async function freezesEmptyOfferAfterToolBuildDeadline()
{
  const fixture = bridgeFixture({ binding: true });
  const grantStarted = Promise.withResolvers<void>();
  const grant = Promise.withResolvers<{ allowed: boolean }>();

  /** Signal when the check begins so the test can advance the deadline. */
  function heldGrant()
  {
    grantStarted.resolve();
    return grant.promise;
  }
  use.mockImplementation(heldGrant);
  vi.useFakeTimers();
  try {
    const processing = fixture.process();
    await grantStarted.promise;
    await vi.advanceTimersByTimeAsync(toolDeadlineMs - 1);
    const sentCheck = expect(fixture.sent);
    sentCheck.toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    assert.equal(fixture.sent.length, 1);
    await processing;
    const firstFrame = fixture.sent[0];
    assert.ok(firstFrame);
    const parseCheck = expect(reportObject(firstFrame));
    parseCheck.not.toHaveProperty('tools');
    const getCheck = expect(fixture.sentTurns.get('chat')?.tools);
    getCheck.toEqual([]);

    grant.resolve({ allowed: true });
    await vi.advanceTimersByTimeAsync(afterDeadlineMs);
    await fixture.process();
    assert.equal(fixture.sent.length, 2);
    assert.equal(fixture.sent[0], firstFrame);
    const parseCheckAgain = expect(reportObject(fixture.sent[1]));
    parseCheckAgain.not.toHaveProperty('tools');
    const getCheckAgain = expect(fixture.sentTurns.get('chat')?.tools);
    getCheckAgain.toEqual([]);
    const catalogueReads = expect(fixture.rows);
    catalogueReads.toHaveBeenCalledTimes(1);
    const grantReads = expect(use);
    grantReads.toHaveBeenCalledTimes(2);
  } finally {
    grant.resolve({ allowed: true });
    vi.useRealTimers();
  }
}

it('keeps the first empty tool offer after a build exceeds one second and completes late',
  freezesEmptyOfferAfterToolBuildDeadline);

/** Complete personal sign-in before starting the tool read deadline. */
async function preparesOAuthBeforeToolReadDeadline()
{
  const fixture = bridgeFixture({ binding: true });
  const renewal = Promise.withResolvers<void>();

  /** Hold sign-in open until the test allows the renewal to complete. */
  function waitForProvider()
  {
    return renewal.promise;
  }
  const prepare = vi.fn(waitForProvider);
  fixture.watchOptions.preparePersonalOAuth = prepare;
  use.mockResolvedValue({ allowed: true });
  vi.useFakeTimers();
  try {
    const processing = fixture.process();
    await vi.advanceTimersByTimeAsync(afterDeadlineMs);
    const sentCheck = expect(fixture.sent);
    sentCheck.toEqual([]);
    renewal.resolve();
    await processing;
    const prepared = expect(prepare);
    prepared.toHaveBeenCalledExactlyOnceWith('person', serverId);
    const parseCheck = expect(reportObject(fixture.sent[0]));
    parseCheck.toMatchObject({ tools: [{ definitions: [definition] }] });
  } finally {
    renewal.resolve();
    vi.useRealTimers();
  }
}

it('waits for OAuth renewal before starting the one-second tool read limit',
  preparesOAuthBeforeToolReadDeadline);

/** Drop only the tool server whose renewal failed. */
async function keepsOtherToolsAfterRenewalFailure()
{
  const fixture = bridgeFixture({ binding: true });
  const rows = await fixture.rows();
  const first = rows[0];
  assert.ok(first);
  const unavailableRow = { ...first, serverId: unavailableServer };

  /** Offer both the unavailable connection and the working one. */
  function readRows()
  {
    return Promise.resolve([unavailableRow, ...rows]);
  }

  /** Return a private failure for just the unavailable server. */
  function prepareOAuth(_requesterId: string, serverId: string)
  {
    if (serverId === unavailableServer) {
      return Promise.reject(new Error(privateFailure));
    }
    return Promise.resolve();
  }
  fixture.rows.mockImplementation(readRows);
  fixture.watchOptions.preparePersonalOAuth = vi.fn(prepareOAuth);
  use.mockResolvedValue({ allowed: true });

  await fixture.process();

  const parseCheck = expect(reportObject(fixture.sent[0]));
  parseCheck.toMatchObject({
    tools: [{ serverId, definitions: [definition] }],
  });
  const responseCheck = expect(fixture.sent[0]);
  responseCheck.not.toContain(privateFailure);
  const preparePersonalOAuthCheck = expect(fixture.watchOptions.preparePersonalOAuth);
  preparePersonalOAuthCheck.toHaveBeenCalledWith('person', serverId);
}

it('keeps unrelated tools when one personal OAuth renewal fails',
  keepsOtherToolsAfterRenewalFailure);

/** Use a single deadline for catalogue and permission reads together. */
async function sharesToolReadBudget()
{
  const fixture = bridgeFixture({ binding: true });
  const catalogue = Promise.withResolvers<IntegrationRow[]>();
  const rows = await fixture.rows();

  /** Hold the first catalogue read until part of the deadline has passed. */
  function waitForCatalogue()
  {
    return catalogue.promise;
  }
  fixture.rows.mockImplementation(waitForCatalogue);
  const grant = Promise.withResolvers<{ allowed: boolean }>();

  /** Wait for the test to finish the outstanding permission check. */
  function waitForGrant()
  {
    return grant.promise;
  }
  use.mockImplementation(waitForGrant);
  vi.useFakeTimers();
  try {
    const processing = fixture.process();
    await vi.advanceTimersByTimeAsync(slowGrantMs);
    catalogue.resolve(rows);
    await vi.advanceTimersByTimeAsync(afterDeadlineMs - slowGrantMs);
    assert.equal(fixture.sent.length, 1);
    const parseCheck = expect(reportObject(fixture.sent[0]));
    parseCheck.not.toHaveProperty('tools');
    await processing;
  } finally {
    catalogue.resolve(rows);
    grant.resolve({ allowed: true });
    vi.useRealTimers();
  }
}

it('keeps the same one-second budget across catalogue and tool reads', sharesToolReadBudget);

/** Send the reviewed tool definition without private review and discovery details. */
async function hidesDiscovery()
{
  const fixture = bridgeFixture({ binding: true });
  use.mockResolvedValue({ allowed: true });

  await fixture.process();

  const callsCheck = expect(use.mock.calls);
  callsCheck.toEqual([
    ['person', 'person', GrantResource.ToolServer, serverId],
    [assistantId, assistantId, GrantResource.ToolServer, serverId],
  ]);
  const frame = fixture.sent[0];
  assert.ok(frame);
  const parseCheck = expect(reportObject(frame));
  parseCheck.toMatchObject({ tools: [{ definitions: [definition] }] });
  const frameCheck = expect(frame);
  frameCheck.not.toContain('discoverResult');
  const frameCheckAgain = expect(frame);
  frameCheckAgain.not.toContain(discoveryResult);
  frameCheck.not.toContain(privateReview);
}

it('sends only the reviewed tool definition and omits private discovery fields', hidesDiscovery);

type WithoutTools = { kind: SavedKind; memoryFree?: boolean };

/** Omit tools when a team or an unbound personal assistant receives the message. */
async function skipsTools(_name: string, options: WithoutTools)
{
  const fixture = bridgeFixture({ kind: options.kind, binding: options.kind !== AssistantKind.Personal,
    memoryFree: options.memoryFree === true });
  use.mockResolvedValue({ allowed: true });

  await fixture.process();

  assert.equal(fixture.sent.length, 1);
  const parseCheck = expect(reportObject(fixture.sent[0]));
  parseCheck.not.toHaveProperty('tools');
  const useCheck = expect(use);
  useCheck.not.toHaveBeenCalled();
}

it.each([
  ['team restricted turn', { kind: AssistantKind.Team }],
  ['team memory-free turn', { kind: AssistantKind.Team, memoryFree: true }],
  ['personal turn without a binding', { kind: AssistantKind.Personal }],
])('sends %s without tools', skipsTools);

/** Reuse the reviewed offer and grants when sending the same message again. */
async function reusesWaitingOffer()
{
  vi.useFakeTimers();
  const fixture = bridgeFixture({ binding: true });
  use.mockResolvedValue({ allowed: true });
  try {
    await fixture.process();
    for (let resend = 0; resend < 2; resend += 1) {
      await vi.advanceTimersByTimeAsync(afterDeadlineMs);
      await fixture.process();
    }

    assert.equal(fixture.sent.length, 3);
    const catalogueReads = expect(fixture.rows);
    catalogueReads.toHaveBeenCalledTimes(1);
    assert.equal(fixture.reads.filter(toolHistory).length, 1);
    const callsCheck = expect(use.mock.calls);
    callsCheck.toEqual([
      ['person', 'person', GrantResource.ToolServer, serverId],
      [assistantId, assistantId, GrantResource.ToolServer, serverId],
    ]);
  } finally {
    vi.useRealTimers();
  }
}

it('reuses the tool offer and permission checks while resending a waiting turn', reusesWaitingOffer);

/** Offer operations awaiting consent only to a Computer that understands them. */
async function checksComputerSupport(supported: boolean)
{
  const test = bridgeFixture({ binding: true, ask: true });
  use.mockResolvedValue({ allowed: true });
  const server = createServer();
  const computers = new WebSocketServer({ server, path: '/bridge' });

  /** Advertise approval support in the WebSocket handshake when requested. */
  function support(headers: string[])
  {
    if (supported)
      headers.push('x-opencrane-approval-waiting: true');
  }
  computers.on('headers', support);
  const received: Frame[] = [];

  /** Reject any advertised operation that needs a prompt on a Computer without support. */
  function needsPrompt(offer: OfferedTool)
  {
    const modes = Object.values(offer.modes);
    return modes.includes(askBeforeUse);
  }

  /** Observe what a Computer receives on this connection. */
  function connected(socket: WebSocket)
  {

    /** Reject an unsupported permission mode before acknowledging any more work. */
    function receive(bytes: Buffer)
    {
      const frame = reportObject(bytes.toString());
      received.push(frame);
      if (!supported && frame.tools?.some(needsPrompt)) {
        socket.close(1008, wrongProtocol);
      }
    }
    socket.on('message', receive);
  }
  computers.on('connection', connected);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing bridge port');

  /** Start the test socket with no outstanding Computer reports. */
  function emptyReports()
  {
    return Promise.resolve(0);
  }
  const saved = test.watchOptions.store;
  const store = testStore(emptyReports, saved.readStream.bind(saved));
  const bridgeOptions = { silo: 'test', store };
  const input = { url: `ws://127.0.0.1:${address.port}/bridge`, computerId: 'computer',
    assistantId, bearer: 'test-token' };
  const link = await connectBridge(bridgeOptions, input);
  try {
    test.link.socket = link.socket;
    test.link.approvalWaiting = link.approvalWaiting;
    await test.process();

    /** Wait until a turn reaches the Computer before checking the tools. */
    function receivedTurn()
    {
      assert.equal(received.some(isTurn), true);
    }

    /** Identify a turn independently of connection setup frames. */
    function isTurn(frame: Frame)
    {
      return frame['type'] === SessionFrame.Turn;
    }
    await vi.waitFor(receivedTurn);
    const turn = received.find(isTurn);
    const offer = expect(turn);
    if (supported)
      offer.toMatchObject({ tools: [{ modes: { read: askBeforeUse } }] });
    else
      offer.not.toHaveProperty('tools');
    assert.equal(link.socket.readyState, WebSocket.OPEN);
  } finally {
    link.socket.terminate();
    for (const socket of computers.clients)
      socket.terminate();
    computers.close();
    server.close();
  }
}

it.each([false, true])('offers Ask only to a computer advertising support: %s',
  checksComputerSupport);

/** Keep queued tools private after the caller leaves and receives a new invitation. */
async function refusesQueuedTurnAndToolsAfterRemoval()
{
  const fixture = bridgeFixture({ binding: true });
  const permission = { allowed: true };
  use.mockResolvedValue(permission);
  const removed = envelope('test', memberHistory, 'member.removed', {
    memberId: 'person', removedBy: 'owner',
  });
  const invited = envelope('test', memberHistory, SharedEvent.MemberInvited, {
    memberId: 'person', role: AccessRole.Member, email: 'person@example.test',
    invitedBy: 'owner', invitationId: 'next-invite',
  });
  const membership = fixture.rowsBySubject.get(memberHistory);
  assert.ok(membership);
  membership.push(storedEvent(2, removed), storedEvent(3, invited));
  const result = expect(fixture.process());
  await result.rejects.toThrow('Active silo membership required');
  const sentCheck = expect(fixture.sent);
  sentCheck.toEqual([]);
}

it('refuses a queued turn and its tool list after removal and a later invitation',
  refusesQueuedTurnAndToolsAfterRemoval);

/** Expose replaceable filesystem methods for the local Memory fixture. */
async function filesystem(importOriginal: () => Promise<typeof import('node:fs')>)
{
  const original = await importOriginal();
  return { ...original };
}

/** Allow the fixture to intercept Memory preparation without starting a worker. */
async function processes(importOriginal: () => Promise<typeof import('node:child_process')>)
{
  const original = await importOriginal();
  return { ...original };
}
vi.mock('node:fs', filesystem);
vi.mock('node:child_process', processes);

/** Keep an explicit memory-free turn distinct from ordinary personal chat. */
async function sendsQualifiedStart(memoryFree: boolean)
{
  const fixture = bridgeFixture({ binding: true, memoryFree });
  try {
    personalMemoryKeysFixture();
    await fixture.process();
    assert.equal(fixture.sent.length, 1);
    const frame = reportObject(fixture.sent[0]);
    const frameCheck = expect(frame);
    frameCheck.toHaveProperty('executionMode', memoryFree ? Execution.MemoryFree : Execution.Restricted);
    const frameCheckAgain = expect(frame);
    frameCheckAgain.not.toHaveProperty('tools');
    frameCheck.not.toHaveProperty('context');
    frameCheck.not.toHaveProperty('initialInput');
    if (memoryFree) {
      const rowsCheck = expect(fixture.rows);
      rowsCheck.not.toHaveBeenCalled();
    }
  } finally {
    vi.restoreAllMocks();
  }
}

it.each([false, true])('selects qualified personal work and separates explicit memory-free=%s',
  sendsQualifiedStart);

/** Suppress a second offer while the first thread is still opening. */
async function doesNotRepeatRecallOffer()
{
  const fixture = bridgeFixture({ binding: true });
  try {
    personalMemoryKeysFixture();
    const history = fixture.rowsBySubject.get(chatHistory);
    const message = history?.[1]?.event;
    assert.ok(message);
    const recall = { requesterId: 'person', expiresAt: Date.now() + 60_000, baseMessageBytes: 100 };
    const delivery = { turnId: message.id, sentAt: performance.now() - 2000, tools: [], recall };
    fixture.sentTurns.set('chat', delivery);
    await fixture.process();
    const sentCheck = expect(fixture.sent);
    sentCheck.toEqual([]);
  } finally {
    vi.restoreAllMocks();
  }
}

it('does not repeat a recall offer while its native thread or start reply is still pending',
  doesNotRepeatRecallOffer);
