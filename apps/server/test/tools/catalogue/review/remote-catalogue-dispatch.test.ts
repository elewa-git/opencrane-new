/** @file Check remote tool policy changes during dispatch and catalogue refresh. */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { freePort } from '@opencrane/event-store/testing';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { grantStream } from '@opencrane/authz/members';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { gatewayDelivery } from '@opencrane/tools-catalogue/gateway/delivery';
import { decideApproval, readApproval } from '@opencrane/models/approvals';
import { prepareGatewayConfiguration } from '@opencrane/models/gateway-generation';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { publishToolPolicy, reviewToolPolicy } from '@opencrane/tools-review/policy';
import { history } from '@opencrane/event-store/event-history';
import { fixture } from '@opencrane/models/testing';
import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { discoverInventory } from '@opencrane/agents-catalogue/discover';

import { gatewayServices } from '../../../../../../infra/dev-stack/private-gateway.ts';
import { AccessRole, ActorId, GrantResource, SharedEvent, WorkStatus } from '../../../conversations/examples.ts';
import { Discovery, readReview, ToolExample } from './examples.ts';

const nextCheckMs = 270_000;
const shortLifetimeMs = 500;
const refreshIntervalMs = 250;
const refreshCount = 6;
const requestsPerCheck = 2;
const acknowledgementTimeoutMs = 5000;
const expectedRevision = z.strictObject({ version: z.optional(z.string()) });
const revisionContract = z.strictObject({
  'io.opencrane/expectedRevision': z.optional(expectedRevision),
});
type RevisionContract = z.infer<typeof revisionContract>;
const eventHeader = z.object({ type: z.string() });
const permitValue = z.string();
const approvalReply = z.object({ approvalId: z.string() });
const remoteServer = 'remote';
const liveGateway = 'live';
const dispatchStarted = 'tool.dispatch_started';
const installation = 'test';
const unrecognisedRevision = 'unsupported';
const registeredServer = 'mcp.server_registered';
const installedConnection = 'installed';
const approvedRequest = 'approved';
const toolCall = 'tools/call';

/** Return to real time even if the refresh check fails. */
function restoreClock()
{
  vi.useRealTimers();
}

/** Advance the catalogue clock without affecting Vitest polling. */
function advanceToNextCheck()
{
  // Freeze Date alone. Vitest polling otherwise advances its fake timer clock too.
  onTestFinished(restoreClock);
  vi.setSystemTime(Date.now() + nextCheckMs);
}

type Setup = Awaited<ReturnType<typeof fixture>>;

/** Publish a remote tool and start a local gateway with the approved route. */
async function dispatchFixture(
  mode: typeof ToolExample.Allow | typeof ToolExample.Ask = ToolExample.Allow,
)
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup));
  const remote = await remoteFixture();
  onTestFinished(remote.close);
  let declaration: RevisionContract = { 'io.opencrane/expectedRevision': {} };
  let ttlMs: number = Discovery.LifetimeMs;

  /** Serve the current revision contract and the same read tool on each check. */
  function reply(method: string)
  {
    const cache = { resultType: Discovery.Complete, ttlMs, cacheScope: Discovery.Public };
    if (method === Discovery.Discover) {
      return { ...cache, supportedVersions: [Discovery.Version],
        capabilities: { tools: {}, experimental: declaration },
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Fixture', version: '1' } } };
    }
    const tool = { name: ToolExample.Read, inputSchema: { type: ToolExample.Object },
      _meta: { 'io.opencrane/costCents': 0, 'io.opencrane/review': readReview } };
    return { ...cache, tools: [tool] };
  }
  remote.respond(reply);

  /** Encode the remote response for initial discovery. */
  function call(method: string)
  {
    return Promise.resolve(JSON.stringify(reply(method)));
  }
  await mcpCatalogue.create(setup.db);
  const registration = { serverId: Discovery.Server, kind: remoteServer,
    locator: 'https://mcp.example.test/mcp', registeredBy: ActorId.Alice };
  await setup.append(Discovery.Stream, registeredServer, registration);
  const inventory = await discoverInventory(call);
  const discovery = { ...inventory, serverId: Discovery.Server,
    connectionId: installedConnection, accountMode: Discovery.NoAccount };
  await setup.append(Discovery.Stream, Discovery.Discovered, discovery);
  const rows = await history(setup.nats.store, Discovery.Stream, installation);
  for (const row of rows) {
    await mcpCatalogue.apply(setup.db, row.event, row.sequence);
  }
  const requireLeader = setup.dispatchOptions.requireLeader.bind(setup.dispatchOptions);
  const watch = gatewayServices.remoteCatalogueWatch(setup.db, setup.nats.store, installation,
    requireLeader, remote.network);
  onTestFinished(watch.close);
  await watch.check();
  const record = await reviewAndPublish(setup, mode);
  await deliverConfiguration(setup, record);
  setup.dispatchOptions.routes.length = 0;
  setup.dispatchOptions.remoteNetwork = remote.network;
  setup.dispatchOptions.requireCatalogue = watch.requireCurrent;
  for (const [granteeId, granteeKind] of [[ActorId.Alice, AccessRole.Member], ['assistant', 'assistant']]) {
    const grant = { resourceType: GrantResource.ToolServer, resourceId: Discovery.Server,
      granteeId, granteeKind, grantedBy: ActorId.Alice };
    const event = await setup.append(grantStream(GrantResource.ToolServer, Discovery.Server), SharedEvent.GrantGiven, grant);
    await setup.auth.handler.handle(event, setup.db);
  }
  const callBody = { jsonrpc: '2.0', id: ToolExample.Read, method: toolCall,
    params: { name: ToolExample.Read, arguments: { id: 'record' }, _meta: { threadId: setup.t.thread,
      callId: 'tool-call-read', 'io.modelcontextprotocol/protocolVersion': Discovery.Version,
      'io.modelcontextprotocol/clientCapabilities': {} } } };
  const raw = JSON.stringify(callBody);
  const headers = { ...setup.headers,
    'mcp-protocol-version': Discovery.Version, 'mcp-method': toolCall, 'mcp-name': ToolExample.Read,
    'x-opencrane-gateway-generation': String(record.generation),
    'x-opencrane-record-digest': record.recordDigest, 'x-opencrane-server-id': Discovery.Server,
    'x-opencrane-connection-id': installedConnection,
    'x-opencrane-review-revision': String(record.members[0]!.entry.reviewRevision) };

  /** Ask for a permit tied to the saved turn and any required approval. */
  async function admission(approvalId?: string)
  {
    const token = await setup.sign(setup.t, 'decision-service');
    const requestHeaders = { ...headers, 'x-turn-token': token,
      ...(approvalId ? { 'x-opencrane-approval-id': approvalId } : {}) };
    const request = { method: 'POST', headers: requestHeaders, body: raw };
    return fetch(`${setup.options.decisionUrl}/authorize/mcp/fixture/installed`, request);
  }

  /** Send the original request with its issued permit. */
  async function send(permit: string)
  {
    const headers = { 'content-type': 'application/json', 'x-opencrane-mcp-permit': permit };
    const request = { method: 'POST', headers, body: raw };
    return fetch(`${setup.options.dispatchUrl}/dispatch/mcp/fixture/installed`, request);
  }

  /** Remove or replace the capability advertised during review. */
  function changeContract(changed: boolean)
  {
    declaration = {};
    if (changed) {
      declaration = { 'io.opencrane/expectedRevision': { version: unrecognisedRevision } };
    }
  }

  /** Require fresh discovery while the approved request is waiting. */
  function shortTtl()
  {
    ttlMs = shortLifetimeMs;
  }
  return { setup, remote, watch, admission, send, changeContract, shortTtl };
}

/** Save the exact approval policy and prepare the gateway configuration. */
async function reviewAndPublish(setup: Setup, mode: typeof ToolExample.Allow | typeof ToolExample.Ask)
{
  const policy = await readToolPolicy(setup.nats.store, installation, Discovery.Server);

  /** Pair a saved tool revision with the requested access mode. */
  function choice(tool: NonNullable<NonNullable<typeof policy.catalogue>['tools']>[number])
  {
    return { name: tool.name, revision: tool.revision,
      reviewDigest: toolReviewDigest(tool), mode };
  }
  const review = { commandId: 'review', expectedSequence: policy.sequence,
    policyRevision: policy.policyRevision, catalogueDigest: policy.catalogue!.schemaDigest,
    connectionId: installedConnection, accountMode: Discovery.NoAccount, tools: policy.catalogue!.tools!.map(choice) };
  const reviewedResult = await reviewToolPolicy(setup.nats.store, setup.binding,
    ActorId.Alice, Discovery.Server, review);
  assert.equal(reviewedResult.status, WorkStatus.Appended);
  const reviewed = await readToolPolicy(setup.nats.store, installation, Discovery.Server);
  assert.ok(reviewed.reviewRevision);
  const publication = { commandId: 'publish', expectedSequence: reviewed.sequence,
    reviewRevision: reviewed.reviewRevision };
  const publishedResult = await publishToolPolicy(setup.nats.store, setup.binding,
    ActorId.Alice, Discovery.Server, publication);
  assert.equal(publishedResult.status, WorkStatus.Appended);
  return prepareGatewayConfiguration(setup.nats.store, installation, Discovery.Server, 'publish');
}

/** Wait for the gateway to confirm it loaded the new configuration. */
async function deliverConfiguration(setup: Setup,
  record: Awaited<ReturnType<typeof reviewAndPublish>>)
{
  const controlPort = await freePort();
  const options = { db: setup.db, mode: liveGateway, store: setup.nats.store,
    silo: installation, child: setup.gatewayChild()!, configFile: setup.options.configFile,
    controlPort, settings: setup.options } as const;
  const delivery = gatewayDelivery(options);
  onTestFinished(delivery.close);
  setup.dispatchOptions.acknowledged = delivery.acknowledged;
  await delivery.deliver(record);
  const config = await readFile(setup.options.configFile, 'utf8');
  const path = /\/configuration\/\d+\/[a-f0-9-]+/u.exec(config)![0];

  /** Observe the configuration through the local control endpoint. */
  async function acknowledged()
  {
    const response = await fetch(`http://127.0.0.1:${controlPort}${path}`);
    assert.equal(response.status, 200);
    assert.notEqual(await delivery.observe(), null);
  }
  const polling = { timeout: acknowledgementTimeoutMs };
  const savedConfiguration = expect.poll(acknowledged, polling);
  await savedConfiguration.toBeUndefined();
}

/** Block a changed capability even when dispatch has already started. */
async function holdsChangedContract(changed: boolean, finalSend: boolean)
{
  const context = await dispatchFixture();
  const { setup, remote, watch } = context;
  advanceToNextCheck();
  const allowed = await context.admission();
  assert.equal(allowed.status, 200, await allowed.text());
  const permit = permitValue.parse(allowed.headers.get('x-opencrane-mcp-permit'));
  const before = await readToolPolicy(setup.nats.store, installation, Discovery.Server);
  context.changeContract(changed);
  const captures = remote.connections();
  let startChecked = false;
  let response: Response;
  if (finalSend) {
    const append = setup.nats.store.append.bind(setup.nats.store);

    /** Refresh the remote contract after saving the start and before sending. */
    async function changeAfterStart(command: AppendCommand)
    {
      const result = await append(command);
      const event = eventHeader.parse(command.event);
      if (event.type === dispatchStarted) {
        startChecked = true;
        await watch.check();
      }
      return result;
    }
    const writer = vi.spyOn(setup.nats.store, 'append');
    writer.mockImplementation(changeAfterStart);
    try {
      response = await context.send(permit);
    } finally {
      writer.mockRestore();
    }
    assert.equal(startChecked, true);
  } else {
    await watch.check();
    response = await context.send(permit);
  }
  assert.equal(response.status, 403);
  const after = await readToolPolicy(setup.nats.store, installation, Discovery.Server);
  assert.equal(after.catalogue!.schemaDigest, before.catalogue!.schemaDigest);
  assert.equal(after.driftHeld, true);
  assert.notEqual(after.catalogue!.discoverResult, before.catalogue!.discoverResult);
  const discoverySchema = z.object({ capabilities: z.object({
    experimental: revisionContract,
  }) });
  const latest = discoverySchema.parse(JSON.parse(after.catalogue!.discoverResult!));
  let expectedContract: RevisionContract = {};
  if (changed) {
    expectedContract = { 'io.opencrane/expectedRevision': { version: unrecognisedRevision } };
  }
  const experimentalCheck = expect(latest.capabilities.experimental);
  experimentalCheck.toEqual(expectedContract);
  assert.ok(after.policyRevision > before.policyRevision);
  assert.equal((await context.admission()).status, 403);
  assert.equal(remote.connections(), captures + 2);
  assert.equal(setup.received(), 0);
  for (const call of remote.calls) {
    const responseCheck = expect([Discovery.Discover, Discovery.Tools]);
    responseCheck.toContain(call.method);
  }
}
it.each([[false, false], [true, false], [false, true], [true, true]])(
  'holds changed contract (changed %s, after saved start %s) without a tool connection',
  holdsChangedContract, 60_000);

/** Keep an approved request usable as a short catalogue lifetime expires. */
async function refreshesShortTtl()
{
  const context = await dispatchFixture(ToolExample.Ask);
  const { setup, remote, watch } = context;
  advanceToNextCheck();
  context.shortTtl();
  await watch.check();
  const asked = await context.admission();
  const answer = approvalReply.parse(await asked.json());
  const current = await readApproval(setup.nats.store, installation, answer.approvalId);

  /** Treat the saved approval as current while testing the catalogue clock. */
  async function fresh()
  {
    // No other request changes the approval while the fixture is active.
  }
  const result = await decideApproval(setup.nats.store, installation, answer.approvalId,
    ActorId.Alice, approvedRequest, true, fresh, current, setup.actor.now());
  assert.equal(result.status, WorkStatus.Appended);
  const approved = await readApproval(setup.nats.store, installation, answer.approvalId);
  assert.equal(approved.state, approvedRequest);
  const before = await readToolPolicy(setup.nats.store, installation, Discovery.Server);
  const startedAt = Date.now();
  const calls = remote.calls.length;
  const errors = vi.fn<Parameters<typeof watch.tick>[0]>();
  for (let refresh = 1; refresh <= refreshCount; refresh++) {
    vi.setSystemTime(startedAt + refresh * refreshIntervalMs);
    watch.tick(errors);

    /** Count only discovery and tool list requests to the remote server. */
    function captureCount()
    {
      return remote.calls.length;
    }
    const requests = expect.poll(captureCount);
    await requests.toBe(calls + refresh * requestsPerCheck);
    await watch.check();

    /** Verify that the latest refresh extended the catalogue lifetime. */
    async function saved()
    {
      const policy = await readToolPolicy(setup.nats.store, installation, Discovery.Server);
      assert.equal(policy.checkedAt, new Date().toISOString());
      assert.ok(policy.expiresAt);
      assert.ok(Date.parse(policy.expiresAt) > Date.now());
    }
    const checked = expect.poll(saved);
    await checked.toBeUndefined();
    watch.requireCurrent(Discovery.Server);
    assert.equal((await readToolPolicy(setup.nats.store, installation, Discovery.Server)).policyRevision, before.policyRevision);
    const readApprovalCheck = expect(await readApproval(setup.nats.store, installation, answer.approvalId));
    readApprovalCheck.toEqual(approved);
    await pause(0);
  }
  const errorsCheck = expect(errors);
  errorsCheck.not.toHaveBeenCalled();
  assert.equal((await context.admission(answer.approvalId)).status, 200);
  assert.equal(setup.received(), 0);
}
it('keeps a 500 ms catalogue and its approved request current across repeated ticks',
  refreshesShortTtl, 60_000);
