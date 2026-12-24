/** @file Route the keyboard shortcuts for finding and opening a workspace session. */

import { Directive, output } from '@angular/core';

// Keep keyboard shortcuts in step with the hints in the session menu.
/** Start an empty personal draft. */
const newSessionKey = 'n';
/** Offer the alternate draft shortcut when Shift is held. */
const alternateSessionKey = 'a';
/** Open the session picker. */
const findSessionKey = 'k';

/** Handle shortcuts across the workspace without taking them from an open dialog. */
@Directive({
  selector: '[ocSessionShortcuts]',
  host: { '(document:keydown)': 'shortcut($event)' },
})
export class SessionShortcuts
{
  /** Ask the workspace to open a draft if the session list is ready. */
  readonly draftRequested = output<void>();
  /** Ask the workspace to open its existing search dialog. */
  readonly findRequested = output<void>();

  /** Leave open dialogs in control of keyboard shortcuts. */
  protected shortcut(event: KeyboardEvent): void
  {
    if (document.querySelector('dialog[open]'))
      return;
    if (!event.metaKey && !event.ctrlKey)
      return;
    const key = event.key.toLowerCase();
    if (key === newSessionKey || (event.shiftKey && key === alternateSessionKey)) {
      event.preventDefault();
      this.draftRequested.emit();
    }
    if (key === findSessionKey) {
      event.preventDefault();
      this.findRequested.emit();
    }
  }
}
