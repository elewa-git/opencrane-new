import { readFirstEvent, type EventStore } from '@opencrane/event-store';
import { isMemoryPolicyInstallation, memoryPolicyLocator, memoryRecallCatalogue } from '@opencrane/events/memory-recall';
import { mcpServerRegisteredDataSchema } from '@opencrane/events';
import { toolReviewDigest } from '@opencrane/events/mcp-catalogue';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { envelope } from './actor.ts';
import { readToolPolicy } from './tool-policy.ts';

async function appendMemoryPolicy(store: EventStore, silo: string, type: string,
  data: unknown, position: number) {
  const digest = sha256HexOfJson([silo, type, position]);
  const event = { ...envelope(silo, 'mcp-memory', type, data, `memory-policy-${digest}`),
    source: 'opencrane-installation',
    principal: { kind: 'system' as const, id: 'personal-memory-policy' } };
  const command = { event, expectedSequence: position };
  const result = await store.append(command);
  if (result.status !== 'appended') {
    throw new Error('Memory policy installation conflict');
  }
  return readToolPolicy(store, silo, 'memory');
}

export async function installMemoryPolicy(store: EventStore, silo: string) {
  let policy = await readToolPolicy(store, silo, 'memory');
  if (policy.serverId === null) {
    const registration = { serverId: 'memory', kind: 'remote', locator: memoryPolicyLocator,
      registeredBy: 'installation' };
    policy = await appendMemoryPolicy(store, silo, 'mcp.server_registered', registration, 0);
  }
  const request = { silo, subject: 'mcp-memory', type: 'mcp.server_registered',
    deadline: store.clock.now() + 10_000 };
  const first = await readFirstEvent(store, request);
  const registration = mcpServerRegisteredDataSchema.parse(first.event.data);
  if (!isMemoryPolicyInstallation(first.event) || registration.kind !== 'remote' ||
      registration.locator !== memoryPolicyLocator) {
    throw new Error('Memory policy is already registered by another source');
  }
  // Resume only unfinished installation. Keep later Block, unpublish and other admin choices.
  const latest = await store.readEvent(policy.policyRevision);
  if (!isMemoryPolicyInstallation(latest.event) ||
      !['mcp.server_registered', 'mcp.server_discovered', 'mcp.server_reviewed']
        .includes(latest.event.type)) {
    return;
  }
  const catalogue = memoryRecallCatalogue();
  if (!policy.catalogue) {
    policy = await appendMemoryPolicy(store, silo, 'mcp.server_discovered',
      catalogue, policy.sequence);
  }
  if (policy.reviewRevision === undefined) {
    if (Date.parse(policy.expiresAt ?? '') <= Date.now()) {
      const renewal = { serverId: 'memory', outcome: 'unchanged',
        schemaDigest: catalogue.schemaDigest, checkedAt: catalogue.checkedAt,
        expiresAt: catalogue.expiresAt };
      policy = await appendMemoryPolicy(store, silo, 'mcp.catalogue_checked',
        renewal, policy.sequence);
    }
    const tool = catalogue.tools[0]!;
    const choice = { name: tool.name, revision: tool.revision,
      reviewDigest: toolReviewDigest(tool), mode: 'allow' };
    const review = { serverId: 'memory', connectionId: 'server', accountMode: 'none',
      catalogueDigest: catalogue.schemaDigest, policyRevision: policy.policyRevision,
      reviewedBy: 'installation', tools: [choice] };
    policy = await appendMemoryPolicy(store, silo, 'mcp.server_reviewed',
      review, policy.sequence);
  }
  const publication = { serverId: 'memory', publishedBy: 'installation' };
  await appendMemoryPolicy(store, silo, 'mcp.server_published', publication, policy.sequence);
}
