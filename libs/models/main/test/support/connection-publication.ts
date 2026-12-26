/** @file Publish a reviewed MCP endpoint to the test event store for account selection. */
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import type { natsFixture } from '@opencrane/event-store/testing';
import { catalogueDigest } from '@opencrane/events-tools-revisions';

import { toolPolicyFromRows } from '@opencrane/tools-review/choices';

const reviewLifetimeMs = 300_000;
const serverStream = 'mcp-server';
const testSilo = 'test';
const defaultEndpoint = 'https://example.test/mcp';
const personalAccount = 'personal';
const remoteServer = 'remote';
const humanReviewer = 'human';

/** Publish the chosen endpoint to the event store used by this case. */
export async function publishServer(nats: Awaited<ReturnType<typeof natsFixture>>,
  locator = defaultEndpoint)
{
  const registrationData = {
    serverId: 'server', kind: remoteServer, locator, registeredBy: 'admin',
  };
  const registration = envelope(testSilo, serverStream, 'mcp.server_registered',
    registrationData);
  const checkedAt = Date.now();
  const discoveryData = {
    serverId: 'server', connectionId: 'installed', accountMode: personalAccount, tools: [],
    toolCount: 0, schemaDigest: catalogueDigest([]), checkedAt: new Date(checkedAt).toISOString(),
    expiresAt: new Date(checkedAt + reviewLifetimeMs).toISOString(),
  };
  const discovery = envelope(testSilo, serverStream, 'mcp.server_discovered',
    discoveryData);
  await nats.seed([registration, discovery]);
  const policyRevision = await nats.store.head(serverStream);
  const reviewData = {
    serverId: 'server', connectionId: 'installed', accountMode: personalAccount, tools: [],
    catalogueDigest: catalogueDigest([]), policyRevision, reviewedBy: 'admin',
  };
  const review = envelope(testSilo, serverStream, 'mcp.server_reviewed',
    reviewData);
  review.principal = { kind: humanReviewer, id: 'admin' };
  const publicationData = {
    serverId: 'server', publishedBy: 'admin',
  };
  const publication = envelope(testSilo, serverStream, 'mcp.server_published',
    publicationData);
  await nats.seed([review]);
  const rows = await history(nats.store, serverStream, testSilo);
  const policy = toolPolicyFromRows(rows);
  if (policy.driftHeld)
  {
    await confirmPublication(nats, policy.sequence);
  }
  else
  {
    await nats.seed([publication]);
  }
}

/** Record the observation that makes a reviewed replacement available. */
async function confirmPublication(nats: Awaited<ReturnType<typeof natsFixture>>,
  reviewRevision: number)
{
  const changeRef = `publication-${reviewRevision}`;
  const fragmentDigest = 'a'.repeat(64);
  const publicationData = {
    serverId: 'server', publishedBy: 'admin', commandId: changeRef,
    expectedSequence: reviewRevision, reviewRevision, fragmentDigest,
  };
  const publication = envelope(testSilo, serverStream, 'mcp.server_published',
    publicationData);
  await nats.seed([publication]);
  const sourceSequence = await nats.store.head(serverStream);
  const observationData = {
    serverId: 'server', changeRef, reviewRevision, fragmentDigest, sourceSequence,
    generation: 1, recordDigest: 'b'.repeat(64), configDigest: 'c'.repeat(64),
    processRef: '00000000-0000-4000-8000-000000000001', observedAt: new Date().toISOString(),
  };
  const observation = envelope(testSilo, serverStream, 'mcp.configuration_observed',
    observationData);
  await nats.seed([observation]);
}
