/** @file Compose a chat message and report attachment choices to the current conversation. */

// Follows OpenCrane 1's conversation-composer.component.ts; commit 10abd0ef6 (AGPL-3.0-or-later).
// The parent owns the draft and outputs. Native controls handle Enter and Stop instead of PrimeNG.
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { AttachmentMenuStore } from '../../../../../state/conversations/controls/chat-controls.store';
import type { ChatSessionStore } from '../../../../../state/conversations/session/chat-session.store';
import { ChatIconComponent } from '../../../elements/chat/icons/chat-icon.component';
import { outdatedScanWarning } from '../../../../../state/files/file-presentation';
import { UploadStage, type UploadChip } from '../../../../../state/files/uploads/upload-batch.types';

/** Offer the same keyboard and attachment controls in the workspace and direct chat. */
@Component({
  selector: 'oc-chat-composer',
  imports: [ChatIconComponent],
  templateUrl: './chat-composer.component.html',
  styleUrl: './chat-composer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatComposerComponent
{
  /** Show the text currently held by the active conversation. */
  readonly draft = input('');
  /** Describe the kind of message this conversation accepts. */
  readonly placeholder = input('Message your agent…');
  /** Offer Stop while the assistant is working. */
  readonly working = input(false);
  /** Show that the assistant is already being asked to stop. */
  readonly stopping = input(false);
  /** Prevent overlapping sends while a request is unfinished. */
  readonly busy = input(false);
  /** Explain why this conversation cannot accept another message. */
  readonly reason = input('');
  /** Keep an unsent draft visible when editing is disabled. */
  readonly showLockedDraft = input(false);
  /** Offer recovery for the original message while its result is uncertain. */
  readonly queued = input(false);
  /** Apply the controls for a shared assistant conversation. */
  readonly teamSession = input(false);
  /** Hide assistant-only controls in direct messages. */
  readonly directMode = input(false);
  /** Highlight the target while a desktop drag is active. */
  readonly fileDrag = input(false);
  /** Show whether this turn will omit private Memory. */
  readonly memoryFree = input(false);
  /** Render the selected files in their current delivery stages. */
  readonly attachments = input<UploadChip[]>([]);
  protected readonly uploadStage = UploadStage;
  protected readonly outdatedScanWarning = outdatedScanWarning;
  /** Explain which upload or delivery is holding up Send. */
  readonly waitingForFiles = input('');
  /** Block another retry while a transfer is in progress. */
  readonly uploadsInProgress = input(false);
  /** Pass the current text back to the conversation store. */
  readonly draftChange = output<string>();
  /** Ask the conversation to send the latest text and available attachments. */
  readonly submitted = output<string>();
  /** Ask the workspace to stop the active turn. */
  readonly stopped = output<void>();
  /** Send files selected through Attach to the existing upload queue. */
  readonly attached = output<File[]>();
  /** Remove a selection using the original request key. */
  readonly attachmentRemoved = output<string>();
  /** Repeat a failed upload with its existing request key. */
  readonly attachmentRetried = output<string>();
  /** Ask the workspace to omit private Memory from this turn. */
  readonly memoryFreeSelected = output<void>();
  /** Ask the workspace to use its private mode for this turn. */
  readonly privateSelected = output<void>();
  protected readonly attachmentMenu = new AttachmentMenuStore();

  /** Close the attachment menu and return focus to its button. */
  protected closeAttach(): void
  {
    this.attachmentMenu.close();
    const opener = document.getElementById('attach-toggle');
    opener?.focus();
  }

  /** Send selected files to the host and allow the same file to be chosen again. */
  protected choose(event: Event): void
  {
    const input = event.target;
    if (!(input instanceof HTMLInputElement))
      return;
    const files = Array.from(input.files ?? []);
    if (files.length)
      this.attached.emit(files);
    input.value = '';
    this.closeAttach();
  }
  /** Tell the current conversation when the draft text changes. */
  protected change(event: Event): void
  {
    if (event.target instanceof HTMLTextAreaElement)
      this.draftChange.emit(event.target.value);
  }
  /** Handle Escape and Enter without interrupting composition or line breaks. */
  protected keydown(event: KeyboardEvent, text: string): void
  {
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
  protected submit(text: string): void
  {
    const hasContent = Boolean(text.trim() || this.hasReadyFile());
    if (this.working() || this.busy() || this.reason() || this.waitingForFiles() || !hasContent) {
      return;
    }
    this.submitted.emit(text);
  }
  /** Allow a message with ready attachments and no text. */
  protected hasReadyFile(): boolean
  {
    const attachments = this.attachments();
    return attachments.some(isReadyChip);
  }
}

/** Exclude uploads that cannot yet be attached to a message. */
function isReadyChip(chip: UploadChip): boolean
{
  return chip.state === UploadStage.Ready;
}

/** Explain the first condition preventing the member from typing in the selected session. */
export function composerReason(chat: ChatSessionStore, closed: boolean, recipient: boolean): string
{
  if (closed)
    return 'This session is closed. Start a new session to continue.';
  if (chat.setupIssue() && !chat.active())
    return 'Personal chat needs attention.';
  if (chat.computer() === 'recovering')
    return 'Your computer is recovering. Sending is paused until it is ready.';
  if (chat.denied())
    return 'Sign in to send messages.';
  const paymentIssue = chat.assignment.paymentIssue();
  if (paymentIssue && !chat.active()) {
    return paymentIssue;
  }
  if (chat.loading())
    return 'Loading your workspace…';
  if (chat.railUnavailable())
    return 'Reconnect to your computer to start a session.';
  if (!chat.selected() && !recipient)
    return 'Choose your agent to start a session.';
  if (!chat.selectedAssistantId())
    return 'Your personal agent is being prepared.';
  return '';
}
