/** @file Remember unsent text and the reviewed recipients while a member changes chats. */

import { signal } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { ConversationMode } from '../../list/conversation-list.types';
import type { Colleague, RecipientSelection, ReviewedSnapshot } from '../recipients/recipient-picker.types';
import { newDirectCommandId } from '../requests/command-id';
import { DirectChatSendingStore } from './sending.store';
import type { DirectSendScreen, RecipientSend } from './sending.types';
import { directConversationMode, directDraftKey } from '../transcript';

/** Keep each draft with the recipient or saved conversation the member chose. */
export class DirectDraftStore
{
  private readonly texts = new Map<string, string>();
  private readonly draftValue = signal('');
  private readonly colleagueValue = signal<Colleague | undefined>(undefined);
  private readonly peopleValue = signal<Colleague[]>([]);
  private readonly reviewedValue = signal(false);
  private readonly snapshotValue = signal<ReviewedSnapshot | undefined>(undefined);

  /** Keep edits private until the sender chooses to submit. */
  readonly draft = this.draftValue.asReadonly();
  /** Identify an individual colleague outside a reviewed group. */
  readonly colleague = this.colleagueValue.asReadonly();
  /** Preserve the recipient order shown in the picker. */
  readonly selectedPeople = this.peopleValue.asReadonly();
  /** Require a fresh review when the audience changes. */
  readonly audienceReviewed = this.reviewedValue.asReadonly();
  /** Keep the group's position for Server to check before creating a conversation. */
  readonly groupSnapshot = this.snapshotValue.asReadonly();
  /** Keep the same command identities through a lost reply. */
  readonly sending: DirectChatSendingStore;

  /** Give the sender the live text so a receipt never clears a newer edit. */
  constructor(controls: Omit<DirectSendScreen, 'draft'>)
  {
    const screen = { ...controls, draft: this.draftValue };
    this.sending = new DirectChatSendingStore(screen);
  }

  /** Select one recipient before there is a saved conversation. */
  selectColleague(value: Colleague): void
  {
    this.colleagueValue.set(value);
    this.peopleValue.set([value]);
    this.snapshotValue.set(undefined);
  }

  /** Remove any draft group selection when opening a saved conversation. */
  forConversation(colleague: Colleague | undefined): void
  {
    this.colleagueValue.set(colleague);
    this.peopleValue.set([]);
    this.snapshotValue.set(undefined);
  }

  /** Remove the current recipient and the unsent text from the editor. */
  clearColleague(): void
  {
    this.forConversation(undefined);
    this.changeDraft('');
  }

  /** Commit the recipient picker’s decision and require a review of the new list. */
  selectionChanged(selection: RecipientSelection): void
  {
    this.peopleValue.set(selection.people);
    this.snapshotValue.set(selection.snapshot);
    this.colleagueValue.set(undefined);
    this.reviewedValue.set(false);
  }

  /** Record that the member opened the complete list of recipients. */
  reviewAudience(): void
  {
    this.reviewedValue.set(true);
  }

  /** Clear the earlier send error when the member edits the draft. */
  changeDraft(value: string): void
  {
    this.draftValue.set(value);
    this.sending.clearFailure();
  }

  /** Preserve unsent text only for a known colleague or saved group conversation. */
  remember(conversationId: string, conversation: ChatConversation | undefined): void
  {
    if (!this.colleague() && conversation?.mode !== ConversationMode.Group)
      return;
    this.texts.set(this.key(conversationId), this.draft());
  }

  /** Drop the old recipient key before the page adopts a saved conversation id. */
  forget(conversationId: string): void
  {
    this.texts.delete(this.key(conversationId));
  }

  /** Restore only the text saved under this conversation or recipient. */
  restore(conversationId: string): void
  {
    const emptyDraft = '';
    this.changeDraft(this.texts.get(this.key(conversationId)) ?? emptyDraft);
  }

  /** Keep separate drafts when a colleague also appears in a group conversation. */
  private key(conversationId: string): string
  {
    return directDraftKey(conversationId, this.colleague()?.memberId);
  }

  /** Drop all saved text before the page clears its conversation list. */
  discardSavedDrafts(): void
  {
    this.texts.clear();
  }

  /** Forget the current selection and any audience confirmation on access loss. */
  clearAudience(): void
  {
    this.forConversation(undefined);
    this.reviewedValue.set(false);
  }

  /** Remove the last visible edit when the member loses access. */
  clearText(): void
  {
    this.draftValue.set('');
  }

  /** Keep one creation id with the first message of a new conversation. */
  submitMessage(
    text: string,
    selectedId: string,
    conversation: ChatConversation | undefined,
    memberId: string,
    ready: boolean,
  ): Promise<void>
  {
    const conversationId = selectedId || newDirectCommandId(ConversationMode.Colleague);
    const existingMode = directConversationMode(conversation);
    const recipientSend: RecipientSend = {
      busy: this.sending.busy(), ready,
      recipient: this.colleague(), people: this.selectedPeople(),
      audienceReviewed: this.audienceReviewed(),
      snapshot: this.groupSnapshot(), memberId,
      conversationId, isExisting: Boolean(selectedId),
      ...(existingMode ? { existingMode } : {}), text,
    };
    return this.sending.sendToRecipients(recipientSend);
  }
}
