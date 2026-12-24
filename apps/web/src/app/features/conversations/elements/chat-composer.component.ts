// Follows OpenCrane 1's conversation-composer.component.ts; commit 10abd0ef6 (AGPL-3.0-or-later).
// The parent owns the draft and outputs. Native controls handle Enter and Stop instead of PrimeNG.
import { AttachmentMenu } from '../../../../../state/conversations/chat-controls.store';
import type { ChatSession } from '../../../../../state/conversations/chat-session';
import { ChatIconComponent } from '../../../elements/chat-icon.component';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { UploadStage, type UploadChip } from '../../../../../state/files/uploads/upload-batch.types';

@Component({ selector: 'oc-chat-composer', imports: [ChatIconComponent], templateUrl: './chat-composer.component.html', styleUrl: './chat-composer.component.css', changeDetection: ChangeDetectionStrategy.OnPush })
export class ChatComposerComponent
{
  readonly draft = input('');
  readonly placeholder = input('Message your agent…');
  readonly working = input(false);
  readonly stopping = input(false);
  readonly busy = input(false);
  readonly reason = input('');
  readonly showLockedDraft = input(false);
  readonly queued = input(false);
  readonly teamSession = input(false);
  readonly directMode = input(false);
  readonly fileDrag = input(false);
  readonly memoryFree = input(false);
  readonly attachments = input<UploadChip[]>([]);
  protected readonly uploadStage = UploadStage;
  readonly waitingForFiles = input('');
  readonly uploadsInProgress = input(false);
  readonly draftChange = output<string>();
  readonly submitted = output<string>();
  readonly stopped = output<void>();
  readonly attached = output<File[]>();
  readonly attachmentRemoved = output<string>();
  readonly attachmentRetried = output<string>();
  readonly memoryFreeSelected = output<void>();
  readonly privateSelected = output<void>();
  protected readonly attachmentMenu = new AttachmentMenu();

  /** Close the attachment menu and return focus to its button. */
  protected closeAttach(): void
  {
    this.attachmentMenu.close();
    document.getElementById('attach-toggle')?.focus();
  }

  /** Send selected files to the host and allow the same file to be chosen again. */
  protected choose(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const files = Array.from(input.files ?? []);
    if (files.length) this.attached.emit(files);
    input.value = ''; this.closeAttach();
  }
  /** Tell the current conversation when the draft text changes. */
  protected change(event: Event): void {
    if (event.target instanceof HTMLTextAreaElement) this.draftChange.emit(event.target.value);
  }
  /** Handle Escape and Enter without interrupting composition or line breaks. */
  protected keydown(event: KeyboardEvent, text: string): void {
    if (event.key === 'Escape') {
      if (this.attachmentMenu.open()) {
        this.closeAttach();
      } else if (this.working()) {
        this.stopped.emit();
      }
    }
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) {
      return;
    }
    event.preventDefault();
    this.submit(text);
  }
  // Use the current field value even before the parent draft has rendered.
  /** Check the latest text and ready files before requesting a send. */
  protected submit(text: string): void {
    const hasContent = Boolean(text.trim() || this.hasReadyFile());
    if (this.working() || this.busy() || this.reason() || this.waitingForFiles() || !hasContent) {
      return;
    }
    this.submitted.emit(text);
  }
  /** Allow a message with ready attachments and no text. */
  protected hasReadyFile(): boolean {
    return this.attachments().some(isReadyChip);
  }
}

/** Exclude uploads that cannot yet be attached to a message. */
function isReadyChip(chip: UploadChip): boolean {
  return chip.state === UploadStage.Ready;
}

/** Explain the first condition preventing the member from typing in the selected session. */
export function composerReason(chat: ChatSession, closed: boolean, recipient: boolean): string {
  if (closed) return 'This session is closed. Start a new session to continue.';
  if (chat.setupIssue() && !chat.active()) return 'Personal chat needs attention.';
  if (chat.computer() === 'recovering') return 'Your computer is recovering. Sending is paused until it is ready.';
  if (chat.denied()) return 'Sign in to send messages.';
  const paymentIssue = chat.assignment.paymentIssue();
  if (paymentIssue && !chat.active()) {
    return paymentIssue;
  }
  if (chat.loading()) return 'Loading your workspace…';
  if (chat.railUnavailable()) return 'Reconnect to your computer to start a session.';
  if (!chat.selected() && !recipient) return 'Choose your agent to start a session.';
  if (!chat.selectedAssistantId()) return 'Your personal agent is being prepared.';
  return '';
}
