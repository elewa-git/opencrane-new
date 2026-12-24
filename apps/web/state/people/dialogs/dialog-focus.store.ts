/** @file Keep the keyboard return button separate from a People command or review. */

import { signal } from '@angular/core';

/** Give each dialog a private target for the lifetime of its screen. */
export class DialogFocusStore
{
  private readonly target = signal<HTMLButtonElement | undefined>(undefined);

  /** Let the overlay restore keyboard focus when the dialog closes. */
  readonly opener = this.target.asReadonly();

  /** Keep the previous target if the screen could not open the requested review. */
  rememberIfOpened(button: HTMLButtonElement, opened: boolean): void
  {
    if (opened)
      this.target.set(button);
  }

  /** Release a button that no longer belongs to this screen. */
  clear(): void
  {
    this.target.set(undefined);
  }
}
