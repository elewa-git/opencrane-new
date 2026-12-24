/** @file Keep each Memory dialog's keyboard target within the current visit. */
import { afterNextRender, inject, Injector, signal, type AfterRenderRef } from '@angular/core';

/** Create a store in Angular's injection context for each nested dialog. */
export class MemoryFocusStore
{
  private readonly target = signal<HTMLElement | undefined>(undefined);
  private readonly renderOptions = { injector: inject(Injector) };
  private pending: AfterRenderRef | undefined;

  /** Give the overlay a way back to the button that opened it. */
  readonly opener = this.target.asReadonly();

  /** Remember the control used for this opening, including a button inside another dialog. */
  remember(control: HTMLElement): void
  {
    this.target.set(control);
  }

  /** Drop the old button without cancelling a move to the row after a removed fact. */
  closed(): void
  {
    this.target.set(undefined);
  }

  /** Apply only the latest removal's focus request after Angular updates the rows. */
  restoreAfterRender(restore: () => void): void
  {
    this.release();
    this.pending = afterNextRender(restore, this.renderOptions);
  }

  /** Cancel deferred actions when the requester, scope or access changes. */
  release(): void
  {
    this.pending?.destroy();
    this.pending = undefined;
    this.closed();
  }
}
