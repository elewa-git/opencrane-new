import { signal } from '@angular/core';

/** Use the same breakpoint as the settings frame stylesheet. */
const phoneMaxWidth = 700;

/** Keep each visit’s phone menu private to the page which opened it. */
export class PhoneMenuStore
{
  private readonly openValue = signal(false);
  readonly open = this.openValue.asReadonly();

  /** Show the destinations when the person opens the phone menu. */
  show(): void
  {
    this.openValue.set(true);
  }

  /** A second press of the menu button closes an open drawer. */
  toggle(): void
  {
    this.openValue.set(!this.openValue());
  }

  /** Restore the menu button after the person dismisses the menu. */
  close(): void
  {
    this.openValue.set(false);
  }

  /** Keep a phone menu open only while the sidebar is hidden. */
  resized(width = globalThis.innerWidth): void
  {
    if (width > phoneMaxWidth)
      this.close();
  }
}
