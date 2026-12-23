import {
  afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, Injector,
  input, output, signal,
} from '@angular/core';
import type { EffectDetail, EffectStatus } from '@opencrane/protocol';
import { HingeDrawer } from '../../../ui/hinge-drawer';
import {
  canRelease, canResolve, monthPeriod, normaliseDigest, parseCents, recordedAmounts,
  reasons as effectReasons, utcDateTime, validReference,
} from '../../../../../state/models/spending/effect-rules';
import type { ResolutionCommand } from '../../../../../state/models/spending/effect-rules';
import { EffectEvidenceList } from './effect-evidence-list.component';
import { GrainLoader } from '../../../ui/grain-loader';
import { money } from '../../../elements/spending-money';

export type DrawerReadState = 'idle' | 'reading' | 'ready' | 'failed' | 'not_found';
export type DrawerSubmitState = 'idle' | 'saving' | 'pending' | 'invalid' | 'unavailable'
  | 'held' | 'lost' | 'settled' | 'released' | 'matching' | 'already'
  | 'not_recorded' | 'changed';

@Component({
  selector: 'oc-effect-resolution-drawer',
  imports: [HingeDrawer, EffectEvidenceList, GrainLoader],
  templateUrl: './effect-resolution-drawer.component.html',
  styleUrl: './effect-resolution-drawer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EffectResolutionDrawer {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly permitId = input.required<string>();
  readonly listEffect = input<EffectStatus>();
  readonly effect = input<EffectDetail | undefined>();
  readonly readState = input.required<DrawerReadState>();
  readonly submitState = input.required<DrawerSubmitState>();
  readonly message = input.required<string>();
  readonly opener = input<HTMLElement>();
  readonly refresh = output<void>();
  readonly resolve = output<ResolutionCommand>();
  readonly dismissed = output<void>();
  protected readonly outcome = signal<'settled' | 'released'>('settled');
  protected readonly centsText = signal('');
  protected readonly referenceText = signal('');
  protected readonly digestText = signal('');
  protected readonly checkedNotDispatched = signal(false);
  protected readonly attempted = signal(false);
  protected readonly money = money;
  protected readonly utcDateTime = utcDateTime;
  protected readonly monthPeriod = monthPeriod;

  /** Require full call details before offering a decision. */
  protected resolvable(): boolean {
    const effect = this.effect();
    return effect !== undefined && canResolve(effect);
  }

  /**
   * Hide the entry form when the last decision still needs checking or has already taken effect.
   */
  protected formAvailable(): boolean {
    return this.resolvable() && !['held', 'changed', 'already', 'lost', 'pending', 'matching',
      'settled', 'released'].includes(this.submitState());
  }

  /** Keep the selected call identifiable while its detailed evidence is still loading. */
  protected description(): string {
    const effect = this.effect() ?? this.listEffect();
    if (!effect) return 'Call details are loading';
    return effect.label;
  }

  /** Offer the option to mark a call unsent only when the evidence permits it. */
  protected releasable(): boolean {
    const effect = this.effect();
    return effect !== undefined && canRelease(effect);
  }

  /** Show each reported amount once even when several observations agree. */
  protected amounts(): number[] {
    const effect = this.effect();
    if (!effect) return [];
    return recordedAmounts(effect);
  }

  /** Explain why the selected call appears in the review list. */
  protected reasons(): string {
    const effect = this.effect();
    if (!effect) return '';
    const labels = effectReasons(effect);
    return labels.length === 0 ? 'None recorded' : labels.join(', ');
  }

  /** Check whole cents against the reported amount when the admin chooses to record a charge. */
  protected centsError(): string | undefined {
    if (this.outcome() === 'released') return undefined;
    if (!this.attempted() && this.centsText().trim() === '') return undefined;
    const cents = parseCents(this.centsText());
    if (cents === undefined) {
      return 'Enter whole euro cents only, for example 120 for €1.20. Fractions of a cent aren\'t allowed.';
    }
    const amount = this.amounts();
    if (amount.length === 1 && amount[0] !== cents) {
      return `The settled amount must match recorded usage: ${amount[0]} cents.`;
    }
    return undefined;
  }

  /** Allow a blank reference while drafting and check its format before submission. */
  protected referenceError(): string | undefined {
    if (!this.attempted() && this.referenceText().trim() === '') return undefined;
    if (validReference(this.referenceText())) return undefined;
    return 'Enter a reference using letters, numbers, underscores or hyphens.';
  }

  /** Require the evidence fingerprint to contain exactly one hexadecimal SHA-256 value. */
  protected digestError(): string | undefined {
    if (!this.attempted() && this.digestText().trim() === '') return undefined;
    if (normaliseDigest(this.digestText()) !== undefined) return undefined;
    return 'Enter a 64 character SHA-256 hash in hexadecimal.';
  }

  /** Block overlapping submissions and retries while the original outcome is unknown. */
  protected submitAllowed(): boolean {
    if (this.readState() === 'reading' || this.submitState() === 'saving'
      || this.submitState() === 'lost') return false;
    return this.resolvable() && this.outcomeAllowed();
  }

  /** Pair the decision with the evidence and version the admin reviewed. */
  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.attempted.set(true);
    const effect = this.effect();
    if (!effect || !this.submitAllowed() || this.submitState() === 'saving') return;
    if (!this.fieldsValid()) {
      this.focusFirstInvalidField();
      return;
    }
    const digest = normaliseDigest(this.digestText());
    const reference = this.referenceText().trim();
    if (!digest || !validReference(reference)) return;
    let command: ResolutionCommand;
    if (this.outcome() === 'released') {
      command = {
        commandId: crypto.randomUUID(), expectedSequence: effect.sequence, outcome: 'released',
        settledCents: 0,
        evidence: [{ kind: 'dispatch_record', reference, digest, notDispatched: true }],
      };
    } else {
      const settledCents = parseCents(this.centsText());
      if (settledCents === undefined) return;
      command = {
        commandId: crypto.randomUUID(), expectedSequence: effect.sequence, outcome: 'settled',
        settledCents,
        evidence: [{ kind: 'provider_receipt', reference, digest, amountCents: settledCents }],
      };
    }
    this.resolve.emit(command);
  }

  /** Notify the page when the drawer closes so it can keep tracking an unfinished save. */
  protected markClosed(): void {
    this.dismissed.emit();
  }

  /** Distinguish invalid input from an explicit zero charge. */
  protected parseAmount(): number | undefined {
    return parseCents(this.centsText());
  }

  /** Keep the typed amount intact until validation can explain any error. */
  protected setCentsFromEvent(event: Event): void {
    const inputElement = event.target;
    if (inputElement instanceof HTMLInputElement) this.centsText.set(inputElement.value);
  }

  /** Read the evidence reference from either form of text control. */
  protected setReferenceFromEvent(event: Event): void {
    const inputElement = event.target;
    if (inputElement instanceof HTMLInputElement || inputElement instanceof HTMLTextAreaElement) {
      this.referenceText.set(inputElement.value);
    }
  }

  /** Keep the evidence fingerprint as entered until it can be validated. */
  protected setDigestFromEvent(event: Event): void {
    const inputElement = event.target;
    if (inputElement instanceof HTMLInputElement || inputElement instanceof HTMLTextAreaElement) {
      this.digestText.set(inputElement.value);
    }
  }

  /** Record the admin’s explicit confirmation that the call was never sent. */
  protected setNotDispatchedFromEvent(event: Event): void {
    const inputElement = event.target;
    if (inputElement instanceof HTMLInputElement) {
      this.checkedNotDispatched.set(inputElement.checked);
    }
  }

  /** Explain the missing confirmation only after an attempted release. */
  protected notDispatchedError(): string | undefined {
    if (this.outcome() !== 'released' || !this.attempted() || this.checkedNotDispatched()) {
      return undefined;
    }
    return 'Confirm that your record shows this call was never sent.';
  }

  /** Require additional evidence checks before marking a call as unsent. */
  private outcomeAllowed(): boolean {
    if (this.outcome() === 'settled') return true;
    return this.releasable();
  }

  /** Require every applicable evidence and amount check to pass together. */
  private fieldsValid(): boolean {
    return !this.centsError() && !this.referenceError() && !this.digestError()
      && !this.notDispatchedError();
  }

  /** Wait for validation messages to render before moving focus to the first error. */
  private focusFirstInvalidField(): void {
    afterNextRender(() => {
      const invalidField = this.host.nativeElement.querySelector<HTMLElement>(
        '[aria-invalid="true"]',
      );
      invalidField?.focus();
    }, { injector: this.injector });
  }
}
