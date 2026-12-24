import { signal } from '@angular/core';

/** Keep each expandable tool row and attachment menu independent. */
export class Disclosure
{
  private readonly openValue = signal(false);
  readonly open = this.openValue.asReadonly();

  /** A second press hides the details for this control only. */
  toggle(): void
  {
    this.openValue.set(!this.openValue());
  }

  /** Let Escape and file selection dismiss the same menu. */
  close(): void
  {
    this.openValue.set(false);
  }
}

/** Keep the explanation in the composer after its menu closes. */
export class AttachmentMenu extends Disclosure
{
  private readonly unavailableValue = signal(false);
  readonly unavailable = this.unavailableValue.asReadonly();

  /** Explain why the person cannot attach a file from the workspace yet. */
  explainUnavailable(): void
  {
    this.unavailableValue.set(true);
  }
}

/** Load the member's budget only after the first request to see usage. */
export class UsageDialog
{
  private readonly openValue = signal(false);
  private readonly activatedValue = signal(false);
  readonly open = this.openValue.asReadonly();
  readonly activated = this.activatedValue.asReadonly();

  /** Start the live budget feed before showing the dialog. */
  show(): void
  {
    this.activatedValue.set(true);
    this.openValue.set(true);
  }

  /** Hide the dialog while keeping the ring up to date. */
  close(): void
  {
    this.openValue.set(false);
  }
}
