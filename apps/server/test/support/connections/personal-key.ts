/** @file Exercise personal credentials through real grants, tool discovery and Gateway delivery. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import Fastify from 'fastify';
import { expect, onTestFinished } from 'vitest';
import { z } from 'zod';

import { writeToolAccess } from '@opencrane/admin-permissions/tool-changes';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation, grantStream } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz-fixture';
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import { freePort } from '@opencrane/nats-network-fixture/ports';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { prepareGatewayConfiguration } from '@opencrane/tools-gateway-publication/generation';
import type { fixture } from '@opencrane/models-runtime-fixture';
import { gatewayFixture } from '@opencrane/models-gateway-fixture/delivery';
import { remoteFixture } from '@opencrane/models-mcp-fixture/remote';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { publishToolPolicy, reviewToolPolicy } from '@opencrane/tools-review/policy';
import { mcpCatalogue } from '@opencrane/projections-tools-register';
import { pgDb } from '@opencrane/projections-database/postgres';
import { gatewayDelivery } from '@opencrane/tools-gateway-delivery';
import { registerRemote } from '@opencrane/tools-catalogue/registration';

import { installWorker } from '../../../../../infra/dev-stack/test/installation.ts';
import { personalKeyClient } from '../../../../../infra/dev-stack/test/verify-personal.ts';
import { AccountReview } from '../../connections/account-examples.ts';
import {
  AccessRole, ActorId, GrantResource, HttpMethod, SharedEvent, WorkStatus,
} from '../../conversations/examples.ts';
import { readReceipt } from '../../tools/integrations/support/access-replies.ts';
import { IntegrationExample } from '../../tools/integrations/support/examples.ts';
import { credentialDemo } from './demo/credential-demo.ts';

type Runtime = Awaited<ReturnType<typeof fixture>>;
type Demo = Awaited<ReturnType<typeof credentialDemo>>;
type AccountMode = typeof AccountReview.Personal | typeof IntegrationExample.NoAccount;
type Policy = Awaited<ReturnType<typeof readToolPolicy>>;
type Catalogue = NonNullable<Policy['catalogue']>;
type Tool = NonNullable<Catalogue['tools']>[number];

const silo = 'test';
const administrator = 'admin';
const liveDelivery = 'live';
const publication = 'publish-personal';
const acknowledgementTimeoutMs = 5_000;
const identityRequest = z.object({ id: z.string() });

/** Reuse an existing agent runtime or own the isolated stores until the test ends. */
async function openStores(runtime?: Runtime)
{
  if (runtime)
  {
    const { nats, binding, db, databaseUrl } = runtime;
    return { nats, binding, db, databaseUrl, close: undefined };
  }
  const nats = await natsFixture();
  const fga = await openfga();
  const storage = await databases();
  const binding = await createStore(fga.apiUrl, silo);
  const db = pgDb(storage.queue);
  const databaseUrl = storage.queue.options.connectionString;

  /** Release only the stores created by this fixture. */
  async function close()
  {
    await storage.close();
    await fga.close();
    await nats.close();
  }
  return { nats, binding, db, databaseUrl, close };
}

/** Override identity replies for account mismatch tests and forward every other tool request. */
function identityResponder(handle: Demo, key: string, accountSubject: (key: string) => string)
{
  /** Read the entire identity request before checking the correlation id. */
  function identityReply(request: IncomingMessage, reply: ServerResponse)
  {
    if (request.headers['mcp-name'] !== AccountReview.Identity)
    {
      handle(request, reply);
      return;
    }
    const chunks: Buffer[] = [];

    /** Preserve the original request bytes across network packets. */
    function collect(chunk: Buffer)
    {
      chunks.push(chunk);
    }

    /** Return the chosen subject under the id used by the Gateway. */
    function respond()
    {
      const buffer = Buffer.concat(chunks);
      const text = buffer.toString();
      const body = identityRequest.parse(JSON.parse(text));
      const result = { isError: false, structuredContent: { subject: accountSubject(key) } };
      const response = { jsonrpc: '2.0', id: body.id, result };
      reply.writeHead(200, { 'content-type': 'application/json' });
      reply.end(JSON.stringify(response));
    }
    request.on('data', collect);
    request.on('end', respond);
  }
  return identityReply;
}

/** Use the runtime’s Gateway process when the test will dispatch an agent turn. */
async function gatewayFor(runtime?: Runtime)
{
  if (!runtime)
    return gatewayFixture();

  const child = runtime.gatewayChild();
  assert.ok(child);
  return { options: runtime.options, child };
}

/** Bind the review to the exact revision and cost discovered for this tool. */
function allowTool(tool: Tool)
{
  return {
    name: tool.name,
    revision: tool.revision,
    reviewDigest: toolReviewDigest(tool),
    mode: AccountReview.Allow,
  };
}

/** Set up two accounts and let each test choose when to review, publish and grant access. */
export async function personalKeyFixture(runtime?: Runtime, accountSubject?: (key: string) => string)
{
  const stores = await openStores(runtime);
  const { nats, binding, databaseUrl } = stores;
  const auth = memberAuthorisation(binding);
  if (!stores.db.lock)
    throw new Error('Personal key tests require database locks');

  const db = { ...stores.db, lock: stores.db.lock.bind(stores.db) };
  const key: string = randomUUID();
  const accounts = [
    { account: 'account-a', key, permitted: true },
    { account: 'account-b', key: randomUUID(), permitted: false },
  ] as const;
  const handle = await credentialDemo(accounts);
  const responder = accountSubject ? identityResponder(handle, key, accountSubject) : handle;
  const remote = await remoteFixture(false, responder);
  const app = Fastify();
  const options = { silo, store: nats.store, binding, db, feed: { memberId } };

  /** Use the session subject as the member id in the isolated installation. */
  function memberId(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub);
  }

  /** Apply grants through the checked administrator handler before updating projections. */
  async function grantRoute(request: Parameters<typeof writeToolAccess>[0],
    reply: Parameters<typeof writeToolAccess>[1])
  {
    return writeToolAccess(request, reply, options, administrator);
  }
  app.post('/grant/:serverId', grantRoute);
  const worker = installWorker(app, nats.store, silo, remote.network);

  /** Stop HTTP callers before releasing the remote and the test stores. */
  async function cleanup()
  {
    await app.close();
    await remote.close();
    await stores.close?.();
  }
  onTestFinished(cleanup);
  for (const userId of [administrator, ActorId.Alice, ActorId.Bob])
  {
    if (runtime && userId === ActorId.Alice)
      continue;

    const role = userId === administrator ? AccessRole.Admin : AccessRole.Member;
    const details = { memberId: userId, role, displayName: userId, email: `${userId}@example.test` };
    const joined = envelope(silo, `member-${userId}`, SharedEvent.MemberJoined, details);
    await nats.seed([joined]);
    await auth.handler.handle(joined, db);
  }
  await mcpCatalogue.create(db);
  await app.ready();
  const registration = { locator: 'https://mcp.example.test/mcp' };
  const registered = await registerRemote(nats.store, silo, administrator, registration);
  const serverId = registered.serverId;
  await worker.discover(serverId);
  const before = await readToolPolicy(nats.store, silo, serverId);
  assert.equal(before.accountMode, IntegrationExample.NoAccount);

  /** Select an identity tool only when the reviewed policy needs a member account. */
  async function review(accountMode: AccountMode = AccountReview.Personal)
  {
    assert.ok(before.catalogue);
    const definitions = before.catalogue.tools ?? [];
    const tools = definitions.map(allowTool);
    const personal = accountMode === AccountReview.Personal;
    assert.ok(before.connectionId);
    const input = {
      commandId: 'review-personal',
      expectedSequence: before.sequence,
      catalogueDigest: before.catalogue.schemaDigest,
      connectionId: before.connectionId,
      accountMode,
      ...(personal && { identityTool: AccountReview.Identity }),
      policyRevision: before.policyRevision,
      tools,
    };
    const reviewed = await reviewToolPolicy(nats.store, binding, administrator, serverId, input);
    assert.equal(reviewed.status, WorkStatus.Appended);
    return readToolPolicy(nats.store, silo, serverId);
  }

  /** Wait for the live Gateway to acknowledge the policy before allowing calls against it. */
  async function publish(accountMode: AccountMode = AccountReview.Personal)
  {
    const policy = await review(accountMode);
    assert.ok(policy.reviewRevision);
    const command = {
      commandId: publication,
      expectedSequence: policy.sequence,
      reviewRevision: policy.reviewRevision,
    };
    const result = await publishToolPolicy(nats.store, binding, administrator, serverId, command);
    assert.equal(result.status, WorkStatus.Appended);
    const gateway = await gatewayFor(runtime);
    const record = await prepareGatewayConfiguration(nats.store, silo, serverId, publication);
    assert.ok(record, 'Missing configuration');
    const memoryRoute = { serverId: 'memory', connectionId: 'internal', upstream: 'unused' };
    const settings = { ...gateway.options, memoryRoute };
    const delivery = gatewayDelivery({
      db, mode: liveDelivery, store: nats.store, silo, child: gateway.child,
      configFile: gateway.options.configFile, controlPort: await freePort(), settings,
    });
    onTestFinished(delivery.close);
    if (runtime)
    {
      runtime.dispatchOptions.acknowledged = delivery.acknowledged;
      runtime.dispatchOptions.routes.length = 0;
      runtime.dispatchOptions.remoteNetwork = remote.network;
    }
    await delivery.deliver(record);

    /** Poll the Gateway’s acknowledgement of the delivered configuration. */
    async function observed()
    {
      await delivery.observe();
      return delivery.acknowledged() !== null;
    }
    const wait = expect.poll(observed, { timeout: acknowledgementTimeoutMs });
    await wait.toBe(true);
    const current = await readToolPolicy(nats.store, silo, serverId);
    return { ...current, record };
  }

  /** Bring the catalogue up to date for a member’s settings read. */
  async function project()
  {
    const rows = await history(nats.store, `mcp-${serverId}`, silo);
    for (const row of rows)
      await mcpCatalogue.apply(db, row.event, row.sequence);
  }

  /** Confirm the command receipt and apply the grant stream to the permission store. */
  async function grant(userId: string, granteeKind: string = AccessRole.Member,
    action: string = IntegrationExample.Grant)
  {
    const subject = grantStream(GrantResource.ToolServer, serverId);
    const payload = {
      action, granteeKind, granteeId: userId,
      commandId: randomUUID(), expectedSequence: await nats.store.head(subject),
    };
    const request = { method: HttpMethod.Write, url: `/grant/${serverId}`, payload };
    const response = await app.inject(request);
    const receipt = readReceipt(response);
    assert.equal(receipt.status, WorkStatus.Appended);
    assert.equal(receipt.commandId, payload.commandId);
    const rows = await history(nats.store, subject, silo);
    for (const row of rows)
      await auth.handler.handle(row.event, db);
  }
  const connection = await personalKeyClient(nats.store, binding, remote.network);
  return {
    nats, db, databaseUrl, remote, accounts, binding, auth, serverId, before,
    review, publish, project, grant, ...connection,
  };
}
