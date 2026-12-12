import { signal } from '@angular/core';
import { createPendingMessage } from './conversations-data';

export class SessionDrafts {
  readonly text = signal('');
  readonly submitted = signal('');
  private readonly saved = new Map<string, string>();
  private creationId = '';

  // Only explicit navigation switches drafts. The first send or upload gives
  // the open draft an id without moving its text to another conversation.
  open(previous: string, next: string): void {
    if (this.text()) this.saved.set(previous, this.text());
    this.text.set(this.saved.get(next) ?? '');
    this.saved.delete(next);
    this.creationId = '';
    this.submitted.set('');
  }

  uploadId(selected: string): string {
    if (selected) return selected;
    if (!this.creationId) this.creationId = crypto.randomUUID();
    return this.creationId;
  }

  prepare(text: string, selected: string, memoryFree: boolean, attachments: string[]) {
    const created = createPendingMessage(text, selected, this.creationId, memoryFree, attachments);
    this.creationId = created.creationId;
    this.submitted.set(text);
    return created.pending;
  }

  confirmed(): void {
    // Keep edits typed while the original request or a retry was in flight.
    if (this.text() === this.submitted()) this.text.set('');
    this.submitted.set('');
  }

  clear(): void {
    this.text.set('');
    this.saved.clear();
    this.creationId = '';
    this.submitted.set('');
  }
}
