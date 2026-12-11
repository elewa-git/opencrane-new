import { readStreamSummary, type EventStore, type StoredEvent,
  type SummaryKind } from '@opencrane/event-store';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable } from '@opencrane/projections';
import type { ToolPolicy } from '@opencrane/protocol';

type PolicySummary = { policy: ToolPolicy; registration?: StoredEvent };

function emptyPolicy(): PolicySummary {
  return { policy: emptyToolPolicy() };
}

function addPolicy(summary: PolicySummary, row: StoredEvent) {
  summary.policy = applyToolPolicy(summary.policy, row.event, row.sequence);
  if (row.event.type === 'mcp.server_registered') {
    summary.registration = row;
  }
}

const catalogueAuthoritySummary: SummaryKind<PolicySummary> = {
  name: 'catalogue-authority', keep: 64, empty: emptyPolicy, add: addPolicy,
};

function currentPolicy(summary: PolicySummary) {
  const policy = structuredClone(summary.policy);
  return { ...policy, published: isToolPolicyAvailable(policy) };
}

export function readCataloguePolicy(store: EventStore, silo: string, serverId: string,
  deadline: number) {
  // Read every new event before returning, including failures followed by successful checks.
  return readStreamSummary(store, silo, `mcp-${serverId}`, catalogueAuthoritySummary,
    deadline, currentPolicy);
}

function savedCatalogueState(summary: PolicySummary) {
  const policy = currentPolicy(summary);
  const registration = structuredClone(summary.registration);
  return { policy, registration };
}

export function readCatalogueState(store: EventStore, silo: string, serverId: string,
  deadline: number) {
  return readStreamSummary(store, silo, `mcp-${serverId}`, catalogueAuthoritySummary,
    deadline, savedCatalogueState);
}

export type CatalogueAuthorityPosition = {
  silo: string;
  subject: string;
  before: number;
  through: number;
  deadline: number;
};

export async function confirmCatalogueRenewal(store: Pick<EventStore, 'readStream' | 'clock'>,
  position: CatalogueAuthorityPosition) {
  function confirm(summary: PolicySummary, sequence: number) {
    const policy = summary.policy;
    // Fold every saved change so a failed check followed by renewal cannot restore old access.
    // Reuse the tool-policy projection's digest and expiry checks.
    if (sequence < position.through || policy.policyRevision > position.before ||
        !isToolPolicyAvailable(policy) || store.clock.now() >= position.deadline) {
      throw new Error('Authority changed');
    }
  }
  await readStreamSummary(store, position.silo, position.subject, catalogueAuthoritySummary,
    position.deadline, confirm);
}
