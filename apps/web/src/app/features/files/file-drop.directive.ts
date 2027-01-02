/** @file Forward accepted files to the composer and keep dropped files from replacing the chat. */

import { Directive, ElementRef, inject, input, output } from '@angular/core';

import { FileDropStore } from '../../../../state/files/file-drop.store';

/** Connect the chat drop area and the browser’s document events to one drag gesture. */
@Directive({
  selector: '[ocFileDrop]',
  exportAs: 'ocFileDrop',
  host: {
    '(dragenter)': 'enter($event)',
    '(dragover)': 'over($event)',
    '(dragleave)': 'leave()',
    '(drop)': 'drop($event)',
    '(document:dragover)': 'outside($event)',
    '(document:drop)': 'preventFileNavigation($event)',
    '(document:dragend)': 'reset()',
    '(window:blur)': 'reset()',
    '(window:resize)': 'resize()',
  },
})
export class FileDrop
{
  /** Let the workspace disable drops when uploads are unavailable. */
  readonly enabled = input(false, { alias: 'ocFileDrop' });
  /** Pass the selected files to the same upload queue as the Attach button. */
  readonly filesDropped = output<File[]>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly store = new FileDropStore(this.enabled);

  /** Expose the active drag to the composer without giving it control of the gesture. */
  readonly active = this.store.active;

  /** Count child targets so moving across them keeps the drop area visible. */
  protected enter(event: DragEvent): void
  {
    if (!this.accepts(event))
      return;
    event.preventDefault();
    this.store.enter();
  }

  /** Advertise a copy when the current target can receive files. */
  protected over(event: DragEvent): void
  {
    if (!this.accepts(event))
      return;
    event.preventDefault();
    if (event.dataTransfer)
      event.dataTransfer.dropEffect = 'copy';
    this.store.over();
  }

  /** Clear the highlight after leaving the last nested target. */
  protected leave(): void
  {
    this.store.leave();
  }

  /** Give accepted files to the composer without opening them in the browser. */
  protected drop(event: DragEvent): void
  {
    const accepted = this.accepts(event);
    this.preventFileNavigation(event);
    if (!accepted || !event.dataTransfer)
      return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0)
      this.filesDropped.emit(files);
  }

  /** Cancel the drop indicator when the pointer leaves the active area. */
  protected outside(event: DragEvent): void
  {
    if (!hasFiles(event))
      return;
    event.preventDefault();
    const target = event.target;
    if (!this.accepts(event) || !(target instanceof Node)
      || !this.element.nativeElement.contains(target)) {
      if (event.dataTransfer)
        event.dataTransfer.dropEffect = 'none';
      this.reset();
    }
  }

  /** Keep a file dropped elsewhere from replacing the current page. */
  protected preventFileNavigation(event: DragEvent): void
  {
    if (hasFiles(event))
      event.preventDefault();
    this.reset();
  }

  /** Clear all drag state when the gesture ends or focus moves away. */
  protected reset(): void
  {
    this.store.reset();
  }

  /** Check the display width again and cancel the old drop target. */
  protected resize(): void
  {
    this.store.resize(globalThis.innerWidth);
  }

  /** Accept file drops only on a wide screen with uploads enabled. */
  private accepts(event: DragEvent): boolean
  {
    return this.store.available() && hasFiles(event);
  }
}

/** Distinguish files from dragged links or selected text. */
function hasFiles(event: DragEvent): boolean
{
  const types = event.dataTransfer?.types ?? [];
  const formats = Array.from(types);
  return formats.includes('Files');
}
