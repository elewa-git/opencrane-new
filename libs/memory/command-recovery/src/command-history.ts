/** @file Find the original Memory command when a caller retries a write. */
import { sha256HexOfJson } from '@opencrane/events-digest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { PrincipalKind as EventPrincipal } from '@opencrane/events-envelope';
import { rememberPreparationMs } from '@opencrane/events-memory-catalogue';

import type { CommandLookup, CommandSource, PrincipalKind } from './command-history.types.ts';

/** Keep human and agent commands separate even when their identifiers match. */
export function commandReference(silo: string, scopeId: string, requester: string, commandId: string,
  principalKind: PrincipalKind = EventPrincipal.Human)
{
  return sha256HexOfJson([silo, principalKind, requester, scopeId, commandId]);
}

/** Extend the supplied history before deciding whether the command already ran. */
export async function commandHistory(
  options: CommandSource,
  lookup: CommandLookup,
  deadline = performance.now() + rememberPreparationMs,
  knownRows: StoredEvent[] = [],
)
{
  const { scopeId, requester, commandId, principalKind = EventPrincipal.Human } = lookup;
  const rows = [...knownRows];
  const fromSequence = (rows.at(-1)?.sequence ?? 0) + 1;
  for await (const row of options.store.readStream(`scope-${scopeId}`, fromSequence, deadline)) {
    if (row.event.silo !== options.silo)
      throw new Error('Wrong silo');
    rows.push(row);
  }

  /** Only the same requester and principal kind can recover this receipt. */
  function matches(row: StoredEvent)
  {
    return row.event.commandId === commandId && row.event.principal?.kind === principalKind &&
      row.event.principal.id === requester;
  }
  const original = rows.find(matches);
  return { rows, original };
}
