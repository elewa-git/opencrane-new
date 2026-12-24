/** @file Keep keyboard focus in the private review dialog and return it after dismissal. */
const nextControlKey = 'Tab';

/** Place the cursor in the draft when editing opens or another version arrives. */
export function focusEdit(): void
{
  focusById('persona-edit');
}

/** Focus the consequences of restarting before the person confirms. */
export function focusRestart(): void
{
  focusById('restart-title');
}

/** Return focus to the control that opened the review dialog. */
export function focusById(id: string | null): void
{
  if (id === null)
    return;
  const control = document.getElementById(id);
  control?.focus();
}

/** Wrap Tab and Shift+Tab so keyboard focus stays inside the open dialog. */
export function keepFocusInDialog(event: KeyboardEvent): void
{
  if (event.key !== nextControlKey)
    return;
  const dialog = event.currentTarget;
  if (!(dialog instanceof HTMLElement))
    return;
  const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
    'button, textarea, [tabindex="0"]'));
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first && last) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last && first) {
    event.preventDefault();
    first.focus();
  }
}
