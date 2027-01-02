/** @file Tell confirmed absence of routines or connections apart from an incomplete check. */
import { categoryNames } from '@opencrane/projections-people-members/inventory-categories';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  RoutinePresenceStatus, type providerRoutinePresence,
} from '@opencrane/projections-routines/presence';
import { HistoryStatus } from '@opencrane/protocol-people-inventory/review';

/** Add the review's own failure to what the routine table can report. */
type RoutineCheck = typeof RoutinePresenceStatus[keyof typeof RoutinePresenceStatus]
  | typeof HistoryStatus.Unavailable;

/** Keep the checked routine position and generation with its result. */
export async function routineSummary(
  check: PromiseSettledResult<Awaited<ReturnType<typeof providerRoutinePresence>>>, deadline: number,
)
{
  if ('reason' in check) {
    return { status: HistoryStatus.Unavailable, version: [] };
  }
  const presence = check.value;
  const version = [presence.position, presence.generation];
  if (!await presence.checkCurrent(deadline))
    return { status: HistoryStatus.Unavailable, version };
  return { status: presence.status, version };
}

/** Distinguish a confirmed absence of routines from an incomplete check. */
export function routineAbsence(status: RoutineCheck, unavailable: Set<string>,
  absenceChecked: boolean)
{
  if (status === RoutinePresenceStatus.Unsupported) {
    unavailable.add(categoryNames.Routine);
    return { status: HistoryStatus.Unsupported, message: 'Not available yet' };
  }
  if (status === HistoryStatus.Unavailable || !absenceChecked) {
    unavailable.add(categoryNames.Routine);
    return { status: HistoryStatus.Unavailable, message: 'History could not be checked completely' };
  }
  return { status: HistoryStatus.Absent,
    message: 'Routines are not available on this version' };
}

/** Do not infer absence from unsupported records or an incomplete review. */
export function versionAbsence(rows: StoredEvent[], category: string, unavailable: Set<string>,
  absenceChecked: boolean)
{
  for (const row of rows) {
    if (!row.event.type.startsWith(`${category}.`))
      continue;
    unavailable.add(category);
    return { status: HistoryStatus.Unsupported, message: 'Not available yet' };
  }
  if (!absenceChecked) {
    unavailable.add(category);
    return { status: HistoryStatus.Unavailable, message: 'History could not be checked completely' };
  }
  const message = 'None possible on this version';
  return { status: HistoryStatus.Absent, message };
}
