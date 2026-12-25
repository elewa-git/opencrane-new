/** @file Exercise exact Recall through a real Server, gateway, Computer bridge and fact store. */

import { once } from 'node:events';

import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { decodeJwt } from 'jose';
import { expect, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { grantStream } from '@opencrane/authz';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { history } from '@opencrane/event-store/event-history';
import { losslessJson } from '@opencrane/events/lossless-json';
import {
  memoryRecallTool as recallTool, rememberTool, correctTool, forgetTool,
} from '@opencrane/events/memory-recall';
import { catalogueEvidence, fixture, reviewCatalogue, toolEvidence } from '@opencrane/models/testing';
import { memoryKeys, memoryProjection, memoryScopeId } from '@opencrane/projections';

import { privateToolOffer } from '../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';
import { fixture as bridgeFixture } from '../../../computer/test/bridge/bridge-gate-fixture.ts';
import { recallProxy } from '../../../computer/test/memory/recall-proxy-fixture.ts';
import { preflightFixture } from '../../../computer/test/recall/private-recall-preflight-fixture.ts';
import { connectBridge } from '../../src/chat/bridge.ts';
import { assistantSnapshot, processConversation } from '../../src/chat/bridge-conversation.ts';
import { registerMemoryMcp } from '../../src/memory/mcp.ts';
import { initialQualificationFixture } from './initial-qualification.ts';
import { personalMemoryClient } from './personal-memory-client.ts';
import { personalMemoryKeysFixture } from './personal-memory-keys.ts';

export const scopeId = memoryScopeId('test', 'person', 'alice');
export const factText = 'My favourite walking destination is the winter garden.';
export const threadId = 'returned-native-1';

export async function recallBackend(remember = false, personal = false, seedFact = true) {
  const setup = await fixture(2000, 20000, false, 'gpt-6-luna', false, 'manual',
    'sales', 'restricted');
  async function closeServices() {
    await setup.close();
  }
  onTestFinished(closeServices);
  await setup.stopDispatch();
  await setup.runtime.stop();
  const keyDirectory = personalMemoryKeysFixture().directory;
  const keys = memoryKeys(keyDirectory);
  const projectionOptions = { decrypt: keys.decrypt };
  const projection = memoryProjection(projectionOptions);
  await setup.runner.initialise(projection);
  await governRecall(setup, remember);
  async function write(memoryId: string, text = factText, pinned = false, ownerId = 'alice') {
    const factScopeId = memoryScopeId('test', 'person', ownerId);
    const identity = { silo: 'test', scopeId: factScopeId, scopeKind: 'person' as const,
      ownerId, memoryId, revision: 1 };
    keys.provision(identity);
    const data = { schemaVersion: 1, scopeId: factScopeId, scopeKind: 'person', ownerId,
      memoryId, revision: 1, kind: 'fact', pinned,
      expiresAt: null, sources: [], dependsOn: [], ...keys.encrypt(identity, text) };
    await setup.append(`scope-${factScopeId}`, 'memory.written', data);
  }
  if (seedFact) {
    await write('garden');
  }
  await setup.runner.run(projection);
  function memberId() {
    return Promise.resolve('alice');
  }
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, identity: setup.identity,
    dispatchGeneration: 'memory-instance', keyDirectory };
  const backend = await startBackend(setup, memory);
  const computer = await startComputer(setup, memory, remember, personal);
  async function admit(conversationId = 'chat', nativeThread = threadId) {
    return prepareChat(setup, memory, computer, conversationId, nativeThread);
  }
  const first = await admit();
  return { setup, ...computer, ...backend, ...first, admit, write, projection, memory };
}

type MemoryOptions = NonNullable<Parameters<typeof registerMemoryMcp>[2]>;
type Setup = Awaited<ReturnType<typeof fixture>>;

async function startBackend(setup: Setup, memory: MemoryOptions) {
  const app = Fastify();
  const { deliveries, requests, wire, observeReply, observeRequest } = observeDeliveries(setup);
  app.addHook('onRequest', observeRequest);
  app.addHook('onSend', observeReply);
  registerMemoryMcp(app, testAuthConfig(), memory);
  async function closeBackend() {
    app.server.closeAllConnections();
    await app.close();
  }
  onTestFinished(closeBackend);
  const listenOptions = { host: '127.0.0.1', port: 0 };
  const address = await app.listen(listenOptions);
  const route = { serverId: 'memory', connectionId: 'server', upstream: new URL(address).host,
    generation: 'memory-instance', revisionHeader: 'x-opencrane-mcp-revision' as const };
  setup.options.mcpRoutes.push(route);
  await setup.restart('SIGKILL');
  return { deliveries, requests, wire };
}

function observeDeliveries(setup: Setup) {
  const deliveries: Awaited<ReturnType<typeof readChatFacts>>[] = [];
  const requests: Record<string, unknown>[] = [];
  const wire = { paths: [] as string[], statuses: [] as number[], results: 0, executing: false };
  function observeRequest(request: FastifyRequest,
    _reply: FastifyReply, done: () => void) {
    wire.paths.push(request.url);
    wire.executing = request.url === '/mcp/memory/server';
    done();
  }
  async function observeReply(request: FastifyRequest,
    reply: FastifyReply, payload: unknown) {
    wire.executing = false;
    wire.statuses.push(reply.statusCode);
    if (request.url.endsWith('/prepare') || reply.statusCode !== 200) {
      return payload;
    }
    wire.results += 1;
    const context = decodeJwt(String(request.headers['x-memory-context']));
    const facts = await readChatFacts(setup.nats.store, 'test',
      String(context['conversation']), String(context['turn']));
    deliveries.push(facts);
    const observed = { requester: context['requester'], thread: context['thread'],
      scopes: context['scopes'], conversation: context['conversation'], turn: context['turn'],
      authorizationPresent: request.headers.authorization !== undefined,
      turnPassPresent: request.headers['x-turn-token'] !== undefined,
      sessionPresent: request.headers['session-id'] !== undefined,
      requesterHeaderPresent: request.headers['x-requester-id'] !== undefined };
    requests.push(observed);
    return payload;
  }
  return { deliveries, requests, wire, observeReply, observeRequest };
}

async function startComputer(setup: Setup, memory: MemoryOptions, remember: boolean, personal: boolean) {
  const computer = await bridgeFixture(false);
  onTestFinished(computer.close);
  computer.socket.terminate();
  await once(computer.socket, 'close');
  const gateway = `http://127.0.0.1:${setup.options.port}`;
  const runtime = await recallProxy(gateway, grantCredential);
  const isolated = await preflightFixture(gateway, runtime, remember);
  const native = personal ? personalMemoryClient(isolated, runtime) : isolated;
  onTestFinished(native.close);
  computer.driver.privateSession = native.openCurrent;
  Object.assign(computer.driver, native.driver);
  const computerPass = setup.headers.authorization.slice('Bearer '.length);
  const gateIdentity = { verifier: setup.tokens.jwks.keys[0], issuer: setup.identity.issuer,
    silo: 'test', computer: 'computer', assistant: 'assistant', generation: 1, podUid: 'pod' };
  function credential() {
    return { value: computerPass, expiresAt: Date.now() + 120_000, gateIdentity };
  }
  computer.driver.credential = credential;
  function grantCredential() {
    return { computer: computerPass, generation: gateIdentity.generation };
  }
  const grant = runtime.grant;
  computer.driver.grant = grant;
  const deployment = await initialQualificationFixture();
  expect(deployment.result.result).toBe('PASS');
  const options = { ...memory, catalogue: { rows: memoryCatalogueRows } };
  const connection = { url: computer.socket.url, computerId: 'computer',
    assistantId: 'assistant', bearer: computerPass };
  const link = await connectBridge(options, connection, setup.tokens);
  if (!personal) installPrivateNativeOffer(link, remember);
  async function closeBridge() {
    link.socket.terminate();
    await link.settled();
    vi.restoreAllMocks();
    setup.gatewayChild()?.kill('SIGKILL');
  }
  onTestFinished(closeBridge);
  function finish() {
    const turn = { id: 'native-personal-turn', status: 'completed' };
    const params = { threadId, turn };
    const notification = { method: 'turn/completed', params };
    computer.channel.notification(notification);
  }
  return { native, link, grant, deployment, finish };
}

const bridgeFrameSchema = z.record(z.string(), z.unknown());

type BridgeLink = Awaited<ReturnType<typeof connectBridge>>;
type MemoryTools = ReturnType<typeof privateToolOffer>;

function installPrivateNativeOffer(link: BridgeLink, remember: boolean) {
  const tools = privateToolOffer(remember ? 'all' : 'recall');
  const send = link.socket.send.bind(link.socket);
  function sendNativeFrame(data: Parameters<typeof send>[0]) {
    if (typeof data !== 'string') {
      return send(data);
    }
    const value: unknown = JSON.parse(data);
    const frame = bridgeFrameSchema.parse(value);
    if (frame['type'] !== 'turn') {
      return send(data);
    }
    // Exercise the isolated Memory client here; personal chats now use ordinary tools.
    const prepared = preparePrivateNativeFrame(frame, link, tools);
    return send(prepared);
  }
  const sender = vi.spyOn(link.socket, 'send');
  sender.mockImplementation(sendNativeFrame);
}

function preparePrivateNativeFrame(frame: Record<string, unknown>, link: BridgeLink,
  tools: MemoryTools) {
  const turnId = z.string().parse(frame['id']);
  const conversationId = z.string().parse(frame['conversationId']);
  const requesterId = z.string().parse(frame['requesterId']);
  const expiresAt = z.number().parse(frame['expiresAt']);
  delete frame['assistantKind'];
  delete frame['approvedPersona'];
  const base = { ...frame };
  delete base['tools'];
  const recall = { requesterId, expiresAt,
    baseMessageBytes: Buffer.byteLength(JSON.stringify(base)) };
  const delivery = { turnId, sentAt: performance.now(), tools, recall };
  link.sentTurns.set(conversationId, delivery);
  frame['tools'] = tools;
  return JSON.stringify(frame);
}

function isTurnStart(method: string) {
  return method === 'turn/start';
}

async function prepareChat(setup: Setup, memory: MemoryOptions,
  computer: Awaited<ReturnType<typeof startComputer>>, conversationId: string, threadId: string) {
  const { native, link } = computer;
  const options = { ...memory, catalogue: { rows: memoryCatalogueRows } };
  const conversation = { conversationId, assistantId: 'assistant', createdBy: 'alice',
    mode: 'agent_session' as const, createdAt: new Date().toISOString(),
    assistantKind: 'personal' as const };
  const created = { conversationId, assistantId: 'assistant', createdBy: 'alice',
    mode: 'agent_session' };
  const existing = await readChatFacts(setup.nats.store, 'test', conversationId, 'new-turn');
  if (!existing.created) {
    await setup.append(`conversation-${conversationId}`, 'conversation.created', created);
  }

  const message = { conversationId, authorId: 'alice', authorKind: 'human',
    contentType: 'text', ...({ utterance: 'Recall my destination' }) };
  const posted = await setup.append(`conversation-${conversationId}`, 'message.posted', message);
  const turnId = posted.id;
  const admitted = { conversationId, turnId, requesterId: 'alice',
    assistantId: 'assistant', computerId: 'computer', threadId,
    task: 'chat_turn', executionMode: 'restricted', payingGroupId: 'personal-default' };
  await setup.append('computer-assistant', 'computer.turn_started', admitted);
  async function start(missFirstDispatch = false) {
    const expectedStarts = native.received.filter(isTurnStart).length + 1;
    let dispatchAttempts = 0;
    const rows = await history(setup.nats.store, 'computer-assistant', 'test');
    const assistant = assistantSnapshot(rows, 'personal', 'test');
    function connectedComputer() {
      const connected = { ...link, connectionId: 1 };
      return Promise.resolve(connected);
    }
    async function dispatch(refuseComputer: boolean) {
      dispatchAttempts += 1;
      const refused = new Set<string>();
      if (refuseComputer) {
        refused.add('computer');
      }
      const progress = await processConversation(options, setup.tokens, conversation, assistant,
        refused, connectedComputer);
      expect(link.rejection).toBeUndefined();
      return progress;
    }
    let firstProgress: Awaited<ReturnType<typeof processConversation>> | undefined;
    let retryProgress: Awaited<ReturnType<typeof processConversation>> | undefined;
    if (missFirstDispatch) {
      firstProgress = await dispatch(true);
      retryProgress = await dispatch(false);
      await native.waitForTurnStarts(expectedStarts);
      expect(native.received.filter(isTurnStart)).toHaveLength(expectedStarts);
    } else {
      async function delivered() {
        retryProgress = await dispatch(false);
        expect(native.received.filter(isTurnStart)).toHaveLength(expectedStarts);
      }
      const wait = { timeout: 30_000 };
      await vi.waitFor(delivered, wait);
    }
    await link.settled();
    return { dispatchAttempts, firstProgress, retryProgress };
  }
  return { start, turnId };
}

async function governRecall(setup: Setup, remember: boolean) {
  const registered = { serverId: 'memory', kind: 'hosted', registeredBy: 'alice',
    locator: `registry.example.test/memory@sha256:${'a'.repeat(64)}` };
  await setup.append('mcp-memory', 'mcp.server_registered', registered);
  const definitions = remember ? [recallTool, rememberTool, correctTool, forgetTool] : [recallTool];
  function evidence(definition: typeof definitions[number]) {
    const encoded = JSON.stringify(definition);
    const metadata = { name: definition.name, reviewed: true, costCents: 0 };
    return { ...toolEvidence(metadata), definition: encoded,
      revision: losslessJson(encoded).digest };
  }
  const tools = definitions.map(evidence);
  const catalogue = catalogueEvidence(tools);
  const discovered = { serverId: 'memory', connectionId: 'server', accountMode: 'none',
    serverInfo: { name: 'OpenCrane memory', version: '1' }, ...catalogue };
  await setup.append('mcp-memory', 'mcp.server_discovered', discovered);
  await reviewCatalogue(setup, 'memory');
  for (const tool of tools) {
    const mode = { serverId: 'memory', connectionId: 'server', toolName: tool.name,
      toolRevision: tool.revision, mode: 'allow', setBy: 'alice' };
    await setup.append('mcp-memory', 'mcp.tool_mode_set', mode);
  }
  const published = { serverId: 'memory', publishedBy: 'alice' };
  await setup.append('mcp-memory', 'mcp.server_published', published);
  const resources = [['memory_read', scopeId], ['memory_write', scopeId],
    ['mcp_server', 'memory']] as const;
  const grantees = [['member', 'alice'], ['assistant', 'assistant']] as const;
  for (const [resourceType, resourceId] of resources) {
    for (const [granteeKind, granteeId] of grantees) {
      const data = { resourceType, resourceId, granteeKind, granteeId, grantedBy: 'alice' };
      const event = await setup.append(grantStream(resourceType, resourceId), 'grant.given', data);
      await setup.auth.handler.handle(event, setup.db);
    }
  }
}

function memoryCatalogueRows() {
  const row = { serverId: 'memory', name: 'Memory',
    source: { kind: 'remote_url' as const, label: 'Built in', detail: 'Memory' },
    version: '1', accountModel: 'None', toolsAllowed: 4, toolsTotal: 4,
    status: { kind: 'ready' as const, label: 'Ready', detail: 'Ready' } };
  return Promise.resolve([row]);
}
