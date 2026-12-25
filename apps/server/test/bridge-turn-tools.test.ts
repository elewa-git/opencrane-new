import { personalMemoryKeysFixture } from './support/memory/delivery/personal-memory-keys.ts';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events/mcp-catalogue';
import { losslessJson } from '@opencrane/events/lossless-json';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { Client } from 'minio';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { connectBridge } from '../src/chat/bridge.ts';
import { afterEach, expect, it, vi } from 'vitest';
import { envelope } from '@opencrane/event-store/model-event';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { processConversation, assistantSnapshot,
  type WatchOptions } from '../src/chat/turns/bridge-conversation.ts';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import { systemClock } from '@opencrane/event-store/clock';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import { agentSessionData } from '@opencrane/conversations-turns/agent-session';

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
const schemaDigest = catalogueDigest([{ name: 'read', revision }]);

afterEach(vi.restoreAllMocks);

function storedEvent(sequence: number, event: EventEnvelope): StoredEvent {
  return { sequence, event };
}

function serverEvents(modeValue: 'allow' | 'ask' = 'allow') {
  const registration = envelope('test', 'mcp-fixture', 'mcp.server_registered', {
    serverId: 'fixture', kind: 'remote', locator: 'https://fixture.example.test/mcp',
    registeredBy: 'person',
  });
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + 300_000).toISOString();
  const tool = { name: 'read', revision, reviewed: true, costCents: 0,
    definition, review: { action: 'PRIVATE_REVIEW_TEXT', consequence: 'Private detail',
      targetArgument: 'id', fields: ['id'], stepUp: false } };
  const discovery = envelope('test', 'mcp-fixture', 'mcp.server_discovered', {
    checkedAt, expiresAt,
    serverId: 'fixture', connectionId: 'connection', accountMode: 'none',
    schemaDigest, toolCount: 1,
    discoverResult: 'PRIVATE_DISCOVERY_RESULT',
    tools: [tool],
  });
  const choice = { name: 'read', revision, reviewDigest: toolReviewDigest(tool),
    mode: 'block' };
  const review = envelope('test', 'mcp-fixture', 'mcp.server_reviewed', {
    serverId: 'fixture', catalogueDigest: schemaDigest, policyRevision: 2,
    connectionId: 'connection', accountMode: 'none', reviewedBy: 'person', tools: [choice],
  });
  review.principal = { kind: 'human', id: 'person' };
  const publication = envelope('test', 'mcp-fixture', 'mcp.server_published', {
    serverId: 'fixture', publishedBy: 'person',
  });
  const mode = envelope('test', 'mcp-fixture', 'mcp.tool_mode_set', {
    serverId: 'fixture', connectionId: 'connection', toolName: 'read',
    toolRevision: revision, mode: modeValue, setBy: 'person',
  });
  const events = [registration, discovery, review, mode, publication];
  function withPosition(event: EventEnvelope, index: number) {
    return storedEvent(index + 1, event);
  }
  return events.map(withPosition);
}

function conversationEvents(memoryFree = false) {
  const created = envelope('test', 'conversation-chat', 'conversation.created', {
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'person',
    mode: 'agent_session',
  });
  const message = envelope('test', 'conversation-chat', 'message.posted', {
    conversationId: 'chat', authorId: 'person', authorKind: 'human',
    contentType: 'text', utterance: 'Saved conversation prose', ...(memoryFree ? { executionMode: 'memory_free' } : {}),
  });
  return [storedEvent(1, created), storedEvent(2, message)];
}

function readableFilesFixture() {
  const objects = new Client({ endPoint: '127.0.0.1', useSSL: false });
  const fileBytes = Buffer.from('x');
  function readObject() {
    return Promise.resolve(Readable.from([fileBytes]));
  }
  const objectReads = vi.spyOn(objects, 'getObject').mockImplementation(readObject);
  return { objects, objectReads, fileBytes };
}

function bridgeFixture(options: {
  kind?: 'personal' | 'team'; binding?: boolean; memoryFree?: boolean;
  ask?: boolean; approvalWaiting?: boolean;
} = {}) {
  use.mockReset();
  const rowsBySubject = new Map<string, StoredEvent[]>([
    ['conversation-chat', conversationEvents(options.memoryFree)],
    ['mcp-fixture', serverEvents(options.ask ? 'ask' : 'allow')],
  ]);
  const joined = envelope('test', 'member-person', 'member.joined', {
    memberId: 'person', role: 'member', email: 'person@example.test',
    displayName: 'Person', invitationId: 'invite-person',
  });
  rowsBySubject.set('member-person', [storedEvent(1, joined)]);
  const reads: string[] = [];
  const store = {
    clock: systemClock,
    head(subject: string) {
      const events = rowsBySubject.get(subject) ?? [];
      return Promise.resolve(events.at(-1)?.sequence ?? 0);
    },
    async *readStream(subject: string) {
      await Promise.resolve();
      reads.push(subject);
      yield* rowsBySubject.get(subject) ?? [];
    },
  } satisfies Pick<EventStore, 'head' | 'readStream' | 'clock'>;
  const files = readableFilesFixture();
  const sent: string[] = [];
  const sentTurns = new Map<string, import('@opencrane/conversations/tool-delivery').TurnDelivery>();
  const link = {
    connectionId: 1,
    approvalWaiting: options.approvalWaiting === true,
    socket: { send: (value: string) => sent.push(value) },
    delivered: new Set<string>(),
    sentTurns,
    deliver: vi.fn(),
  };
  const catalogueRow: IntegrationRow = {
    serverId: 'fixture', name: 'Fixture',
    source: { kind: 'remote_url', label: 'Remote URL', detail: 'fixture.example.test' },
    version: '1', accountModel: 'Not provided', toolsAllowed: 1, toolsTotal: 1,
    status: { kind: 'ready', label: 'Ready', detail: 'Ready' },
  };
  function readCatalogueRows() {
    return Promise.resolve([catalogueRow]);
  }
  const rows = vi.fn(readCatalogueRows);
  // Keep this fake small; this path reads only the store and catalogue methods.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- The path needs only these methods.
  const watchOptions = {
    silo: 'test',
    store,
    objects: files.objects,
    keys: { decrypt: () => 'Hello' },
    db: {},
    ...(options.binding ? { binding: {} } : {}),
    catalogue: { rows },
  } as unknown as WatchOptions;
  const conversationDetails = agentSessionData({
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'person',
    mode: 'agent_session',
  });
  const conversation: AgentSession = {
    ...conversationDetails,
    conversationId: 'chat',
    createdAt: new Date().toISOString(),
    assistantKind: undefined,
  };
  const ready = envelope('test', 'computer-assistant', 'computer.ready', {
    assistantId: 'assistant', computerId: 'computer', generation: 1,
  });
  const assistant = assistantSnapshot([storedEvent(1, ready)],
    options.kind ?? 'personal', 'test');
  function process() {
    // Supply only the link fields used by processConversation in this test.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Socket I/O is captured above.
    const openLink = () => Promise.resolve(link as unknown as
      Awaited<ReturnType<Parameters<typeof processConversation>[5]>>);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- No token is read on this path.
    return processConversation(watchOptions, {} as never, conversation, assistant,
      new Set(), openLink);
  }
  return { process, sent, reads, rows, link, sentTurns, watchOptions, rowsBySubject, ...files };
}

async function deliversOnlyPersonalIdentity(kind: 'personal' | 'team', memoryFree: boolean) {
  const fixture = bridgeFixture({ kind, memoryFree });
  function readApprovedPersona() {
    return Promise.resolve('Your name is Willow.');
  }
  const read = vi.fn(readApprovedPersona);
  fixture.watchOptions.readApprovedPersona = read;
  try {
    personalMemoryKeysFixture();
    await fixture.process();
    expect(fixture.sent).toHaveLength(1);
    const turn = reportObject(fixture.sent[0]!);
    expect(turn['assistantKind']).toBe(kind);
    expect(turn['executionMode']).toBe(memoryFree ? 'memory_free' : 'restricted');
    if (kind === 'personal') {
      expect(turn['approvedPersona']).toBe('Your name is Willow.');
      expect(read).toHaveBeenCalledWith('person', 'assistant');
    } else {
      expect(turn).not.toHaveProperty('approvedPersona');
      expect(read).not.toHaveBeenCalled();
    }
  } finally {
    vi.restoreAllMocks();
  }
}
function reportObject(value: string) {
  const schema = z.record(z.string(), z.unknown());
  const input: unknown = JSON.parse(value);
  return schema.parse(input);
}
it.each([['personal', true], ['personal', false], ['team', true], ['team', false]] as const)(
  'delivers only the owner personal persona: kind=%s, Memory-free=%s', deliversOnlyPersonalIdentity);

async function keepsAttachmentsForSavedPersonalKind(kind: 'personal' | 'team') {
  const fixture = bridgeFixture({ kind });
  personalMemoryKeysFixture();
  const created = fixture.rowsBySubject.get('conversation-chat')![0]!;
  const uploaded = envelope('test', 'conversation-chat', 'file.uploaded', {
    conversationId: 'chat', fileId: 'pdf', uploadedBy: 'person', name: 'project.pdf',
    mime: 'application/pdf', size: 1, sha256: 'a'.repeat(64), objectKey: 'chat/pdf',
  });
  const posted = envelope('test', 'conversation-chat', 'message.posted', {
    conversationId: 'chat', authorId: 'person', authorKind: 'human',
    contentType: 'text', utterance: 'Read the attached PDF.', attachmentIds: ['pdf'],
  });
  const conversationRows = [created, storedEvent(2, uploaded), storedEvent(3, posted)];
  fixture.rowsBySubject.set('conversation-chat', conversationRows);
  await fixture.process();
  expect(fixture.sent).toHaveLength(1);
  const turn = reportObject(fixture.sent[0]!);
  expect(turn['assistantKind']).toBe(kind);
  expect(turn['executionMode']).toBe('restricted');
  if (kind === 'personal') {
    const expectedAttachments = [
      { fileId: 'pdf', name: 'project.pdf', mime: 'application/pdf' },
    ];
    expect(turn['attachments']).toEqual(expectedAttachments);
    expect(fixture.objectReads).toHaveBeenCalledExactlyOnceWith('files', 'chat/pdf');
    expect(fixture.link.deliver).toHaveBeenCalledExactlyOnceWith(
      uploaded.data, fixture.fileBytes, expect.any(Function));
  } else {
    expect(turn['attachments']).toEqual([]);
    expect(fixture.link.deliver).not.toHaveBeenCalled();
    expect(fixture.objectReads).not.toHaveBeenCalled();
  }
}

it.each(['personal', 'team'] as const)(
  'uses the saved %s assistant kind for Memory-turn attachments without a projected kind',
  keepsAttachmentsForSavedPersonalKind);

it('sends a waiting turn without tools when OpenFGA cannot check a grant', async () => {
  const fixture = bridgeFixture({ binding: true });
  use.mockRejectedValueOnce(new Error('OpenFGA offline'));
  vi.useFakeTimers();
  try {
    await fixture.process();
    await vi.advanceTimersByTimeAsync(1001);
    await fixture.process();

    expect(fixture.sent).toHaveLength(2);
    expect(JSON.parse(fixture.sent[0]!)).not.toHaveProperty('tools');
    expect(JSON.parse(fixture.sent[1]!)).not.toHaveProperty('tools');
    expect(fixture.rows).toHaveBeenCalledTimes(1);
    expect(fixture.reads.filter(subject => subject === 'mcp-fixture')).toHaveLength(1);
    expect(use.mock.calls).toEqual([
      ['person', 'person', 'mcp_server', 'fixture'],
      ['assistant', 'assistant', 'mcp_server', 'fixture'],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

async function offersToolsWithIndependentSlowGrantChecks() {
  const fixture = bridgeFixture({ binding: true });
  async function slowGrant() {
    await new Promise<void>(resolve => setTimeout(resolve, 600));
    return { allowed: true };
  }
  use.mockImplementation(slowGrant);
  vi.useFakeTimers();
  try {
    const processing = fixture.process();
    await vi.advanceTimersByTimeAsync(1201);
    await processing;
    expect(fixture.sent).toHaveLength(1);
    expect(JSON.parse(fixture.sent[0]!)).toMatchObject({
      tools: [{ definitions: [definition] }],
    });
    expect(use).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
}
it('offers reviewed tools when independent grant reads each take 600 ms',
  offersToolsWithIndependentSlowGrantChecks);

async function freezesEmptyOfferAfterToolBuildDeadline() {
  const fixture = bridgeFixture({ binding: true });
  const grantStarted = Promise.withResolvers<void>();
  const grant = Promise.withResolvers<{ allowed: boolean }>();
  function heldGrant() {
    grantStarted.resolve();
    return grant.promise;
  }
  use.mockImplementation(heldGrant);
  vi.useFakeTimers();
  try {
    const processing = fixture.process();
    await grantStarted.promise;
    await vi.advanceTimersByTimeAsync(999);
    expect(fixture.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(fixture.sent).toHaveLength(1);
    await processing;
    const firstFrame = fixture.sent[0]!;
    expect(JSON.parse(firstFrame)).not.toHaveProperty('tools');
    expect(fixture.sentTurns.get('chat')?.tools).toEqual([]);

    grant.resolve({ allowed: true });
    await vi.advanceTimersByTimeAsync(1001);
    await fixture.process();
    expect(fixture.sent).toHaveLength(2);
    expect(fixture.sent[0]).toBe(firstFrame);
    expect(JSON.parse(fixture.sent[1]!)).not.toHaveProperty('tools');
    expect(fixture.sentTurns.get('chat')?.tools).toEqual([]);
    expect(fixture.rows).toHaveBeenCalledTimes(1);
    expect(use).toHaveBeenCalledTimes(2);
  } finally {
    grant.resolve({ allowed: true });
    vi.useRealTimers();
  }
}
it('keeps the first empty tool offer after a build exceeds one second and completes late',
  freezesEmptyOfferAfterToolBuildDeadline);

async function preparesOAuthBeforeToolReadDeadline() {
  const fixture = bridgeFixture({ binding: true });
  const renewal = Promise.withResolvers<void>();
  function waitForProvider() {
    return renewal.promise;
  }
  const prepare = vi.fn(waitForProvider);
  fixture.watchOptions.preparePersonalOAuth = prepare;
  use.mockResolvedValue({ allowed: true });
  vi.useFakeTimers();
  try {
    const processing = fixture.process();
    await vi.advanceTimersByTimeAsync(1001);
    expect(fixture.sent).toEqual([]);
    renewal.resolve();
    await processing;
    expect(prepare).toHaveBeenCalledExactlyOnceWith('person', 'fixture');
    expect(JSON.parse(fixture.sent[0]!)).toMatchObject({ tools: [{ definitions: [definition] }] });
  } finally {
    renewal.resolve();
    vi.useRealTimers();
  }
}
it('waits for OAuth renewal before starting the one-second tool read limit',
  preparesOAuthBeforeToolReadDeadline);

async function keepsOtherToolsAfterRenewalFailure() {
  const fixture = bridgeFixture({ binding: true });
  const rows = await fixture.rows();
  const unavailableRow = { ...rows[0]!, serverId: 'unavailable' };
  function readRows() {
    return Promise.resolve([unavailableRow, ...rows]);
  }
  function prepareOAuth(_requesterId: string, serverId: string) {
    if (serverId === 'unavailable') {
      return Promise.reject(new Error('PRIVATE_PROVIDER_FAILURE'));
    }
    return Promise.resolve();
  }
  fixture.rows.mockImplementation(readRows);
  fixture.watchOptions.preparePersonalOAuth = vi.fn(prepareOAuth);
  use.mockResolvedValue({ allowed: true });

  await fixture.process();

  expect(JSON.parse(fixture.sent[0]!)).toMatchObject({
    tools: [{ serverId: 'fixture', definitions: [definition] }],
  });
  expect(fixture.sent[0]).not.toContain('PRIVATE_PROVIDER_FAILURE');
  expect(fixture.watchOptions.preparePersonalOAuth).toHaveBeenCalledWith('person', 'fixture');
}
it('keeps unrelated tools when one personal OAuth renewal fails',
  keepsOtherToolsAfterRenewalFailure);

async function sharesToolReadBudget() {
  const fixture = bridgeFixture({ binding: true });
  const catalogue = Promise.withResolvers<IntegrationRow[]>();
  const rows = await fixture.rows();
  function waitForCatalogue() {
    return catalogue.promise;
  }
  fixture.rows.mockImplementation(waitForCatalogue);
  const grant = Promise.withResolvers<{ allowed: boolean }>();
  function waitForGrant() {
    return grant.promise;
  }
  use.mockImplementation(waitForGrant);
  vi.useFakeTimers();
  try {
    const processing = fixture.process();
    await vi.advanceTimersByTimeAsync(600);
    catalogue.resolve(rows);
    await vi.advanceTimersByTimeAsync(401);
    expect(fixture.sent).toHaveLength(1);
    expect(JSON.parse(fixture.sent[0]!)).not.toHaveProperty('tools');
    await processing;
  } finally {
    catalogue.resolve(rows);
    grant.resolve({ allowed: true });
    vi.useRealTimers();
  }
}
it('keeps the same one-second budget across catalogue and tool reads', sharesToolReadBudget);

it('sends only the reviewed tool definition and omits private discovery fields', async () => {
  const fixture = bridgeFixture({ binding: true });
  use.mockResolvedValue({ allowed: true });

  await fixture.process();

  expect(use.mock.calls).toEqual([
    ['person', 'person', 'mcp_server', 'fixture'],
    ['assistant', 'assistant', 'mcp_server', 'fixture'],
  ]);
  const frame = fixture.sent[0]!;
  expect(JSON.parse(frame)).toMatchObject({ tools: [{ definitions: [definition] }] });
  expect(frame).not.toContain('discoverResult');
  expect(frame).not.toContain('PRIVATE_DISCOVERY_RESULT');
  expect(frame).not.toContain('PRIVATE_REVIEW_TEXT');
});

it.each([
  ['team restricted turn', { kind: 'team' as const }],
  ['team memory-free turn', { kind: 'team' as const, memoryFree: true }],
  ['personal turn without a binding', { kind: 'personal' as const }],
])('sends %s without tools', async (_name, options) => {
  const fixture = bridgeFixture({ kind: options.kind, binding: options.kind !== 'personal',
    memoryFree: 'memoryFree' in options && options.memoryFree });
  use.mockResolvedValue({ allowed: true });

  await fixture.process();

  expect(fixture.sent).toHaveLength(1);
  expect(JSON.parse(fixture.sent[0]!)).not.toHaveProperty('tools');
  expect(use).not.toHaveBeenCalled();
});

it('reuses the tool offer and permission checks while resending a waiting turn', async () => {
  vi.useFakeTimers();
  const fixture = bridgeFixture({ binding: true });
  use.mockResolvedValue({ allowed: true });
  try {
    await fixture.process();
    for (let resend = 0; resend < 2; resend += 1) {
      await vi.advanceTimersByTimeAsync(1001);
      await fixture.process();
    }

    expect(fixture.sent).toHaveLength(3);
    expect(fixture.rows).toHaveBeenCalledTimes(1);
    expect(fixture.reads.filter(subject => subject === 'mcp-fixture')).toHaveLength(1);
    expect(use.mock.calls).toEqual([
      ['person', 'person', 'mcp_server', 'fixture'],
      ['assistant', 'assistant', 'mcp_server', 'fixture'],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

async function checksComputerSupport(supported: boolean) {
  const test = bridgeFixture({ binding: true, ask: true });
  use.mockResolvedValue({ allowed: true });
  const server = createServer();
  const computers = new WebSocketServer({ server, path: '/bridge' });
  function support(headers: string[]) {
    if (supported) headers.push('x-opencrane-approval-waiting: true');
  }
  computers.on('headers', support);
  const received: Record<string, unknown>[] = [];
  function connected(socket: WebSocket) {
    function receive(bytes: Buffer) {
      const frame = z.record(z.string(), z.unknown()).parse(JSON.parse(bytes.toString()));
      received.push(frame);
      if (!supported && String(JSON.stringify(frame['tools'])).includes('"ask"')) {
        socket.close(1008, 'Old computer cannot parse Ask');
      }
    }
    socket.on('message', receive);
  }
  computers.on('connection', connected);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing bridge port');
  const options = { silo: 'test', store: test.watchOptions.store };
  // Supply an empty saved report stream without changing the tool and conversation fixtures.
  function emptyReports() { return Promise.resolve(0); }
  const head = vi.fn(emptyReports);
  const store = { ...options.store, head };
  // Use only reads on this connector path. No report is sent by this fake computer.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- No writes on this path.
  const bridgeOptions = { ...options, store } as unknown as Parameters<typeof connectBridge>[0];
  const input = { url: `ws://127.0.0.1:${address.port}/bridge`, computerId: 'computer',
    assistantId: 'assistant', bearer: 'test-token' };
  const link = await connectBridge(bridgeOptions, input);
  try {
    Object.assign(test.link, { socket: link.socket, approvalWaiting: link.approvalWaiting });
    await test.process();
    function receivedTurn() { expect(received.some(isTurn)).toBe(true); }
    function isTurn(frame: Record<string, unknown>) { return frame['type'] === 'turn'; }
    await vi.waitFor(receivedTurn);
    const turn = received.find(isTurn);
    if (supported) expect(turn).toMatchObject({ tools: [{ modes: { read: 'ask' } }] });
    else expect(turn).not.toHaveProperty('tools');
    expect(link.socket.readyState).toBe(WebSocket.OPEN);
  } finally {
    link.socket.terminate();
    for (const socket of computers.clients) socket.terminate();
    computers.close();
    server.close();
  }
}
it.each([false, true])('offers Ask only to a computer advertising support: %s',
  checksComputerSupport);

async function refusesQueuedTurnAndToolsAfterRemoval() {
  const fixture = bridgeFixture({ binding: true });
  const permission = { allowed: true };
  use.mockResolvedValue(permission);
  const removed = envelope('test', 'member-person', 'member.removed', {
    memberId: 'person', removedBy: 'owner',
  });
  const invited = envelope('test', 'member-person', 'member.invited', {
    memberId: 'person', role: 'member', email: 'person@example.test',
    invitedBy: 'owner', invitationId: 'next-invite',
  });
  const membership = fixture.rowsBySubject.get('member-person')!;
  membership.push(storedEvent(2, removed), storedEvent(3, invited));
  await expect(fixture.process()).rejects.toThrow('Active silo membership required');
  expect(fixture.sent).toEqual([]);
}
it('refuses a queued turn and its tool list after removal and a later invitation',
  refusesQueuedTurnAndToolsAfterRemoval);

async function filesystem(importOriginal: <Module>() => Promise<Module>) {
  const original = await importOriginal<typeof import('node:fs')>();
  return { ...original };
}
async function processes(importOriginal: <Module>() => Promise<Module>) {
  const original = await importOriginal<typeof import('node:child_process')>();
  return { ...original };
}
vi.mock('node:fs', filesystem);
vi.mock('node:child_process', processes);
async function sendsQualifiedStart(memoryFree: boolean) {
  const fixture = bridgeFixture({ binding: true, memoryFree });
  try {
    personalMemoryKeysFixture();
    await fixture.process();
    expect(fixture.sent).toHaveLength(1);
    const frame = z.record(z.string(), z.unknown()).parse(JSON.parse(fixture.sent[0]!));
    expect(frame).toHaveProperty('executionMode', memoryFree ? 'memory_free' : 'restricted');
    expect(frame).not.toHaveProperty('tools');
    expect(frame).not.toHaveProperty('context');
    expect(frame).not.toHaveProperty('initialInput');
    if (memoryFree) {
      expect(fixture.rows).not.toHaveBeenCalled();
    }
  } finally {
    vi.restoreAllMocks();
  }
}
it.each([false, true])('selects qualified personal work and separates explicit memory-free=%s',
  sendsQualifiedStart);

async function doesNotRepeatRecallOffer() {
  const fixture = bridgeFixture({ binding: true });
  try {
    personalMemoryKeysFixture();
    const message = fixture.rowsBySubject.get('conversation-chat')![1]!.event;
    const recall = { requesterId: 'person', expiresAt: Date.now() + 60_000, baseMessageBytes: 100 };
    const delivery = { turnId: message.id, sentAt: performance.now() - 2000, tools: [], recall };
    fixture.sentTurns.set('chat', delivery);
    await fixture.process();
    expect(fixture.sent).toEqual([]);
  } finally {
    vi.restoreAllMocks();
  }
}
it('does not repeat a recall offer while its native thread or start reply is still pending',
  doesNotRepeatRecallOffer);
