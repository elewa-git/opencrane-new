/** @file Check that remote monitoring cannot disable the local tool used in the browser journey. */

import assert from 'node:assert/strict';
import { it, onTestFinished } from 'vitest';

import { databases } from '@opencrane/authz-fixture';
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { mcpCatalogueCheckedDataSchema } from '@opencrane/events-tools-catalogue';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { mcpCatalogue } from '@opencrane/projections-tools-register';
import { mapMcpCatalogueRows } from '@opencrane/projections-tools-register/entries';
import type { McpCatalogueRow } from '@opencrane/projections-tools-catalogue/types';
import { pgDb } from '@opencrane/projections-database/postgres';
import { startupContractRejection } from '@opencrane/tools-credentials-startup/registration';

import {
  journeyIntegrationRegistration,
} from '../../../../../../infra/dev-stack/journey-integration-fixture.ts';
import { journeyTool } from '../../../../../../infra/dev-stack/journey-tool-policy.ts';
import { gatewayServices } from '../../../../../../infra/dev-stack/private-gateway.ts';
import { AccountReview } from '../../../connections/account-examples.ts';
import { ActorId, MessageField, WorkStatus } from '../../../conversations/examples.ts';

const catalogueLifetimeMs = 300_000;
const readTool = 'read';
const withoutAccount = 'none';
const failedLookup = 'UNREACHABLE_SECRET_CANARY';

/** Replay the published catalogue and watch either the old remote tool or the local replacement. */
async function fixture(originalRemote = false)
{
  const nats = await natsFixture();

  /** Release the event log after the watcher stops. */
  async function closeNats()
  {
    await nats.close();
  }
  onTestFinished(closeNats);
  const storage = await databases();

  /** Close the database used by the catalogue projection. */
  async function closeStorage()
  {
    await storage.close();
  }
  onTestFinished(closeStorage);
  const db = pgDb(storage.queue);
  await mcpCatalogue.create(db);
  const serverId = 'journey-rows';
  const subject = `mcp-${serverId}`;

  /** Save each decision at the expected position before updating the catalogue. */
  async function append(type: string, data: EventPayload)
  {
    const event = envelope('test', subject, type, data);
    event.principal = { kind: MessageField.Human, id: ActorId.Owner };
    const expectedSequence = await nats.store.head(subject);
    const command = { event, expectedSequence };
    const result = await nats.store.append(command);
    assert.equal(result.status, WorkStatus.Appended);
    await mcpCatalogue.apply(db, event, result.sequence);
  }
  let registration: EventPayload = journeyIntegrationRegistration(serverId);
  if (originalRemote) {
    registration = { serverId, kind: AccountReview.Remote, locator: 'https://mcp.example.test/mcp',
      catalogueRef: 'catalogue:dev', registeredBy: 'dev-only-bootstrap' };
  }
  await append('mcp.server_registered', registration);
  const tools = [journeyTool(readTool, true), journeyTool('write', false)];
  const checkedAt = new Date();
  const expiresAt = new Date(checkedAt.getTime() + catalogueLifetimeMs);
  const catalogue = { serverId, connectionId: 'installed', accountMode: withoutAccount,
    tools, toolCount: 2, schemaDigest: catalogueDigest(tools),
    checkedAt: checkedAt.toISOString(), expiresAt: expiresAt.toISOString(),
    serverInfo: { name: 'Journey MCP', version: '1.0.0' } };
  await append('mcp.server_discovered', catalogue);
  const policy = await readToolPolicy(nats.store, 'test', serverId);

  /** Permit reading and keep the write tool blocked. */
  function choice(tool: typeof tools[number])
  {
    const mode = tool.name === readTool ? AccountReview.Allow : AccountReview.Block;
    return { name: tool.name, revision: tool.revision,
      reviewDigest: toolReviewDigest(tool), mode };
  }
  const choices = tools.map(choice);
  const review = { serverId, connectionId: 'installed',
    accountMode: withoutAccount, tools: choices,
    policyRevision: policy.policyRevision, catalogueDigest: catalogue.schemaDigest,
    reviewedBy: 'owner' };
  await append('mcp.server_reviewed', review);
  const publication = { serverId, publishedBy: 'owner' };
  await append('mcp.server_published', publication);

  let attempts = 0;

  /** Mark network attempts with a private value that must stay out of the log. */
  function unreachable(): never
  {
    attempts += 1;
    throw new Error(failedLookup);
  }

  /** Run the watcher as the only worker in the test. */
  function requireLeader()
  {
    return Promise.resolve();
  }
  const network = { resolve: unreachable };
  const watch = gatewayServices.remoteCatalogueWatch(
    db, nats.store, 'test', requireLeader, network);
  onTestFinished(watch.close);

  /** Rebuild the single catalogue row from saved events, including any monitor result. */
  async function row()
  {
    // Replay the watcher's saved events, just as the running projection does.
    const rows = await history(nats.store, subject, 'test');
    await mcpCatalogue.drop(db);
    await mcpCatalogue.create(db);
    for (const saved of rows) {
      await mcpCatalogue.apply(db, saved.event, saved.sequence);
    }
    const result = await db.query<McpCatalogueRow>('SELECT * FROM mcp_catalogue');
    return mapMcpCatalogueRows(result.rows)[0];
  }

  /** Count provider lookups without exposing their error messages. */
  function attemptCount()
  {
    return attempts;
  }
  return { watch, row, nats, subject, attemptCount };
}

/** Recreate the failure of the old remote tool when monitoring runs after publication. */
async function originalInterleaving()
{
  const setup = await fixture(true);
  assert.equal((await setup.row())?.status.kind, 'ready');
  await assert.rejects(setup.watch.check());
  const rows = await history(setup.nats.store, setup.subject, 'test');

  /** Compare the saved changes in the order the watcher observed them. */
  function eventType(row: typeof rows[number])
  {
    return row.event.type;
  }
  assert.deepEqual(rows.map(eventType), [
    'mcp.server_registered', 'mcp.server_discovered', 'mcp.server_reviewed',
    'mcp.server_published', 'mcp.catalogue_checked',
  ]);
  for (const saved of rows.slice(4)) {
    const check = mcpCatalogueCheckedDataSchema.parse(saved.event.data);
    assert.equal(check.outcome, WorkStatus.Failed);
  }
  const policy = await readToolPolicy(setup.nats.store, 'test', 'journey-rows');
  assert.equal(policy.expiresAt, null);
  assert.equal((await setup.row())?.status.kind, 'disabled');
  assert.equal(setup.attemptCount(), 1);
  const savedHistory = JSON.stringify(rows);
  assert.equal(savedHistory.includes(failedLookup), false);
}

it('a remote check after injected publication saves failures and removes Ready',
  originalInterleaving);

/** Keep the installed test tool available without performing any remote lookup. */
async function stableJourneyRows()
{
  const registration = journeyIntegrationRegistration('journey-rows');
  assert.equal(startupContractRejection(registration.locator,
    registration.credentialContract), undefined);
  const setup = await fixture();
  assert.equal((await setup.row())?.status.kind, 'ready');
  // Let monitoring run between publication and the startup journey's next row read.
  const checks = [setup.watch.check()];
  const results = await Promise.allSettled(checks);
  const row = await setup.row();
  assert.equal(row?.status.kind, 'ready');
  assert.equal(row.name, 'Journey MCP');
  assert.equal(row.version, '1.0.0');
  assert.equal(row.toolsTotal, 2);
  assert.equal(row.toolsAllowed, 1);
  assert.equal(results[0]?.status, 'fulfilled');
  assert.equal(setup.attemptCount(), 0);
}

it('the typed-row journey fixture remains Ready when remote monitoring runs', stableJourneyRows);
