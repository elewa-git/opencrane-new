/** @file Hold a disputed call’s evidence and check what happened to the admin’s decision. */

import { signal, type Signal } from '@angular/core';
import type { EffectDetail, EffectStatus } from '@opencrane/protocol-models-effects/types';
import { EffectEvidenceKind, EffectState } from '@opencrane/protocol-models-spending/values';
import {
  canRelease, canResolve, normaliseDigest, parseCents, recordedAmounts,
  reasons as effectReasons, validReference,
} from './effect-rules';
import { DrawerReadState, DrawerSubmitState, type ResolutionCommand } from '../spending.types';

/** Wait for a status check or a fresh review before allowing another decision. */
const blockedStates: readonly DrawerSubmitState[] = [
  DrawerSubmitState.Held, DrawerSubmitState.Changed, DrawerSubmitState.Already,
  DrawerSubmitState.Lost, DrawerSubmitState.Pending, DrawerSubmitState.Matching,
  DrawerSubmitState.Settled, DrawerSubmitState.Released,
];

/** Keep the evidence draft local to the drawer. The page owns the pending command. */
export class EffectResolutionStore
{
  private readonly effect: Signal<EffectDetail | undefined>;
  private readonly listEffect: Signal<EffectStatus | undefined>;
  private readonly readState: Signal<DrawerReadState>;
  private readonly submitState: Signal<DrawerSubmitState>;
  private readonly focusFirstInvalidField: () => void;
  private readonly attempted = signal(false);
  private readonly outcomeValue = signal<ResolutionCommand['outcome']>(EffectState.Settled);
  private readonly centsTextValue = signal('');
  private readonly referenceTextValue = signal('');
  private readonly digestTextValue = signal('');
  private readonly checkedNotDispatchedValue = signal(false);

  /** Keep the proposed outcome separate from the last saved decision. */
  readonly outcome = this.outcomeValue.asReadonly();
  /** Keep the amount as typed so the person can correct fractional cents. */
  readonly centsText = this.centsTextValue.asReadonly();
  /** Show the untrimmed reference while editing. */
  readonly referenceText = this.referenceTextValue.asReadonly();
  /** Retain the entered fingerprint until a command needs it. */
  readonly digestText = this.digestTextValue.asReadonly();
  /** Keep the release confirmation local to this review. */
  readonly checkedNotDispatched = this.checkedNotDispatchedValue.asReadonly();

  /** Check the latest call and submission state before constructing a decision. */
  constructor(
    effect: Signal<EffectDetail | undefined>,
    listEffect: Signal<EffectStatus | undefined>,
    readState: Signal<DrawerReadState>,
    submitState: Signal<DrawerSubmitState>,
    focusFirstInvalidField: () => void,
  )
  {
    this.effect = effect;
    this.listEffect = listEffect;
    this.readState = readState;
    this.submitState = submitState;
    this.focusFirstInvalidField = focusFirstInvalidField;
  }

  /** Keep the evidence in place when switching between a charge and an unsent call. */
  changeOutcome(outcome: ResolutionCommand['outcome']): void
  {
    this.outcomeValue.set(outcome);
  }

  /** Keep zero distinct from a missing amount. */
  changeCents(amount: string): void
  {
    this.centsTextValue.set(amount);
  }

  /** Leave surrounding spaces visible until the evidence is submitted. */
  changeReference(reference: string): void
  {
    this.referenceTextValue.set(reference);
  }

  /** Check the fingerprint without rewriting the person's input. */
  changeDigest(digest: string): void
  {
    this.digestTextValue.set(digest);
  }

  /** Require an explicit confirmation before the call can be marked as unsent. */
  confirmNotDispatched(checked: boolean): void
  {
    this.checkedNotDispatchedValue.set(checked);
  }

  /** Require full call details before offering a decision. */
  resolvable(): boolean
  {
    const effect = this.effect();
    return effect !== undefined && canResolve(effect);
  }

  /**
   * Hide the entry form when the last decision still needs checking or has already taken effect.
   */
  formAvailable(): boolean
  {
    return this.resolvable() && !blockedStates.includes(this.submitState());
  }

  /** Keep the selected call identifiable while its detailed evidence is still loading. */
  description(): string
  {
    const effect = this.effect() ?? this.listEffect();
    if (!effect)
      return 'Call details are loading';
    return effect.label;
  }

  /** Offer the option to mark a call unsent only when the evidence permits it. */
  releasable(): boolean
  {
    const effect = this.effect();
    return effect !== undefined && canRelease(effect);
  }

  /** Show each reported amount once even when several observations agree. */
  amounts(): number[]
  {
    const effect = this.effect();
    if (!effect)
      return [];
    return recordedAmounts(effect);
  }

  /** Explain why the selected call appears in the review list. */
  reasons(): string
  {
    const effect = this.effect();
    if (!effect)
      return '';
    const labels = effectReasons(effect);
    return labels.length === 0 ? 'None recorded' : labels.join(', ');
  }

  /** Check whole cents against the reported amount when the admin chooses to record a charge. */
  centsError(): string | undefined
  {
    if (this.outcome() === EffectState.Released)
      return undefined;
    if (!this.attempted() && this.centsText().trim().length === 0)
      return undefined;
    const cents = parseCents(this.centsText());
    if (cents === undefined)
    {
      return 'Enter whole euro cents only, for example 120 for €1.20. Fractions of a cent aren\'t allowed.';
    }
    const amount = this.amounts();
    if (amount.length === 1 && amount[0] !== cents)
    {
      return `The settled amount must match recorded usage: ${amount[0]} cents.`;
    }
    return undefined;
  }

  /** Allow a blank reference while drafting and check its format before submission. */
  referenceError(): string | undefined
  {
    if (!this.attempted() && this.referenceText().trim().length === 0)
      return undefined;
    if (validReference(this.referenceText()))
      return undefined;
    return 'Enter a reference using letters, numbers, underscores or hyphens.';
  }

  /** Require the evidence fingerprint to contain exactly one hexadecimal SHA-256 value. */
  digestError(): string | undefined
  {
    if (!this.attempted() && this.digestText().trim().length === 0)
      return undefined;
    if (normaliseDigest(this.digestText()) !== undefined)
      return undefined;
    return 'Enter a 64 character SHA-256 hash in hexadecimal.';
  }

  /** Block overlapping submissions and retries while the original outcome is unknown. */
  submitAllowed(): boolean
  {
    if (this.readState() === DrawerReadState.Reading || this.submitState() === DrawerSubmitState.Saving
      || this.submitState() === DrawerSubmitState.Lost)
      return false;
    return this.resolvable() && this.outcomeAllowed();
  }

  /** Pair the decision with the evidence and version the admin reviewed. */
  command(): ResolutionCommand | undefined
  {
    this.attempted.set(true);
    const effect = this.effect();
    if (!effect || !this.submitAllowed() || this.submitState() === DrawerSubmitState.Saving)
      return;
    if (!this.fieldsValid())
    {
      this.focusFirstInvalidField();
      return;
    }
    const digest = normaliseDigest(this.digestText());
    const reference = this.referenceText().trim();
    if (!digest || !validReference(reference))
      return;
    let command: ResolutionCommand;
    if (this.outcome() === EffectState.Released)
    {
      command = {
        commandId: crypto.randomUUID(), expectedSequence: effect.sequence, outcome: EffectState.Released,
        settledCents: 0,
        evidence: [{ kind: EffectEvidenceKind.DispatchRecord, reference, digest, notDispatched: true }],
      };
    } else {
      const settledCents = parseCents(this.centsText());
      if (settledCents === undefined)
        return;
      command = {
        commandId: crypto.randomUUID(), expectedSequence: effect.sequence, outcome: EffectState.Settled,
        settledCents,
        evidence: [{ kind: EffectEvidenceKind.ProviderReceipt, reference, digest, amountCents: settledCents }],
      };
    }
    return command;
  }

  /** Distinguish invalid input from an explicit zero charge. */
  parseAmount(): number | undefined
  {
    return parseCents(this.centsText());
  }

  /** Explain the missing confirmation only after an attempted release. */
  notDispatchedError(): string | undefined
  {
    if (this.outcome() !== EffectState.Released || !this.attempted() || this.checkedNotDispatched())
    {
      return undefined;
    }
    return 'Confirm that your record shows this call was never sent.';
  }

  /** Require additional evidence checks before marking a call as unsent. */
  private outcomeAllowed(): boolean
  {
    if (this.outcome() === EffectState.Settled)
      return true;
    return this.releasable();
  }

  /** Require every applicable evidence and amount check to pass together. */
  private fieldsValid(): boolean
  {
    return !this.centsError() && !this.referenceError() && !this.digestError()
      && !this.notDispatchedError();
  }
}
