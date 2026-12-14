import { signal } from '@angular/core';
import { createPendingMessage } from './conversations-data';

export class SessionDrafts {
  readonly text = signal('');
  readonly submitted = signal('');
  readonly useChatGptPlan = signal(false);
  private readonly saved = new Map<string, { text: string; useChatGptPlan: boolean }>();
  private creationId = '';

  // Only explicit navigation switches drafts. The first send or upload gives
  // the open draft an id without moving its text to another conversation.
  /** Keep the payer with the draft and start a fresh submission attempt on navigation. */
  open(previous: string, next: string): void {
    const text = this.text();
    const useChatGptPlan = this.useChatGptPlan();
    if (text || useChatGptPlan) this.saved.set(previous, { text, useChatGptPlan });
    const draft = this.saved.get(next);
    this.text.set(draft?.text ?? '');
    this.useChatGptPlan.set(draft?.useChatGptPlan ?? false);
    this.saved.delete(next);
    this.creationId = '';
    this.submitted.set('');
  }

  /** Give uploads made before the first message a stable reference for the new conversation. */
  uploadId(selected: string): string {
    if (selected) return selected;
    if (!this.creationId) this.creationId = crypto.randomUUID();
    return this.creationId;
  }

  /**
   * Remember the submitted text and conversation reference so edits can be distinguished from
   * retries.
   */
  prepare(text: string, selected: string, memoryFree: boolean, attachments: string[]) {
    const created = createPendingMessage(text, selected, this.creationId, memoryFree, attachments);
    if (this.useChatGptPlan()) created.pending.useChatGptPlan = true;
    this.creationId = created.creationId;
    this.submitted.set(text);
    return created.pending;
  }

  /** Clear only text that still matches the confirmed message, preserving any newer edits. */
  confirmed(): void {
    // Keep edits typed while the original request or a retry was in flight.
    if (this.text() === this.submitted()) this.text.set('');
    this.submitted.set('');
  }

  /** Forget saved drafts and submission references when the workspace loses its private state. */
  clear(): void {
    this.text.set('');
    this.useChatGptPlan.set(false);
    this.saved.clear();
    this.creationId = '';
    this.submitted.set('');
  }
}
