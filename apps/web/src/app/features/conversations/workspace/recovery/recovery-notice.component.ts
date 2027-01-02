/** @file Show the workspace notice for a recovering assistant connection. */

import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PresentationState } from '../../../../core/presentation.types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { shortTime } from '../../../../../../state/presentation';

/** Show progress and the last confirmed reply during computer recovery. */
@Component({
  selector: 'oc-recovery-notice',
  imports: [SharedStateComponent],
  templateUrl: './recovery-notice.component.html',
  styleUrl: './recovery-notice.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecoveryNoticeComponent
{
  protected readonly state = PresentationState;
  /** Keep the recovery notice visible during reconnection. */
  readonly recovering = input(false);
  /** Explain that the member can continue on a fresh computer. */
  readonly resumed = input(false);
  /** Identify the latest reply confirmed before the interruption. */
  readonly lastConfirmedAt = input('');
  /** Show when the previous computer became unavailable. */
  readonly computerLostAt = input('');
  protected readonly lostDetail = computed(this.describeLoss.bind(this));
  protected readonly confirmedDetail = computed(this.describeConfirmedTurn.bind(this));

  /** Show when the computer connection was lost if the time is known. */
  private describeLoss(): string
  {
    const value = this.computerLostAt();
    if (!value)
      return '';
    return `Connection to your computer was lost at ${shortTime(value)}.`;
  }

  /** Tell the member when the last confirmed turn ran. */
  private describeConfirmedTurn(): string
  {
    const value = this.lastConfirmedAt();
    if (!value)
      return 'Your earlier conversation is being checked.';
    return `Your last confirmed turn was at ${shortTime(value)}.`;
  }
}
