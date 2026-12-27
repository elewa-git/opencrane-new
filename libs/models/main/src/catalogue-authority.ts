import { memoryHistory } from '@opencrane/memory/access-history';
import { measureMemoryStep } from '@opencrane/memory-operations/timing';
import { readStreamSummary, peekStreamSummary } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { catalogueAuthoritySummary, currentPolicy, type PolicySummary } from '@opencrane/authz/checks/catalogue-renewal';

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

function savedCatalogueState(summary: PolicySummary) {
  const policy = currentPolicy(summary);
  const registration = structuredClone(summary.registration);
  return { policy, registration };
}

export function readCatalogueState(store: EventStore, silo: string, serverId: string,
  deadline: number) {
  function read() {
    return readStreamSummary(store, silo, `mcp-${serverId}`, catalogueAuthoritySummary,
      deadline, savedCatalogueState);
  }
  return measureMemoryStep('catalogue_history', read);
}
