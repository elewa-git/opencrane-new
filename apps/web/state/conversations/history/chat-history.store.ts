/** @file Combine authorised chat history with messages received during the read. */

import { signal } from '@angular/core';
import {
  chatFeedSchema, chatSubscribeSchema, chatUpdateKind, type ChatRow, type ServerMessage,
} from '@opencrane/protocol';

import { isPrivateFrame } from '../../connection/private-frame';
import { ConnectionState, type WebSocketService } from '../../connection/websocket.service';
import { shortTime } from '../../presentation';
import { toolTransitionAnnouncement } from '../turns/chat-announcement';
import type { ChatHistorySession, HistoryPage } from './chat-history.types';
import { chatError, isChatAccessFailure, readChatTail, ReadFailure, requestChat }
  from '../requests/chat-session-http';
import { applyComputerMessage, updateComputerStatus } from '../progress/chat-session-status';
import type { ChatSessionStopStore } from '../progress/chat-session-stop.store';
import { shouldAnnounceBudgetStop } from '../turns/chat-state';
import { updateSessionSummaries } from '../conversations-data';
import { conversationSubscription } from '../direct/updates/direct-update';
import type { PrivateReplyStore } from '../personal/private-reply.store';

// Ask for the same number of messages on the first read and when scrolling up.
const historyPageSize = 50;
const firstConnection = 'Reconnected at';
const laterConnection = 'Reconnected again at';
const noRecordedTime = '';
const reconnectConfirmation = "You're caught up";

/** Order saved live updates by position before applying the buffer. */
function savedOrder(left: ChatRow, right: ChatRow): number
{
  return left.position - right.position;
}

/** Display temporary messages with no saved position after the confirmed ones. */
function transcriptOrder(left: ChatRow, right: ChatRow): number
{
  const leftPosition = left.position || Infinity;
  const rightPosition = right.position || Infinity;
  return leftPosition - rightPosition;
}

/** Join saved pages and live updates for the current visit to an assistant session. */
export class ChatHistoryStore
{
  private readonly chat: ChatHistorySession;
  private readonly socket: WebSocketService;
  private readonly privateState: PrivateReplyStore;
  private readonly stopState: ChatSessionStopStore;
  private readonly fail: (error: Error) => void;

  private readonly caughtUpValue = signal(false);
  /** True after the current history read and live subscription have both completed. */
  readonly caughtUp = this.caughtUpValue.asReadonly();
  private readonly historyFailureValue = signal(false);
  /** Buffer live rows until a failed history read succeeds. */
  readonly historyFailure = this.historyFailureValue.asReadonly();
  private readonly olderBeforeValue = signal<number | null>(null);
  /** Use the oldest position on screen when requesting earlier messages. */
  readonly olderBefore = this.olderBeforeValue.asReadonly();
  private readonly olderLoadingValue = signal(false);
  /** Allow only one earlier page to load at a time. */
  readonly olderLoading = this.olderLoadingValue.asReadonly();
  private readonly olderFailureValue = signal(false);
  /** Offer Retry when the reader still has access but an earlier page could not load. */
  readonly olderFailure = this.olderFailureValue.asReadonly();
  /** Discard previous positions when Server rebuilds the conversation. */
  private generation = 0;
  /** Resume the feed after the latest saved position. */
  private position = 0;
  private sawReconnecting = false;
  private conversationReady = false;
  private historyLoading = false;
  private historyRun = 0;
  private needsReplacement = false;
  private bufferedRows: ChatRow[] = [];
  private reconnectCount = 0;

  /** Bind this history to the same socket, private reply and Stop request as the session. */
  constructor(
    chat: ChatHistorySession,
    socket: WebSocketService,
    privateState: PrivateReplyStore,
    stopState: ChatSessionStopStore,
    fail: (error: Error) => void,
  )
  {
    this.chat = chat;
    this.socket = socket;
    this.privateState = privateState;
    this.stopState = stopState;
    this.fail = fail;
  }

  /** Clear the previous read and Stop request before switching drafts. */
  switchSession(): void
  {
    this.sawReconnecting = false;
    this.resetHistoryRead();
    this.needsReplacement = false;
    this.stopState.reset();
    this.reconnectCount = 0;
    this.chat.reconnectedAt.set('');
    this.chat.announcement.set('');
  }

  /** Start the next subscription at the beginning of the selected history. */
  resetPosition(): void
  {
    this.position = 0;
    this.generation = 0;
  }

  /** Invalidate outstanding reads before the session clears its read marker. */
  clearDenied(): void
  {
    this.resetPosition();
    this.historyRun += 1;
    this.historyLoading = false;
    this.needsReplacement = false;
    this.olderBeforeValue.set(null);
    this.olderLoadingValue.set(false);
    this.olderFailureValue.set(false);
    this.bufferedRows = [];
    this.caughtUpValue.set(false);
    this.historyFailureValue.set(false);
  }

  /** Disable live row handling before disconnecting a denied session. */
  disconnect(): void
  {
    this.conversationReady = false;
    this.socket.disconnect();
  }

  /** Prepend earlier rows only while the member still has access to the same history. */
  async loadOlder(): Promise<boolean>
  {
    const before = this.olderBefore();
    if (!before || this.olderLoading() || this.chat.denied() || !this.chat.selected())
      return false;
    const revision = this.chat.currentRevision();
    const conversationId = this.chat.selected();
    const generation = this.generation;
    this.olderLoadingValue.set(true);
    this.olderFailureValue.set(false);
    try
    {
      const query = `before=${before}&limit=${historyPageSize}`;
      const path = `/api/conversations/${conversationId}/messages?${query}`;
      const feed = await requestChat(path, chatFeedSchema);
      if (revision !== this.chat.currentRevision() || conversationId !== this.chat.selected())
        return false;
      if (feed.generation !== generation)
      {
        this.needsReplacement = true;
        await this.catchUp(conversationId, revision);
        return false;
      }
      /** Retain live rows that arrived while this page was loading. */
      function prependPage(rows: ChatRow[]): ChatRow[]
      {
        return [...feed.rows, ...rows];
      }
      this.chat.rows.update(prependPage);
      this.olderBeforeValue.set(feed.before ?? null);
      return true;
    }
    catch (error)
    {
      if (revision === this.chat.currentRevision())
      {
        if (error instanceof Error && isChatAccessFailure(error))
        {
          this.chat.clearAfterAccessChange();
        }
        else
        {
          this.olderFailureValue.set(true);
        }
      }
      return false;
    }
    finally
    {
      if (revision === this.chat.currentRevision())
        this.olderLoadingValue.set(false);
    }
  }

  /** Drop the previous membership’s rows before the new join can acknowledge messages. */
  resetForNewJoin(): void
  {
    this.resetHistoryRead();
    this.chat.rows.set([]);
    this.resetPosition();
    this.socket.disconnect();
  }

  /** Discard an outstanding read and any live rows waiting for it. */
  private resetHistoryRead(): void
  {
    this.caughtUpValue.set(false);
    this.conversationReady = false;
    this.historyRun += 1;
    this.historyLoading = false;
    this.historyFailureValue.set(false);
    this.olderBeforeValue.set(null);
    this.olderLoadingValue.set(false);
    this.olderFailureValue.set(false);
    this.bufferedRows = [];
  }

  /** Remove the reconnect notice when the subscription ends. */
  socketClosed(): void
  {
    this.conversationReady = false;
    this.caughtUpValue.set(false);
    this.chat.reconnectedAt.set('');
    const announcement = this.chat.announcement();
    if (announcement.includes(reconnectConfirmation))
      this.chat.announcement.set('');
  }

  /** Follow the selected conversation only when its socket is open. */
  subscribeWhenConnected(): void
  {
    if (this.chat.denied() || !this.chat.selected())
      return;
    const state = this.socket.state();
    if (state === ConnectionState.Reconnecting)
      this.sawReconnecting = true;
    if (state === ConnectionState.Reconnecting || state === ConnectionState.Connecting)
    {
      this.conversationReady = false;
      this.caughtUpValue.set(false);
    }
    if (state !== ConnectionState.Open)
      return;
    const subscription = conversationSubscription(
      this.chat.selected(), this.position, this.generation);
    this.socket.send(subscription);
  }

  /** Read successive pages until the saved history reaches the current live position. */
  async catchUp(id: string, revision: number): Promise<void>
  {
    const run = ++this.historyRun;
    this.historyLoading = true;
    this.caughtUpValue.set(false);
    try
    {
      if (this.needsReplacement || this.position === 0)
      {
        await this.readTail(id, revision, run);
      }
      else
      {
        let more = true;
        while (more)
        {
          const path = `/api/conversations/${id}/messages?since=${this.position}`;
          const feed = await requestChat(path, chatFeedSchema);
          if (!this.isCurrentHistoryRun(revision, run))
            return;
          this.privateState.checkProjection(feed.generation);
          if (this.resetChangedGeneration(feed.generation))
          {
            await this.readTail(id, revision, run);
            break;
          }
          this.generation = feed.generation;
          this.updateComputer(feed);
          for (const row of feed.rows)
            this.apply(row);
          // Keep the saved position when a page contains only hidden records.
          if (feed.rows.length === 0)
            this.position = Math.max(this.position, feed.position);
          more = feed.rows.length > 0 && this.position < feed.position;
        }
      }
      this.historyFailureValue.set(false);
    }
    catch (error)
    {
      if (this.isCurrentHistoryRun(revision, run))
        this.historyFailureValue.set(true);
      throw error;
    }
    finally
    {
      this.endHistoryRun(run, revision);
    }
  }

  /** Check the visit and read number before accepting a page. */
  private isCurrentHistoryRun(revision: number, run: number): boolean
  {
    return revision === this.chat.currentRevision() && run === this.historyRun;
  }

  /** Replace the transcript only if this is still the active history read. */
  private async readTail(id: string, revision: number, run: number): Promise<void>
  {
    const feed = await readChatTail(id, historyPageSize);
    if (!this.isCurrentHistoryRun(revision, run))
      return;
    this.privateState.checkProjection(feed.generation);
    this.chat.rows.set(feed.rows);
    this.position = feed.position;
    this.generation = feed.generation;
    this.olderBeforeValue.set(feed.before ?? null);
    this.updateComputer(feed);
    this.needsReplacement = false;
    for (const row of feed.rows)
    {
      this.privateState.apply(row, false);
      this.stopState.apply(row);
    }
    this.updateSummaries();
  }

  /** Read missing computer fields consistently on both full and incremental pages. */
  private updateComputer(feed: HistoryPage): void
  {
    updateComputerStatus(this.chat.computer, this.chat.announcement, feed.computerState);
    this.chat.dispatcherReady.set(feed.dispatcherReady ?? true);
    this.chat.computerRecovered.set(feed.computerRecovered ?? false);
    this.chat.computerLostAt.set(feed.computerLostAt ?? noRecordedTime);
  }

  /** Refresh list titles and statuses only after the new rows are visible. */
  private updateSummaries(): void
  {
    const summaries = updateSessionSummaries(
      this.chat.conversations(), this.chat.selected(), this.chat.rows(), this.chat.turns());
    this.chat.conversations.set(summaries);
  }

  /** Apply buffered updates only after the newest read succeeds. */
  private endHistoryRun(run: number, revision: number): void
  {
    if (!this.isCurrentHistoryRun(revision, run))
      return;
    this.historyLoading = false;
    if (!this.historyFailure())
      this.finishCatchUp();
  }

  /** Clear positions and buffered updates that belong to a previous projection. */
  private resetChangedGeneration(generation: number): boolean
  {
    if (!this.position || generation === this.generation)
      return false;
    this.position = 0;
    this.chat.rows.set([]);
    this.bufferedRows = [];
    this.olderBeforeValue.set(null);
    return true;
  }

  /** Replay buffered messages before announcing a completed reconnect. */
  private finishCatchUp(): void
  {
    const buffered = this.bufferedRows.sort(savedOrder);
    this.bufferedRows = [];
    for (const row of buffered)
      this.apply(row);
    if (!this.conversationReady || !this.chat.connected())
      return;
    this.caughtUpValue.set(true);
    if (!this.sawReconnecting)
      return;
    this.sawReconnecting = false;
    this.reconnectCount += 1;
    const connectedAt = new Date().toISOString();
    this.chat.reconnectedAt.set(connectedAt);
    const words = this.reconnectCount === 1 ? firstConnection : laterConnection;
    const time = shortTime(connectedAt);
    this.chat.announcement.set(`${words} ${time}. ${reconnectConfirmation}.`);
  }

  /** Apply only public messages for the open conversation while the member has access. */
  receive(message: ServerMessage): void
  {
    if (isPrivateFrame(message) || this.chat.denied() || !this.chat.selected())
      return;
    if (!('topic' in message) || message.topic !== chatSubscribeSchema.shape.topic.value
      || message.conversationId !== this.chat.selected())
      return;
    if (message.type === chatUpdateKind.refused)
      return this.fail(new ReadFailure(403));
    if (message.type === chatUpdateKind.resync)
    {
      this.conversationReady = false;
      this.caughtUpValue.set(false);
      // Keep the checked transcript until every replacement page has arrived.
      this.needsReplacement = true;
      this.bufferedRows = [];
      this.sawReconnecting = true;
      this.socket.disconnect();
      const revision = this.chat.currentRevision();
      void this.reloadAfterResync(this.chat.selected(), revision);
      return;
    }
    this.conversationReady = message.type === chatUpdateKind.ready || this.conversationReady;
    this.generation = message.generation;
    applyComputerMessage(this.chat, message);
    if (message.row)
      this.acceptSocketRow(message.row);
    if (message.type === chatUpdateKind.ready && !this.historyLoading && !this.historyFailure())
      this.finishCatchUp();
  }

  /** Buffer a checked live row until the saved history has finished loading. */
  private acceptSocketRow(row: ChatRow): void
  {
    if (this.historyLoading || this.historyFailure())
      this.bufferedRows.push(row);
    else
      this.receiveRow(row);
  }

  /** Restore the saved history before reconnecting after a missed update. */
  private async reloadAfterResync(id: string, revision: number): Promise<void>
  {
    try
    {
      await this.catchUp(id, revision);
      if (revision === this.chat.currentRevision())
        this.socket.connect();
    }
    catch (error)
    {
      if (revision === this.chat.currentRevision())
        this.fail(chatError.parse(error));
    }
  }

  /** Apply a checked live update before announcing new tool or spending activity. */
  private receiveRow(row: ChatRow): void
  {
    const announceBudgetStop = shouldAnnounceBudgetStop(row, this.chat.turns);
    const added = this.apply(row, this.conversationReady);
    const toolAnnouncement = toolTransitionAnnouncement(
      added, this.conversationReady, row, this.chat.turns());
    if (toolAnnouncement)
      this.chat.announcement.set(toolAnnouncement);
    if (added && announceBudgetStop)
    {
      this.chat.announcement.set(`Spending limit reached · ${shortTime(row.time)}`);
    }
  }

  /** Match a live or saved row to its temporary message before updating the session list. */
  private apply(row: ChatRow, liveStart = false): boolean
  {
    if (row.position <= this.position)
      return false;
    this.privateState.apply(row, liveStart);
    this.position = row.position;
    /** Replace only the pending message with this saved id. */
    function keepOtherRows(existing: ChatRow): boolean
    {
      return existing.id !== row.id;
    }
    /** Place the confirmed row at its saved position without changing the previous page. */
    function addSavedRow(rows: ChatRow[]): ChatRow[]
    {
      const retained = rows.filter(keepOtherRows);
      retained.push(row);
      return retained.sort(transcriptOrder);
    }
    this.chat.rows.update(addSavedRow);
    this.updateSummaries();
    this.stopState.apply(row);
    return true;
  }
}
