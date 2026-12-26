/** @file Publish a reviewed MCP endpoint to the test event store for account selection. */
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import type { natsFixture } from '@opencrane/event-store/testing';
import { catalogueDigest } from '@opencrane/events-tools-revisions';

import { toolPolicyFromRows } from '../../src/tool-policy.ts';

/** Publish the chosen endpoint to the event store used by this case. */
export async function publishServer(nats: Awaited<ReturnType<typeof natsFixture>>,
  locator = 'https://example.test/mcp') {
  const registration = envelope('test', 'mcp-server', 'mcp.server_registered', {
    serverId: 'server', kind: 'remote', locator, registeredBy: 'admin',
  });
  const checkedAt = Date.now();
  const discovery = envelope('test', 'mcp-server', 'mcp.server_discovered', {
    serverId: 'server', connectionId: 'installed', accountMode: 'personal', tools: [],
    toolCount: 0, schemaDigest: catalogueDigest([]), checkedAt: new Date(checkedAt).toISOString(),
    expiresAt: new Date(checkedAt + 300_000).toISOString(),
  });
  await nats.seed([registration, discovery]);
  const policyRevision = await nats.store.head('mcp-server');
  const review = envelope('test', 'mcp-server', 'mcp.server_reviewed', {
    serverId: 'server', connectionId: 'installed', accountMode: 'personal', tools: [],
    catalogueDigest: catalogueDigest([]), policyRevision, reviewedBy: 'admin',
  });
  review.principal = { kind: 'human', id: 'admin' };
  const publication = envelope('test', 'mcp-server', 'mcp.server_published', {
    serverId: 'server', publishedBy: 'admin',
  });
  await nats.seed([review]);
  const rows = await history(nats.store, 'mcp-server', 'test');
  const policy = toolPolicyFromRows(rows);
  if (policy.driftHeld) {
    await confirmPublication(nats, policy.sequence);
  } else {
    await nats.seed([publication]);
  }
}
/** Record the observation that makes a reviewed replacement available. */
async function confirmPublication(nats: Awaited<ReturnType<typeof natsFixture>>,
  reviewRevision: number) {
  const changeRef = `publication-${reviewRevision}`;
  const fragmentDigest = 'a'.repeat(64);
  const publication = envelope('test', 'mcp-server', 'mcp.server_published', {
    serverId: 'server', publishedBy: 'admin', commandId: changeRef,
    expectedSequence: reviewRevision, reviewRevision, fragmentDigest,
  });
  await nats.seed([publication]);
  const sourceSequence = await nats.store.head('mcp-server');
  const observation = envelope('test', 'mcp-server', 'mcp.configuration_observed', {
    serverId: 'server', changeRef, reviewRevision, fragmentDigest, sourceSequence,
    generation: 1, recordDigest: 'b'.repeat(64), configDigest: 'c'.repeat(64),
    processRef: '00000000-0000-4000-8000-000000000001', observedAt: new Date().toISOString(),
  });
  await nats.seed([observation]);
}
