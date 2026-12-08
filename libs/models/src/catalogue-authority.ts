import { readStreamSummary, type EventStore, type StoredEvent,
  type SummaryKind } from '@opencrane/event-store';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable } from '@opencrane/projections';
import type { ToolPolicy } from '@opencrane/protocol';

type PolicySummary = { policy: ToolPolicy };

function emptyPolicy(): PolicySummary {
  return { policy: emptyToolPolicy() };
}

function addPolicy(summary: PolicySummary, row: StoredEvent) {
  summary.policy = applyToolPolicy(summary.policy, row.event, row.sequence);
}

const catalogueAuthoritySummary: SummaryKind<PolicySummary> = {
  name: 'catalogue-authority', keep: 64, empty: emptyPolicy, add: addPolicy,
};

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
