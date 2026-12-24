/** @file Give approval tests a live conversation, a test tool and a gateway to record each call. */

import { expect } from 'vitest';
import type { RetainedCall } from '@opencrane/tools-approvals/types';
import { encodeSession, type AuthConfig } from '@opencrane/auth';
import { testAuthConfig } from '@opencrane/auth/testing';
import { grantStream } from '@opencrane/authz';
import { approvalPageSchema } from '@opencrane/protocol-tools-approvals';
import type { ApprovalDecision, ApprovalPage } from '@opencrane/protocol-tools-approvals/types';
import { auditTrail, conversations } from '@opencrane/projections';
import { catalogueEvidence, fixture, reviewCatalogue,
  toolEvidence } from '@opencrane/models/testing';
import { buildServer } from '../../../src/server.ts';
import type { ApprovalCommandPatch } from './approval-command.types.ts';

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
  async function decide(
    decision: ApprovalDecision['decision'] = 'approved',
    session = headers(),
    patch: ApprovalCommandPatch = {},
  )
  {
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
  async function call(args?: string, extra: Record<string, string> = {}, raw = body(args)) {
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
