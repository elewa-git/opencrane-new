import { signal } from '@angular/core';
import type { ApprovalDrawerState } from './approval-cards.types';

/** Remember the approval and the original button until the details have closed. */
export class ApprovalDrawerStore
{
  private readonly selection = signal<ApprovalDrawerState | undefined>(undefined);

  readonly current = this.selection.asReadonly();

  /** Keep the original button so cancelling can return focus to it. */
  open(approvalId: string, opener: HTMLElement): void
  {
    this.selection.set({ approvalId, opener, open: true });
  }

  /** Wait for the folded card to render before closing the drawer. */
  finish(drawer: ApprovalDrawerState, result: HTMLElement | null): void
  {
    if (!result)
    {
      this.selection.set({ ...drawer });
      return;
    }

    this.selection.set({ ...drawer, open: false, returnFocusTo: result });
  }

  /** Release the saved element as soon as focus can return. */
  clear(): void
  {
    this.selection.set(undefined);
  }
}
