import { computed, signal } from '@angular/core';
import { createPendingMessage } from '../conversations-data';

type PaymentChoice =
  | { payment: 'organisation' | 'test_sent' | 'refused' }
  | { payment: 'test' | 'plan'; offerId: string };
type PlanTurn = { id: string; trial: boolean; state: 'waiting' | 'failed' | 'checked' };

export class SessionDrafts {
  readonly text = signal('');
  readonly submitted = signal('');
  private readonly choice = signal<PaymentChoice>({ payment: 'organisation' });
  readonly payment = computed(() => this.choice().payment);
  readonly offerId = computed(this.chosenOfferId.bind(this));
  readonly planTurn = signal<PlanTurn | undefined>(undefined);
  private readonly saved = new Map<string, { text: string; choice: PaymentChoice }>();
  private creationId = '';

  /** Keep an edit or a suggested prompt in the current draft without sending it. */
  edit(text: string): void
  {
    this.text.set(text);
  }

  // Only explicit navigation switches drafts. The first send or upload gives
  // the open draft an id without moving its text to another conversation.
  /** Keep the payer with the draft and start a fresh submission attempt on navigation. */
  open(previous: string, next: string): void {
    const text = this.text();
    const choice = this.choice();
    if (text || choice.payment !== 'organisation') {
      this.saved.set(previous, { text, choice });
    }
    const draft = this.saved.get(next);
    this.text.set(draft?.text ?? '');
    this.choice.set(draft?.choice ?? { payment: 'organisation' });
    this.saved.delete(next);
    this.planTurn.set(undefined);
    this.creationId = '';
    this.submitted.set('');
  }

  /** Give uploads made before the first message a stable reference for the new conversation. */
  uploadId(selected: string): string {
    if (selected) return selected;
    if (!this.creationId) this.creationId = crypto.randomUUID();
    return this.creationId;
  }

  /** Keep the offer shown when the member chose the payer for this draft. */
  choosePayment(choice: PaymentChoice): void {
    this.choice.set(choice);
  }

  /** Return an offer only for an explicit test or tested plan choice. */
  private chosenOfferId(): string | undefined {
    const choice = this.choice();
    if ('offerId' in choice) return choice.offerId;
    return undefined;
  }

  /**
   * Remember the submitted text and conversation reference so edits can be distinguished from
   * retries.
   */
  prepare(text: string, selected: string, memoryFree: boolean, attachments: string[]) {
    const created = createPendingMessage(text, selected, this.creationId, memoryFree, attachments);
    const offerId = this.offerId();
    if (offerId) {
      created.pending.useChatGptPlan = true;
      created.pending.chatGptPlanOfferId = offerId;
    }
    this.creationId = created.creationId;
    this.submitted.set(text);
    return created.pending;
  }

  /** Follow a personal reply only in this open chat and keep edits made during the send. */
  confirmed(turnId: string): void {
    const trial = this.payment() === 'test';
    const turn: PlanTurn = { id: turnId, trial, state: 'waiting' };
    this.planTurn.set(this.offerId() ? turn : undefined);
    // A receipt confirms the message. Only Models can confirm that the test succeeded.
    if (trial) {
      this.choosePayment({ payment: 'test_sent' });
    }
    // Keep edits typed while the original request or a retry was in flight.
    if (this.text() === this.submitted()) this.text.set('');
    this.submitted.set('');
  }

  /** Forget saved drafts and submission references when the workspace loses its private state. */
  clear(): void {
    this.text.set('');
    this.planTurn.set(undefined);
    this.choosePayment({ payment: 'organisation' });
    this.saved.clear();
    this.creationId = '';
    this.submitted.set('');
  }
}
