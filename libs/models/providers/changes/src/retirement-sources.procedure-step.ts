/**
 * @file
 * Read the providers, assistants and routines needed for a retirement review.
 *
 * A source that cannot be read is reported to the administrator, so a missing record never looks
 * like an unused provider.
 */
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import {
  providerRoutinePresence, RoutinePresenceStatus,
} from '@opencrane/projections-routines/presence';
import { ProviderRefused, providerPermission } from '@opencrane/models-providers-registry';

import { checkedHistory, inventory, providerCreation } from './provider-bindings.ts';
import { PreviewStatus, type PreviewSource, type RoutinePresence } from './models/retirement-source.model.ts';

/** Report which sources prevent a complete retirement review. */
function sourceStatus(providerReady: boolean, assistantReady: boolean,
  routine?: RoutinePresence)
{
  const source: PreviewSource = { assistants: PreviewStatus.Complete, routines: PreviewStatus.Complete };
  const blockers: string[] = [];
  if (!providerReady || !assistantReady) {
    source.assistants = PreviewStatus.Unavailable;
    blockers.push('Could not load assistant dependencies');
  }
  if (!routine) {
    source.routines = PreviewStatus.Unavailable;
    blockers.push('Could not load routine dependencies');
  } else if (routine.status === RoutinePresenceStatus.Unsupported) {
    source.routines = PreviewStatus.NotAvailable;
    blockers.push('Routine model bindings are not available yet');
  }
  return { source, blockers };
}

/** Gather the sources and check current rights before disclosing the results. */
export async function loadSources(store: EventStore, binding: Binding, memberId: string,
  providerId: string, db: Query)
{
  const prepared = await Promise.allSettled([
    inventory(store, binding.silo),
    checkedHistory(store, binding.silo, 'assistant-*', performance.now() + 10_000),
    providerRoutinePresence(store, db, binding.silo, performance.now() + 10_000),
    providerCreation(store, binding.silo, providerId),
  ]);
  // Check current rights after loading so a late reply cannot reveal dependencies.
  await readActiveMember(store, binding, memberId, RequiredMemberPermission.Admin);
  const creation = prepared[3];
  if (!creation || !('value' in creation))
    throw new Error('Provider unavailable');
  await providerPermission(binding, memberId, creation.value);
  const providerRead = prepared[0];
  const assistantRead = prepared[1];
  const routineRead = prepared[2];
  const current = providerRead && 'value' in providerRead ? providerRead.value : undefined;
  const assistantRows = assistantRead && 'value' in assistantRead ? assistantRead.value : undefined;
  const assistants = assistantRows ?? [];
  let routine: RoutinePresence | undefined;
  if (routineRead && 'value' in routineRead)
    routine = routineRead.value;
  const { source, blockers } = sourceStatus(Boolean(current),
    assistantRows !== undefined, routine);
  if (!current)
    throw new Error('Provider dependencies unavailable');
  if (!current.providers.has(providerId))
    throw new ProviderRefused();
  return { current, assistants, routine, source, blockers };
}

/** Read one page of routines whose dependencies still need review. */
export async function readUnresolvedRoutines(db: Query, silo: string, after: number,
  routine: RoutinePresence)
{
  const result = await db.query<{ routine_id: string; name: string | null;
    position: string }>(`SELECT routine_id,
      state #>> '{definition,definition,name}' AS name, position FROM routines
      WHERE silo = $1 ORDER BY routine_id LIMIT 51 OFFSET $2`,
  [silo, after], { deadline: performance.now() + 10_000 });
  const page = result.rows.slice(0, 50);
  /** Select the routine details needed for the review page. */
  function routineRow(row: (typeof page)[number])
  {
    return { routineId: row.routine_id, name: row.name,
      position: Number(row.position) };
  }
  const rows = page.map(routineRow);
  if (!await routine.checkCurrent(performance.now() + 10_000)) {
    throw new Error('Routine projection changed');
  }
  const nextCursor = result.rows.length > 50 ? after + 50 : null;
  return { rows, nextCursor };
}
