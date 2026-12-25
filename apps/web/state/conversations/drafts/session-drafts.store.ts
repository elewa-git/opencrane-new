/** @file Retain the draft and payment choice for each conversation during a visit. */

import { computed, signal } from '@angular/core';
import { createPendingMessage } from '../conversations-data';
import { DraftPayment, PlanProgress, type PaymentChoice, type PlanTurn } from './session-drafts.types';

const emptyDraft = '';

/** Keep a pending send separate from edits made while waiting for a reply. */
export class SessionDraftsStore
{
  private readonly textValue = signal(emptyDraft);
  /** Show the current editable draft without exposing a writable signal. */
  readonly text = this.textValue.asReadonly();
  private readonly submittedValue = signal('');
  /** Retain the original text while a pending message might be retried. */
  readonly submitted = this.submittedValue.asReadonly();
  private readonly choice = signal<PaymentChoice>({ payment: DraftPayment.Organisation });
  /** Display the current draft’s payment source. */
  readonly payment = computed(this.currentPayment.bind(this));
  /** Include a checked offer id only when the draft uses a personal plan. */
  readonly offerId = computed(this.chosenOfferId.bind(this));
  private readonly planTurnValue = signal<PlanTurn | undefined>(undefined);
  /** Follow the checked reply for the personal plan offer. */
  readonly planTurn = this.planTurnValue.asReadonly();
  private readonly saved = new Map<string, { text: string; choice: PaymentChoice }>();
  private creationId = '';

  /** Keep an edit or a suggested prompt in the current draft without sending it. */
  edit(text: string): void
  {
    this.textValue.set(text);
  }

  // Only explicit navigation switches drafts. The first send or upload gives
  // the open draft an id without moving its text to another conversation.
  /** Keep the payer with the draft and start a fresh submission attempt on navigation. */
  open(previous: string, next: string): void
  {
    const text = this.text();
    const choice = this.choice();
    if (text || choice.payment !== DraftPayment.Organisation) {
      this.saved.set(previous, { text, choice });
    }
    const draft = this.saved.get(next);
    this.textValue.set(draft?.text ?? emptyDraft);
    this.choice.set(draft?.choice ?? { payment: DraftPayment.Organisation });
    this.saved.delete(next);
    this.planTurnValue.set(undefined);
    this.creationId = '';
    this.submittedValue.set('');
  }

  /** Give uploads made before the first message a stable reference for the new conversation. */
  uploadId(selected: string): string
  {
    if (selected)
      return selected;
    if (!this.creationId)
      this.creationId = crypto.randomUUID();
    return this.creationId;
  }

  /** Stop following a plan reply once its offer is no longer active. */
  clearPlanTurn(): void
  {
    this.planTurnValue.set(undefined);
  }

  /** Update the result of a checked personal plan reply. */
  updatePlanTurn(turn: PlanTurn): void
  {
    this.planTurnValue.set(turn);
  }

  /** Keep the offer shown when the member chose the payer for this draft. */
  choosePayment(choice: PaymentChoice): void
  {
    this.choice.set(choice);
  }

  /** Return the draft to organisation spending without retaining a personal offer. */
  chooseOrganisation(): void
  {
    this.choosePayment({ payment: DraftPayment.Organisation });
  }

  /** Keep the display in sync with the latest explicit choice. */
  private currentPayment()
  {
    return this.choice().payment;
  }

  /** Return an offer only for an explicit test or tested plan choice. */
  private chosenOfferId(): string | undefined
  {
    const choice = this.choice();
    if ('offerId' in choice)
      return choice.offerId;
    return undefined;
  }

  /**
   * Remember the submitted text and conversation reference so edits can be distinguished from
   * retries.
   */
  prepare(text: string, selected: string, memoryFree: boolean, attachments: string[])
  {
    const created = createPendingMessage(text, selected, this.creationId, memoryFree, attachments);
    const offerId = this.offerId();
    if (offerId) {
      created.pending.useChatGptPlan = true;
      created.pending.chatGptPlanOfferId = offerId;
    }
    this.creationId = created.creationId;
    this.submittedValue.set(text);
    return created.pending;
  }

  /** Follow a personal reply only in this open chat and keep edits made during the send. */
  confirmed(turnId: string): void
  {
    const trial = this.payment() === DraftPayment.Trial;
    const turn: PlanTurn = { id: turnId, trial, state: PlanProgress.Waiting };
    this.planTurnValue.set(this.offerId() ? turn : undefined);
    // A receipt confirms the message. Only Models can confirm that the test succeeded.
    if (trial) {
      this.choosePayment({ payment: DraftPayment.TrialSent });
    }
    // Keep edits typed while the original request or a retry was in flight.
    if (this.text() === this.submitted())
      this.textValue.set(emptyDraft);
    this.submittedValue.set('');
  }

  /** Forget saved drafts and submission references when the workspace loses its private state. */
  clear(): void
  {
    this.textValue.set(emptyDraft);
    this.planTurnValue.set(undefined);
    this.chooseOrganisation();
    this.saved.clear();
    this.creationId = '';
    this.submittedValue.set('');
  }
}
