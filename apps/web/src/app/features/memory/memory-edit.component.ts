import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  type OnDestroy,
  type Signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { fromEvent, map, of } from 'rxjs';
import type { MemoryFact } from '@opencrane/protocol-memory-reads/types';
import { MemoryEditStore } from '../../../../state/memory/memory-edit.store';
import { EditState, type EditorContext } from '../../../../state/memory/memory-edit.types';
import type { DetailRead } from '../../../../state/memory/memory-panel-reads.types';
import { ModalSheetComponent } from '../../elements/dialogs/modal-sheet.component';

/** Keep the actions visible above a phone's on-screen keyboard. */
function visibleHeight(): string
{
  return `${window.visualViewport?.height ?? window.innerHeight}px`;
}

/** Stop observing the viewport when the editor leaves the screen. */
function observeHeight(): Signal<string>
{
  const viewport = window.visualViewport;
  const initialValue = visibleHeight();
  const options = { initialValue };
  if (!viewport)
    return toSignal(of(initialValue), options);
  const resized = fromEvent<Event>(viewport, 'resize');
  const height = resized.pipe(map(visibleHeight));
  return toSignal(height, options);
}

@Component({
  selector: 'oc-memory-edit',
  imports: [ModalSheetComponent, DatePipe],
  templateUrl: './memory-edit.component.html',
  styleUrl: './memory-edit.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--oc-sheet-height]': 'viewportHeight()' },
})
export class MemoryEditComponent implements OnDestroy
{
  readonly fact = input.required<MemoryFact>();
  readonly scopeId = input.required<string>();
  readonly enabled = input(false);
  readonly refreshed = output<DetailRead>();
  readonly accessLost = output<void>();
  private readonly context: EditorContext = {
    fact: this.fact,
    scopeId: this.scopeId,
    enabled: this.enabled,
    refreshed: this.refreshed.emit.bind(this.refreshed),
    accessLost: this.accessLost.emit.bind(this.accessLost),
  };
  protected readonly store = new MemoryEditStore(this.context);
  protected readonly EditState = EditState;
  protected readonly viewportHeight = observeHeight();
  protected opener: HTMLElement | undefined;

  /** Clear the editor's private state when the selected detail closes. */
  ngOnDestroy(): void
  {
    this.store.dispose();
  }

  /** Keep the panel's Forget control disabled while the new revision is pending. */
  changePending(): boolean
  {
    return this.store.changePending();
  }

  /** Return focus to the original Edit button when the sheet closes. */
  protected open(event: Event): void
  {
    if (this.store.open() && event.currentTarget instanceof HTMLElement)
      this.opener = event.currentTarget;
  }

  /** Ignore events that did not come from the draft field. */
  protected textChanged(event: Event): void
  {
    if (event.target instanceof HTMLTextAreaElement)
      this.store.changeText(event.target.value);
  }
}
