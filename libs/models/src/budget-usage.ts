/**
 * Running settled spending per UTC day and month, for the whole silo, each paying group and each
 * assistant. Budget checks run on every model call, so they read these sums instead of pricing
 * the whole spending history again.
 */
type UsageReservation = {
  time: string;
  settledCents?: number | undefined;
  call: { payingGroupId?: string | undefined; assistantId: string };
};
export type UsageScope = { scope: 'paying_group' | 'assistant'; scopeId: string };
type ReservationUnits<R> = (reservation: R) => bigint;

type UsageSums = {
  counted: number;
  last: unknown;
  periods: Map<string, Map<string, bigint>>;
  // A call whose saved price cannot be rebuilt still refuses every read of its scopes.
  failures: Map<string, unknown>;
};

// Keyed by the list itself, so a filtered or replaced list never reads another list's sums.
const sumsByList = new WeakMap<readonly UsageReservation[], UsageSums>();
const siloKey = 'silo';

/** Name every scope a call counts towards: the silo, its assistant and its paying group. */
function scopeKeys(reservation: UsageReservation) {
  const keys = [siloKey, `assistant:${reservation.call.assistantId}`];
  if (reservation.call.payingGroupId !== undefined) {
    keys.push(`paying_group:${reservation.call.payingGroupId}`);
  }
  return keys;
}

/** Name the scope a reader asks for, matching the names that calls are counted under. */
function scopeKey(scope?: UsageScope) {
  return scope ? `${scope.scope}:${scope.scopeId}` : siloKey;
}

/** Add units to the call's UTC day and month in each scope it counts towards. */
function addUnits(sums: UsageSums, reservation: UsageReservation, units: bigint) {
  // Receipts that arrive late still count towards the original call's day and month.
  const day = reservation.time.slice(0, 10), month = reservation.time.slice(0, 7);
  for (const key of scopeKeys(reservation)) {
    const periods = sums.periods.get(key) ?? new Map<string, bigint>();
    periods.set(day, (periods.get(day) ?? 0n) + units);
    periods.set(month, (periods.get(month) ?? 0n) + units);
    sums.periods.set(key, periods);
  }
}

/**
 * Count one call the way the old walk did: skip unsettled calls, and remember a price that
 * cannot be rebuilt so reads of its scopes fail as before.
 */
function countReservation<R extends UsageReservation>(sums: UsageSums, reservation: R,
  unitsOf: ReservationUnits<R>) {
  if (reservation.settledCents === undefined) return;
  let units: bigint;
  try {
    units = unitsOf(reservation);
  } catch (error) {
    for (const key of scopeKeys(reservation)) {
      if (!sums.failures.has(key)) sums.failures.set(key, error);
    }
    return;
  }
  addUnits(sums, reservation, units);
}

/**
 * Bring the sums up to date with calls appended since the last read. Start again when the list
 * shrank or its counted tail changed, because then the earlier counts no longer describe it.
 */
function currentSums<R extends UsageReservation>(reservations: readonly R[],
  unitsOf: ReservationUnits<R>) {
  let sums = sumsByList.get(reservations);
  const counted = sums?.counted ?? 0;
  if (!sums || reservations.length < counted ||
      (counted > 0 && reservations[counted - 1] !== sums.last)) {
    sums = { counted: 0, last: undefined, periods: new Map(), failures: new Map() };
    sumsByList.set(reservations, sums);
  }
  for (; sums.counted < reservations.length; sums.counted++) {
    countReservation(sums, reservations[sums.counted]!, unitsOf);
  }
  sums.last = reservations.at(-1);
  return sums;
}

/** Return the settled units for the day and month of `now`, for the silo or one scope. */
export function periodSums<R extends UsageReservation>(reservations: readonly R[],
  unitsOf: ReservationUnits<R>, now: Date, scope?: UsageScope) {
  const sums = currentSums(reservations, unitsOf);
  const key = scopeKey(scope);
  if (sums.failures.has(key)) throw sums.failures.get(key);
  const day = now.toISOString().slice(0, 10), month = day.slice(0, 7);
  const periods = sums.periods.get(key);
  return { today: periods?.get(day) ?? 0n, monthly: periods?.get(month) ?? 0n };
}

/**
 * Move a call's settled units by `change` before its saved charge is replaced. Call this before
 * changing the reservation, so calls not yet counted are first counted with their old charge.
 */
export function changeSettledUnits<R extends UsageReservation>(reservations: readonly R[],
  unitsOf: ReservationUnits<R>, reservation: R, change: bigint) {
  if (!sumsByList.has(reservations)) return;
  const sums = currentSums(reservations, unitsOf);
  addUnits(sums, reservation, change);
}
