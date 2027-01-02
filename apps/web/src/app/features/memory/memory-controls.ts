/** @file Interpret native Memory controls and place focus after keyboard or dialog actions. */
import type { MemoryFact } from '@opencrane/protocol-memory-reads/types';
import { MemoryFactKind } from '@opencrane/protocol-memory-reads/values';

/** Recognise the browser keys that move between Memory collections. */
const ScopeKey = {
  /** Select the preceding collection. */
  Previous: 'ArrowLeft',
  /** Select the following collection. */
  Next: 'ArrowRight',
} as const;

/** Use the same pin description in the list and the open fact. */
export function factContextLabel(pinned: boolean): string
{
  if (pinned)
    return 'Pinned for initial context; loading is not enabled yet';
  return 'Not pinned';
}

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
  if (event.key !== ScopeKey.Previous && event.key !== ScopeKey.Next)
    return;
  const choices = document.querySelectorAll<HTMLButtonElement>('.scopes button');
  const buttons = Array.from(choices);
  const target = event.target;
  if (!(target instanceof HTMLButtonElement))
    return;
  const currentIndex = buttons.indexOf(target);
  if (currentIndex < 0 || buttons.length === 0)
    return;
  event.preventDefault();
  const direction = event.key === ScopeKey.Next ? 1 : -1;
  const nextIndex = (currentIndex + direction + buttons.length) % buttons.length;
  const nextButton = buttons[nextIndex];
  nextButton?.focus();
  nextButton?.click();
}

/** Return focus to the following row or the panel heading. */
export function focusAfterForget(index: number): void
{
  const rows = document.querySelectorAll<HTMLButtonElement>('.memory .fact');
  const focusTarget = rows[index] ?? document.querySelector<HTMLElement>('#memory-title');
  focusTarget?.focus();
}
