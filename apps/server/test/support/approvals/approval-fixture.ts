/** @file Give approval tests a live conversation, a test tool and a gateway to record each call. */

import { expect } from 'vitest';
import type { RetainedCall } from '@opencrane/tools-approvals/types';
import { envelope, history } from '@opencrane/event-store';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import { encodeSession, type AuthConfig } from '@opencrane/auth';
import { testAuthConfig } from '@opencrane/auth/testing';
import { grantStream } from '@opencrane/authz';
import { approvalPageSchema } from '@opencrane/protocol-tools-approvals';
import type { ApprovalPage } from '@opencrane/protocol-tools-approvals/types';
import { auditTrail, conversations } from '@opencrane/projections';
import { catalogueEvidence, fixture, reviewCatalogue,
  toolEvidence } from '@opencrane/models/testing';
import { buildServer } from '../../../src/server.ts';

type Setup = Awaited<ReturnType<typeof fixture>>;
type ReadRetainedCall = () => Promise<RetainedCall | undefined>;

export async function approvalFixture(stepUp = false,
  retainedCall?: ReadRetainedCall, readOnly = false) {
  const setup = await fixture();
  await setup.runner.initialise(conversations);
  await setup.runner.run(conversations);
  await setup.runner.initialise(auditTrail);
  await setup.runner.run(auditTrail);
  const configOverrides = { expectedOrgId: 'org-test' };
  const config = testAuthConfig(configOverrides);
  const reader = approvalReader(setup, config, retainedCall, readOnly);
  const discover = await configureApprovalTool(setup, stepUp);
  const requests = approvalRequests(setup);
  async function close() {
    await reader.app.close();
    await setup.close();
  }
  return { ...setup, config, ...reader, ...requests, discover, close,
    get app() {
      return reader.app;
    },
  };
}

/** Exercise approvals through the same authenticated routes used by Web. */
function approvalReader(setup: Setup, config: AuthConfig,
  retainedCall: ReadRetainedCall | undefined, readOnly: boolean) {
  function identity(_silo: string, _issuer: string, sub: string) {
    return Promise.resolve(sub);
  }
  const chat = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId: identity },
    ...(retainedCall ? { retainedCall } : {}) };
  const serverOptions = { chat, readOnly };
  let app = buildServer(config, serverOptions);
  async function restartReader() {
    await app.close();
    app = buildServer(config, serverOptions);
  }
  function headers(sub = 'alice', authTime = 0, approval?: string) {
    const session = { sub, orgId: 'org-test', roles: [], authTime,
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...(approval ? { stepUpApproval: approval } : {}) };
    const encoded = encodeSession(config, session);
    return { origin: new URL(config.redirectUri).origin,
      cookie: `${config.cookieName}=${encoded}` };
  }
  const url = '/api/conversations/conversation/approvals';
  /** Read the token and cards from the same checked response. */
  async function read(session = headers()): Promise<ApprovalPage>
  {
    const request = { url, headers: session };
    const response = await app.inject(request);
    expect(response.statusCode).toBe(200);
    return approvalPageSchema.parse(response.json());
  }
  async function decide(decision = 'approved', session = headers(), patch = {}) {
    const { cards, csrf } = await read(session);
    const request = { method: 'POST' as const, url,
      headers: { ...session, 'x-csrf-token': csrf },
      payload: { approvalId: cards[0]!.approvalId, decision, ...patch } };
    return app.inject(request);
  }
  return { restartReader, headers, read, decide,
    get app() {
      return app;
    },
  };
}

async function configureApprovalTool(setup: Setup, stepUp: boolean) {
  const registration = { serverId: 'fixture', kind: 'remote',
    locator: 'https://fixture.example.test/mcp', registeredBy: 'alice' };
  await setup.append('mcp-fixture', 'mcp.server_registered', registration);
  const toolOptions = { name: 'write', reviewed: true, costCents: 0 };
  const tool = toolEvidence(toolOptions);
  function discover(requireStepUp: boolean) {
    const review = { action: 'Update order note', consequence: 'The order note changes immediately.',
      targetArgument: 'order', fields: ['order', 'note', 'amount'], stepUp: requireStepUp };
    const reviewedTool = { ...tool, review };
    const catalogue = catalogueEvidence([reviewedTool]);
    const data = { serverId: 'fixture', connectionId: 'installed', accountMode: 'none',
      ...catalogue };
    return setup.append('mcp-fixture', 'mcp.server_discovered', data);
  }
  await discover(stepUp);
  await reviewCatalogue(setup);
  const mode = { serverId: 'fixture', connectionId: 'installed', toolName: 'write',
    toolRevision: tool.revision, mode: 'ask', setBy: 'alice' };
  await setup.append('mcp-fixture', 'mcp.tool_mode_set', mode);
  const publication = { serverId: 'fixture', publishedBy: 'alice' };
  await setup.append('mcp-fixture', 'mcp.server_published', publication);
  for (const [granteeId, granteeKind] of [['alice', 'member'], ['assistant', 'assistant']]) {
    const grant = { resourceType: 'mcp_server', resourceId: 'fixture',
      granteeId, granteeKind, grantedBy: 'alice' };
    const event = await setup.append(grantStream('mcp_server', 'fixture'), 'grant.given', grant);
    await setup.auth.handler.handle(event, setup.db);
  }
  return discover;
}

function approvalRequests(setup: Setup) {
  function body(args = '{"order":9007199254740993,"note":"hello","amount":1.00e2}') {
    const metadata = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
      threadId: 'thread', callId: 'approval-call',
    };
    const encodedMetadata = JSON.stringify(metadata);
    const parameters = `{"name":"write","arguments":${args},"_meta":${encodedMetadata}}`;
    return `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":${parameters}}`;
  }
  async function call(args?: string, extra = {}, raw = body(args)) {
    const request = { method: 'POST', headers: { ...setup.headers,
      'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call',
      'mcp-name': 'write', ...extra }, body: raw };
    const response = await fetch(`http://127.0.0.1:${setup.options.port}/mcp/fixture/installed`,
      request);
    const text = await response.text();
    return { status: response.status, text };
  }
  return { body, call };
}

export type ApprovalFixture = Awaited<ReturnType<typeof approvalFixture>>;

/** Use real message events so a slow history read would exceed the access deadline. */
export async function seedLongConversation(setup: ApprovalFixture, messageCount = 5000)
{
  const messages: ReturnType<typeof envelope>[] = [];
  for (let index = 0; index < messageCount; index++) {
    const data = { conversationId: 'conversation', authorId: 'alice', authorKind: 'human',
      contentType: 'text', utterance: 'Earlier message' };
    messages.push(envelope('test', 'conversation-conversation', 'message.posted', data));
  }
  await setup.nats.seed(messages);
  await seedMessageProjection(setup, messages);
  const turn = { assistantId: 'assistant', computerId: 'computer',
    conversationId: 'conversation', turnId: 'long-turn', threadId: 'thread',
    requesterId: 'alice', task: 'chat_turn', payingGroupId: 'personal-default' };
  await setup.append('computer-assistant', 'computer.turn_started', turn);
  const started = { conversationId: 'conversation', assistantId: 'assistant',
    turnId: 'long-turn' };
  await setup.append('conversation-conversation', 'agent.turn_started', started);
  const claims = { ...setup.t, turn: 'long-turn' };
  const token = await setup.sign(claims, 'decision-service');
  const headers = { 'x-turn-token': token };
  return headers;
}

/** Match the saved events when preparing the conversation for a decision. */
async function seedMessageProjection(
  setup: ApprovalFixture,
  messages: ReturnType<typeof envelope>[],
)
{
  const throughPosition = await setup.nats.store.head();
  const fromPosition = throughPosition - messages.length;
  const rows: { position: number; event_id: string; type: string;
    data: MessagePostedData; time: string }[] = [];
  for (const [index, event] of messages.entries()) {
    const data = messagePostedDataSchema.parse(event.data);
    const row = { position: fromPosition + index + 1, event_id: event.id,
      type: event.type, data, time: event.time };
    rows.push(row);
  }
  // Seed identical earlier messages in bulk. The measured decision still reads real NATS events.
  // Keep these fixture tables and their position together, as the projection runner does.
  async function saveProjection(tx: Parameters<Parameters<typeof setup.db.transaction>[0]>[0]) {
    const parameters = [JSON.stringify(rows)];
    await tx.query(`INSERT INTO conversation_feed
      SELECT 'test', 'conversation', position, event_id, type, data, time
      FROM jsonb_to_recordset($1::jsonb)
        AS row(position BIGINT, event_id TEXT, type TEXT, data JSONB, time TEXT)`, parameters);
    await tx.query(`INSERT INTO decision_conversation_events
      SELECT 'test', 'conversation', position, event_id, type, NULL
      FROM jsonb_to_recordset($1::jsonb) AS row(position BIGINT, event_id TEXT, type TEXT)`,
    parameters);
    await tx.query(`UPDATE decision_conversation_coverage
      SET event_count=event_count+$1, position=$2
      WHERE silo='test' AND conversation_id='conversation'`,
    [messages.length, throughPosition]);
    await tx.query(`INSERT INTO projection_events
      SELECT 'conversations', event_id FROM jsonb_to_recordset($1::jsonb)
        AS row(event_id TEXT)`, parameters);
    const saved = await tx.query(`UPDATE projection_checkpoints SET sequence=$1
      WHERE name='conversations' AND sequence=$2 RETURNING sequence`,
    [throughPosition, fromPosition]);
    expect(saved.rows).toHaveLength(1);
  }
  await setup.db.transaction(saveProjection);
}

export async function prepareLongConversation(setup: ApprovalFixture) {
  const headers = await seedLongConversation(setup);
  const response = await setup.call(undefined, headers);
  expect(response.status, response.text).toBe(403);
  const rows = await history(setup.nats.store, 'conversation-conversation', 'test');
  function isMessage(row: typeof rows[number]) {
    return row.event.type === 'message.posted';
  }
  const savedMessages = rows.filter(isMessage);
  expect(savedMessages).toHaveLength(5000);
}
