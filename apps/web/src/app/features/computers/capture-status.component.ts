/** @file Explain a screenshot result and keep keyboard focus during recovery. */

import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';

import { SharedStateComponent } from '../../elements/status/shared-state.component';
import {
  CapturePhase, type CaptureViewModel,
} from '../../../../state/files/screenshots/screenshot-capture.types';

/** Present the same recovery choices in the conversation and the desktop dialog. */
@Component({
  selector: 'oc-capture-status',
  imports: [SharedStateComponent],
  templateUrl: './capture-status.component.html',
  styleUrl: './capture-status.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CaptureStatusComponent
{
  /** Explain what the workspace knows about the latest screenshot. */
  readonly capture = input<CaptureViewModel>();
  /** Show when the workspace is checking the list of saved files. */
  readonly checking = input(false);
  /** Prevent a second request while the workspace is busy. */
  readonly busy = input(false);
  /** Ask assistive technology to announce the updated result. */
  readonly announce = input(false);
  /** Request the action available for this result. */
  readonly action = output<void>();
  /** Ask the workspace to repeat the original command after a status check. */
  readonly repeated = output<void>();

  private readonly region = viewChild.required<ElementRef<HTMLElement>>('region');

  /** Keep focus in the status region when its action button is replaced. */
  protected keepRegionFocus(): void
  {
    const region = this.region().nativeElement;
    region.focus();
  }

  /** Ask the host to handle the current action and keep focus on a safe retry. */
  protected runAction(): void
  {
    const state = this.capture();
    if (state?.kind === CapturePhase.Failed && state.safeToRetry) {
      this.keepRegionFocus();
    }
    this.action.emit();
  }

  /** Hold focus in the region while the host starts another capture. */
  protected repeatCapture(): void
  {
    this.keepRegionFocus();
    this.repeated.emit();
  }
}
