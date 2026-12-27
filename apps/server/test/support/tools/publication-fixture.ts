/** @file Publish an example tool catalogue and inspect what a connected Computer can use. */
import assert from 'node:assert/strict';
import { once } from 'node:events';

import { expect, onTestFinished } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth-sessions';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { grantStream } from '@opencrane/authz/members';
import { computerFrameSchema } from '@opencrane/conversations-frames';
import type { AgentSession } from '@opencrane/conversations-bridge/input/types';
import { history } from '@opencrane/event-store/event-history';
import { freePort } from '@opencrane/nats-network-fixture/ports';
import { GrantAction } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { prepareGatewayConfiguration } from '@opencrane/tools-gateway-publication/generation';
import { fixture } from '@opencrane/models/testing';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { groups } from '@opencrane/projections-people-groups';
import { mcpCatalogue } from '@opencrane/projections-tools-register';
import { members } from '@opencrane/projections-people-members';
import { connectMcpCatalogue } from '@opencrane/projections-database/postgres';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { toolPublicationStatusSchema } from '@opencrane/protocol-tools-publication';
import { gatewayDelivery } from '@opencrane/tools-catalogue/gateway/delivery';
import { GatewayDeliveryMode } from '@opencrane/tools-catalogue/gateway/types';
import { discoverInventory } from '@opencrane/agents-catalogue/discover';

import { connectBridge } from '../../../src/chat/bridge.ts';
import {
  assistantSnapshot, processConversation,
} from '../../../src/chat/turns/bridge-conversation.ts';
import { buildServer } from '../../../src/server.ts';
import {
  AssistantKind, GrantResource, HttpMethod, MessageField, SessionContext, SessionFrame, SharedEvent,
} from '../../conversations/examples.ts';

type Setup = Awaited<ReturnType<typeof fixture>>;
type Recipient = typeof GranteeKind.Member | typeof GranteeKind.Assistant;
type Change = typeof GrantAction[keyof typeof GrantAction];
type Access = typeof ToolMode[keyof typeof ToolMode];
type Command = z.infer<typeof messageObjectSchema> & { expectedSequence: number };

const serverId = 'fixture';
const path = `/api/org/integrations/${serverId}`;
const memberId = 'alice';
const assistantId = 'assistant';
const discover = 'server/discover';
const complete = 'complete';
const publicCache = 'public';
const quoteDescription = 'Use a demo quote';
const targetQuote = 'quoteId';
const objectInput = 'object';
const readQuote = 'read';
const writeQuote = 'write';
const installed = 'installed';
const observationTimeoutMs = 5_000;
const inventoryLifetimeMs = 300_000;

// Keep the pending generation and all turn fields visible to the publication assertions.
const publicationReply = z.intersection(toolPublicationStatusSchema, messageObjectSchema);
const sentFrame = z.intersection(computerFrameSchema, messageObjectSchema);

/** Model the independent discovery and tool list replies of the example quote service. */
function discoveryReply(method: string)
{
  const cache = { resultType: complete, ttlMs: inventoryLifetimeMs, cacheScope: publicCache };
  if (method === discover) {
    const experimental = { 'io.opencrane/expectedRevision': {} };
    const result = {
      ...cache, supportedVersions: ['2026-07-28'],
      capabilities: { tools: {}, experimental },
      _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Demo', version: '1' } },
    };
    return Promise.resolve(JSON.stringify(result));
  }
  const tools = [readQuote, writeQuote].map(declaration);
  const page = { ...cache, tools };
  return Promise.resolve(JSON.stringify(page));
}

/** Make the reader harmless and the writer destructive so review can treat them differently. */
function declaration(name: string)
{
  const review = {
    action: quoteDescription, consequence: 'Use synthetic data only',
    targetArgument: targetQuote, fields: [targetQuote], stepUp: false,
  };
  return {
    name, inputSchema: { type: objectInput },
    annotations: { readOnlyHint: name === readQuote, destructiveHint: name === writeQuote },
    _meta: { 'io.opencrane/costCents': 0, 'io.opencrane/review': review },
  };
}

/** Register the tool server and let the test choose when to publish, project and acknowledge. */
export async function publicationFixture()
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup));
  const projections = [members, groups, mcpCatalogue];
  for (const projection of projections) {
    await setup.runner.initialise(projection);
  }
  const catalogue = connectMcpCatalogue(setup.databaseUrl!);
  onTestFinished(catalogue.close);
  const { post, status } = publicationApi(setup, catalogue);
  /** Advance all three projections only when the scenario requests it. */
  async function project()
  {
    for (const projection of projections) {
      await setup.runner.run(projection);
    }
  }
  /** Check the saved policy independently of the catalogue projection. */
  async function policy()
  {
    return readToolPolicy(setup.nats.store, 'test', serverId);
  }
  /** Apply an administrator's review to the exact revisions in the current catalogue. */
  async function review(block = false)
  {
    const current = await policy();
    /** Allow reading and ask about writing unless the review blocks every tool. */
    function choice(tool: NonNullable<NonNullable<typeof current.catalogue>['tools']>[number])
    {
      let mode: Access = ToolMode.Ask;
      if (tool.name === readQuote)
        mode = ToolMode.Allow;
      if (block)
        mode = ToolMode.Block;
      return { name: tool.name, revision: tool.revision, reviewDigest: toolReviewDigest(tool), mode };
    }
    const tools = current.catalogue!.tools!.map(choice);
    const payload = {
      expectedSequence: current.sequence, policyRevision: current.policyRevision,
      catalogueDigest: current.catalogue!.schemaDigest, connectionId: installed,
      accountMode: ToolAccountMode.None, tools,
    };
    await post('/review', payload);
  }
  /** Prepare the new Gateway configuration only after a successful publication. */
  async function publish(expected = 200)
  {
    const current = await policy();
    const payload = {
      expectedSequence: current.sequence, reviewRevision: current.reviewRevision ?? 1,
    };
    const commandId = await post('/publication', payload, expected);
    if (expected !== 200)
      return undefined;
    return prepareGatewayConfiguration(setup.nats.store, 'test', serverId, commandId);
  }
  /** Update access in the saved stream, authorisation checks and catalogue. */
  async function grant(granteeKind: Recipient, action: Change = GrantAction.Grant)
  {
    const stream = grantStream(GrantResource.ToolServer, serverId);
    const expectedSequence = await setup.nats.store.head(stream);
    const granteeId = granteeKind === GranteeKind.Member ? memberId : assistantId;
    const payload = { granteeKind, granteeId, action, expectedSequence };
    await post('/access/changes', payload);
    const rows = await history(setup.nats.store, stream, 'test');
    await setup.auth.handler.handle(rows.at(-1)!.event, setup.db);
    await project();
  }
  await registerFixture(setup);
  await project();
  const delivery = await publicationDelivery(setup);
  /** Wait for Gateway to report the actual configuration before allowing dispatch. */
  async function acknowledge(record: Awaited<ReturnType<typeof prepareGatewayConfiguration>>)
  {
    await delivery.deliver(record);
    const polling = { timeout: observationTimeoutMs };
    const observed = expect.poll(delivery.observe, polling);
    await observed.not.toBeNull();
    setup.dispatchOptions.acknowledged = delivery.acknowledged;
  }
  const turn = bridgeTurn.bind(undefined, setup, catalogue);
  return {
    setup, catalogue, policy, review, publish, grant, status, post, project,
    delivery, acknowledge, turn,
  };
}

/** Send each command through the signed-in member's HTTP routes. */
function publicationApi(setup: Setup, catalogue: ReturnType<typeof connectMcpCatalogue>)
{
  const auth = { expectedOrgId: 'org-test' };
  const config = testAuthConfig(auth);
  /** Use the same member as the signed session. */
  function readMember()
  {
    return Promise.resolve(memberId);
  }
  const access = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId: readMember } };
  const integrations = { ...access, modelDb: setup.db, catalogue };
  const options = { integrations, modelAccess: access, groups: access };
  const app = buildServer(config, options);
  /** Close the Server even when an assertion fails. */
  async function closeApp()
  {
    await app.close();
  }
  onTestFinished(closeApp);
  const session = { sub: memberId, orgId: 'org-test', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  let counter = 0;
  /** Give each change a distinct command id and check the expected HTTP outcome. */
  async function post(suffix: string, payload: Command, expected = 200)
  {
    const commandId = `publication-${++counter}`;
    const request = { method: HttpMethod.Write, url: `${path}${suffix}`, headers,
      payload: { ...payload, commandId } };
    const response = await app.inject(request);
    assert.equal(response.statusCode, expected, response.body);
    return commandId;
  }
  /** Preserve the reported generation while validating the public publication status. */
  async function status()
  {
    const request = { url: `${path}/publication`, headers };
    const response = await app.inject(request);
    assert.equal(response.statusCode, 200, response.body);
    return publicationReply.parse(response.json());
  }
  return { post, status };
}

/** Save registration and discovery independently from the first policy review. */
async function registerFixture(setup: Setup)
{
  const registration = { serverId, kind: ToolServerSource.Remote,
    locator: 'https://fixture.example.test/mcp', registeredBy: memberId };
  await setup.append('mcp-fixture', 'mcp.server_registered', registration);
  const inventory = await discoverInventory(discoveryReply);
  const discovered = { ...inventory, serverId, connectionId: installed, accountMode: ToolAccountMode.None };
  await setup.append('mcp-fixture', 'mcp.server_discovered', discovered);
}

/** Use the isolated Gateway started by this test and close its control listener afterwards. */
async function publicationDelivery(setup: Setup)
{
  const controlPort = await freePort();
  const deliveryOptions = {
    db: setup.db, mode: GatewayDeliveryMode.Live, store: setup.nats.store,
    silo: 'test', child: setup.gatewayChild()!, configFile: setup.options.configFile,
    controlPort, settings: setup.options,
  };
  const delivery = gatewayDelivery(deliveryOptions);
  onTestFinished(delivery.close);
  return delivery;
}

/** Inspect the full turn offered to the Computer without running any tool. */
async function bridgeTurn(setup: Setup, catalogue: ReturnType<typeof connectMcpCatalogue>)
{
  const conversationId = `chat-${Date.now()}`;
  const created = { conversationId, assistantId, createdBy: memberId,
    mode: SessionContext.Agent };
  await setup.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, created);
  const message = {
    conversationId, authorId: memberId, authorKind: MessageField.Human,
    contentType: MessageField.Text, utterance: 'Read the demo quote',
  };
  await setup.append(`conversation-${conversationId}`, SharedEvent.MessagePosted, message);
  const listener = { port: 0, host: '127.0.0.1' };
  const server = new WebSocketServer(listener);
  /** Tell Server this Computer can wait for approvals. */
  function support(headers: string[])
  {
    headers.push('x-opencrane-approval-waiting: true');
  }
  server.on('headers', support);
  const frames: z.infer<typeof sentFrame>[] = [];
  /** Collect turns separately from acknowledgements and control frames. */
  function connected(socket: WebSocket)
  {
    /** Check the frame without dropping any unexpected tool fields. */
    function receive(bytes: Buffer)
    {
      const text = bytes.toString();
      const frame = sentFrame.parse(JSON.parse(text));
      if (frame.type === SessionFrame.Turn)
        frames.push(frame);
    }
    socket.on('message', receive);
  }
  server.on('connection', connected);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing bridge port');
  const options = {
    silo: 'test', store: setup.nats.store, db: setup.db, binding: setup.binding, catalogue,
  };
  const input = { url: `ws://127.0.0.1:${address.port}`, computerId: 'computer',
    assistantId, bearer: 'fixture' };
  const link = await connectBridge(options, input);
  try {
    /** Supply the already authenticated socket to the delivery check. */
    function connection()
    {
      const connected = { ...link, connectionId: 1 };
      return Promise.resolve(connected);
    }
    const now = new Date();
    const createdAt = now.toISOString();
    const conversation: AgentSession = { ...created, assistantKind: AssistantKind.Personal,
      createdAt };
    const computers = await history(setup.nats.store, 'computer-assistant', 'test');
    const assistant = assistantSnapshot(computers, AssistantKind.Personal, 'test');
    const delivery = { refused: new Set<string>(), connection };
    await processConversation(options, setup.tokens, conversation, assistant, delivery);
    /** Require exactly one turn, including when the catalogue is unavailable. */
    function received()
    {
      assert.equal(frames.length, 1);
    }
    const offered = expect.poll(received);
    await offered.toBeUndefined();
    return frames[0]!;
  } finally {
    link.socket.terminate();
    for (const socket of server.clients) {
      socket.terminate();
    }
    const closed = listenerClosed(server);
    server.close();
    await closed;
  }
}

/** Listen for closure before shutting down so a fast completion cannot be missed. */
async function listenerClosed(server: WebSocketServer): Promise<void>
{
  await once(server, 'close');
}
