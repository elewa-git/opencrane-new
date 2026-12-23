import type { PageFact } from '../../../../state/memory/memory-panel-data';
import type { ForgetReview } from '../../../../state/memory/memory-panel.types';

/** Remove forgotten rows and clear any text that can no longer be shown. */
export function withoutHiddenFactText(memoryId: string, facts: PageFact[],
  reason: string): PageFact[] {
  if (reason === 'forgotten') {
    return facts.filter(hasDifferentMemoryId.bind(null, memoryId));
  }
  return facts.map(clearFactText.bind(null, memoryId));
}

/** Preserve the row position when protected text is no longer available. */
function clearFactText(memoryId: string, fact: PageFact): PageFact {
  if (fact.memoryId !== memoryId || 'reason' in fact) return fact;
  // Keep the row, but discard text that the server has quarantined or destroyed.
  return { ...fact, text: '' };
}

/** Keep unrelated facts visible after a removal. */
function hasDifferentMemoryId(memoryId: string, fact: PageFact): boolean {
  return fact.memoryId !== memoryId;
}

/** Remember the position of the removed row for keyboard focus. */
export function factIndex(memoryId: string, facts: PageFact[]): number {
  return facts.findIndex(hasMemoryId.bind(null, memoryId));
}

/** Locate the fact affected by the current receipt. */
function hasMemoryId(memoryId: string, fact: PageFact): boolean {
  return fact.memoryId === memoryId;
}

/** Remove only the completed review from the pending list. */
export function withoutForgetTarget<Opener>(
  target: ForgetReview<Opener>,
  targets: ForgetReview<Opener>[],
): ForgetReview<Opener>[]
{
  return targets.filter(isDifferentTarget.bind(null, target));
}

/** Keep separate reviews even when they concern the same fact. */
function isDifferentTarget<Opener>(
  target: ForgetReview<Opener>,
  candidate: ForgetReview<Opener>,
): boolean
{
  return candidate !== target;
}

/** Return focus to the following row or the panel heading. */
export function focusAfterForget(index: number): void {
  const rows = document.querySelectorAll<HTMLButtonElement>('.memory .fact');
  const focusTarget = rows[index] ?? document.querySelector<HTMLElement>('#memory-title');
  focusTarget?.focus();
}
