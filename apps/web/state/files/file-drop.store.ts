/** @file Keep the composer highlighted only while a desktop file drag is inside the chat. */

import { computed, signal, type Signal } from '@angular/core';

import { phoneMaxWidth } from '../viewport';

/** Count nested drop targets so moving between child elements preserves the highlight. */
export class FileDropStore
{
  private readonly enabled: Signal<boolean>;
  private readonly wide = signal(globalThis.innerWidth > phoneMaxWidth);
  private readonly depth = signal(0);

  /** Accept files only while both the layout and the current chat allow it. */
  readonly available = computed(this.canDrop.bind(this));

  /** Tell the composer when to announce the drop area and show its outline. */
  readonly active = computed(this.isActive.bind(this));

  /** Follow the workspace permission for this drop target. */
  constructor(enabled: Signal<boolean>)
  {
    this.enabled = enabled;
  }

  /** Start tracking another nested target. */
  enter(): void
  {
    this.depth.set(this.depth() + 1);
  }

  /** Restore the highlight if a browser sends dragover without dragenter. */
  over(): void
  {
    this.depth.set(Math.max(1, this.depth()));
  }

  /** Remove the highlight when the pointer has left the last target. */
  leave(): void
  {
    this.depth.set(Math.max(0, this.depth() - 1));
  }

  /** Cancel the gesture after a drop or loss of focus. */
  reset(): void
  {
    this.depth.set(0);
  }

  /** Start a fresh gesture after any change in layout. */
  resize(width: number): void
  {
    this.wide.set(width > phoneMaxWidth);
    this.reset();
  }

  /** Leave file selection on phone layouts to the Attach button. */
  private canDrop(): boolean
  {
    return this.enabled() && this.wide();
  }

  /** Hide an unfinished drag immediately when the workspace stops accepting files. */
  private isActive(): boolean
  {
    return this.depth() > 0 && this.available();
  }
}
