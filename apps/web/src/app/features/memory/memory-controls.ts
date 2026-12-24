/** @file Interpret native Memory controls and place focus after keyboard or dialog actions. */
import type { MemoryFact } from '@opencrane/protocol-memory-reads/types';
import { MemoryFactKind } from '@opencrane/protocol-memory-reads/values';

/** Give the list and detail view the same label for each saved kind. */
export function factKindLabel(kind: MemoryFact['kind'] | undefined): string
{
  if (kind === MemoryFactKind.Preference)
    return 'Preference';
  return 'Fact';
}

/** Accept changes only from the kind selector. */
export function storeKindFromEvent(event: Event): MemoryFact['kind'] | undefined
{
  const target = event.target;
  if (!(target instanceof HTMLSelectElement))
    return undefined;
  if (target.value === MemoryFactKind.Preference)
    return MemoryFactKind.Preference;
  return MemoryFactKind.Fact;
}

/** Move keyboard focus and selection together between scopes. */
export function scopeKeydown(event: KeyboardEvent): void
{
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
    return;
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.scopes button'));
  const target = event.target;
  if (!(target instanceof HTMLButtonElement))
    return;
  const currentIndex = buttons.indexOf(target);
  if (currentIndex < 0 || buttons.length === 0)
    return;
  event.preventDefault();
  const direction = event.key === 'ArrowRight' ? 1 : -1;
  const nextIndex = (currentIndex + direction + buttons.length) % buttons.length;
  const nextButton = buttons[nextIndex];
  nextButton?.focus();
  nextButton?.click();
}

/** Return focus to the following row or the panel heading. */
export function focusAfterForget(index: number): void {
  const rows = document.querySelectorAll<HTMLButtonElement>('.memory .fact');
  const focusTarget = rows[index] ?? document.querySelector<HTMLElement>('#memory-title');
  focusTarget?.focus();
}
