/** @file Give approval tests a live conversation, a test tool and a gateway to record each call. */

import { assert, expect } from 'vitest';
import { encodeSession } from '@opencrane/auth-sessions';
import type { AuthConfig } from '@opencrane/auth/config';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { grantStream } from '@opencrane/authz/members';
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { fixture, reviewCatalogue } from '@opencrane/models-runtime-fixture';
import { catalogueEvidence, toolEvidence } from '@opencrane/models-runtime-fixture/catalogue';
import { auditTrail } from '@opencrane/projections-audit-history';
import { conversations } from '@opencrane/projections-conversations-feed';
import { approvalPageSchema } from '@opencrane/protocol-tools-approvals';
import type { ApprovalDecision, ApprovalPage } from '@opencrane/protocol-tools-approvals/types';
import type { RetainedCall } from '@opencrane/tools-approvals/types';
import { buildServer } from '../../../src/server.ts';
import type { ApprovalCommandPatch } from './approval-command.types.ts';

type Setup = Awaited<ReturnType<typeof fixture>>;
type ReadRetainedCall = () => Promise<RetainedCall | undefined>;

const requester = 'alice';
const organisation = 'org-test';
const sessionSeconds = 3_600;
const millisecondsPerSecond = 1_000;
const allowOnce = 'approved';
const orderNoteLabel = 'Update order note';
const protocolVersion = '2026-07-28';
const toolName = 'write';
const installation = 'mcp-fixture';
const serverId = 'fixture';
const connectionId = 'installed';

/** Keep the large integer and decimal notation in the exact form reviewed by the member. */
const orderArguments = '{"order":9007199254740993,"note":"hello","amount":1.00e2}';

/** Start a gateway and Server with a published tool that needs the member's permission. */
export async function approvalFixture(
  stepUp = false,
  retainedCall?: ReadRetainedCall,
  readOnly = false,
)
{
  const setup = await fixture();
  await setup.runner.initialise(conversations);
  await setup.runner.run(conversations);
  await setup.runner.initialise(auditTrail);
  await setup.runner.run(auditTrail);
  const configOverrides = { expectedOrgId: organisation };
  const config = testAuthConfig(configOverrides);
  const reader = approvalReader(setup, config, retainedCall, readOnly);
  const discover = await configureApprovalTool(setup, stepUp);
  const requests = approvalRequests(setup);

  /** Close the current Server instance before releasing the gateway and test stores. */
  async function close()
  {
    await reader.app.close();
    await setup.close();
  }

  return {
    ...setup, config, ...reader, ...requests, discover, close,
    /** Follow the new instance when the test restarts Server. */
    get app()
    {
      return reader.app;
    },
  };
}

/** Exercise approvals through the same authenticated routes used by Web. */
function approvalReader(
  setup: Setup,
  config: AuthConfig,
  retainedCall: ReadRetainedCall | undefined,
  readOnly: boolean,
)
{
  /** Match the fixture's signed-in subject to the member id in the saved conversation. */
  function identity(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub);
  }

  const chat = {
    silo: 'test',
    store: setup.nats.store,
    db: setup.db,
    binding: setup.binding,
    feed: { memberId: identity },
    ...(retainedCall ? { retainedCall } : {}),
  };
  const serverOptions = { chat, readOnly };
  let app = buildServer(config, serverOptions);

  /** Restart only the reader to check that decisions survive a lost process. */
  async function restartReader()
  {
    await app.close();
    app = buildServer(config, serverOptions);
  }

  /** Set a recent sign-in and an approval binding only when supplied by the test. */
  function headers(sub = requester, authTime = 0, approval?: string)
  {
    const session = {
      sub,
      orgId: organisation,
      roles: [],
      authTime,
      exp: Math.floor(Date.now() / millisecondsPerSecond) + sessionSeconds,
      ...(approval ? { stepUpApproval: approval } : {}),
    };
    const encoded = encodeSession(config, session);
    const origin = new URL(config.redirectUri).origin;
    return { origin, cookie: `${config.cookieName}=${encoded}` };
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

  /** Submit the first visible card, allowing a forged requester only for the refusal test. */
  async function decide(
    decision: ApprovalDecision['decision'] = allowOnce,
    session = headers(),
    patch: ApprovalCommandPatch = {},
  )
  {
    const { cards, csrf } = await read(session);
    const card = cards[0];
    assert.isDefined(card);
    const request = {
      method: 'POST' as const,
      url,
      headers: { ...session, 'x-csrf-token': csrf },
      payload: { approvalId: card.approvalId, decision, ...patch },
    };
    return app.inject(request);
  }

  return {
    restartReader, headers, read, decide,
    /** Return the currently running HTTP app. */
    get app()
    {
      return app;
    },
  };
}

/** Publish the reviewed tool and grant both the requester and assistant access. */
async function configureApprovalTool(setup: Setup, stepUp: boolean)
{
  const registration = {
    serverId,
    kind: ToolServerSource.Remote,
    locator: 'https://fixture.example.test/mcp',
    registeredBy: requester,
  };
  await setup.append(installation, ToolRegistrationEventType.Registered, registration);
  const toolOptions = { name: toolName, reviewed: true, costCents: 0 };
  const tool = toolEvidence(toolOptions);

  /** Rediscover the same tool when the test changes its sign-in requirement. */
  function discover(requireStepUp: boolean)
  {
    const review = {
      action: orderNoteLabel,
      consequence: 'The order note changes immediately.',
      targetArgument: 'order',
      fields: ['order', 'note', 'amount'],
      stepUp: requireStepUp,
    };
    const reviewedTool = { ...tool, review };
    const catalogue = catalogueEvidence([reviewedTool]);
    const data = { serverId, connectionId, accountMode: ToolAccountMode.None, ...catalogue };
    return setup.append(installation, 'mcp.server_discovered', data);
  }

  await discover(stepUp);
  await reviewCatalogue(setup);
  const mode = {
    serverId, connectionId, toolName, toolRevision: tool.revision, mode: ToolMode.Ask,
    setBy: requester,
  };
  await setup.append(installation, 'mcp.tool_mode_set', mode);
  const publication = { serverId, publishedBy: requester };
  await setup.append(installation, 'mcp.server_published', publication);
  const recipients = [[requester, GranteeKind.Member], ['assistant', GranteeKind.Assistant]] as const;
  const resourceType = AssistantGrantResource.ToolServer;
  const stream = grantStream(resourceType, serverId);
  for (const [granteeId, granteeKind] of recipients) {
    const grant = { resourceType, resourceId: serverId, granteeId, granteeKind, grantedBy: requester };
    const event = await setup.append(stream, GrantEventType.Given, grant);
    await setup.auth.handler.handle(event, setup.db);
  }
  return discover;
}

/** Keep the call payload available for tests that deliberately send malformed requests. */
function approvalRequests(setup: Setup)
{
  /** Embed the caller's JSON verbatim so the gateway sees the original number spelling. */
  function body(args = orderArguments)
  {
    const metadata = {
      'io.modelcontextprotocol/protocolVersion': protocolVersion,
      'io.modelcontextprotocol/clientCapabilities': {},
      threadId: 'thread', callId: 'approval-call',
    };
    const encodedMetadata = JSON.stringify(metadata);
    const parameters = `{"name":"${toolName}","arguments":${args},"_meta":${encodedMetadata}}`;
    return `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":${parameters}}`;
  }

  /** Send the agent's request to the gateway and keep the reply text for exact comparisons. */
  async function call(args?: string, extra: Record<string, string> = {}, raw = body(args))
  {
    const headers = {
      ...setup.headers,
      'mcp-protocol-version': protocolVersion,
      'mcp-method': 'tools/call',
      'mcp-name': toolName,
      ...extra,
    };
    const request = { method: 'POST', headers, body: raw };
    const url = `http://127.0.0.1:${setup.options.port}/mcp/${serverId}/${connectionId}`;
    const response = await fetch(url, request);
    const text = await response.text();
    return { status: response.status, text };
  }

  return { body, call };
}
