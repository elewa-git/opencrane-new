/** @file Resume built-in Memory tool registration without replacing an administrator's policy. */
import { readFirstEvent } from '@opencrane/event-store/first-event';
import {
  ToolDiscoveryEventType,
  ToolInspectionOutcome,
} from '@opencrane/events-tools-catalogue';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { EventPayload } from '@opencrane/events-definitions/types';
import {
  isMemoryPolicyInstallation,
  memoryPolicyLocator,
  memoryRecallCatalogue,
  personalMemoryCatalogue,
} from '@opencrane/events/memory-recall';
import { memoryPolicyServerId } from '@opencrane/events/memory-server-id';
import {
  mcpServerRegisteredDataSchema,
  ToolRegistrationEventType,
} from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { envelope } from '@opencrane/event-store/model-event';
import { readToolPolicy, toolPolicyExpiryMs } from '@opencrane/tools-review/choices';

/** Resume an interrupted installation only from its own registration, discovery or review. */
const installationEvents: readonly string[] = [
  ToolRegistrationEventType.Registered,
  ToolDiscoveryEventType.Discovered,
  ToolReviewEventType.Reviewed,
];

/** Save one installation step against the last known policy version. */
async function appendMemoryPolicy(store: EventStore, silo: string, type: string,
  data: EventPayload, position: number) {
  const digest = sha256HexOfJson([silo, type, position]);
  const event = { ...envelope(silo, 'mcp-memory', type, data, `memory-policy-${digest}`),
    source: 'opencrane-installation',
    principal: { kind: 'system' as const, id: 'personal-memory-policy' } };
  const command = { event, expectedSequence: position };
  const result = await store.append(command);
  if (result.status !== 'appended') {
    throw new Error('Memory policy installation conflict');
  }
  return readToolPolicy(store, silo, memoryPolicyServerId);
}

/** Resume the built-in Memory policy without replacing later administrator choices. */
export async function installMemoryPolicy(store: EventStore, silo: string) {
  let policy = await readToolPolicy(store, silo, memoryPolicyServerId);
  if (policy.serverId === null) {
    const registration = {
      serverId: memoryPolicyServerId,
      kind: ToolServerSource.Remote,
      locator: memoryPolicyLocator,
      registeredBy: 'installation',
    };
    policy = await appendMemoryPolicy(
      store, silo, ToolRegistrationEventType.Registered, registration, 0,
    );
  }
  const request = { silo, subject: 'mcp-memory', type: ToolRegistrationEventType.Registered,
    deadline: store.clock.now() + 10_000 };
  const first = await readFirstEvent(store, request);
  const registration = mcpServerRegisteredDataSchema.parse(first.event.data);
  if (!isMemoryPolicyInstallation(first.event) || registration.kind !== ToolServerSource.Remote ||
      registration.locator !== memoryPolicyLocator) {
    throw new Error('Memory policy is already registered by another source');
  }
  // Update only installation defaults. Keep later Block, unpublish and other admin choices.
  const latest = await store.readEvent(policy.policyRevision);
  const recallOnlyCatalogue = memoryRecallCatalogue();
  const upgradeRecallDefaults = latest.event.type === ToolReviewEventType.Published
    && policy.catalogue?.schemaDigest === recallOnlyCatalogue.schemaDigest;
  if (!isMemoryPolicyInstallation(latest.event) ||
      (!upgradeRecallDefaults &&
        !installationEvents.includes(latest.event.type))) {
    return;
  }
  const catalogue = personalMemoryCatalogue();
  if (!policy.catalogue || upgradeRecallDefaults) {
    policy = await appendMemoryPolicy(store, silo, ToolDiscoveryEventType.Discovered,
      catalogue, policy.sequence);
  }
  if (policy.reviewRevision === undefined) {
    if (toolPolicyExpiryMs(policy.expiresAt) <= Date.now()) {
      const renewal = {
        serverId: memoryPolicyServerId,
        outcome: ToolInspectionOutcome.Unchanged,
        schemaDigest: catalogue.schemaDigest,
        checkedAt: catalogue.checkedAt,
        expiresAt: catalogue.expiresAt,
      };
      policy = await appendMemoryPolicy(store, silo, ToolDiscoveryEventType.Checked,
        renewal, policy.sequence);
    }
    /** Bind each installed permission to the exact reviewed tool revision. */
    function allowedTool(tool: typeof catalogue.tools[number]) {
      return { name: tool.name, revision: tool.revision,
        reviewDigest: toolReviewDigest(tool), mode: 'allow' };
    }
    const choices = catalogue.tools.map(allowedTool);
    const review = { serverId: memoryPolicyServerId, connectionId: 'server',
      accountMode: 'none',
      catalogueDigest: catalogue.schemaDigest, policyRevision: policy.policyRevision,
      reviewedBy: 'installation', tools: choices };
    policy = await appendMemoryPolicy(store, silo, ToolReviewEventType.Reviewed,
      review, policy.sequence);
  }
  const publication = { serverId: memoryPolicyServerId, publishedBy: 'installation' };
  await appendMemoryPolicy(store, silo, ToolReviewEventType.Published, publication, policy.sequence);
}
