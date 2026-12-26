/** @file Verify that a tool grant and a valid approval still hold when the gateway sends a request. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import * as observability from '@opencrane/observability';
import { encodeSession } from '@opencrane/auth/session';
import { grantStream } from '@opencrane/authz/members';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import { freePort } from '@opencrane/event-store/testing';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { gatewayConfigurationWorker } from '@opencrane/tools-catalogue/gateway/worker';
import { discoverInventory } from '@opencrane/tools-discovery/inventory';
import { prepareGatewayConfiguration } from '@opencrane/models/gateway-generation';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { publishToolPolicy, reviewToolPolicy } from '@opencrane/tools-review/policy';
import { readApproval, decideApproval } from '@opencrane/models/approvals';
import { history } from '@opencrane/event-store/event-history';
import { fixture, fga } from '@opencrane/models/testing';
import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { DecisionEventType } from '@opencrane/events-decisions';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { buildServer } from '../../../src/server.ts';
import { gatewayServices } from '../../../../../infra/dev-stack/private-gateway.ts';
import {
  AccessRole, ActorId, SharedEvent, WorkStatus, GrantResource, AssistantKind,
  SessionFrame, HttpMethod,
} from '../../conversations/examples.ts';
import { IntegrationExample } from './support/examples.ts';
import { GatewayExample } from './support/dispatch.ts';

const savedChange = z.object({ sequence: z.int(), changeId: z.string() });
const savedGrant = savedChange.catchall(z.json());
const deniedRequest = z.object({ requestId: z.string() });
const callReference = z.string();
const decisionReference = deniedRequest.extend({ callId: callReference.optional() });
const decisionReason = deniedRequest.extend({ reason: z.string() });
const eventKind = z.object({ type: z.string() });
const permitEvent = eventKind.extend({ data: messageObjectSchema });
const permit = z.object({ permitId: z.string() });
const warningMessage = z.literal(GatewayExample.Warning);
const budgetRefusal = z.strictObject({
  stage: z.literal(GatewayExample.BudgetStage),
  reason: z.literal(GatewayExample.Unavailable),
  elapsedMs: z.number(),
  accessRemainingMs: z.number(),
});
const proofRefusal = z.strictObject({
  stage: z.literal(GatewayExample.ProofStage),
  reason: z.literal(GatewayExample.MissingEvidence),
  elapsedMs: z.number(),
});

type Setup = Awaited<ReturnType<typeof fixture>>;
const grantSubject = grantStream(GrantResource.ToolServer, IntegrationExample.Server);
const accessPath = '/api/org/integrations/fixture/access/changes';

/** Return a local catalogue, capability list or empty result for the requested MCP method. */
function upstreamReply(method: string)
{
  const cache = { resultType: GatewayExample.Complete, ttlMs: 300_000, cacheScope: GatewayExample.Public };
  if (method === GatewayExample.Discover) {
    const experimental = { 'io.opencrane/expectedRevision': {} };
    return { ...cache, supportedVersions: [GatewayExample.Protocol],
      capabilities: { tools: {}, experimental },
      _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Fixture', version: '1' } } };
  }
  if (method === GatewayExample.Call)
    return { content: [] };
  const review = { action: IntegrationExample.Description, consequence: 'Show the record',
    targetArgument: 'id', fields: ['id'], stepUp: false };
  const tool = { name: 'read', inputSchema: { type: GatewayExample.Object },
    _meta: { 'io.opencrane/costCents': 0, 'io.opencrane/review': review } };
  return { ...cache, tools: [tool] };
}

/** Publish the reviewed tool and wait for the gateway to apply the same revision. */
async function publication(setup: Setup, mode: typeof IntegrationExample.Allow | typeof IntegrationExample.Ask)
{
  const policy = await readToolPolicy(setup.nats.store, 'test', IntegrationExample.Server);

  /** Link the tool choice to its reviewed definition. */
  function choice(tool: NonNullable<NonNullable<typeof policy.catalogue>['tools']>[number])
  {
    return { name: tool.name, revision: tool.revision,
      reviewDigest: toolReviewDigest(tool), mode };
  }
  const choices = policy.catalogue!.tools!.map(choice);
  const review = { commandId: 'review', expectedSequence: policy.sequence,
    policyRevision: policy.policyRevision, catalogueDigest: policy.catalogue!.schemaDigest,
    connectionId: 'installed', accountMode: IntegrationExample.NoAccount, tools: choices };
  const reviewed = await reviewToolPolicy(setup.nats.store, setup.binding,
    ActorId.Alice, IntegrationExample.Server, review);
  assert.equal(reviewed.status, WorkStatus.Appended);
  const current = await readToolPolicy(setup.nats.store, 'test', IntegrationExample.Server);
  assert.ok(current.reviewRevision);
  const publish = { commandId: 'publish', expectedSequence: current.sequence,
    reviewRevision: current.reviewRevision };
  const published = await publishToolPolicy(setup.nats.store, setup.binding,
    ActorId.Alice, IntegrationExample.Server, publish);
  assert.equal(published.status, WorkStatus.Appended);
  const record = await prepareGatewayConfiguration(setup.nats.store, 'test', IntegrationExample.Server,
    'publish');
  const controlPort = await freePort();
  const requireLeader = setup.dispatchOptions.requireLeader.bind(setup.dispatchOptions);
  const options = { db: setup.db, mode: GatewayExample.Live, store: setup.nats.store,
    silo: 'test', child: setup.gatewayChild()!, configFile: setup.options.configFile,
    controlPort, settings: setup.options, requireLeader };
  const worker = gatewayConfigurationWorker(options);
  onTestFinished(worker.close);
  setup.dispatchOptions.acknowledged = worker.acknowledged;

  /** Read the configuration digest the gateway has confirmed. */
  async function acknowledged()
  {
    await worker.check();
    return worker.acknowledged()?.recordDigest;
  }
  const polling = { timeout: 5000 };
  const pending = expect.poll(acknowledged, polling);
  await pending.toBe(record.recordDigest);
  return record;
}

/** Start the gateway with local upstream and permission services for a single test. */
async function gatewayFixture(mode: typeof IntegrationExample.Allow | typeof IntegrationExample.Ask = IntegrationExample.Allow)
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup));
  const remote = await remoteFixture();
  onTestFinished(remote.close);
  remote.respond(upstreamReply);

  /** Expose the upstream method as a JSON document for catalogue discovery. */
  function discovery(method: string)
  {
    return Promise.resolve(JSON.stringify(upstreamReply(method)));
  }
  await setup.runner.initialise(members);
  await setup.runner.initialise(groups);
  await mcpCatalogue.create(setup.db);
  const registration = { serverId: IntegrationExample.Server, kind: IntegrationExample.Remote,
    locator: 'https://mcp.example.test/mcp', registeredBy: ActorId.Alice };
  await setup.append(IntegrationExample.ServerStream, IntegrationExample.Registered, registration);
  const inventory = await discoverInventory(discovery);
  const discovered = { ...inventory, serverId: IntegrationExample.Server,
    connectionId: 'installed', accountMode: IntegrationExample.NoAccount };
  await setup.append(IntegrationExample.ServerStream, 'mcp.server_discovered', discovered);
  const rows = await history(setup.nats.store, IntegrationExample.ServerStream, 'test');
  for (const row of rows) {
    await mcpCatalogue.apply(setup.db, row.event, row.sequence);
  }
  const requireLeader = setup.dispatchOptions.requireLeader.bind(setup.dispatchOptions);
  const watch = gatewayServices.remoteCatalogueWatch(setup.db, setup.nats.store, 'test',
    requireLeader, remote.network);
  onTestFinished(watch.close);
  await watch.check();
  setup.dispatchOptions.routes.length = 0;
  setup.dispatchOptions.remoteNetwork = remote.network;
  setup.dispatchOptions.requireCatalogue = watch.requireCurrent;
  const record = await publication(setup, mode);
  const commands = serverCommands(setup);
  const call = gatewayCall.bind(undefined, setup);
  return { setup, remote, watch, record, ...commands, call };
}

/** Sign administrative requests and compare each reply with the saved event. */
function serverCommands(setup: Setup)
{
  const authOptions = { expectedOrgId: 'org-test' };
  const config = testAuthConfig(authOptions);

  /** Identify the member from the local session. */
  function memberId()
  {
    return Promise.resolve(ActorId.Alice);
  }
  const access = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId } };
  const serverOptions = { modelAccess: access, groups: access };
  const app = buildServer(config, serverOptions);

  /** Close the private HTTP fixture after the assertions. */
  async function closeApp()
  {
    await app.close();
  }
  onTestFinished(closeApp);
  const session = { sub: ActorId.Alice, orgId: 'org-test', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { origin: IntegrationExample.Origin,
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  let counter = 0;

  /** Record a grant or a group change and follow the original receipt. */
  async function command(url: string, payload: Record<string, string | number>, apply = true)
  {
    const commandId = `change-${++counter}`;
    const request = { method: HttpMethod.Write, url, headers,
      payload: { ...payload, commandId } };
    const response = await app.inject(request);
    assert.equal(response.statusCode, 200, response.body);
    const receipt = savedGrant.parse(response.json());
    const original = await setup.nats.store.readEvent(receipt.sequence);
    assert.equal(original.event.id, receipt.changeId);
    await setup.runner.run(members);
    await setup.runner.run(groups);
    if (apply) {
      await setup.auth.handler.handle(original.event, setup.db);
    }
    let statusUrl = `${url}/${commandId}`;
    if (url.startsWith('/api/groups')) {
      statusUrl = `/api/groups/sales/changes/${commandId}`;
    }
    const statusRequest = { method: HttpMethod.Read, url: statusUrl, headers };

    /** Check the event and the state of the permission store for this change. */
    async function originalReceipt(applied = apply)
    {
      const response = await app.inject(statusRequest);
      assert.equal(response.statusCode, 200);
      const status = savedGrant.parse(response.json());
      const expected = { ...receipt, projection: {
        content: GatewayExample.Current, iam: applied ? GatewayExample.Current : GatewayExample.Applying } };
      const statusCheck = expect(status);
      statusCheck.toMatchObject(expected);
    }
    const initialReceipt = originalReceipt.bind(undefined, apply);
    const pending = expect.poll(initialReceipt);
    await pending.toBeUndefined();
    const currentReceipt = originalReceipt.bind(undefined, true);
    return { original, currentReceipt };
  }

  /** Grant or revoke access at the recorded stream position. */
  async function grant(kind: string, action: string = IntegrationExample.Grant, apply = true)
  {
    const ids: Record<string, string> = { member: ActorId.Alice,
      assistant: IntegrationExample.Assistant, team: 'sales' };
    const expectedSequence = await setup.nats.store.head(grantSubject);
    const granteeId = ids[kind];
    assert.ok(granteeId);
    const payload = { granteeKind: kind, granteeId, action, expectedSequence };
    return command(accessPath, payload, apply);
  }

  /** Update the membership used by the team grant. */
  async function membership(action: string, apply = true)
  {
    const payload = { action, memberId: ActorId.Alice };
    return command('/api/groups/sales', payload, apply);
  }

  /** Prepare the requester as a member of the sales team. */
  async function team()
  {
    const payload = { groupId: 'sales', name: 'Sales' };
    await command('/api/groups', payload);
    await membership('add');
  }
  return { grant, membership, team };
}

/** Match a signed tool request to the gateway decision and subsequent dispatch records. */
async function gatewayCall(setup: Setup, approvalId?: string)
{
  const callId = randomUUID();
  const body = { jsonrpc: '2.0', id: callId, method: GatewayExample.Call,
    params: { name: 'read', arguments: { id: 'record' }, _meta: {
      threadId: setup.t.thread, callId,
      'io.modelcontextprotocol/protocolVersion': GatewayExample.Protocol,
      'io.modelcontextprotocol/clientCapabilities': {} } } };
  const raw = JSON.stringify(body);
  const token = await setup.sign(setup.t, 'decision-service');
  const headers = { ...setup.headers, 'x-turn-token': token,
    'mcp-protocol-version': GatewayExample.Protocol, 'mcp-method': GatewayExample.Call, 'mcp-name': 'read',
    ...(approvalId ? { 'x-opencrane-approval-id': approvalId } : {}) };
  const request = { method: HttpMethod.Write, headers, body: raw };
  const before = await setup.nats.store.head();
  const response = await fetch(`http://127.0.0.1:${setup.options.port}/mcp/fixture/installed`,
    request);
  const responseText = await response.text();
  const responseBody = messageObjectSchema.parse(JSON.parse(responseText));
  const refused = deniedRequest.safeParse(responseBody);
  const events: StoredEvent[] = [];
  const last = await setup.nats.store.head();
  for (let sequence = before + 1; sequence <= last; sequence++) {
    events.push(await setup.nats.store.readEvent(sequence));
  }

  /** Find a decision by its call id or its early refusal id. */
  function decision(row: typeof events[number])
  {
    if (row.event.type !== DecisionEventType.Recorded) {
      return false;
    }
    const data = decisionReference.parse(row.event.data);
    // Use the refusal's own id when access ends before the body can be read.
    return data.callId === callId ||
      (refused.success && data.requestId === refused.data.requestId);
  }
  const admitted = events.find(decision);
  assert.ok(admitted);
  const evidence = await history(setup.nats.store, admitted.event.subject, 'test');
  return { status: response.status, raw, evidence, responseText };
}

type Context = Awaited<ReturnType<typeof gatewayFixture>>;

/** Check that the authorised request reaches the remote tool with its original bytes. */
async function allowed(context: Context)
{
  const before = context.remote.received.length;
  const result = await context.call();
  const savedEvidence = JSON.stringify(result.evidence);
  assert.equal(result.status, 200, savedEvidence);
  assert.equal(context.remote.received.length, before + 1);
  const expectedBytes = Buffer.from(result.raw);
  const atCheck = expect(context.remote.received.at(-1)!.raw);
  atCheck.toEqual(expectedBytes);
  const admission = { outcome: IntegrationExample.Allow };
  const dataCheck = expect(result.evidence[0]!.event.data);
  dataCheck.toMatchObject(admission);
  assert.equal(result.evidence[1]!.event.type, GatewayExample.Started);
  const finalSend = { outcome: GatewayExample.Responded, evidence: 'adapter_response_received' };
  const dataCheckAgain = expect(result.evidence[2]!.event.data);
  dataCheckAgain.toMatchObject(finalSend);
  assert.equal(context.setup.received(), 0);
}

/** Check that a refusal opens no connections to the tool server. */
async function denied(context: Context, expectedStatus = 403)
{
  const before = context.remote.received.length;
  const connections = context.remote.connections();
  const result = await context.call();
  assert.equal(result.status, expectedStatus);
  assert.equal(result.evidence.length, 1);
  const admission = { outcome: GatewayExample.Deny };
  const dataCheck = expect(result.evidence[0]!.event.data);
  dataCheck.toMatchObject(admission);
  assert.equal(context.remote.received.length, before);
  assert.equal(context.remote.connections(), connections);
}

/** Require a grant for the requester and another for the assistant. */
async function requiresBothSides(first: string)
{
  const context = await gatewayFixture();
  if (first === AssistantKind.Team) {
    await context.team();
  }
  await context.grant(first);
  await denied(context);
  let second: string = IntegrationExample.Assistant;
  if (first === IntegrationExample.Assistant) {
    second = AccessRole.Member;
  }
  await context.grant(second);
  await allowed(context);
}
it.each([AccessRole.Member, IntegrationExample.Assistant, AssistantKind.Team])(
  'requires both grant sides through the published route, starting with %s', requiresBothSides, 60_000);

/** Apply a change between the saved start and the attempt to send the request. */
async function heldCall(context: Context, change: () => Promise<void>, expected = 403,
  approvalId?: string)
{
  const append = context.setup.nats.store.append.bind(context.setup.nats.store);
  const clockStart = performance.now();
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(clockStart);
  let changedAt = 0;

  /** Inject the change only after the store acknowledges the dispatch start. */
  async function changeAfterStart(command: AppendCommand)
  {
    const result = await append(command);
    const event = eventKind.parse(command.event);
    if (event.type === GatewayExample.Started) {
      changedAt = performance.now();
      await change();
    }
    return result;
  }
  const writer = vi.spyOn(context.setup.nats.store, 'append');
  writer.mockImplementation(changeAfterStart);
  const before = context.remote.received.length;
  const connections = context.remote.connections();
  try {
    const result = await context.call(approvalId);
    assert.ok(changedAt > 0);
    assert.ok(performance.now() - changedAt < 2000);
    assert.equal(result.status, expected);
    const admission = { outcome: IntegrationExample.Allow };
    const dataCheck = expect(result.evidence[0]!.event.data);
    dataCheck.toMatchObject(admission);
    assert.equal(result.evidence[1]!.event.type, GatewayExample.Started);
    if (expected === 403) {
      const count = expect.soft(result.evidence);
      count.toHaveLength(3);
      const refusal = { outcome: GatewayExample.NotDispatched, evidence: 'adapter_dispatch_refused' };
      const stopped = expect.soft(result.evidence[2]?.event.data);
      stopped.toMatchObject(refusal);
      assert.equal(context.remote.received.length, before);
      assert.equal(context.remote.connections(), connections);
    } else {
      assert.equal(context.remote.received.length, before + 1);
      const expectedBytes = Buffer.from(result.raw);
      const atCheck = expect(context.remote.received.at(-1)!.raw);
      atCheck.toEqual(expectedBytes);
    }
  } finally {
    writer.mockRestore();
    clock.mockRestore();
  }
}

/** Check that a revocation stops a call even while the permission store is behind. */
async function revokesBeforeSend(kind: string)
{
  const context = await gatewayFixture();
  const team = kind === AssistantKind.Team || kind === GatewayExample.Membership;
  if (team) {
    await context.team();
  }
  await context.grant(team ? AssistantKind.Team : AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  await allowed(context);

  /** Withdraw one grant or team membership before updating the permission store. */
  async function revoke()
  {
    if (kind === GatewayExample.Membership) {
      await context.membership('remove', false);
    } else {
      await context.grant(kind, IntegrationExample.Revoke, false);
    }
    const person = await context.setup.auth.use('person', ActorId.Alice, GrantResource.ToolServer,
      IntegrationExample.Server);
    const assistant = await context.setup.auth.use(IntegrationExample.Assistant,
      IntegrationExample.Assistant, GrantResource.ToolServer, IntegrationExample.Server);
    assert.equal(person.allowed, true);
    assert.equal(assistant.allowed, true);
  }
  await heldCall(context, revoke);
  const started = performance.now();
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(started);
  try {
    await denied(context);
    assert.ok(performance.now() - started < 2000);
  } finally {
    clock.mockRestore();
  }
  if (kind === AssistantKind.Team) {
    // Apply the revoked grant before leaving and joining again; the grant stays revoked.
    const rows = await history(context.setup.nats.store, grantSubject, 'test');
    await context.setup.auth.handler.handle(rows.at(-1)!.event, context.setup.db);
    await context.membership('remove');
    await context.membership('add');
    await denied(context);
  }
}
it.each([AccessRole.Member, IntegrationExample.Assistant, AssistantKind.Team, GatewayExample.Membership])(
  'refuses fresh and held calls with IAM application paused after %s removal',
  revokesBeforeSend, 60_000);

/** Keep an unrelated chat update and an unchanged catalogue from stopping a call. */
async function preservesAccess()
{
  const context = await gatewayFixture();
  await context.grant(AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  await allowed(context);
  const before = await readToolPolicy(context.setup.nats.store, 'test', IntegrationExample.Server);
  const captures = context.remote.calls.length;

  /** Return the test to wall time after the catalogue refresh. */
  function restoreClock()
  {
    vi.useRealTimers();
  }
  onTestFinished(restoreClock);
  // Advance Date alone to make the next capture due while real service timers keep running.
  vi.setSystemTime(Date.now() + 270_000);
  await context.watch.check();
  assert.equal(context.remote.calls.length, captures + 2);
  const after = await readToolPolicy(context.setup.nats.store, 'test', IntegrationExample.Server);
  assert.ok(after.sequence > before.sequence);
  assert.equal(after.policyRevision, before.policyRevision);
  assert.notEqual(after.checkedAt, before.checkedAt);
  await allowed(context);

  /** Write unrelated conversation output during a permitted dispatch. */
  async function output()
  {
    const data = { conversationId: 'conversation', turnId: SessionFrame.Turn, messageId: 'progress',
      utterance: 'Saved conversation prose', contentType: GatewayExample.Text };
    await context.setup.append(GatewayExample.Conversation, SharedEvent.MessageDelta, data);
  }
  await heldCall(context, output, 200);
}
it('preserves access after an unchanged refresh and during conversation output',
  preservesAccess, 60_000);

/** Refuse the previously permitted call once its catalogue expires. */
async function refusesStaleCatalogue()
{
  const context = await gatewayFixture();
  await context.grant(AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  await allowed(context);

  /** Record an expired observation without changing the reviewed tool. */
  async function expire()
  {
    const policy = await readToolPolicy(context.setup.nats.store, 'test', IntegrationExample.Server);
    const data = { serverId: IntegrationExample.Server, schemaDigest: policy.catalogue!.schemaDigest,
      outcome: IntegrationExample.Unchanged, checkedAt: new Date(Date.now() - 1000).toISOString(),
      expiresAt: new Date(Date.now() - 1).toISOString() };
    await context.setup.append(IntegrationExample.ServerStream, 'mcp.catalogue_checked', data);
  }
  await heldCall(context, expire);
  await denied(context);
}
it('refuses stale catalogues at admission and final send', refusesStaleCatalogue, 60_000);

/** Stop both new and pending calls if the permission store goes offline. */
async function refusesIamOutage()
{
  const context = await gatewayFixture();
  await context.grant(AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  await allowed(context);
  try {
    const pauseIam = fga.pause.bind(fga);
    await heldCall(context, pauseIam);
    await denied(context, 503);
  } finally {
    await fga.resume();
  }
}
it('refuses an IAM outage at admission and final send', refusesIamOutage, 60_000);

/** Retain access through a second grant after leaving the team. */
async function keepsSeparateDirectGrant()
{
  const context = await gatewayFixture();
  await context.team();
  await context.grant(AssistantKind.Team);
  await context.grant(AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  await allowed(context);
  await context.membership('remove');
  await allowed(context);
}
it('keeps a separate direct grant after team membership removal is applied',
  keepsSeparateDirectGrant, 60_000);

/** Approve one request or ask to retry it after an interrupted dispatch. */
async function approveCall(context: Context, approvalId: string,
  action: typeof GatewayExample.Approved | typeof GatewayExample.Retry)
{
  const setup = context.setup;
  const current = await readApproval(setup.nats.store, 'test', approvalId);

  /** Check the caller again when recording the approval. */
  async function fresh()
  {
    const permission = await setup.auth.use('person', ActorId.Alice, GrantResource.ToolServer,
      IntegrationExample.Server);
    assert.equal(permission.allowed, true);
  }
  return decideApproval(setup.nats.store, 'test', approvalId, ActorId.Alice, action,
    true, fresh, current, setup.actor.now());
}

/** Observe dispatch warnings without replacing the other service loggers. */
function dispatchWarnings()
{
  const createLogger = observability.createLogger;
  const logger = createLogger('dispatch-test', { level: 'silent' });
  const warnings = vi.spyOn(logger, 'warn');

  /** Intercept only the logger for tool dispatch. */
  function makeLogger(...parameters: Parameters<typeof createLogger>)
  {
    if (parameters[0] === GatewayExample.Logger) {
      return logger;
    }
    return createLogger(...parameters);
  }
  const factory = vi.spyOn(observability, 'createLogger');
  factory.mockImplementation(makeLogger);
  onTestFinished(factory.mockRestore.bind(factory));
  onTestFinished(warnings.mockRestore.bind(warnings));
  /** Match one complete warning without relying on the mocked logger’s argument types. */
  function assertDispatchWarning(
    diagnostic: typeof budgetRefusal | typeof proofRefusal,
  )
  {
    const warning = z.tuple([diagnostic, warningMessage]);
    for (let index = 0; index < warnings.mock.calls.length; index++) {
      const received = warning.safeParse(warnings.mock.calls[index]);
      if (received.success)
        return;
    }
    assert.fail('Expected a timed warning when MCP dispatch was refused.');
  }

  /** Retain every warning so a failed race reports which request was stopped. */
  function logText()
  {
    return JSON.stringify(warnings.mock.calls);
  }
  return { assertDispatchWarning, logText };
}

/** Permit one retry after the first attempt was stopped before dispatch. */
async function recoversUnsentApproval(stage: typeof GatewayExample.SavedStart | typeof GatewayExample.BudgetAdmission,
  slowHistory = false)
{
  const warnings = dispatchWarnings();
  const context = await gatewayFixture(IntegrationExample.Ask);
  const setup = context.setup;
  await context.grant(AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  const requested = await context.call();
  assert.equal(requested.status, 403);
  const approvalId = requested.evidence[0]!.event.correlation.approval!;
  assert.notEqual(approvalId, undefined);
  assert.equal((await approveCall(context, approvalId, GatewayExample.Approved)).status,
    WorkStatus.Appended);
  const initialConnections = context.remote.connections();
  const initialRequests = context.remote.received.length;
  if (stage === GatewayExample.SavedStart) {
    try {
      const pauseIam = fga.pause.bind(fga);
      await heldCall(context, pauseIam, 403, approvalId);
    } finally {
      await fga.resume();
    }
  } else {

    /** Interrupt the budget check with an error that must stay private. */
    function refuseAdmission()
    {
      return Promise.reject(new Error('PRIVATE_ADMISSION_CANARY'));
    }
    const admission = vi.spyOn(setup.actor, 'admitDispatch');
    admission.mockImplementationOnce(refuseAdmission);
    try {
      const refused = await context.call(approvalId);
      assert.equal(admission.mock.calls.length, 1);
      assert.equal(refused.status, 403);
      const responseTextCheck = expect(refused.responseText);
      responseTextCheck.not.toContain('PRIVATE_ADMISSION_CANARY');
      warnings.assertDispatchWarning(budgetRefusal);
      const stringifyCheck = expect(warnings.logText());
      stringifyCheck.not.toContain('PRIVATE_ADMISSION_CANARY');
      assert.equal(refused.evidence.length, 3);
      assert.equal(refused.evidence[1]!.event.type, GatewayExample.Started);
      const proof = { outcome: GatewayExample.NotDispatched, evidence: 'adapter_dispatch_refused' };
      const dataCheck = expect(refused.evidence[2]!.event.data);
      dataCheck.toMatchObject(proof);
      const stringifyCheckAgain = expect(JSON.stringify(refused.evidence));
      stringifyCheckAgain.not.toContain('PRIVATE_ADMISSION_CANARY');
      assert.equal(context.remote.connections(), initialConnections);
      assert.equal(context.remote.received.length, initialRequests);
    } finally {
      admission.mockRestore();
    }
  }
  assert.equal(setup.actor.state.dispatches.length, 0);
  const approval = await readApproval(setup.nats.store, 'test', approvalId);
  const approvalCheck = expect(approval);
  approvalCheck.toMatchObject({ state: GatewayExample.Uncertain, canRetry: true });
  assert.equal(approval.uses.length, 1);
  assert.equal((await approveCall(context, approvalId, GatewayExample.Retry)).status, WorkStatus.Appended);
  assert.equal((await approveCall(context, approvalId, GatewayExample.Retry)).status,
    IntegrationExample.Conflict);
  const before = context.remote.received.length;
  const race = await raceApprovalCalls(context, approvalId, slowHistory);
  const replies = race.replies;

  /** Read the HTTP status of one of the two attempts. */
  function status(reply: Awaited<ReturnType<typeof context.call>>)
  {
    return reply.status;
  }
  const statuses = replies.map(status);
  const diagnostic = JSON.stringify({ trace: race.trace, warnings: warnings.logText() });
  const sorted = statuses.sort();
  assert.deepEqual(sorted, [200, 403], diagnostic);
  assert.equal(context.remote.received.length, before + 1);
  const used = await readApproval(setup.nats.store, 'test', approvalId);
  const usedCheck = expect(used);
  usedCheck.toMatchObject({ state: GatewayExample.Uncertain, canRetry: false });
  assert.equal(used.uses.length, 2);
  for (const reply of replies) {
    const decision = decisionReason.parse(reply.evidence[0]!.event.data);
    if (reply.status === 200) {
      assert.equal(decision.requestId, used.permitId);
      assert.equal(decision.reason, 'approval_used');
    } else {
      assert.notEqual(decision.requestId, used.permitId);
      assert.equal(decision.reason, 'approval_outcome_unknown');
      const parseCheck = expect(messageObjectSchema.parse(JSON.parse(reply.responseText)));
      parseCheck.toMatchObject({ reason: decision.reason });
      assert.equal(reply.evidence.length, 1);
    }
  }
  const connections = context.remote.connections();
  assert.equal((await context.call(approvalId)).status, 403);
  assert.equal(context.remote.received.length, before + 1);
  assert.equal(context.remote.connections(), connections);
  const budget = await history(setup.nats.store, 'budget-test', 'test');
  function reserved(row: StoredEvent)
  {
    return row.event.type === GatewayExample.Reserved;
  }
  assert.equal(budget.filter(reserved).length, 0);
  assert.equal(setup.actor.state.reservations.length, 0);
  const amounts = { heldCents: 0, settledCents: 0 };
  for (const reservation of setup.actor.state.reservations) {
    amounts.heldCents += reservation.amountCents;
    amounts.settledCents += reservation.settledCents ?? 0;
  }
  const amountsCheck = expect(amounts);
  amountsCheck.toEqual({ heldCents: 0, settledCents: 0 });
  assert.equal(setup.actor.state.dispatches.length, 1);
  function admitted(row: StoredEvent)
  {
    return row.event.type === GatewayExample.Admitted;
  }
  assert.equal(budget.filter(admitted).length, 1);
  const approvalRows = await history(setup.nats.store, `approval-${approvalId}`, 'test');
  function consumed(row: StoredEvent)
  {
    return row.event.type === GatewayExample.Used;
  }
  assert.equal(approvalRows.filter(consumed).length, 2);
}

/** Verify competing retries using the wall clock. */
async function recoversWithRealClock(stage: typeof GatewayExample.SavedStart | typeof GatewayExample.BudgetAdmission)
{
  await recoversUnsentApproval(stage);
}
it.each([GatewayExample.SavedStart, GatewayExample.BudgetAdmission] as const)(
  'restores one approval retry after refusal at %s without sending',
  recoversWithRealClock, 60_000);

// Make both calls read the restored approval before either can consume it.

/** Hold both requests until each presents a permit for the same approval. */
async function raceApprovalCalls(context: Context, approvalId: string, slowHistory: boolean)
{
  const store = context.setup.nats.store;
  const append = store.append.bind(store);
  const readStream = store.readStream.bind(store);
  const clockStart = performance.now();
  const ready = Promise.withResolvers<void>();
  const attempts: string[] = [];
  const restoredReads: number[] = [];
  const trace: { stage: string; requestId?: string; sequence?: number;
    status?: string; remainingMs?: number }[] = [];
  let elapsed = 0;

  /** Read the simulated time without delaying the other services. */
  function currentTime()
  {
    return clockStart + elapsed;
  }

  /** Observe the append before deciding which test action to perform. */
  async function save(command: AppendCommand)
  {
    const event = permitEvent.parse(command.event);
    if (event.type === GatewayExample.Used) {
      const data = permit.parse(event.data);
      attempts.push(data.permitId);
      trace.push({ stage: 'consume_attempt', requestId: data.permitId });
      if (attempts.length === 2) {
        ready.resolve();
      }
      await ready.promise;
    }
    const result = await append(command);
    if (event.type === GatewayExample.Used) {
      const data = permit.parse(event.data);
      trace.push({ stage: 'consume_result', requestId: data.permitId, status: result.status });
    }
    return result;
  }

  /** Measure only the reads used in the simulated delay or refusal. */
  async function* read(...parameters: Parameters<typeof readStream>)
  {
    const fullMemberRead = parameters[0] === GatewayExample.Caller && parameters[1] === 1;
    for await (const row of readStream(...parameters)) {
      if (row.event.type === GatewayExample.RetryRequested) {
        restoredReads.push(row.sequence);
        trace.push({ stage: 'restore_read', sequence: row.sequence });
      }
      yield row;
    }
    if (slowHistory && fullMemberRead) {
      elapsed += 300;
      const remainingMs = Math.round((parameters[2] ?? Infinity) - currentTime());
      trace.push({ stage: 'authority_history', remainingMs });
    }
  }
  const writer = vi.spyOn(store, 'append');
  const reader = vi.spyOn(store, 'readStream');
  const clock = vi.spyOn(performance, 'now');
  writer.mockImplementation(save);
  reader.mockImplementation(read);
  clock.mockImplementation(currentTime);
  try {
    const first = context.call(approvalId);
    const second = context.call(approvalId);
    const replies = await Promise.all([first, second]);
    assert.equal(attempts.length, 2);
    assert.equal(new Set(attempts).size, 2);
    assert.ok(restoredReads.length >= 2);
    if (slowHistory) {
      assert.ok(elapsed >= 600);
    }
    for (const reply of replies) {
      const decision = decisionReason.parse(reply.evidence[0]!.event.data);
      trace.push({ stage: decision.reason, requestId: decision.requestId,
        status: String(reply.status) });
    }
    return { replies, trace };
  } finally {
    writer.mockRestore();
    reader.mockRestore();
    clock.mockRestore();
  }
}

/** Verify competing retries when reading prior authority takes time. */
async function recoversWithSlowHistory(stage: typeof GatewayExample.SavedStart | typeof GatewayExample.BudgetAdmission)
{
  await recoversUnsentApproval(stage, true);
}
it.each([GatewayExample.SavedStart, GatewayExample.BudgetAdmission] as const)(
  'executes one restored approval with slow authority history after %s',
  recoversWithSlowHistory, 60_000);

const missingProof = [GatewayExample.MissingStart, GatewayExample.LostStart,
  GatewayExample.MissingObservation, GatewayExample.FailedRead] as const;

/** Refuse a retry when the gateway cannot confirm that dispatch stopped. */
async function refusesIncompleteProof(mode: typeof missingProof[number])
{
  const warnings = dispatchWarnings();
  const context = await gatewayFixture(IntegrationExample.Ask);
  const { setup } = context;
  await context.grant(AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  const requested = await context.call();
  const approvalId = requested.evidence[0]!.event.correlation.approval!;
  assert.equal((await approveCall(context, approvalId, GatewayExample.Approved)).status,
    WorkStatus.Appended);
  const initialConnections = context.remote.connections();
  const initialRequests = context.remote.received.length;
  const store = setup.nats.store;
  const append = store.append.bind(store);
  const read = store.readStream.bind(store);
  let refused = false;
  let injected = false;
  let elapsed = 0;
  // Reproduce rounding across the next binary exponent when saving refusal evidence.
  const clockStart = 64000.00299999999;
  const deadlines: number[] = [];

  /** Read the simulated time without delaying the other services. */
  function currentTime()
  {
    return clockStart + elapsed;
  }

  /** Interrupt the budget check with an error that must stay private. */
  function refuseAdmission()
  {
    refused = true;
    elapsed += 1000;
    return Promise.reject(new Error('PRIVATE_REFUSAL_CANARY'));
  }

  /** Observe the append before deciding which test action to perform. */
  async function save(command: AppendCommand)
  {
    const event = eventKind.parse(command.event);
    const start = event.type === GatewayExample.Started;
    const observation = event.type === GatewayExample.Observed;
    if ((start && mode === GatewayExample.MissingStart) ||
        (observation && mode === GatewayExample.MissingObservation)) {
      injected = true;
      if (observation)
        deadlines.push(command.deadline ?? Infinity);
      return { status: IntegrationExample.Unavailable, cause: new Error('PRIVATE_SAVE_CANARY') };
    }
    const result = await append(command);
    if (start && mode === GatewayExample.LostStart) {
      injected = true;
      throw new Error('PRIVATE_SAVE_CANARY');
    }
    return result;
  }
  async function* readEvidence(...parameters: Parameters<typeof read>)
  {
    if (refused && !injected && parameters[0].startsWith('decision-')) {
      deadlines.push(parameters[2] ?? Infinity);
      if (mode === GatewayExample.FailedRead) {
        injected = true;
        throw new Error('PRIVATE_READ_CANARY');
      }
    }
    yield* read(...parameters);
  }
  const writer = vi.spyOn(store, 'append');
  const reader = vi.spyOn(store, 'readStream');
  const admission = vi.spyOn(setup.actor, 'admitDispatch');
  const clock = vi.spyOn(performance, 'now');
  writer.mockImplementation(save);
  reader.mockImplementation(readEvidence);
  admission.mockImplementationOnce(refuseAdmission);
  clock.mockImplementation(currentTime);
  let response: Awaited<ReturnType<typeof context.call>>;
  try {
    response = await context.call(approvalId);
    assert.equal(response.status, 403);
    const responseTextCheck = expect(response.responseText);
    responseTextCheck.not.toContain('PRIVATE_');
  } finally {
    writer.mockRestore();
    reader.mockRestore();
    admission.mockRestore();
    clock.mockRestore();
  }
  assert.equal(injected, true);
  if (refused) {
    assert.ok(deadlines.length > 0);
    for (const deadline of deadlines) {
      assert.equal(Number.isFinite(deadline), true);
      assert.equal(deadline, deadlines[0]);
      // Compare absolute times: subtracting fractional clocks can round above 1,000 ms.
      assert.ok(deadline <= currentTime() + 1000);
    }
    warnings.assertDispatchWarning(proofRefusal);
  }
  const current = await readApproval(store, 'test', approvalId);
  const currentCheck = expect(current);
  currentCheck.toMatchObject({ state: GatewayExample.Uncertain, canRetry: false });
  assert.equal(current.uses.length, 1);
  assert.equal((await approveCall(context, approvalId, GatewayExample.Retry)).status,
    IntegrationExample.Conflict);
  assert.equal((await context.call(approvalId)).status, 403);
  assert.equal(context.remote.received.length, initialRequests);
  assert.equal(context.remote.connections(), initialConnections);
  assert.equal(setup.actor.state.dispatches.length, 0);
  const saved = JSON.stringify(response.evidence);
  assert.doesNotMatch(saved, /PRIVATE_|adapter_dispatch_refused/u);
  const stringifyCheck = expect(warnings.logText());
  stringifyCheck.not.toContain('PRIVATE_');
}
it.each(missingProof)('keeps approval retry unavailable after %s', refusesIncompleteProof, 60_000);

/** Confirm that a new grant restores access after revocation. */
async function restoresGrant()
{
  const context = await gatewayFixture();
  await context.grant(AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  await allowed(context);
  await context.grant(AccessRole.Member, IntegrationExample.Revoke);
  await denied(context);
  const restored = await context.grant(AccessRole.Member, IntegrationExample.Grant, false);
  await denied(context);
  await context.setup.auth.handler.handle(restored.original.event, context.setup.db);
  const pending = expect.poll(restored.currentReceipt);
  await pending.toBeUndefined();
  await allowed(context);
}
it('restores a revoked grant only after its original content and IAM receipts are current',
  restoresGrant, 60_000);

/** Read the conversation before starting the final access deadline. */
async function boundsToolHistory(historyMs: number, accessMs: number, expectedAllowed: boolean)
{
  const context = await gatewayFixture();
  await context.grant(AccessRole.Member);
  await context.grant(IntegrationExample.Assistant);
  const store = context.setup.nats.store;
  const originalRead = store.readStream.bind(store);
  const originalHead = store.head.bind(store);
  const clockStart = performance.now();
  let elapsed = 0;
  let accessStarted = false;
  const historyAccessStates: boolean[] = [];
  // Hold the decision clock still except for the delays modelled by this test.

  /** Read the simulated time without delaying the other services. */
  function currentTime()
  {
    return clockStart + elapsed;
  }

  /** Charge the simulated access cost only once for the requester. */
  async function delayedHead(subject?: string, deadline?: number)
  {
    if (subject === GatewayExample.Caller && !accessStarted) {
      accessStarted = true;
      elapsed += accessMs;
    }
    return originalHead(subject, deadline);
  }

  /** Charge the simulated history cost only for the full conversation read. */
  async function* slowHistory(...parameters: Parameters<typeof originalRead>)
  {
    const subject = parameters[0];
    const fullHistory = subject === GatewayExample.Conversation && parameters[1] === 1;
    if (fullHistory) {
      historyAccessStates.push(accessStarted);
    }
    yield* originalRead(...parameters);
    if (fullHistory) {
      elapsed += historyMs;
    }
  }
  const clock = vi.spyOn(performance, 'now');
  const read = vi.spyOn(store, 'readStream');
  const head = vi.spyOn(store, 'head');
  clock.mockImplementation(currentTime);
  read.mockImplementation(slowHistory);
  head.mockImplementation(delayedHead);
  try {
    if (expectedAllowed) {
      await allowed(context);
    } else {
      await denied(context, 503);
    }
    assert.equal(elapsed, historyMs + accessMs);
    const historyAccessStatesCheck = expect(historyAccessStates);
    historyAccessStatesCheck.toEqual([false]);
    assert.equal(context.setup.actor.state.reservations.length, 0);
  } finally {
    head.mockRestore();
    read.mockRestore();
    clock.mockRestore();
  }
}
const toolHistoryBudgets = [[0, 0, true], [2100, 0, false], [1900, 200, false]] as const;
it.each(toolHistoryBudgets)(
  'keeps tool history within the shared budget (%i ms history, %i ms access)',
  boundsToolHistory, 60_000);
