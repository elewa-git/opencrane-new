/** @file Read a server's saved tool choices for account, turn and Gateway checks. */
import { readCataloguePolicy } from '@opencrane/authz-grants/catalogue-renewal';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable }
  from '@opencrane/projections-tools-policy';

/** Convert a saved review deadline to milliseconds. Missing dates stay invalid like malformed ones. */
export function toolPolicyExpiryMs(expiresAt: string | null): number
{
  if (expiresAt === null)
    return Number.NaN;
  return Date.parse(expiresAt);
}

/** Include current publication availability with the saved tool choices. */
export function toolPolicyFromRows(rows: StoredEvent[])
{
  const policy = foldPolicy(rows);
  return { ...policy, published: isToolPolicyAvailable(policy) };
}

/** Apply policy events in stream order so that each choice keeps its revision. */
export function foldPolicy(rows: StoredEvent[])
{
  let policy = emptyToolPolicy();
  for (const row of rows) {
    policy = applyToolPolicy(policy, row.event, row.sequence);
  }
  return policy;
}

/** Load the tool policy and its saved position for the next command. */
export async function readToolPolicy(
  store: EventStore,
  silo: string,
  serverId: string,
  deadline = Infinity,
)
{
  return readCataloguePolicy(store, silo, serverId, deadline);
}
