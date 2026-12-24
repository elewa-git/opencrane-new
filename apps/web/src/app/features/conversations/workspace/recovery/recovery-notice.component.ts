import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { shortTime } from '../../../../../../state/presentation';

@Component({
  selector: 'oc-recovery-notice',
  imports: [SharedStateComponent],
  templateUrl: './recovery-notice.component.html',
  styleUrl: './recovery-notice.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecoveryNoticeComponent {
  readonly recovering = input(false);
  readonly resumed = input(false);
  readonly lastConfirmedAt = input('');
  readonly computerLostAt = input('');
  protected readonly lostDetail = computed(this.describeLoss.bind(this));
  protected readonly confirmedDetail = computed(this.describeConfirmedTurn.bind(this));

  /** Show when the computer connection was lost if the time is known. */
  private describeLoss(): string {
    const value = this.computerLostAt();
    if (!value) return '';
    return `Connection to your computer was lost at ${shortTime(value)}.`;
  }

  /** Tell the member when the last confirmed turn ran. */
  private describeConfirmedTurn(): string {
    const value = this.lastConfirmedAt();
    if (!value) return 'Your earlier conversation is being checked.';
    return `Your last confirmed turn was at ${shortTime(value)}.`;
  }
}
