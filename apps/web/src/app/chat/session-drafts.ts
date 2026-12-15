import { signal } from '@angular/core';
import { createPendingMessage } from './conversations-data';

type Payment = 'organisation' | 'test' | 'test_sent' | 'plan' | 'refused';
type PlanTurn = { id: string; trial: boolean; state: 'waiting' | 'failed' | 'checked' };

export class SessionDrafts {
  readonly text = signal('');
  readonly submitted = signal('');
  readonly payment = signal<Payment>('organisation');
  readonly planTurn = signal<PlanTurn | undefined>(undefined);
  private readonly saved = new Map<string, { text: string; payment: Payment }>();
  private creationId = '';

  // Only explicit navigation switches drafts. The first send or upload gives
  // the open draft an id without moving its text to another conversation.
  /** Keep the payer with the draft and start a fresh submission attempt on navigation. */
  open(previous: string, next: string): void {
    const text = this.text();
    const payment = this.payment();
    if (text || payment !== 'organisation') {
      this.saved.set(previous, { text, payment });
    }
    const draft = this.saved.get(next);
    this.text.set(draft?.text ?? '');
    this.payment.set(draft?.payment ?? 'organisation');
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

  /** Only an explicit test or a selected plan can use the personal route for the next send. */
  usesChatGptPlan(): boolean {
    const payment = this.payment();
    return payment === 'test' || payment === 'plan';
  }

  /**
   * Remember the submitted text and conversation reference so edits can be distinguished from
   * retries.
   */
  prepare(text: string, selected: string, memoryFree: boolean, attachments: string[]) {
    const created = createPendingMessage(text, selected, this.creationId, memoryFree, attachments);
    if (this.usesChatGptPlan()) {
      created.pending.useChatGptPlan = true;
    }
    this.creationId = created.creationId;
    this.submitted.set(text);
    return created.pending;
  }

  /** Follow a personal reply only in this open chat and keep edits made during the send. */
  confirmed(turnId: string): void {
    const trial = this.payment() === 'test';
    const turn: PlanTurn = { id: turnId, trial, state: 'waiting' };
    this.planTurn.set(this.usesChatGptPlan() ? turn : undefined);
    // A receipt confirms the message. Only Models can confirm that the test succeeded.
    if (trial) {
      this.payment.set('test_sent');
    }
    // Keep edits typed while the original request or a retry was in flight.
    if (this.text() === this.submitted()) this.text.set('');
    this.submitted.set('');
  }

  /** Forget saved drafts and submission references when the workspace loses its private state. */
  clear(): void {
    this.text.set('');
    this.planTurn.set(undefined);
    this.payment.set('organisation');
    this.saved.clear();
    this.creationId = '';
    this.submitted.set('');
  }
}
