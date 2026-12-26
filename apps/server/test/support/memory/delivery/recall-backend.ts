/** @file Exercise exact Recall through a real Server, gateway, Computer bridge and fact store. */

import { once } from 'node:events';

import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { decodeJwt } from 'jose';
import { expect, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { history } from '@opencrane/event-store/event-history';
import { losslessJson } from '@opencrane/events-json';
import {
  memoryRecallTool as recallTool, rememberTool, correctTool, forgetTool,
} from '@opencrane/events/memory-recall';
import { memoryContextClaims } from '@opencrane/memory-tools/tool-context';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { catalogueEvidence, fixture, reviewCatalogue, toolEvidence } from '@opencrane/models/testing';
import { memoryKeys, memoryScopeId } from '@opencrane/projections/memory-keys';
import { memoryProjection } from '@opencrane/projections/memory';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { BridgeExample } from '../../../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SessionExample } from '../../../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import type { MemoryFields } from '../../../../../../tests/fixtures/computer/src/memory/mcp.types.ts';
import {
  MemoryExample, privateToolOffer,
} from '../../../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';
import { fixture as bridgeFixture } from '../../../../../computer/test/bridge/bridge-gate-fixture.ts';
import { recallProxy } from '../../../../../computer/test/memory/recall-proxy-fixture.ts';
import { preflightFixture } from '../../../../../computer/test/recall/private-recall-preflight-fixture.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import { assistantSnapshot, processConversation } from '../../../../src/chat/turns/bridge-conversation.ts';
import { registerMemoryMcp } from '../../../../src/memory/mcp.ts';
import { initialQualificationFixture } from './initial-qualification.ts';
import { personalMemoryClient } from './personal-memory-client.ts';
import { personalMemoryKeysFixture } from './personal-memory-keys.ts';

// Keep protocol examples independent of the schemas that check them.
const silo = 'test';
const member = 'alice';
const privateFacts = 'person';
const savedFact = 'fact';

const initialChat = 'chat';
const assistantId = 'assistant';
const computerId = 'computer';

const backendGeneration = 'memory-instance';
const serverId = 'memory';
const connectionId = 'server';
const executePath = '/mcp/memory/server';
const revisionHeader = 'x-opencrane-mcp-revision';
const agentSession = 'agent_session';
const personalAssistant = 'personal';
const humanAuthor = 'human';
const plainText = 'text';
const chatTask = 'chat_turn';
const restrictedExecution = 'restricted';
const hostedServer = 'hosted';
const noAccount = 'none';
const permitted = 'allow';
const catalogueReady = 'ready';
const remoteSource = 'remote_url';
const manualGrants = 'manual';

const factWritten = 'memory.written';
const conversationCreated = 'conversation.created';
const messagePosted = 'message.posted';
const turnStarted = 'computer.turn_started';
const registeredServer = 'mcp.server_registered';
const serverDiscovered = 'mcp.server_discovered';
const toolModeSet = 'mcp.tool_mode_set';
const serverPublished = 'mcp.server_published';
const grantGiven = 'grant.given';
const serverStream = 'mcp-memory';
const computerStream = 'computer-assistant';
const memberGrant = 'member';
const assistantGrant = 'assistant';
const readAccess = 'memory_read';
const writeAccess = 'memory_write';
const catalogueAccess = 'mcp_server';

const dailyLimitCents = 2_000;
const monthlyLimitCents = 20_000;
const allowedModel = 'gpt-6-luna';
const payer = 'sales';

const credentialLifetimeMs = 120_000;
const deliveryTimeoutMs = 30_000;

/** Scope the seeded facts to Alice's private Memory. */
export const scopeId = memoryScopeId(silo, privateFacts, member);
/** Seed an exact phrase so this test never depends on semantic search. */
export const factText = 'My favourite walking destination is the winter garden.';
/** Identify the thread returned by the native test driver. */
export const threadId = 'returned-native-1';

/** Start a real Memory service and connect the test Computer for one personal turn. */
export async function recallBackend(remember = false, personal = false, seedFact = true)
{
  const setup = await fixture(dailyLimitCents, monthlyLimitCents, false, allowedModel, false,
    manualGrants, payer, restrictedExecution);
  async function closeServices()
  {
    await setup.close();
  }
  onTestFinished(closeServices);
  await setup.stopDispatch();
  await setup.runtime.stop();
  const keyFixture = personalMemoryKeysFixture();
  const keyDirectory = keyFixture.directory;
  const keys = memoryKeys(keyDirectory);
  const projectionOptions = { decrypt: keys.decrypt };
  const projection = memoryProjection(projectionOptions);
  await setup.runner.initialise(projection);
  await governRecall(setup, remember);
  async function write(memoryId: string, text = factText, pinned = false, ownerId = member)
  {
    const factScopeId = memoryScopeId(silo, privateFacts, ownerId);
    const identity = { silo, scopeId: factScopeId, scopeKind: privateFacts,
      ownerId, memoryId, revision: 1 } as const;
    keys.provision(identity);
    const data = { schemaVersion: 1, scopeId: factScopeId, scopeKind: privateFacts, ownerId,
      memoryId, revision: 1, kind: savedFact, pinned,
      expiresAt: null, sources: [], dependsOn: [], ...keys.encrypt(identity, text) };
    await setup.append(`scope-${factScopeId}`, factWritten, data);
  }
  if (seedFact) {
    await write('garden');
  }
  await setup.runner.run(projection);
  function memberId()
  {
    return Promise.resolve(member);
  }
  const memory = { silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, identity: setup.identity,
    dispatchGeneration: backendGeneration, keyDirectory };
  const backend = await startBackend(setup, memory);
  const computer = await startComputer(setup, memory, remember, personal);
  async function admit(conversationId = initialChat, nativeThread = threadId)
  {
    return prepareChat(setup, memory, computer, conversationId, nativeThread);
  }
  const first = await admit();
  return { setup, ...computer, ...backend, ...first, admit, write, projection, memory };
}

type MemoryOptions = NonNullable<Parameters<typeof registerMemoryMcp>[2]>;
type Setup = Awaited<ReturnType<typeof fixture>>;

async function startBackend(setup: Setup, memory: MemoryOptions)
{
  const app = Fastify();
  const { deliveries, requests, wire, observeReply, observeRequest } = observeDeliveries(setup);
  app.addHook('onRequest', observeRequest);
  app.addHook('onSend', observeReply);
  registerMemoryMcp(app, testAuthConfig(), memory);
  async function closeBackend()
  {
    app.server.closeAllConnections();
    await app.close();
  }
  onTestFinished(closeBackend);
  const listenOptions = { host: '127.0.0.1', port: 0 };
  const address = await app.listen(listenOptions);
  const endpoint = new URL(address);
  const route = { serverId, connectionId, upstream: endpoint.host,
    generation: backendGeneration, revisionHeader } as const;
  setup.options.mcpRoutes.push(route);
  await setup.restart('SIGKILL');
  return { deliveries, requests, wire };
}

const textField = z.string();
const numberField = z.number();

/** Capture the authorised caller and whether any private credentials leaked to the service. */
function observedRequest(context: MemoryContext, request: FastifyRequest)
{
  return {
    requester: context.requester,
    thread: context.thread,
    scopes: context.scopes,
    conversation: context.conversation,
    turn: context.turn,
    authorizationPresent: request.headers.authorization !== undefined,
    turnPassPresent: request.headers['x-turn-token'] !== undefined,
    sessionPresent: request.headers['session-id'] !== undefined,
    requesterHeaderPresent: request.headers['x-requester-id'] !== undefined,
  };
}

/** Record calls after the real Memory handler has checked the request and replied. */
function observeDeliveries(setup: Setup)
{
  const deliveries: Awaited<ReturnType<typeof readChatFacts>>[] = [];
  const requests: ReturnType<typeof observedRequest>[] = [];
  const paths: string[] = [];
  const statuses: number[] = [];
  const wire = { paths, statuses, results: 0, executing: false };

  function observeRequest(request: FastifyRequest, _reply: FastifyReply, done: () => void)
  {
    wire.paths.push(request.url);
    wire.executing = request.url === executePath;
    done();
  }

  /** Return no replacement payload so Fastify sends the original response. */
  async function observeReply(request: FastifyRequest, reply: FastifyReply): Promise<void>
  {
    wire.executing = false;
    wire.statuses.push(reply.statusCode);
    if (request.url.endsWith('/prepare') || reply.statusCode !== 200)
      return;
    wire.results += 1;
    const token = textField.parse(request.headers['x-memory-context']);
    const claims = decodeJwt(token);
    const context = memoryContextClaims.parse(claims);
    const facts = await readChatFacts(setup.nats.store, silo, context.conversation, context.turn);
    deliveries.push(facts);
    const observed = observedRequest(context, request);
    requests.push(observed);
  }
  return { deliveries, requests, wire, observeReply, observeRequest };
}

/** Pair the test Computer with the new Server and close the old connection. */
async function startComputer(setup: Setup, memory: MemoryOptions, remember: boolean, personal: boolean)
{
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
    silo, computer: computerId, assistant: assistantId, generation: 1, podUid: 'pod' };
  function credential()
  {
    return { value: computerPass, expiresAt: Date.now() + credentialLifetimeMs, gateIdentity };
  }
  computer.driver.credential = credential;
  function grantCredential()
  {
    return { computer: computerPass, generation: gateIdentity.generation };
  }
  const grant = runtime.grant;
  computer.driver.grant = grant;
  const deployment = await initialQualificationFixture();
  const qualified = expect(deployment.result.result);
  qualified.toBe('PASS');
  const options = { ...memory, catalogue: { rows: memoryCatalogueRows } };
  const connection = { url: computer.socket.url, computerId,
    assistantId, bearer: computerPass };
  const link = await connectBridge(options, connection, setup.tokens);
  if (!personal)
    installPrivateNativeOffer(link, remember);
  async function closeBridge()
  {
    link.socket.terminate();
    await link.settled();
    vi.restoreAllMocks();
    const gatewayProcess = setup.gatewayChild();
    gatewayProcess?.kill('SIGKILL');
  }
  onTestFinished(closeBridge);
  function finish()
  {
    const turn = { id: 'native-personal-turn', status: SessionExample.Completed };
    const params = { threadId, turn };
    const notification = { method: SessionExample.FinishTurn, params };
    computer.channel.notification(notification);
  }
  return { native, link, grant, deployment, finish };
}

type BridgeLink = Awaited<ReturnType<typeof connectBridge>>;
/** Accept the socket's full input range, with byte arrays restricted to numeric data. */
type BridgePayload = Exclude<Parameters<BridgeLink['socket']['send']>[0], readonly number[]>
  | readonly number[];
type MemoryTools = ReturnType<typeof privateToolOffer>;

/** Replace only turn frames with the catalogue for an isolated Memory client. */
function installPrivateNativeOffer(link: BridgeLink, remember: boolean)
{
  const selection = remember ? MemoryExample.All : MemoryExample.Recall;
  const tools = privateToolOffer(selection);
  const send = link.socket.send.bind(link.socket);
  function sendNativeFrame(data: BridgePayload)
  {
    if (typeof data !== 'string') {
      return send(data);
    }
    const frame = messageObjectSchema.parse(JSON.parse(data));
    if (frame['type'] !== BridgeExample.Turn) {
      return send(data);
    }
    // Exercise the isolated Memory client here; personal chats now use ordinary tools.
    const prepared = preparePrivateNativeFrame(frame, link, tools);
    return send(prepared);
  }
  const sender = vi.spyOn(link.socket, 'send');
  sender.mockImplementation(sendNativeFrame);
}

/** Track exactly the bytes and expiry that the bridge will use for this private offer. */
function preparePrivateNativeFrame(frame: MemoryFields, link: BridgeLink,
  tools: MemoryTools)
{
  const turnId = textField.parse(frame['id']);
  const conversationId = textField.parse(frame['conversationId']);
  const requesterId = textField.parse(frame['requesterId']);
  const expiresAt = numberField.parse(frame['expiresAt']);
  delete frame['assistantKind'];
  delete frame['approvedPersona'];
  const base = { ...frame };
  delete base['tools'];
  const encoded = JSON.stringify(base);
  const recall = { requesterId, expiresAt, baseMessageBytes: Buffer.byteLength(encoded) };
  const delivery = { turnId, sentAt: performance.now(), tools, recall };
  link.sentTurns.set(conversationId, delivery);
  frame['tools'] = tools;
  return JSON.stringify(frame);
}

function isTurnStart(method: string)
{
  return method === SessionExample.StartTurn;
}

/** Admit a stored message before dispatch so a refused delivery can be retried. */
async function prepareChat(setup: Setup, memory: MemoryOptions,
  computer: Awaited<ReturnType<typeof startComputer>>, conversationId: string, threadId: string)
{
  const { native, link } = computer;
  const options = { ...memory, catalogue: { rows: memoryCatalogueRows } };
  const now = new Date();
  const conversation = { conversationId, assistantId, createdBy: member,
    mode: agentSession, createdAt: now.toISOString(),
    assistantKind: personalAssistant } as const;
  const created = { conversationId, assistantId, createdBy: member,
    mode: agentSession };
  const existing = await readChatFacts(setup.nats.store, silo, conversationId, 'new-turn');
  if (!existing.created) {
    await setup.append(`conversation-${conversationId}`, conversationCreated, created);
  }

  const message = { conversationId, authorId: member, authorKind: humanAuthor,
    contentType: plainText, utterance: 'Recall my destination' };
  const posted = await setup.append(`conversation-${conversationId}`, messagePosted, message);
  const turnId = posted.id;
  const admitted = { conversationId, turnId, requesterId: member,
    assistantId, computerId, threadId,
    task: chatTask, executionMode: restrictedExecution, payingGroupId: 'personal-default' };
  await setup.append(computerStream, turnStarted, admitted);
  function checkStarts(count: number)
  {
    const received = native.received.filter(isTurnStart);
    const starts = expect(received);
    starts.toHaveLength(count);
  }
  async function start(missFirstDispatch = false)
  {
    const previousStarts = native.received.filter(isTurnStart);
    const expectedStarts = previousStarts.length + 1;
    let dispatchAttempts = 0;
    const rows = await history(setup.nats.store, computerStream, silo);
    const assistant = assistantSnapshot(rows, personalAssistant, silo);
    function connectedComputer()
    {
      const connected = { ...link, connectionId: 1 };
      return Promise.resolve(connected);
    }
    async function dispatch(refuseComputer: boolean)
    {
      dispatchAttempts += 1;
      const refused = new Set<string>();
      if (refuseComputer) {
        refused.add(computerId);
      }
      const delivery = { refused, connection: connectedComputer };
      const progress = await processConversation(options, setup.tokens, conversation, assistant, delivery);
      const rejection = expect(link.rejection);
      rejection.toBeUndefined();
      return progress;
    }
    let firstProgress: Awaited<ReturnType<typeof processConversation>> | undefined;
    let retryProgress: Awaited<ReturnType<typeof processConversation>> | undefined;
    if (missFirstDispatch) {
      firstProgress = await dispatch(true);
      retryProgress = await dispatch(false);
      await native.waitForTurnStarts(expectedStarts);
      checkStarts(expectedStarts);
    } else {
      async function delivered()
      {
        retryProgress = await dispatch(false);
        checkStarts(expectedStarts);
      }
      const wait = { timeout: deliveryTimeoutMs };
      await vi.waitFor(delivered, wait);
    }
    await link.settled();
    return { dispatchAttempts, firstProgress, retryProgress };
  }
  return { start, turnId };
}

/** Publish reviewed definitions and grant the member and assistant access to the same scope. */
async function governRecall(setup: Setup, remember: boolean)
{
  const registered = { serverId, kind: hostedServer, registeredBy: member,
    locator: `registry.example.test/memory@sha256:${'a'.repeat(64)}` };
  await setup.append(serverStream, registeredServer, registered);
  const definitions = remember ? [recallTool, rememberTool, correctTool, forgetTool] : [recallTool];
  function evidence(definition: typeof definitions[number])
  {
    const encoded = JSON.stringify(definition);
    const metadata = { name: definition.name, reviewed: true, costCents: 0 };
    const reviewed = toolEvidence(metadata);
    const verified = losslessJson(encoded);
    return { ...reviewed, definition: encoded, revision: verified.digest };
  }
  const tools = definitions.map(evidence);
  const catalogue = catalogueEvidence(tools);
  const discovered = { serverId, connectionId, accountMode: noAccount,
    serverInfo: { name: 'OpenCrane memory', version: '1' }, ...catalogue };
  await setup.append(serverStream, serverDiscovered, discovered);
  await reviewCatalogue(setup, serverId);
  for (const tool of tools) {
    const mode = { serverId, connectionId, toolName: tool.name,
      toolRevision: tool.revision, mode: permitted, setBy: member };
    await setup.append(serverStream, toolModeSet, mode);
  }
  const published = { serverId, publishedBy: member };
  await setup.append(serverStream, serverPublished, published);
  const resources = [[readAccess, scopeId], [writeAccess, scopeId],
    [catalogueAccess, serverId]] as const;
  const grantees = [[memberGrant, member], [assistantGrant, assistantId]] as const;
  for (const [resourceType, resourceId] of resources) {
    for (const [granteeKind, granteeId] of grantees) {
      const data = { resourceType, resourceId, granteeKind, granteeId, grantedBy: member };
      const stream = grantStream(resourceType, resourceId);
      const event = await setup.append(stream, grantGiven, data);
      await setup.auth.handler.handle(event, setup.db);
    }
  }
}

function memoryCatalogueRows()
{
  const row = { serverId, name: 'Memory',
    source: { kind: remoteSource, label: 'Built in', detail: 'Memory' },
    version: '1', accountModel: 'None', toolsAllowed: 4, toolsTotal: 4,
    status: { kind: catalogueReady, label: 'Ready', detail: 'Ready' } } as const;
  return Promise.resolve([row]);
}
