/** @file Offer a consistent status message and safe action across Web screens. */

import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { PresentationState } from '../../core/presentation.types';

/** Match each notice to a decorative symbol in the template. */
const StateGlyph = {
  /** Show an empty outline until configuration is available. */
  NotConfigured: PresentationState.NotConfigured,
  /** Mark unfinished work. */
  Dot: 'dot',
  /** Show when the browser is waiting for a reply. */
  Spinner: 'spinner',
  /** Mark a confirmed or ready result. */
  Check: 'check',
  /** Distinguish a failed action from a refusal. */
  Failed: PresentationState.Failed,
  /** Mark an action whose result needs checking. */
  Unknown: PresentationState.Unknown,
  /** Keep the access warning distinct from a connection failure. */
  AccessChanged: PresentationState.AccessChanged,
  /** Show work that can continue later. */
  Paused: PresentationState.Paused,
  /** Mark an action that cannot go ahead. */
  Block: 'block',
  /** Mark a disabled or removed option. */
  Dash: 'dash',
  /** Draw attention to a scheduled or expired action. */
  Clock: 'clock',
} as const;

type StateGlyph = typeof StateGlyph[keyof typeof StateGlyph];

const failedHeading = 'Failed';
const REPEAT_ACTION_WORDS = /\b(?:retry|try\s+again)\b/iu;

const STATE_GLYPHS: Record<PresentationState, StateGlyph> = {
  [PresentationState.NotConfigured]: StateGlyph.NotConfigured,
  [PresentationState.Draft]: StateGlyph.Dot,
  [PresentationState.NeedsInput]: StateGlyph.Dot,
  [PresentationState.Checking]: StateGlyph.Spinner,
  [PresentationState.Applying]: StateGlyph.Spinner,
  [PresentationState.Ready]: StateGlyph.Check,
  [PresentationState.Confirmed]: StateGlyph.Check,
  [PresentationState.Failed]: StateGlyph.Failed,
  [PresentationState.Unknown]: StateGlyph.Unknown,
  [PresentationState.AccessChanged]: StateGlyph.AccessChanged,
  [PresentationState.Paused]: StateGlyph.Paused,
  [PresentationState.Blocked]: StateGlyph.Block,
  [PresentationState.Refused]: StateGlyph.Block,
  [PresentationState.Disabled]: StateGlyph.Dash,
  [PresentationState.Removed]: StateGlyph.Dash,
  [PresentationState.Waiting]: StateGlyph.Clock,
  [PresentationState.Scheduled]: StateGlyph.Clock,
  [PresentationState.Expired]: StateGlyph.Clock,
};

/** Announce a change once and leave recovery decisions with the caller. */
@Component({
  selector: 'oc-shared-state',
  templateUrl: './shared-state.component.html',
  styleUrl: './shared-state.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SharedStateComponent
{
  /** Choose the symbol and actions that fit the latest result. */
  readonly kind = input.required<PresentationState>();
  /** Describe what happened in the context of the current screen. */
  readonly message = input.required<string>();
  /** Explain what the person can check or do next. */
  readonly detail = input<string>();
  /** Offer a specific action when a status check or retry does not apply. */
  readonly actionLabel = input<string>();
  /** Allow a retry only after the caller has ruled out a saved change. */
  readonly safeToRetry = input(false);
  /** Hide the action for examples and read-only messages. */
  readonly showAction = input(true);
  /** Allow the current action to finish before another click. */
  readonly actionBusy = input(false);
  /** Show when the caller last confirmed the result. */
  readonly evidenceAt = input<string>();
  /** Show when the operation takes effect. */
  readonly timestamp = input<string>();
  /** Give a public reference for following up on the change. */
  readonly changeReference = input<string>();
  /** Skip repeated references when the screen already announced them. */
  readonly hideReferenceFromAnnouncement = input(false);
  /** Ask assistive technology to announce this update once. */
  readonly announce = input(false);
  /** Pass the chosen action to the screen that owns the request. */
  readonly action = output<void>();

  protected readonly symbols = StateGlyph;
  protected readonly shownMessage = computed(this.stateMessage.bind(this));
  protected readonly glyph = computed(this.stateGlyph.bind(this));
  protected readonly shownAction = computed(this.actionText.bind(this));
  protected readonly evidenceTime = computed(this.formatEvidenceTime.bind(this));
  protected readonly stateTime = computed(this.formatStateTime.bind(this));

  /** Say that nothing changed only when the caller confirms a safe retry. */
  private stateMessage(): string
  {
    const retryableFailure = this.kind() === PresentationState.Failed && this.safeToRetry();
    if (retryableFailure && this.message() === failedHeading) {
      return 'Failed — nothing changed';
    }
    return this.message();
  }

  /** Give each message the symbol that matches the reported result. */
  private stateGlyph(): StateGlyph
  {
    return STATE_GLYPHS[this.kind()];
  }

  /** Distinguish checking an uncertain result from repeating an operation safely. */
  private actionText(): string | undefined
  {
    if (!this.showAction() && !this.actionBusy())
      return undefined;
    if (this.glyph() === StateGlyph.Spinner)
      return undefined;
    if (this.kind() === PresentationState.Unknown)
      return 'Check status';
    if (this.kind() === PresentationState.Failed) {
      if (this.safeToRetry())
        return 'Try again';
      return undefined;
    }
    const label = this.actionLabel();
    // Offer a retry only when the failure is known to be safe to repeat.
    if (label && REPEAT_ACTION_WORDS.test(label))
      return undefined;
    return label;
  }

  /** Ignore another click while the caller handles the current action. */
  protected runAction(): void
  {
    if (this.actionBusy())
      return;
    this.action.emit();
  }

  /** Show when the result was last checked. */
  private formatEvidenceTime(): string | undefined
  {
    return this.formatTime(this.evidenceAt());
  }

  /** Show when the current state takes effect. */
  private formatStateTime(): string | undefined
  {
    return this.formatTime(this.timestamp());
  }

  /** Show valid times in UTC and leave out missing or invalid values. */
  private formatTime(value: string | undefined): string | undefined
  {
    if (!value)
      return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
      return undefined;
    const options: Intl.DateTimeFormatOptions = {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', hourCycle: 'h23',
    };
    return `${date.toLocaleString('en-GB', options)} UTC`;
  }
}
