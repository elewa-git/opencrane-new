/** @file Keep a review or computer viewer above the page that opened it. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Overlay } from './overlay/overlay';
import { DogEar, PaperSurface } from '../appearance/paper';

/** Project the host’s content and actions into a modal sheet. */
@Component({
  selector: 'oc-modal-sheet',
  imports: [Overlay, DogEar, PaperSurface],
  templateUrl: './overlay-panel.component.html',
  styleUrls: ['./overlay/overlay.css', './modal-sheet.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModalSheetComponent {
  protected readonly foldedCorner = true;
  /** Give a remote computer the larger viewing area. */
  readonly kind = input<'modal' | 'computer'>('modal');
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
