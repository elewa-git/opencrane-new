import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable } from '@opencrane/projections-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

type PolicySummary = { policy: ToolPolicy; registration?: StoredEvent };

/** Start a separate catalogue summary for each tool server. */
function emptyPolicy(): PolicySummary {
  return { policy: emptyToolPolicy() };
}

/** Retain the latest registration alongside the policy rebuilt from the log. */
function addPolicy(summary: PolicySummary, row: StoredEvent) {
  summary.policy = applyToolPolicy(summary.policy, row.event, row.sequence);
  if (row.event.type === 'mcp.server_registered') {
    summary.registration = row;
  }
}

const catalogueAuthoritySummary: SummaryKind<PolicySummary> = {
  name: 'catalogue-authority', keep: 64, empty: emptyPolicy, add: addPolicy,
};

/** Check publication on a copy so the cached policy stays unchanged. */
function currentPolicy(summary: PolicySummary) {
  const policy = structuredClone(summary.policy);
  return { ...policy, published: isToolPolicyAvailable(policy) };
}

/** Read each change before deciding whether a tool remains available. */
export function readCataloguePolicy(store: EventStore, silo: string, serverId: string,
  deadline: number) {
  // Read every new event before returning, including failures followed by successful checks.
  return readStreamSummary(store, silo, `mcp-${serverId}`, catalogueAuthoritySummary,
    deadline, currentPolicy);
}

export type CatalogueAuthorityPosition = {
  silo: string;
  subject: string;
  before: number;
  through: number;
  deadline: number;
};

/** Refuse renewal if access changed or the original deadline passed. */
export async function confirmCatalogueRenewal(store: Pick<EventStore, 'readStream' | 'clock'>,
  position: CatalogueAuthorityPosition) {
  /** Check the full range so a later renewal cannot hide an earlier failure. */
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

export { catalogueAuthoritySummary, currentPolicy, type PolicySummary };
