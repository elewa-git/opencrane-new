/** @file Keep the messages and read position for one visit to a human conversation. */

import { signal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';

import { conversationSubscription, readDirectUpdate } from './updates/direct-update';
import { fetchDirectHistory } from './requests/chat-api';
import { DirectResult, type DirectHistory } from './requests/chat-api.types';
import { ReadState } from '../read-state.types';
import type { DirectHistoryControls } from './page.types';
import { appendDirectMessage, hasDirectMessage, hasNewerLiveMessages } from './transcript';

/** Reconcile one authorised transcript with later updates from its socket. */
export class DirectHistoryStore
{
  /** Ask the page about access, the selected conversation and the pending message. */
  private readonly controls: DirectHistoryControls;
  /** Distinguish a transcript retry from a list failure. */
  private readonly historyStateValue = signal<ReadState>(ReadState.Idle);
  /** Keep the rows authorised for the current join. */
  private readonly messagesValue = signal<ChatRow[]>([]);
  /** Stop history work when the selection changes. */
  private historyRequest: AbortController | undefined;
  /** Resume after the last accepted row. */
  private position = 0;
  /** Ignore updates for an older projection. */
  private generation = 0;
  /** Tell the transcript when the read has settled. */
  readonly historyState = this.historyStateValue.asReadonly();
  /** Show only the accepted transcript and subsequent live rows. */
  readonly messages = this.messagesValue.asReadonly();

  /** Give the page control of access, scrolling and connection timing. */
  constructor(controls: DirectHistoryControls)
  {
    this.controls = controls;
  }

  /** Stop waiting for the previous transcript without clearing confirmed messages. */
  cancel(): void
  {
    this.historyRequest?.abort();
  }

  /** Forget the previous join's position before clearing the visible rows. */
  resetPosition(): void
  {
    this.historyStateValue.set(ReadState.Idle);
    this.position = 0;
    this.generation = 0;
  }

  /** Remove protected rows when the chat closes or access changes. */
  clearRows(): void
  {
    this.messagesValue.set([]);
  }

  /** Check access and the selected chat again before displaying a history response. */
  async load(conversationId: string): Promise<void>
  {
    this.historyRequest?.abort();
    const request = new AbortController();
    this.historyRequest = request;
    this.historyStateValue.set(ReadState.Loading);
    if (!this.controls.recordedMessage())
      this.controls.announceRead('Loading messages…');
    const previousPosition = this.position;
    const result = await fetchDirectHistory(conversationId, request.signal);
    if (request.signal.aborted || !this.controls.canReadPage()
      || conversationId !== this.controls.selectedConversationId())
      return;
    if (result.kind !== DirectResult.Ok)
    {
      this.historyStateValue.set(ReadState.Failed);
      if (result.kind === DirectResult.AccessChanged)
        this.controls.accessChanged();
      else if (!this.controls.recordedMessage())
      {
        this.controls.announceRead('Messages could not be loaded. Try Refresh.');
      }
      return;
    }
    this.applyHistory(conversationId, previousPosition, result.value);
    this.controls.announceRead('Messages loaded.');
  }

  /** Finish the read without undoing a live update received while waiting. */
  private applyHistory(conversationId: string, previousPosition: number,
    feed: DirectHistory): void
  {
    this.historyStateValue.set(ReadState.Ready);
    if (hasNewerLiveMessages(feed, this.messages(), this.generation, previousPosition))
      return;
    this.messagesValue.set(feed.rows);
    this.position = feed.position;
    this.generation = feed.generation;
    this.followAndCheckReceipt();
    this.controls.connect(conversationId);
  }

  /** Resume the current conversation from the last accepted position. */
  subscription(conversationId: string)
  {
    return conversationSubscription(conversationId, this.position, this.generation);
  }

  /** Check live rows against the same generation and sequence as the history read. */
  readUpdate(raw: ServerMessage)
  {
    return readDirectUpdate(raw, this.controls.selectedConversationId(), this.generation,
      this.position);
  }

  /** Add a checked row only after the page has applied any membership change. */
  append(row: ChatRow): void
  {
    this.messagesValue.set(appendDirectMessage(this.messages(), row));
    this.position = row.position;
    this.followAndCheckReceipt();
  }

  /** Keep the saved message notice until its row is part of the visible transcript. */
  private followAndCheckReceipt(): void
  {
    this.controls.followMessages();
    if (hasDirectMessage(this.messages(), this.controls.recordedMessage()))
      this.controls.clearRecordedMessage();
  }
}
