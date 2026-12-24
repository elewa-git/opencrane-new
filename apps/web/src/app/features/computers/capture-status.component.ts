import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { sharedStateKindSchema } from '@opencrane/protocol';

import { SharedStateComponent } from '../../elements/status/shared-state.component';
import type { CaptureViewModel } from '../../../../state/files/screenshots/screenshot-capture.types';

@Component({
  selector: 'oc-capture-status',
  imports: [SharedStateComponent],
  templateUrl: './capture-status.component.html',
  styleUrl: './capture-status.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CaptureStatusComponent {
  readonly capture = input<CaptureViewModel>();
  readonly checking = input(false);
  readonly busy = input(false);
  readonly announce = input(false);
  readonly action = output<void>();
  readonly repeated = output<void>();

  private readonly region = viewChild.required<ElementRef<HTMLElement>>('region');

  /** Keep focus in the status region when its action button is replaced. */
  protected keepRegionFocus(): void {
    this.region().nativeElement.focus();
  }

  /** Ask the host to handle the current action and keep focus on a safe retry. */
  protected runAction(): void {
    const state = this.capture();
    if (state?.kind === sharedStateKindSchema.enum.failed && state.safeToRetry) {
      this.keepRegionFocus();
    }
    this.action.emit();
  }

  /** Hold focus in the region while the host starts another capture. */
  protected repeatCapture(): void {
    this.keepRegionFocus();
    this.repeated.emit();
  }
}
