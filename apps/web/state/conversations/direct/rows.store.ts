/** @file Retain the selected conversation when a new list page omits it. */

import { signal, type Signal } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';

import type { ParticipantChange } from './updates/direct-update.types';
import { fetchDirectConversations, fetchDirectPageAndRequested } from './requests/chat-api';
import { DirectResult, type ConversationPage, type DirectFailure } from './requests/chat-api.types';
import {
  directConversationById, directConversations, directConversationsAfterParticipantEvent,
} from './transcript';

/** Keep the visible list in step with membership changes and the current archive choice. */
export class DirectConversationRowsStore
{
  /** Retain only authorised conversations between list reads. */
  private readonly conversationsValue = signal<ChatConversation[]>([]);
  /** Remember when the first list page did not include every conversation. */
  private readonly listHasMoreValue = signal(false);
  /** Invalidate a list reply if newer live membership changes have already arrived. */
  private participantRevision = 0;
  /** Keep one active list refresh at a time. */
  private listRequest: AbortController | undefined;
  /** Read the current selection again after waiting for a reply. */
  private readonly selectedConversationId: Signal<string>;
  /** Check the page lifetime and current access before publishing any rows. */
  private readonly canReadPage: () => boolean;
  /** Leave access loss and temporary failure handling with the page. */
  private readonly handleReadFailure: (failure: DirectFailure) => void;
  /** Keep unread positions in step with the currently selected row. */
  private readonly markRow: (row: ChatConversation | undefined) => void;

  /** Show the first page plus the selected conversation when it belongs to an older page. */
  readonly conversations = this.conversationsValue.asReadonly();
  /** Tell the screen when to offer the full list. */
  readonly listHasMore = this.listHasMoreValue.asReadonly();

  /** Read through the same access checks as the current page visit. */
  constructor(
    selectedConversationId: Signal<string>,
    canReadPage: () => boolean,
    handleReadFailure: (failure: DirectFailure) => void,
    markRow: (row: ChatConversation | undefined) => void,
  )
  {
    this.selectedConversationId = selectedConversationId;
    this.canReadPage = canReadPage;
    this.handleReadFailure = handleReadFailure;
    this.markRow = markRow;
  }

  /** Find the selection only among the current visible rows. */
  selectedConversation(): ChatConversation | undefined
  {
    return directConversationById(this.conversations(), this.selectedConversationId());
  }

  /** Stop an outstanding list refresh when access or the page visit ends. */
  cancel(): void
  {
    this.listRequest?.abort();
  }

  /** Remove conversation details when the page loses access. */
  clear(): void
  {
    this.conversationsValue.set([]);
  }

  /** Show direct and group conversations from the current page. */
  show(page: ConversationPage): void
  {
    this.conversationsValue.set(directConversations(page.rows));
    this.listHasMoreValue.set(Boolean(page.nextCursor));
  }

  /** Keep a visible saved link even if it is older than the first page. */
  includeRequested(requestedId: string, requestedConversation: ChatConversation): void
  {
    if (!directConversationById(this.conversations(), requestedId))
    {
      this.conversationsValue.set([...this.conversations(), requestedConversation]);
    }
  }

  /** Invalidate a pending refresh before applying the new participant list. */
  applyParticipantEvent(change: ParticipantChange): void
  {
    this.participantRevision += 1;
    const updatedConversations = directConversationsAfterParticipantEvent(
      this.conversations(), this.selectedConversationId(), change);
    this.conversationsValue.set(updatedConversations);
  }

  /** Keep the selected chat and ignore older results after a live membership change. */
  async refresh(): Promise<void>
  {
    if (!this.canReadPage())
      return;
    const participantRevision = this.participantRevision;
    this.listRequest?.abort();
    const request = new AbortController();
    this.listRequest = request;
    const result = await fetchDirectConversations(request.signal);
    if (request.signal.aborted || !this.canReadPage()
      || participantRevision !== this.participantRevision)
      return;
    if (result.kind !== DirectResult.Ok)
    {
      this.handleReadFailure(result.kind);
      return;
    }
    const listed = directConversations(result.value.rows);
    const selected = this.selectedConversation();
    if (selected && !directConversationById(listed, selected.conversationId))
      listed.push(selected);
    this.conversationsValue.set(listed);
    this.listHasMoreValue.set(Boolean(result.value.nextCursor));
    this.markRow(directConversationById(listed, this.selectedConversationId()));
  }

  /** Confirm an archive or read choice only against the same chat and current visit. */
  async reloadArchiveRow(): Promise<ChatConversation | undefined>
  {
    const conversationId = this.selectedConversationId();
    if (!conversationId || !this.canReadPage())
      return undefined;
    const request = new AbortController();
    const result = await fetchDirectPageAndRequested(conversationId, request.signal);
    if (!this.canReadPage() || conversationId !== this.selectedConversationId())
      return undefined;
    if (result.kind === DirectResult.AccessChanged)
    {
      this.handleReadFailure(result.kind);
      return undefined;
    }
    if (result.kind !== DirectResult.Ok || result.value.lookupFailure)
      return undefined;
    const listed = directConversations(result.value.rows);
    const requested = result.value.requested;
    if (requested && !directConversationById(listed, conversationId))
      listed.push(requested);
    this.conversationsValue.set(listed);
    this.listHasMoreValue.set(Boolean(result.value.nextCursor));
    this.markRow(requested);
    return requested;
  }
}
