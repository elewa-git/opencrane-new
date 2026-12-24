/** @file Update the visible list and pending reviews when a fact becomes unreadable. */
import type { MemoryPageFact as PageFact } from '@opencrane/protocol-memory-reads/types';
import { MemoryReadReason } from '@opencrane/protocol-memory-reads/values';

import type { ForgetReview } from './memory-panel.types';

/** Remove forgotten rows and clear any text that can no longer be shown. */
export function withoutHiddenFactText(
  memoryId: string,
  facts: PageFact[],
  reason: string,
): PageFact[]
{
  if (reason === MemoryReadReason.Forgotten) {
    const keep = hasDifferentMemoryId.bind(null, memoryId);
    return facts.filter(keep);
  }
  const clearText = clearFactText.bind(null, memoryId);
  return facts.map(clearText);
}

/** Preserve the row position when protected text is no longer available. */
function clearFactText(memoryId: string, fact: PageFact): PageFact
{
  if (fact.memoryId !== memoryId || 'reason' in fact)
    return fact;
  // Keep the row, but discard text that the server has quarantined or destroyed.
  return { ...fact, text: '' };
}

/** Keep unrelated facts visible after a removal. */
function hasDifferentMemoryId(memoryId: string, fact: PageFact): boolean
{
  return fact.memoryId !== memoryId;
}

/** Remember the position of the removed row for keyboard focus. */
export function factIndex(memoryId: string, facts: PageFact[]): number
{
  const matches = hasMemoryId.bind(null, memoryId);
  return facts.findIndex(matches);
}

/** Locate the fact affected by the current receipt. */
function hasMemoryId(memoryId: string, fact: PageFact): boolean
{
  return fact.memoryId === memoryId;
}

/** Remove only the completed review from the pending list. */
export function withoutForgetTarget<Opener>(
  target: ForgetReview<Opener>,
  targets: ForgetReview<Opener>[],
): ForgetReview<Opener>[]
{
  const keep = isDifferentTarget.bind(null, target);
  return targets.filter(keep);
}

/** Keep separate reviews even when they concern the same fact. */
function isDifferentTarget<Opener>(
  target: ForgetReview<Opener>,
  candidate: ForgetReview<Opener>,
): boolean
{
  return candidate !== target;
}
