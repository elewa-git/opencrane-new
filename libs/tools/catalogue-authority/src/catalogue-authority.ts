/**
 * @file Read the current tool policy and registration of a tool server.
 * Connection setup, approvals, policy checks and the Agent Gateway catalogue watch share this
 * answer. It is built from a saved summary, so long server histories are not read again each
 * time.
 */
import { memoryHistory } from '@opencrane/memory/access-history';
import { measureMemoryStep } from '@opencrane/memory-operations/timing';
import { readStreamSummary, peekStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { catalogueAuthoritySummary, currentPolicy, type PolicySummary } from '@opencrane/authz-grants/catalogue-renewal';

/**
 * Load a server's history before a short access check starts.
 * The full history is needed only when the server's tools have been published.
 */
export async function prepareCatalogueHistory(store: EventStore, silo: string,
  serverId: string, deadline: number) {
  const subject = `mcp-${serverId}`;
  const through = await store.head(subject, deadline);
  const saved = peekStreamSummary(store, silo, subject, catalogueAuthoritySummary, through);
  let policy = saved?.summary.policy;
  if (!policy) {
    const current = await readCatalogueState(store, silo, serverId, deadline);
    policy = current.policy;
  }
  if (policy.publication) {
    await memoryHistory(store, subject, silo, deadline);
  }
}

/** Copy the saved registration so that callers cannot change the summary. */
function savedCatalogueState(summary: PolicySummary) {
  const policy = currentPolicy(summary);
  const registration = structuredClone(summary.registration);
  return { policy, registration };
}

/**
 * Return the server's current policy and registration, and time the read.
 * Stop at the caller's deadline. The result informs a decision and grants no access by itself.
 */
export function readCatalogueState(store: EventStore, silo: string, serverId: string,
  deadline: number) {
  /** Read the state through the shared summary. */
  function read() {
    return readStreamSummary(store, silo, `mcp-${serverId}`, catalogueAuthoritySummary,
      deadline, savedCatalogueState);
  }
  return measureMemoryStep('catalogue_history', read);
}
