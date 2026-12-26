/** @file Verify that adding the same remote server twice leaves just one registration. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { toolPolicySchema } from '@opencrane/protocol/integrations';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { mcpDiscoveryStatusSchema } from '@opencrane/protocol-tools-installation';

import { installWorker } from '../../../../../../infra/dev-stack/test/installation.ts';
import { HttpMethod } from '../../../conversations/examples.ts';
import { IntegrationExample } from '../support/examples.ts';
import { AdministrationExample } from '../../../support/tools/administration/examples.ts';
import {
  config, nats, catalogue, app, runner, headers, useIntegrationServices,
} from '../../../support/tools/administration/installation.ts';

useIntegrationServices();

/** Compare every field of a registration reply, including its original change reference. */
const changeReference = mcpDiscoveryStatusSchema.pick({ serverId: true, changeRef: true });
const registrationReply = changeReference.and(messageObjectSchema);

/** Recover a single remote registration through the original change reference. */
async function recoversRegistration()
{
  const payload = { locator: 'https://new.example.test/mcp' };
  const url = '/api/org/integrations';

  /** Send the same locator for each member without changing the command. */
  function send(sub: string)
  {
    return app.inject({ method: HttpMethod.Write, url, payload,
    headers: { ...headers(sub), origin: new URL(config.redirectUri).origin } });
  }
  assert.equal((await send('oidc-bob')).statusCode, 403);
  const first = await send('oidc-alice');
  assert.equal(first.statusCode, 202);
  const change = registrationReply.parse(first.json());
  assert.match(change.changeRef, /^chg_/u);
  const repeated = await send('oidc-alice');
  const responseCheck = expect(registrationReply.parse(repeated.json()));
  responseCheck.toEqual(change);

  /** Request the latest discovery outcome for this registration. */
  function status()
  {
    return app.inject({ url: `${url}/${change.serverId}/discovery`, headers: headers('oidc-alice') });
  }
  const confirmed = await status();
  const confirmedDiscovery = expect(mcpDiscoveryStatusSchema.parse(confirmed.json()));
  confirmedDiscovery.toMatchObject({ ...change, state: AdministrationExample.Checking });
  await runner.run(mcpCatalogue);
  const before = await catalogue.rows(AdministrationExample.Silo);
  /** Identify all rows referring to the saved registration. */
  function sameServer(row: typeof before[number])
  {
    return row.serverId === change.serverId;
  }
  assert.equal(before.filter(sameServer).length, 1);
  await runner.rebuild(mcpCatalogue);
  const rowsCheck = expect(await catalogue.rows(AdministrationExample.Silo));
  rowsCheck.toEqual(before);
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(`mcp-${change.serverId}`)) rows.push(row);
  assert.equal(rows.length, 1);
}
it('registers a remote source once and restores its stable change reference through status and replay',
  recoversRegistration);

/** Refuse invalid addresses and reconcile two competing registrations. */
async function refusesUnsafeSources()
{
  const url = '/api/org/integrations';
  const admin = { ...headers('oidc-alice'), origin: new URL(config.redirectUri).origin };
  assert.equal((await app.inject({ method: HttpMethod.Write, url,
    payload: { locator: 'https://public.test/' } })).statusCode, 401);
  assert.equal((await app.inject({ method: HttpMethod.Write, url, headers: headers('oidc-alice'),
    payload: { locator: 'https://public.test/' } })).statusCode, 403);
  const head = await nats.store.head();
  for (const locator of ['http://public.test/mcp', 'https://user:secret@public.test/',
    'https://public.test/?key=secret',
    'https://public.test/#secret', 'https://127.0.0.1/', 'https://[2001:4860::8888]/',
      'https://public.test/\n', 'not a URL']) {
    const reply = await app.inject({ method: HttpMethod.Write, url, headers: admin, payload: { locator } });
    assert.equal(reply.statusCode, 400);
    const jsonCheck = expect(messageObjectSchema.parse(reply.json()));
    jsonCheck.toEqual({ status: AdministrationExample.InvalidRequest });
  }
  const lookup = `${url}/discovery?locator=${encodeURIComponent('https://race.example.test/mcp')}`;
  assert.equal((await app.inject({ url: lookup, headers: admin })).statusCode, 404);
  assert.equal(await nats.store.head(), head);
  /** Submit one competing registration with the chosen administrator’s session. */
  function register(sub: string)
  {
    const caller = { ...headers(sub), origin: admin.origin };
    const payload = { locator: 'https://race.example.test/mcp' };
    return app.inject({ method: HttpMethod.Write, url, headers: caller, payload });
  }
  const callers = ['oidc-alice', AdministrationExample.AdminSubject, 'oidc-alice',
    AdministrationExample.AdminSubject];
  const competing = callers.map(register);
  const results = await Promise.all(competing);

  /** Check each caller received a saved registration reference. */
  function statusCode(reply: LightMyRequestResponse)
  {
    return reply.statusCode;
  }
  const mapCheck = expect(results.map(statusCode));
  mapCheck.toEqual([202, 202, 202, 202]);
  const jsonCheck = expect(registrationReply.parse(results[0]!.json()));
  jsonCheck.toEqual(registrationReply.parse(results[1]!.json()));
  const stored = await nats.store.head();
  assert.equal(stored, head + 1);
  const saved = await app.inject({ url: lookup, headers: admin });
  const responseCheck = expect(mcpDiscoveryStatusSchema.parse(saved.json()));
  responseCheck.toMatchObject(registrationReply.parse(results[0]!.json()));
  assert.equal(await nats.store.head(), stored);
}
it('refuses unsafe remote sources and reconciles uncertain concurrent registration without another append', refusesUnsafeSources);

/** Rebuild the protected inventory without contacting the server again. */
async function replaysProtectedDiscovery()
{
  const remote = await remoteFixture();
  const worker = installWorker(app, nats.store, AdministrationExample.Silo, remote.network);
  const admin = { ...headers('oidc-alice'), origin: new URL(config.redirectUri).origin };
  try {
    for (const path of [AdministrationExample.Public, AdministrationExample.Protected]) {
      if (path === AdministrationExample.Protected)
        remote.status(401);
      const response = await app.inject({ method: HttpMethod.Write, url: '/api/org/integrations',
        headers: admin, payload: { locator: `https://mcp.example.test/${path}` } });
      const { serverId } = registrationReply.parse(response.json());
      await worker.discover(serverId);
      await runner.run(mcpCatalogue);
      const status = await app.inject({ url: `/api/org/integrations/${serverId}/discovery`,
        headers: admin });
      const jsonCheck = expect(mcpDiscoveryStatusSchema.parse(status.json()));
      jsonCheck.toMatchObject({ state: AdministrationExample.NeedsInput,
        reason: path === AdministrationExample.Public ? AdministrationExample.AwaitingReview : AdministrationExample.DiscoverySignIn });
      const rows = await catalogue.rows(AdministrationExample.Silo);
      /** Read the server that prompted this discovery. */
      function discovered(row: typeof rows[number])
      {
        return row.serverId === serverId;
      }
      const findCheck = expect(rows.find(discovered));
      findCheck.toMatchObject({ status: { kind: AdministrationExample.NeedsInput }, toolsAllowed: 0 });
      const count = remote.calls.length;
      await runner.rebuild(mcpCatalogue);
      const rowsCheck = expect(await catalogue.rows(AdministrationExample.Silo));
      rowsCheck.toEqual(rows);
      assert.equal(remote.calls.length, count);
      if (path === AdministrationExample.Public) {
        const policy = await catalogue.tools(AdministrationExample.Silo, serverId);
        const policyCheck = expect(policy);
        policyCheck.toMatchObject({ published: false,
          connectionId: `installed-${serverId}`, accountMode: IntegrationExample.NoAccount,
          tools: [{ mode: IntegrationExample.Block, reviewed: false },
            { mode: IntegrationExample.Block, reviewed: false }] });
      }
    }
  } finally {
    await remote.close();
  }
}
it('projects protected discovery as Needs input and replays inventory without another network request',
  replaysProtectedDiscovery);

/** Submit the remote tool declarations through the public review endpoints. */
async function reviewsRemoteDeclarationsThroughProduct()
{
  const remote = await remoteFixture();
  const worker = installWorker(app, nats.store, AdministrationExample.Silo, remote.network);
  const admin = { ...headers(AdministrationExample.AdminSubject),
    origin: new URL(config.redirectUri).origin };
  const review = { action: AdministrationExample.UpdateRecord, consequence: 'Return the saved record',
    targetArgument: 'id', fields: ['id'], stepUp: false };
  const metadata = { resultType: AdministrationExample.Complete, ttlMs: 300_000,
    cacheScope: AdministrationExample.Public };

  /** Describe a tool as the remote discovery response would. */
  function declaredTool(name: string)
  {
    return { name, inputSchema: { type: AdministrationExample.ObjectSchema },
      annotations: { readOnlyHint: name === AdministrationExample.Read },
      _meta: { 'io.opencrane/costCents': 0, 'io.opencrane/review': review } };
  }

  /** Return the remote catalogue only for the discovery method. */
  function respond(method: string)
  {
    if (method === AdministrationExample.DiscoverServer) {
      return { ...metadata, supportedVersions: ['2026-07-28'], capabilities: { tools: {} },
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Fixture', version: '1' } } };
    }
    return { ...metadata, tools: [AdministrationExample.Read, 'write'].map(declaredTool) };
  }
  remote.respond(respond);
  try {
    const registration = await app.inject({ method: HttpMethod.Write, url: '/api/org/integrations',
      headers: admin, payload: { locator: 'https://mcp.example.test/declared' } });
    assert.equal(registration.statusCode, 202);
    const { serverId } = registrationReply.parse(registration.json());
    await worker.discover(serverId);
    await runner.run(mcpCatalogue);
    const url = `/api/org/integrations/${serverId}`;
    const response = await app.inject({ url: `${url}/tools`, headers: admin });
    assert.equal(response.statusCode, 200);
    const state = toolPolicySchema.parse(response.json());
    const stateCheck = expect(state);
    stateCheck.toMatchObject({ connectionId: `installed-${serverId}`,
      accountMode: IntegrationExample.NoAccount,
      published: false, tools: [{ reviewed: false, mode: IntegrationExample.Block },
        { reviewed: false, mode: IntegrationExample.Block }] });

    /** Keep the decision and digest together for the tool under review. */
    function choice(tool: NonNullable<NonNullable<typeof state.catalogue>['tools']>[number])
    {
      const toolCheck = expect(tool);
      toolCheck.toMatchObject({ costCents: 0, review });
      const mode = tool.name === AdministrationExample.Read ? IntegrationExample.Allow : IntegrationExample.Ask;
      return { name: tool.name, revision: tool.revision, reviewDigest: toolReviewDigest(tool), mode };
    }
    const payload = { commandId: 'product-review', expectedSequence: state.sequence,
      policyRevision: state.policyRevision, catalogueDigest: state.catalogue!.schemaDigest,
      connectionId: state.connectionId, accountMode: state.accountMode,
      tools: state.catalogue!.tools!.map(choice) };
    const exact = await app.inject({ method: HttpMethod.Write, url: `${url}/review`, headers: admin,
      payload });
    assert.equal(exact.statusCode, 200, exact.body);
    await worker.discover(serverId);
    await runner.run(mcpCatalogue);
    const saved = await app.inject({ url: `${url}/tools`, headers: admin });
    const jsonCheck = expect(messageObjectSchema.parse(saved.json()));
    jsonCheck.toMatchObject({ published: false,
      tools: [{ reviewed: true, mode: IntegrationExample.Allow }, { reviewed: true,
        mode: IntegrationExample.Ask }] });
    const count = remote.calls.length;
    await runner.rebuild(mcpCatalogue);
    const replayed = await app.inject({ url: `${url}/tools`, headers: admin });
    const replayedReview = expect(messageObjectSchema.parse(replayed.json()));
    replayedReview.toEqual(messageObjectSchema.parse(saved.json()));
    assert.equal(remote.calls.length, count);
  } finally {
    await remote.close();
  }
}
it('registers, discovers, reads and exactly reviews declared tools through product APIs',
  reviewsRemoteDeclarationsThroughProduct);
