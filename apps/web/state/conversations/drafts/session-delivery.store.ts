/** @file Keep an assistant message and its file receipts with the visit that submitted them. */

import { computed, signal } from '@angular/core';

import { waitForRead } from '../../connection/reads/read-retry';
import type { WebSocketService } from '../../connection/websocket.service';
import { checkUploadSize } from '../../files/uploads/upload';
import { sessionById } from '../conversations-data';
import { canStartUpload } from '../files/chat-session-upload';
import { ConversationMode } from '../list/conversation-list.types';
import {
  failedChatSend, MessageRefused, postChat, savedChatChange, sendChatMessage,
} from '../requests/chat-session-http';
import { ChatSendFailure, type ChatCommand, type SendFailure } from '../requests/chat-session-http.types';
import type { PendingChatMessage } from '../requests/pending-message.types';
import { hasSavedClose } from '../turns/chat-state';
import type { DeliverySession } from './session-delivery.types';

const creationReads = 50;
const creationReadDelayMs = 200;
const uploadUnavailable = 'Upload unavailable. Retry.';
const noReference = '';

/** Check a lost receipt before repeating a send and discard late work after a change of visit. */
export class SessionDeliveryStore
{
  private readonly session: DeliverySession;
  private readonly socket: Pick<WebSocketService, 'connect'>;
  private readonly refreshList: () => Promise<void>;
  private readonly openCreated: (id: string) => void;
  private readonly sendFailure = signal<SendFailure>(undefined);
  private pending: PendingChatMessage | undefined;

  /** Keep a failed or uncertain send available for another check. */
  readonly queued = computed(this.needsRetry.bind(this));
  /** Check for a saved receipt before offering to send again. */
  readonly messageOutcomeUnknown = computed(this.needsReceipt.bind(this));

  /** Let the workspace own navigation while this store waits for a new conversation. */
  constructor(
    session: DeliverySession,
    socket: Pick<WebSocketService, 'connect'>,
    refreshList: () => Promise<void>,
    openCreated: (id: string) => void,
  )
  {
    this.session = session;
    this.socket = socket;
    this.refreshList = refreshList;
    this.openCreated = openCreated;
  }

  /** Hold both the first submission and a retry in the original conversation. */
  hasPending(): boolean
  {
    return Boolean(this.pending);
  }

  /** Show the original command id while the message awaits confirmation. */
  queuedReference(): string
  {
    return this.pending?.id ?? noReference;
  }

  /** Reuse the original command, payer and file ids on a retry. */
  prepare(text: string, memoryFree: boolean): void
  {
    if (this.pending)
      return;
    const attachments = this.session.uploadBatch.readyIds();
    this.pending = this.session.drafts.prepare(text, this.session.selected(), memoryFree, attachments);
  }

  /** Use the saved receipt if an earlier attempt may already have submitted this message. */
  async deliver(revision: number): Promise<void>
  {
    const command = this.pending;
    if (!command)
      throw new Error('Prepare the message before sending it.');
    await this.ensureConversation(command.conversationId);
    if (revision !== this.session.currentRevision())
      return;
    const confirmed = this.messageOutcomeUnknown() && await savedChatChange(command);
    if (revision !== this.session.currentRevision())
      return;
    if (!confirmed) {
      await sendChatMessage(command);
      if (revision !== this.session.currentRevision())
        return;
    }
    this.session.transcript.submitted(command, this.session.memberId());
    this.session.drafts.confirmed(command.id);
    this.pending = undefined;
    this.socket.connect();
  }

  /** Keep an uncertain send available for checking but release a refused command for editing. */
  failed(error: Error): void
  {
    this.sendFailure.set(failedChatSend(error, this.sendFailure()));
    if (error instanceof MessageRefused) {
      this.pending = undefined;
      this.socket.connect();
    }
  }

  /** Remove the local retry reference after confirmation or loss of access. */
  clear(): void
  {
    this.pending = undefined;
    this.sendFailure.set(undefined);
  }

  /** Link a file to its draft even when the first upload needs to create the conversation. */
  async upload(file?: File, key?: string): Promise<void>
  {
    if (!this.allowedToUpload())
      return;
    const session = this.session;
    const conversation = session.drafts.uploadId(session.selected());
    const batch = session.uploadBatch;
    const pending = batch.start(file, conversation, key);
    if (!pending)
      return;
    const revision = session.currentRevision();
    try {
      checkUploadSize(pending.file);
      await this.ensureConversation(pending.conversation);
      if (revision !== session.currentRevision() || !batch.hasChip(pending.key))
        return;
      if (!session.connected())
        this.socket.connect();
      const receipt = await batch.sendFile(pending);
      if (revision !== session.currentRevision() || !batch.hasChip(pending.key))
        return;
      batch.confirmed(receipt.fileId, receipt.scanWarning);
    } catch (error) {
      if (revision === session.currentRevision()) {
        const message = error instanceof Error ? error.message : uploadUnavailable;
        batch.failed(pending, message);
      }
    } finally {
      if (revision === session.currentRevision())
        batch.finish();
    }
  }

  /** Refuse uploads while another request is pending or the session is no longer available. */
  private allowedToUpload(): boolean
  {
    const session = this.session;
    if (session.setupIssue())
      return false;
    const status = {
      pendingMessage: this.hasPending(),
      uploading: session.uploadBatch.uploading(),
      busy: session.busy(),
      denied: session.denied(),
      closed: hasSavedClose(session.selectedConversation(), session.rows()),
      hasAssistant: Boolean(session.assistantId()),
    };
    return canStartUpload(status);
  }

  /** Wait for a newly created conversation to appear in the member’s checked list. */
  private async ensureConversation(conversationId: string): Promise<void>
  {
    const session = this.session;
    const revision = session.currentRevision();
    const selected = session.selected();
    if (selected && selected !== conversationId)
      throw new Error('Retry belongs to another session');
    if (selected)
      return;

    const command: ChatCommand = {
      id: `create-${conversationId}`,
      conversationId,
      assistantId: session.selectedAssistantId(),
      mode: ConversationMode.Assistant,
    };
    await postChat('/api/conversations', command);
    if (revision !== session.currentRevision())
      return;
    for (let attempt = 1; attempt <= creationReads; attempt++) {
      await this.refreshList();
      if (revision !== session.currentRevision())
        return;
      if (sessionById(session.conversations(), conversationId)) {
        this.openCreated(conversationId);
        return;
      }
      if (attempt === creationReads)
        throw new Error('Creation catch-up timed out');
      await waitForRead(creationReadDelayMs);
    }
  }

  /** Keep a failed message available until a retry or dismissal clears the failure. */
  private needsRetry(): boolean
  {
    return this.sendFailure() !== undefined;
  }

  /** Look for an existing receipt only when the reply may have been lost. */
  private needsReceipt(): boolean
  {
    return this.sendFailure() === ChatSendFailure.Unconfirmed;
  }
}
