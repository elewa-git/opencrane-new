/** @file Tell confirmed absence of routines or connections apart from an incomplete check. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { providerRoutinePresence } from '@opencrane/projections-routines/presence';

/** Keep the checked routine position and generation with its result. */
export async function routineSummary(
  check: PromiseSettledResult<Awaited<ReturnType<typeof providerRoutinePresence>>>, deadline: number,
)
{
  if (check.status === 'rejected') {
    return { status: 'unavailable' as const, version: [] };
  }
  const presence = check.value;
  const version = [presence.position, presence.generation];
  if (!await presence.checkCurrent(deadline))
    return { status: 'unavailable' as const, version };
  return { status: presence.status, version };
}

/** Distinguish a confirmed absence of routines from an incomplete check. */
export function routineAbsence(status: 'absent' | 'unsupported' | 'unavailable', unavailable: Set<string>,
  absenceChecked: boolean)
{
  if (status === 'unsupported') {
    unavailable.add('routine');
    return { status: 'unsupported_history' as const, message: 'Not available yet' };
  }
  if (status === 'unavailable' || !absenceChecked) {
    unavailable.add('routine');
    return { status: 'unavailable' as const, message: 'History could not be checked completely' };
  }
  return { status: 'absent_on_version' as const,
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
    return { status: 'unsupported_history' as const, message: 'Not available yet' };
  }
  if (!absenceChecked) {
    unavailable.add(category);
    return { status: 'unavailable' as const, message: 'History could not be checked completely' };
  }
  const message = 'None possible on this version';
  return { status: 'absent_on_version' as const, message };
}
