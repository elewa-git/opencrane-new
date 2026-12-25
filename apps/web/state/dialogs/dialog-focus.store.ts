/** @file Keep each dialog's keyboard target within the current visit. */
import { afterNextRender, inject, Injector, signal, type AfterRenderRef } from '@angular/core';

/**
 * Hand focus to the next browser task once the current event has updated the controls.
 * Return the timer so a closing dialog can cancel its pending opening.
 */
export function scheduleControlFocus(focus: () => void)
{
  return globalThis.setTimeout(focus, 0);
}

/** Create a store in Angular's injection context for each nested dialog. */
export class DialogFocusStore
{
  private readonly target = signal<HTMLElement | undefined>(undefined);
  private readonly renderOptions = { injector: inject(Injector) };
  private pending: AfterRenderRef | undefined;
  private opening: ReturnType<typeof globalThis.setTimeout> | undefined;
  private frame: number | undefined;

  /** Give the overlay a way back to the button that opened it. */
  readonly opener = this.target.asReadonly();

  /** Remember the control used for this opening, including a button inside another dialog. */
  remember(control: HTMLElement): void
  {
    this.target.set(control);
  }

  /** Remember the selected row and cancel any earlier request to open its dialog. */
  openAfterTask(control: HTMLElement, focus: () => void): void
  {
    this.remember(control);
    globalThis.clearTimeout(this.opening);
    this.opening = scheduleControlFocus(focus);
  }

  /** Give the next visible status control focus on the next browser frame. */
  focusOnFrame(focus: () => void): void
  {
    this.frame = globalThis.requestAnimationFrame(focus);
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
    globalThis.clearTimeout(this.opening);
    this.opening = undefined;
    if (this.frame !== undefined)
      globalThis.cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.pending?.destroy();
    this.pending = undefined;
    this.closed();
  }
}
