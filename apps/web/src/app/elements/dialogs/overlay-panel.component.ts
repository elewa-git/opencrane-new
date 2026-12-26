/** @file Keep one set of dialog controls for side drawers and modal sheets. */

import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output } from '@angular/core';
import { DogEar, PaperSurface } from '../appearance/paper';
import { Overlay } from './overlay/overlay';

/** Keep the selector and the check for the sheet's folded corner together. */
const sheetSelector = 'oc-modal-sheet';

/** Allow a computer viewer to use the whole sheet. */
const SheetKind = {
  Standard: 'modal',
  Computer: 'computer',
} as const;

type SheetKind = typeof SheetKind[keyof typeof SheetKind];

/** Pass the same body, footer and dismissal events through both panel layouts. */
@Component({
  selector: 'oc-hinge-drawer, ' + sheetSelector,
  imports: [Overlay, DogEar, PaperSurface],
  templateUrl: './overlay-panel.component.html',
  styleUrl: './overlay-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverlayPanelComponent
{
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly isSheet = this.element.nativeElement.matches(sheetSelector);
  protected readonly computer = SheetKind.Computer;

  /** Give a remote computer the larger viewing area within a sheet. */
  readonly kind = input<SheetKind>(SheetKind.Standard);
  /** Show the panel while its page asks for it. */
  readonly open = input(false);
  /** Label the dialog and give keyboard focus a starting point. */
  readonly title = input.required<string>();
  /** Explain the action when the title alone is insufficient. */
  readonly description = input('');
  /** Use this back action, or a close button if the label is empty. */
  readonly backLabel = input('Back');
  /** Keep the panel open while an action must finish. */
  readonly dismissDisabled = input(false);
  /** Return keyboard focus here when the panel closes, if the control is still visible. */
  readonly returnFocusTo = input<HTMLElement>();
  /** Tell the host to clear its open state after dismissal. */
  readonly closed = output<void>();
}
