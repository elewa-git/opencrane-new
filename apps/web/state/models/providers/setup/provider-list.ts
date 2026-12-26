/** @file Match provider rows and replace completed operations without changing earlier lists. */

import type { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import type { ProviderRow } from '../requests/provider.types';
import type { PendingChange } from './provider-setup.types';
import { isSettledOutcome } from './provider-display';

/** Remove a completed operation without mutating the previous signal value. */
export function without<T>(record: Record<string, T>, key: string): Record<string, T>
{
  const result = { ...record };
  delete result[key];
  return result;
}

/** Build a lookup for the same provider across refreshed lists. */
export function matchesProvider(providerIdValue: string): (provider: ProviderRow) => boolean
{
  /** Match the connection by identifier so renaming it does not break selection. */
  function hasMatchingId(provider: ProviderRow): boolean
  {
    return provider.providerId === providerIdValue;
  }
  return hasMatchingId;
}

/** Update the affected provider in place or include a newly created connection. */
export function replaceProvider(rows: ProviderRow[], updated: ProviderRow): ProviderRow[]
{
  let found = false;
  const next: ProviderRow[] = [];
  for (const row of rows)
  {
    if (row.providerId === updated.providerId)
    {
      next.push(updated);
      found = true;
    }
    else
    {
      next.push(row);
    }
  }
  if (!found)
  {
    next.push(updated);
  }
  return next;
}

/** Recover only unresolved checks that belong to the current provider revision. */
export function unfinishedCheck(fact: ProviderRow['modelAnswer'], revision: number,
  operation: typeof CheckAction.Test | typeof CheckAction.Reachability): PendingChange | undefined
{
  if (!fact || fact.revision !== revision || isSettledOutcome(fact.outcome, operation))
  {
    return undefined;
  }
  return { commandId: fact.attemptId ?? fact.changeId, expectedRevision: revision, operation };
}
