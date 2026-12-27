/**
 * @file Decide when a watched tool server is open for calls and when to check it again.
 *
 * A new server starts closed. The watch keeps this state in memory, so a restart closes every
 * server until it has been checked.
 */
import { readToolPolicy } from '@opencrane/tools-review/choices';
import type { Catalogue } from './models/catalogue-watch.model.ts';

/** Treat a server without a saved date as long out of date, so it is checked before use. */
const neverChecked = '1970-01-01T00:00:00.000Z';

/** Update the watch only after the saved evidence is available. */
export function refreshWatchState(state: ReturnType<typeof newWatch>,
  policy: Awaited<ReturnType<typeof readToolPolicy>>, catalogue: Catalogue)
{
  // Bound local freshness by the saved dates, including when another command won the append.
  state.expiresAt = Date.parse(policy.expiresAt ?? neverChecked);
  state.checkedAt = Date.parse(policy.checkedAt ?? neverChecked);
  const receipt = policy.configurationObservation;
  if (policy.driftHeld === true) {
    state.driftHeld = true;
  } else if (receipt && receipt.sourceSequence > state.driftSequence && policy.published &&
      policy.catalogue?.schemaDigest === catalogue.schemaDigest) {
    state.driftHeld = false;
  }
  // Keep freshness separate from drift so refreshing a held server preserves its review.
  state.held = false;
}

/** Record a gap in coverage before renewing an expired catalogue. */
export function expiryNeedsFailure(state: ReturnType<typeof newWatch>,
  invalidated: boolean, changed: boolean)
{
  return !invalidated && !changed && state.expiresAt <= Date.now();
}

/** Prevent calls while review evidence is missing or out of date. */
export function holdWatch(state: ReturnType<typeof newWatch>)
{
  state.held = true;
  state.holdCount += 1;
}

/** Keep new servers unavailable until the first successful check. */
export function newWatch()
{
  return { monitored: true, held: true, holdCount: 0, driftHeld: false, driftSequence: 0,
    checkedAt: 0, expiresAt: 0, nextCheck: 0, failures: 0,
    active: undefined as Promise<void> | undefined,
    controller: undefined as AbortController | undefined };
}

/** Schedule renewal ahead of expiry without starting a busy loop. */
export function refreshAt(state: ReturnType<typeof newWatch>)
{
  const ttlMs = state.expiresAt - state.checkedAt;
  if (ttlMs <= 0) {
    return Date.now() + 1000;
  }
  // Leave most of a short TTL for reading and saving the next capture.
  // Keep the existing margin for longer TTLs.
  const marginMs = Math.min(30_000, ttlMs * 3 / 4);
  return Math.max(Date.now() + 1, state.expiresAt - marginMs);
}
