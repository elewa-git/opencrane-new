/** @file Keep creation and its first message together until the member has a receipt. */

import { computed, signal } from '@angular/core';
import type { Colleague } from '../recipients/recipient-picker.types';
import {
  type DirectSendScreen, type PendingChange, type RecipientSend, SendPhase, SendState,
} from './sending.types';
import { newDirectCommandId } from '../requests/command-id';
import {
  checkDirectChange, createDirectChat, fetchDirectHistory, sendDirectMessage,
} from '../requests/chat-api';
import { ConversationMode } from '../../list/conversation-list.types';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { ChangeState, DirectResult, type DirectFailure } from '../requests/chat-api.types';

const checkingMessage = 'Checking the original change status…';
const unconfirmedMessage = 'We still cannot confirm this change. Check its status again.';
const startingMessage = 'Starting the conversation…';
const audienceReminder = 'Review everyone who will receive this message before sending.';
const savedMessage = 'Saved.';

/** Submit a message or check the outcome of a previous attempt. */
export class DirectChatSendingStore
{
  private readonly pendingValue = signal<PendingChange | undefined>(undefined);
  private readonly failureValue = signal('');
  private readonly recordedMessageValue = signal('');

  /** Keep the original send available until a reply settles it. */
  readonly pending = this.pendingValue.asReadonly();
  /** Explain why the member must change the request or check again. */
  readonly failure = this.failureValue.asReadonly();
  /** Announce the last accepted message without treating it as delivered. */
  readonly recordedMessage = this.recordedMessageValue.asReadonly();
  /** Tell the composer whether another send is possible. */
  readonly state = computed<SendState>(this.currentSendState.bind(this));
  /** Show when the sender is checking a previous request. */
  readonly checking = computed(this.isStatusChecking.bind(this));
  /** Hold new submissions while creation or sending is still in progress. */
  readonly busy = computed(this.isBusy.bind(this));

  private readonly screen: DirectSendScreen;

  /** Keep the composer and its access callbacks with the current screen. */
  constructor(screen: DirectSendScreen)
  {
    this.screen = screen;
  }

  /** Clear a refusal when a new draft replaces the original message. */
  clearFailure(): void
  {
    this.failureValue.set('');
  }

  /** Remove the saved message notice when the page no longer needs it. */
  clearRecordedMessage(): void
  {
    this.recordedMessageValue.set('');
  }

  /** Discard an unfinished send before another conversation can use it. */
  reset(): void
  {
    this.pendingValue.set(undefined);
    this.failureValue.set('');
    this.recordedMessageValue.set('');
  }

  /** Look up the original change without sending it again. */
  async checkStatus(): Promise<void>
  {
    const pending = this.pending();
    if (!pending || pending.state === ChangeState.Applying || pending.checking)
      return;
    const checking = { ...pending, checking: true };
    this.pendingValue.set(checking);
    this.screen.status.set(checkingMessage);
    if (pending.phase === SendPhase.Access) {
      await this.checkApplyingAccess(checking);
      return;
    }
    const result = await checkDirectChange(
      pending.conversationId, pending.commandId, this.screen.signal,
    );
    if (!this.isPending(checking))
      return;
    const checked = { ...checking, checking: false };
    this.pendingValue.set(checked);
    // A create with no server record gets the same refusal as a guessed conversation id.
    if (pending.phase === SendPhase.Creating && 'status' in result && result.status === 403) {
      this.markNoRecord(checked);
      return;
    }
    if (result.kind === DirectResult.NotFound) {
      this.markNoRecord(checked);
      return;
    }
    if (result.kind === DirectResult.AccessChanged) {
      this.screen.accessChanged();
      return;
    }
    if (result.kind !== DirectResult.Ok) {
      this.screen.status.set(unconfirmedMessage);
      return;
    }
    const expectedType = pending.phase === SendPhase.Creating ? ConversationEvent.Created : ConversationEvent.Posted;
    if (result.value.type !== expectedType) {
      this.screen.status.set(unconfirmedMessage);
      return;
    }
    await this.confirmPending(checked);
  }

  /** Reuse the same request after Server confirms the command is missing. */
  async retryPending(): Promise<void>
  {
    const pending = this.pending();
    if (!pending || pending.state !== ChangeState.Missing || pending.checking)
      return;
    const applying: PendingChange = { ...pending, state: ChangeState.Applying };
    this.pendingValue.set(applying);
    if (applying.phase === SendPhase.Access) {
      await this.finishCreation(applying);
      return;
    }
    await this.sendPending(applying);
  }

  /** Keep the command available for a deliberate retry. */
  private markNoRecord(pending: PendingChange): void
  {
    const missing: PendingChange = { ...pending, state: ChangeState.Missing, checking: false };
    this.pendingValue.set(missing);
    this.screen.status.set(this.unknownMessage());
  }


  /** Explain which step remains unconfirmed and how the sender can check it. */
  unknownMessage(): string
  {
    const pending = this.pending();
    if (pending?.phase === SendPhase.Access) {
      if (pending.state === ChangeState.Missing) {
        return 'Permissions are ready. Your message has not been sent. Send again to continue.';
      }
      if (pending.issue !== DirectResult.Applying) {
        return 'Could not check the new chat’s permissions. Your message is kept. Check status again.';
      }
      return 'Permissions are still being applied. Your message is kept. Check status to try again.';
    }
    if (pending?.state === ChangeState.Missing) {
      if (pending.phase === SendPhase.Creating) {
        return 'The chat was not created: no record is available. Your message is kept. Try again.';
      }
      return 'No record of this message yet. It may still arrive.';
    }
    if (pending?.phase === SendPhase.Creating) {
      return "We couldn't tell whether the conversation started. Check its status before sending again.";
    }
    return "We couldn't tell whether the message was recorded. Check its status before sending again.";
  }

  /** Explain which part of a saved change is still reaching the screen. */
  applyingMessage(): string
  {
    if (this.pending()?.phase === SendPhase.Posting)
      return 'Sending message…';
    return startingMessage;
  }


  /** Keep the direct chat request and first message together until confirmed. */
  async createConversation(
    conversationId: string, colleagueId: string, text: string,
  ): Promise<void>
  {
    const pending: PendingChange = {
      phase: SendPhase.Creating, state: ChangeState.Applying, checking: false,
      commandId: newDirectCommandId('create'), messageId: newDirectCommandId('message'),
      conversationId, text, colleagueId,
    };
    this.pendingValue.set(pending);
    this.failureValue.set('');
    await this.sendPending(pending);
  }

  /** Capture the reviewed people and group position before requesting creation. */
  async createGroupConversation(
    conversationId: string,
    participantIds: string[],
    text: string,
    groupId?: string,
    groupSnapshotPosition?: number,
  ): Promise<void>
  {
    const pending: PendingChange = {
      phase: SendPhase.Creating, state: ChangeState.Applying, checking: false,
      commandId: newDirectCommandId('create'), messageId: newDirectCommandId('message'),
      conversationId, text, colleagueId: '', participantIds,
      ...(groupId ? { groupId } : {}),
      ...(groupSnapshotPosition === undefined ? {} : { groupSnapshotPosition }),
    };
    this.pendingValue.set(pending);
    this.failureValue.set('');
    await this.sendPending(pending);
  }

  /** Require a ready screen and the relevant audience review before sending. */
  async sendToRecipients(input: RecipientSend): Promise<void>
  {
    if (input.busy || !input.ready || !input.text.trim())
      return;
    if (requiresAudienceReview(input)) {
      this.screen.status.set(audienceReminder);
      return;
    }
    if (input.isExisting) {
      await this.sendToExistingConversation(input);
      return;
    }
    if (!input.recipient && input.people.length === 0)
      return;
    await this.createConversationForRecipients(input);
  }

  /** Use the selected chat without asking Server to create it again. */
  private async sendToExistingConversation(input: RecipientSend): Promise<void>
  {
    if (input.recipient) {
      await this.postMessage(input.conversationId, input.text, input.recipient.memberId);
      return;
    }
    if (input.existingMode === ConversationMode.Group) {
      await this.postMessage(input.conversationId, input.text, '');
    }
  }

  /** Choose a direct or group request from the reviewed recipients. */
  private async createConversationForRecipients(input: RecipientSend): Promise<void>
  {
    const participantIds = uniqueMemberIds(input.memberId, input.people);
    if (participantIds.length > 97)
      return;
    if (input.snapshot || input.people.length > 1) {
      await this.createGroupConversation(
        input.conversationId,
        participantIds,
        input.text,
        input.snapshot?.groupId,
        input.snapshot?.position,
      );
      return;
    }
    if (input.recipient) {
      await this.createConversation(input.conversationId, input.recipient.memberId, input.text);
    }
  }

  /** Keep a stable command id and text while the sender waits for a receipt. */
  async postMessage(
    conversationId: string, text: string, colleagueId: string,
  ): Promise<void>
  {
    const commandId = newDirectCommandId('message');
    const pending: PendingChange = {
      phase: SendPhase.Posting, state: ChangeState.Applying, checking: false,
      commandId, messageId: commandId, conversationId, text, colleagueId,
    };
    this.pendingValue.set(pending);
    this.failureValue.set('');
    await this.sendPending(pending);
  }

  /** Send the current step and ignore late responses after a reset. */
  private async sendPending(pending: PendingChange): Promise<void>
  {
    this.screen.status.set(this.applyingMessage());
    let result: Awaited<ReturnType<typeof createDirectChat>>;
    if (pending.phase === SendPhase.Creating) {
      const body = this.creationBody(pending);
      result = await createDirectChat(body, this.screen.signal);
    } else {
      result = await this.sendWithAccessRetry(pending);
    }
    if (!this.isPending(pending))
      return;
    if (result.kind === DirectResult.Ok) {
      await this.confirmPending(pending);
      return;
    }
    this.handleWriteFailure(result.kind, pending);
  }

  /** Rebuild the original creation request from the stored choices. */
  private creationBody(pending: PendingChange)
  {
    if (pending.participantIds) {
      return {
        id: pending.commandId,
        conversationId: pending.conversationId,
        mode: ConversationMode.Group,
        participantIds: pending.participantIds,
        ...(pending.groupId ? { groupId: pending.groupId } : {}),
        ...(pending.groupSnapshotPosition === undefined ? {}
          : { groupSnapshotPosition: pending.groupSnapshotPosition }),
      };
    }
    return {
      id: pending.commandId, conversationId: pending.conversationId,
      mode: ConversationMode.Colleague, colleagueId: pending.colleagueId,
    };
  }

  /** Continue after creation or finish a confirmed message without clearing a newer draft. */
  private async confirmPending(pending: PendingChange): Promise<void>
  {
    if (pending.phase === SendPhase.Creating) {
      const applying: PendingChange = { ...pending, phase: SendPhase.Access, state: ChangeState.Applying };
      // Keep this record and its text until the first message itself has a receipt.
      this.pendingValue.set(applying);
      this.screen.created(pending.conversationId);
      await this.finishCreation(applying);
      return;
    }
    // Keep an edit that arrived after submission; it was not part of this command.
    if (this.screen.draft() === pending.text)
      this.screen.draft.set('');
    this.pendingValue.set(undefined);
    this.failureValue.set('');
    this.recordedMessageValue.set(pending.commandId);
    this.screen.status.set(savedMessage);
    await this.screen.confirmed(pending.conversationId);
  }

  /** Check whether a saved conversation can now accept its first message. */
  private async checkApplyingAccess(pending: PendingChange): Promise<void>
  {
    const result = await fetchDirectHistory(pending.conversationId, this.screen.signal);
    if (!this.isPending(pending))
      return;
    if (result.kind !== DirectResult.Ok) {
      this.handleWriteFailure(result.kind, pending);
      return;
    }
    const ready: PendingChange = { ...pending, state: ChangeState.Missing, checking: false };
    this.pendingValue.set(ready);
    this.screen.status.set(this.unknownMessage());
  }

  /** Check access to the new conversation before sending the saved text. */
  private async finishCreation(pending: PendingChange): Promise<void>
  {
    this.screen.status.set(startingMessage);
    const ready = await fetchDirectHistory(pending.conversationId, this.screen.signal);
    if (!this.isPending(pending))
      return;
    if (ready.kind !== DirectResult.Ok) {
      this.handleWriteFailure(ready.kind, pending);
      return;
    }
    // Use this read only to check permissions. Load the transcript after the send receipt.
    const sending: PendingChange = {
      ...pending, phase: SendPhase.Posting, state: ChangeState.Applying, checking: false,
      commandId: pending.messageId,
    };
    this.pendingValue.set(sending);
    await this.sendPending(sending);
  }

  /** Repeat the same message only while its permission is being applied. */
  private async sendWithAccessRetry(pending: PendingChange)
  {
    const delays = [100, 200, 400, 800, 1600, 1600];
    const body = { id: pending.commandId, text: pending.text };
    for (const delay of delays) {
      const result = await sendDirectMessage(pending.conversationId, body, this.screen.signal);
      if (result.kind !== DirectResult.Applying || !this.isPending(pending))
        return result;
      await this.waitForRetry(delay);
    }
    return { kind: DirectResult.Applying };
  }

  /** Pause before another attempt to send under the new permission. */
  private async waitForRetry(delay: number): Promise<void>
  {
    /** Release the next check once its delay has elapsed. */
    function wait(resolve: () => void): void
    {
      setTimeout(resolve, delay);
    }
    await new Promise<void>(wait);
  }

  /** Stop work when the request has been replaced or the screen has closed. */
  private isPending(pending: PendingChange): boolean
  {
    return !this.screen.signal.aborted && this.pending() === pending;
  }

  /** Clear lost access and preserve a command whose outcome remains uncertain. */
  private handleWriteFailure(kind: DirectFailure, pending: PendingChange): void
  {
    if (kind === DirectResult.AccessChanged || (kind === DirectResult.Refused && pending.phase === SendPhase.Access)) {
      this.screen.accessChanged();
      return;
    }
    if (kind === DirectResult.Unavailable || kind === DirectResult.Applying) {
      let phase = pending.phase;
      if (kind === DirectResult.Applying)
        phase = SendPhase.Access;
      const unconfirmed: PendingChange = { ...pending, phase, state: ChangeState.Unconfirmed, checking: false, issue: kind };
      this.pendingValue.set(unconfirmed);
      this.screen.status.set(this.unknownMessage());
      return;
    }
    this.pendingValue.set(undefined);
    this.failureValue.set(this.failureMessage(kind, pending));
    this.screen.status.set(this.failure());
  }


  /** Tell the sender how to recover from a refused change. */
  private failureMessage(kind: DirectFailure, pending: PendingChange): string
  {
    if (kind === DirectResult.Conflict) {
      return 'Group membership changed. Choose the group again to review its current members.';
    }
    if (kind === DirectResult.Refused)
      return 'You cannot send this message to that person.';
    if (kind === DirectResult.Invalid)
      return 'The message could not be accepted.';
    return `The change was not completed. Reference: ${pending.commandId}.`;
  }


  /** Show the current stage of the pending request to the composer. */
  private currentSendState(): SendState
  {
    const pending = this.pending();
    if (pending?.state === ChangeState.Applying)
      return SendState.Applying;
    if (pending)
      return SendState.Unconfirmed;
    if (this.failure())
      return SendState.Failed;
    return SendState.Idle;
  }

  /** Keep the status control busy only while the saved command is being checked. */
  private isStatusChecking(): boolean
  {
    return this.pending()?.checking ?? false;
  }

  /** Prevent overlapping sends while the current change is unsettled. */
  private isBusy(): boolean
  {
    return Boolean(this.pending());
  }


}

/** Ask the sender to review a larger group before creating its conversation. */
function requiresAudienceReview(input: RecipientSend): boolean
{
  return !input.isExisting && input.people.length > 3 && !input.audienceReviewed;
}

/** Include the sender once when checking the final participant limit. */
function uniqueMemberIds(memberId: string, people: Colleague[]): string[]
{
  const participantIds = [memberId];
  for (const person of people) participantIds.push(person.memberId);
  return [...new Set(participantIds)];
}
