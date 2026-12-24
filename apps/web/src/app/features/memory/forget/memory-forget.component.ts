/** @file Show a removal review and announce the cleanup result without repeating fact text. */
import { ChangeDetectionStrategy, Component, input, output, type OnDestroy } from '@angular/core';
import { MemoryForgetStore } from '../../../../../state/memory/forget/memory-forget.store';
import { ForgetState } from '../../../../../state/memory/forget/memory-forget.types';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import type { ForgetTarget } from './memory-forget.types';

/** Present one review and return its own target with each action. */
@Component({
  selector: 'oc-memory-forget',
  imports: [OverlayPanelComponent],
  templateUrl: './memory-forget.component.html',
  styleUrl: './memory-forget.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemoryForgetComponent implements OnDestroy
{
  /** Identify the exact revision the person is reviewing. */
  readonly target = input.required<ForgetTarget>();
  /** Ask the panel to hide the confirmed fact immediately. */
  readonly accepted = output<ForgetTarget>();
  /** Request the latest version when the reviewed fact has changed. */
  readonly reviewLatest = output<ForgetTarget>();
  /** Discard this review when the dialog closes. */
  readonly closed = output<ForgetTarget>();
  /** Tell the panel that the current visit must end. */
  readonly accessLost = output<ForgetTarget>();

  protected readonly ForgetState = ForgetState;
  private readonly actions = {
    accepted: this.hideReviewedFact.bind(this),
    accessLost: this.clearPanel.bind(this),
  };
  protected readonly store = new MemoryForgetStore(this.actions);

  /** Ignore any confirmation that arrives after the review closes. */
  ngOnDestroy(): void
  {
    this.store.dispose();
  }

  /** Leave the fact unchanged when cancelling before confirmation. */
  protected cancel(): void
  {
    if (this.store.state() === ForgetState.Review)
      this.closed.emit(this.target());
  }

  /** Give the person a readable date for the removal. */
  protected formatDate(): string
  {
    const date = new Date(this.store.forgottenAt());
    if (Number.isNaN(date.getTime()))
      return 'Date unavailable';
    const options: Intl.DateTimeFormatOptions = {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC',
    };
    const formatter = new Intl.DateTimeFormat('en-GB', options);
    return formatter.format(date) + ' UTC';
  }

  /** Restore focus after the panel removes the accepted fact. */
  private hideReviewedFact(): void
  {
    this.accepted.emit(this.target());
  }

  /** Ask the panel to discard private data as soon as access is refused. */
  private clearPanel(): void
  {
    this.accessLost.emit(this.target());
  }
}
