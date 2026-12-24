import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { PresentationState } from '../../../../state/presentation';
export type { PresentationState } from '../../../../state/presentation';

type StateGlyph = 'not_configured' | 'dot' | 'spinner' | 'check' | 'failed'
  | 'unknown' | 'access_changed' | 'paused' | 'block' | 'dash' | 'clock';

const REPEAT_ACTION_WORDS = /\b(?:retry|try\s+again)\b/iu;

const STATE_GLYPHS: Record<PresentationState, StateGlyph> = {
  not_configured: 'not_configured',
  draft: 'dot',
  needs_input: 'dot',
  checking: 'spinner',
  applying: 'spinner',
  ready: 'check',
  confirmed: 'check',
  failed: 'failed',
  unknown: 'unknown',
  access_changed: 'access_changed',
  paused: 'paused',
  blocked: 'block',
  refused: 'block',
  disabled: 'dash',
  removed: 'dash',
  waiting: 'clock',
  scheduled: 'clock',
  expired: 'clock',
};

@Component({
  selector: 'oc-shared-state',
  templateUrl: './shared-state.component.html',
  styleUrl: './shared-state.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SharedStateComponent {
  readonly kind = input.required<PresentationState>();
  readonly message = input.required<string>();
  readonly detail = input<string>();
  readonly actionLabel = input<string>();
  readonly safeToRetry = input(false);
  readonly showAction = input(true);
  readonly actionBusy = input(false);
  readonly evidenceAt = input<string>();
  readonly timestamp = input<string>();
  readonly changeReference = input<string>();
  readonly hideReferenceFromAnnouncement = input(false);
  // Do not announce repeated rows. The surrounding operation usually announces them.
  readonly announce = input(false);
  readonly action = output<void>();

  protected readonly shownMessage = computed(this.stateMessage.bind(this));
  protected readonly glyph = computed(this.stateGlyph.bind(this));
  protected readonly shownAction = computed(this.actionText.bind(this));
  protected readonly evidenceTime = computed(this.formatEvidenceTime.bind(this));
  protected readonly stateTime = computed(this.formatStateTime.bind(this));

  /** Say that nothing changed only when the caller confirms a safe retry. */
  private stateMessage(): string {
    if (this.kind() === 'failed' && this.safeToRetry() && this.message() === 'Failed') {
      return 'Failed — nothing changed';
    }
    return this.message();
  }

  /** Give each message the symbol that matches the reported result. */
  private stateGlyph(): StateGlyph {
    return STATE_GLYPHS[this.kind()];
  }

  /** Distinguish checking an uncertain result from repeating an operation safely. */
  private actionText(): string | undefined {
    if (!this.showAction() && !this.actionBusy()) return undefined;
    if (this.glyph() === 'spinner') return undefined;
    if (this.kind() === 'unknown') return 'Check status';
    if (this.kind() === 'failed') {
      if (this.safeToRetry()) return 'Try again';
      return undefined;
    }
    const label = this.actionLabel();
    // Offer a retry only when the failure is known to be safe to repeat.
    if (label && REPEAT_ACTION_WORDS.test(label)) return undefined;
    return label;
  }

  /** Ignore another click while the caller handles the current action. */
  protected runAction(): void {
    if (this.actionBusy()) return;
    this.action.emit();
  }

  /** Show when the result was last checked. */
  private formatEvidenceTime(): string | undefined {
    return this.formatTime(this.evidenceAt());
  }

  /** Show when the current state takes effect. */
  private formatStateTime(): string | undefined {
    return this.formatTime(this.timestamp());
  }

  /** Show valid times in UTC and leave out missing or invalid values. */
  private formatTime(value: string | undefined): string | undefined {
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return undefined;
    const options: Intl.DateTimeFormatOptions = {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', hourCycle: 'h23',
    };
    return `${date.toLocaleString('en-GB', options)} UTC`;
  }
}
