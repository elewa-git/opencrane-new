/** @file Coordinate one visit to direct chat and release protected data when access ends. */

import { signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import type { ChatConversation } from '@opencrane/protocol/chat';
import type { ServerMessage } from '@opencrane/protocol/messages';

import { type WebSocketStore } from '../../connection/websocket.store';
import { ConnectionState } from '../../connection/websocket.types';
import { CloseReviewStore } from '../controls/close-review.store';
import { DirectUpdateKind, ParticipantEvent, type ParticipantChange } from './updates/direct-update.types';
import { ReadMarkerStore } from '../history/read-marker.store';
import type { Colleague } from './recipients/recipient-picker.types';
import { DirectChatArchiveStore } from './archive/archive.store';
import { fetchChatContext, fetchDirectPageAndRequested } from './requests/chat-api';
import { ConversationMode } from '../list/conversation-list.types';
import { ConversationLookup, DirectResult, type DirectFailure } from './requests/chat-api.types';
import { ChildReviewStore } from './review/child-review.store';
import { DirectChatColleaguesStore } from './participants/colleagues.store';
import { DirectDraftStore } from './sending/draft.store';
import { DirectHistoryStore } from './history.store';
import { ReadState } from '../read-state.types';
import { PageState, type DirectHistoryControls, type DirectPageView } from './page.types';
import { DirectChatParticipantsStore } from './participants/participants.store';
import { DirectConversationRowsStore } from './rows.store';
import { directConversationById } from './transcript';

/** Keep access, selection and incoming messages together for one visit to direct chat. */
export class DirectPageStore
{
  /** Discard late identity and conversation replies after leaving the page. */
  private readonly lifetime = new AbortController();
  /** Leave keyboard focus, scrolling and the address with the current screen. */
  private readonly view: DirectPageView;
  /** Track the active visit separately from its individual requests. */
  private readonly pageStateValue = signal<PageState>(PageState.Loading);
  /** Prevent a second refresh while a request for the page is active. */
  private readonly refreshingValue = signal(false);
  /** Keep the list visible during subsequent refreshes. */
  private readonly listStateValue = signal<ReadState>(ReadState.Loading);
  /** Close the mobile menu when the member selects a chat or loses access. */
  private readonly navigationOpenValue = signal(false);
  /** Preserve the colleague query when refreshing the directory. */
  private readonly colleagueQueryValue = signal('');
  /** Match late replies and live updates to this conversation. */
  private readonly selectedConversationIdValue = signal('');
  /** Share a single announcement with the sender so a refresh cannot hide a receipt. */
  private readonly statusTextValue = signal('Loading direct conversations…');
  /** Offer a retry for the current page failure. */
  private readonly pageErrorValue = signal('');

  /** Show a separate screen after access changes. */
  readonly pageState = this.pageStateValue.asReadonly();
  /** Indicate whether a refresh is already running. */
  readonly refreshing = this.refreshingValue.asReadonly();
  /** Distinguish an empty page from a pending or failed list. */
  readonly listState = this.listStateValue.asReadonly();
  /** Show the mobile navigation when requested. */
  readonly navigationOpen = this.navigationOpenValue.asReadonly();
  /** Keep the search input in step with the current results. */
  readonly colleagueQuery = this.colleagueQueryValue.asReadonly();
  /** Identify the chat currently on screen. */
  readonly selectedConversationId = this.selectedConversationIdValue.asReadonly();
  /** Announce the latest request or incoming message. */
  readonly statusText = this.statusTextValue.asReadonly();
  /** Display the current page failure beside the refresh control. */
  readonly pageError = this.pageErrorValue.asReadonly();

  /** Keep directory requests inside this visit. */
  readonly people = new DirectChatColleaguesStore(
    this.canReadPage.bind(this), this.clearAfterAccessChange.bind(this));
  /** Reconcile pending refreshes with live membership changes. */
  readonly list = new DirectConversationRowsStore(
    this.selectedConversationId, this.canReadPage.bind(this),
    this.handleReadFailure.bind(this), this.markRow.bind(this));
  /** Retain unsent text for each recipient during the visit. */
  readonly drafts = new DirectDraftStore(this.sendScreen());
  /** Share the sender used by the current draft. */
  readonly sending = this.drafts.sending;
  /** Start work only after the member reviews the group and payer. */
  readonly childReview: ChildReviewStore;
  /** Use the current selection for each group change. */
  readonly participantManager = new DirectChatParticipantsStore(
    this.selectedConversationId, this.people.rows,
    this.canReadPage.bind(this), this.refreshParticipantColleagues.bind(this),
    this.clearAfterAccessChange.bind(this));
  /** Confirm archive choices against the selected chat. */
  readonly archive = new DirectChatArchiveStore(
    this.selectedConversationId, this.canReadPage.bind(this),
    this.list.reloadArchiveRow.bind(this.list), this.clearAfterAccessChange.bind(this));
  /** Recheck the original command when a close reply goes missing. */
  readonly closeReview = new CloseReviewStore(
    this.load.bind(this), this.clearAfterAccessChange.bind(this));
  /** Mark only messages that the screen has shown to the member. */
  private readonly readMarker = new ReadMarkerStore(
    this.selectedConversationId, this.canReadPage.bind(this),
    this.list.reloadArchiveRow.bind(this.list), this.clearAfterAccessChange.bind(this));

  /** Keep the selected chat’s history and event position together. */
  private readonly history: DirectHistoryStore;
  /** Show only messages accepted for the current selection. */
  readonly messages: DirectHistoryStore['messages'];
  /** Distinguish a pending transcript from an empty chat. */
  readonly historyState: DirectHistoryStore['historyState'];
  /** Listen on the socket provided for this screen. */
  private readonly socket: WebSocketStore;
  /** Show retries using the state of this visit's socket. */
  readonly connectionState: WebSocketStore['state'];
  /** Indicate when the current socket needs a new subscription. */
  private subscribed = false;
  /** Stop receiving messages when the member leaves. */
  private readonly subscription: Subscription;
  /** Clear protected data after a session or policy refusal. */
  private readonly accessLossSubscription: Subscription;
  /** Resume from saved history after a temporary interruption. */
  private readonly socketCloseSubscription: Subscription;
  /** Require a fresh history read before subscribing again. */
  private historyNeedsCatchUp = false;
  /** Match incoming membership changes to the current member. */
  private memberId = '';
  /** Match a socket subscription to the conversation whose history was loaded. */
  private socketConversationId = '';
  /** Distinguish a return to a group from its abandoned selection. */
  private selectionRevision = 0;
  /** Keep the previous page available when only the refresh failed. */
  private hasLoadedData = false;

  /** Bind each socket notification to this visit until the screen closes. */
  constructor(view: DirectPageView, socket: WebSocketStore)
  {
    this.view = view;
    this.socket = socket;
    this.connectionState = socket.state;
    this.childReview = new ChildReviewStore(this.clearAfterAccessChange.bind(this), view.clearChildOpener);
    const controls: DirectHistoryControls = {
      selectedConversationId: this.selectedConversationId,
      recordedMessage: this.sending.recordedMessage,
      clearRecordedMessage: this.sending.clearRecordedMessage.bind(this.sending),
      canReadPage: this.canReadPage.bind(this),
      accessChanged: this.clearAfterAccessChange.bind(this),
      announceRead: this.announceRead.bind(this),
      followMessages: view.followMessages,
      connect: this.connect.bind(this),
    };
    this.history = new DirectHistoryStore(controls);
    this.messages = this.history.messages;
    this.historyState = this.history.historyState;
    this.subscription = socket.received.subscribe(this.receive.bind(this));
    this.accessLossSubscription = socket.accessLost.subscribe(this.clearAfterAccessChange.bind(this));
    this.socketCloseSubscription = socket.connectionClosed.subscribe(this.cancelSocketHistory.bind(this));
  }

  /** Identify the current member when displaying a message. */
  get currentMemberId(): string
  {
    return this.memberId;
  }

  /** Remember the latest saved position for the currently visible chat. */
  private markRow(row: ChatConversation | undefined): void
  {
    this.readMarker.setRow(row);
  }

  /** Count visible messages only after the screen confirms that they have rendered. */
  rendered(visible: boolean, nearNewest: boolean): Promise<void>
  {
    return this.readMarker.rendered(this.messages(), this.historyState() === ReadState.Ready,
      visible, nearNewest);
  }

  /** Abort reads before disconnecting and releasing this visit’s subscriptions. */
  destroy(): void
  {
    this.lifetime.abort();
    this.people.clear();
    this.history.cancel();
    this.list.cancel();
    this.participantManager.reset();
    this.archive.clear();
    this.childReview.reset();
    this.readMarker.purge();
    this.subscription.unsubscribe();
    this.accessLossSubscription.unsubscribe();
    this.socketCloseSubscription.unsubscribe();
    this.socket.disconnect();
  }

  /** Check the member, directory and visible chats in order before opening a saved link. */
  async load(): Promise<void>
  {
    if (this.refreshing() || this.pageState() === PageState.AccessChanged)
      return;
    this.view.rememberRefreshFocus();
    this.refreshingValue.set(true);
    this.listStateValue.set(ReadState.Loading);
    this.announceRead('Refreshing…');
    const context = await fetchChatContext(this.lifetime.signal);
    if (!this.canReadPage())
      return;
    if (context.kind !== DirectResult.Ok)
    {
      this.finishPageFailure(context.kind);
      return;
    }
    this.memberId = context.value.memberId;
    this.childReview.setMember(this.currentMemberId, context.value.displayName);
    await this.people.load(this.colleagueQuery());
    if (!this.canReadPage())
      return;
    const requestedId = this.view.requestedId();
    const conversations = await fetchDirectPageAndRequested(requestedId, this.lifetime.signal);
    if (!this.canReadPage())
      return;
    this.refreshingValue.set(false);
    if (conversations.kind !== DirectResult.Ok)
    {
      this.listStateValue.set(ReadState.Failed);
      this.handleReadFailure(conversations.kind);
      return;
    }
    this.list.show(conversations.value);
    this.listStateValue.set(ReadState.Ready);
    this.pageStateValue.set(PageState.Ready);
    this.hasLoadedData = true;
    this.pageErrorValue.set('');
    if (conversations.value.lookupFailure)
    {
      if (conversations.value.lookupFailure === ConversationLookup.Changed)
      {
        this.pageErrorValue.set('Conversation list changed again. Try again.');
        this.announceRead(this.pageError());
      }
      else
      {
        this.handleReadFailure(DirectResult.Unavailable);
      }
      this.pageStateValue.set(PageState.Failed);
      return;
    }
    if (requestedId)
    {
      await this.openRequested(requestedId, conversations.value.requested);
    }
    else
    {
      this.announceRead('Direct conversations loaded.');
    }
    if (!this.canReadPage())
      return;
    this.view.focusAfterRefresh();
  }

  /** Reject a missing or private chat without hiding the rest of the authorised list. */
  private async openRequested(
    requestedId: string, requestedConversation: ChatConversation | undefined,
  ): Promise<void>
  {
    if (!requestedConversation || requestedConversation.mode === ConversationMode.Assistant)
    {
      this.pageStateValue.set(PageState.NotFound);
      this.selectedConversationIdValue.set('');
      this.view.showConversation('');
      this.pageErrorValue.set('That conversation was not found or is unavailable.');
      this.statusTextValue.set(this.pageError());
      return;
    }
    this.list.includeRequested(requestedId, requestedConversation);
    await this.selectConversation(requestedId);
  }

  /** End the refresh when the current member cannot be loaded. */
  private finishPageFailure(kind: DirectFailure): void
  {
    this.refreshingValue.set(false);
    this.listStateValue.set(ReadState.Failed);
    this.handleReadFailure(kind);
  }

  /** Reject late replies after navigation or lost access. */
  canReadPage(): boolean
  {
    return !this.lifetime.signal.aborted && this.pageState() !== PageState.AccessChanged;
  }

  /** Keep the current search when participants need a fresh directory. */
  colleagueQueryChanged(query: string): void
  {
    this.colleagueQueryValue.set(query);
    void this.people.load(query);
  }

  /** Refresh the current page only while the composer is free. */
  async refresh(): Promise<void>
  {
    if (this.refreshing() || this.sending.busy())
      return;
    await this.load();
  }

  /** Keep the old draft before composing for a different colleague. */
  selectColleague(value: Colleague): void
  {
    if (this.pendingNavigationBlocked())
      return;
    this.drafts.remember(this.selectedConversationId(), this.list.selectedConversation());
    this.clearConversationView();
    this.drafts.selectColleague(value);
    this.selectedConversationIdValue.set('');
    this.view.showConversation('');
    this.statusTextValue.set('');
    this.pageErrorValue.set('');
    this.drafts.restore(this.selectedConversationId());
    this.view.focusComposer();
  }

  /** Leave a recipient choice and its error behind before choosing again. */
  clearColleague(): void
  {
    if (this.pendingNavigationBlocked())
      return;
    this.drafts.remember(this.selectedConversationId(), this.list.selectedConversation());
    this.clearConversationView();
    this.drafts.clearColleague();
    this.selectedConversationIdValue.set('');
    this.view.showConversation('');
  }

  /** Switch only to an available chat and restore its own unsent text. */
  async selectConversation(conversationId: string): Promise<void>
  {
    if (this.pendingNavigationBlocked())
      return;
    const conversation = directConversationById(this.list.conversations(), conversationId);
    if (!conversation || (conversation.mode !== ConversationMode.Colleague && conversation.mode !== ConversationMode.Group))
      return;
    const selectedColleague = this.people.forConversation(conversation, this.currentMemberId);
    if (conversation.mode === ConversationMode.Colleague && !selectedColleague)
      return;
    const changed = this.selectedConversationId() !== conversationId;
    if (changed)
      this.drafts.remember(this.selectedConversationId(), this.list.selectedConversation());
    this.drafts.forConversation(selectedColleague);
    this.navigationOpenValue.set(false);
    if (changed)
    {
      this.clearConversationView();
    }
    this.selectedConversationIdValue.set(conversationId);
    this.archive.setRow(conversation);
    this.readMarker.setRow(conversation);
    this.pageStateValue.set(PageState.Ready);
    if (changed)
      this.drafts.restore(this.selectedConversationId());
    this.view.showConversation(conversationId);
    this.pageErrorValue.set('');
    const selection = this.selectionRevision;
    await this.history.load(conversationId);
    if (!this.isCurrentSelection(conversationId, selection))
      return;
    await this.childReview.loadForConversation(conversation);
    if (changed && this.isCurrentSelection(conversationId, selection))
      this.view.focusComposer();
  }

  /** Ignore replies from before navigation even when the same group is open again. */
  private isCurrentSelection(conversationId: string, selection: number): boolean
  {
    return this.canReadPage() && selection === this.selectionRevision
      && conversationId === this.selectedConversationId();
  }

  /** Keep the mobile navigation independent of choosing a recipient. */
  showNavigation(open: boolean): void
  {
    this.navigationOpenValue.set(open);
  }

  /** Require an open conversation before sending to the reviewed recipients. */
  async submitMessage(text: string): Promise<void>
  {
    const conversation = this.list.selectedConversation();
    if (this.closeReview.isClosed(conversation, this.messages()))
      return;
    await this.drafts.submitMessage(text, this.selectedConversationId(), conversation,
      this.currentMemberId, this.pageState() === PageState.Ready);
  }

  /** Keep the current conversation visible until its pending change settles. */
  pendingNavigationBlocked(): boolean
  {
    return this.sending.busy() || Boolean(this.participantManager.commandId())
      || Boolean(this.archive.commandId()) || this.closeReview.sending();
  }

  /** Repeat the current search after membership changes. */
  private async refreshParticipantColleagues(): Promise<void>
  {
    await this.people.load(this.colleagueQuery());
  }

  /** Recover saved history before refreshing the list and the active group. */
  private async recoverAfterSocketResync(): Promise<void>
  {
    const conversationId = this.selectedConversationId();
    if (!conversationId)
      return;
    await this.history.load(conversationId);
    if (conversationId !== this.selectedConversationId()
      || this.historyState() !== ReadState.Ready || !this.canReadPage())
      return;
    const refreshes = [
      this.list.refresh(),
      this.participantManager.refreshCurrent(),
    ];
    await Promise.all(refreshes);
  }

  /** Connect once saved history supplies a position for the new chat. */
  private connect(conversationId: string): void
  {
    if (this.socketConversationId !== conversationId)
    {
      this.socketConversationId = conversationId;
      this.subscribed = false;
      this.socket.connect();
    }
  }

  /** Keep a pending message or confirmed save visible during a refresh. */
  private announceRead(message: string): void
  {
    if (this.statusText() === 'Message recorded.' || this.sending.pending())
      return;
    this.statusTextValue.set(message);
  }

  /** Clear the previous messages and requests before opening another chat. */
  private clearConversationView(): void
  {
    this.selectionRevision += 1;
    this.history.cancel();
    this.historyNeedsCatchUp = false;
    this.participantManager.reset();
    this.archive.clear();
    this.childReview.reset();
    this.readMarker.clear();
    this.history.resetPosition();
    this.history.clearRows();
    this.socketConversationId = '';
    this.socket.disconnect();
    this.view.resetFollowing();
    this.sending.clearRecordedMessage();
  }

  /** Bind the sender to this visit so a late reply cannot update another page. */
  private sendScreen()
  {
    return {
      status: this.statusTextValue,
      signal: this.lifetime.signal,
      created: this.conversationCreated.bind(this),
      confirmed: this.messageConfirmed.bind(this),
      accessChanged: this.clearAfterAccessChange.bind(this),
    };
  }

  /** Move a new recipient draft to its saved conversation id. */
  private conversationCreated(conversationId: string): void
  {
    this.drafts.forget(this.selectedConversationId());
    this.selectedConversationIdValue.set(conversationId);
    this.drafts.remember(this.selectedConversationId(), this.list.selectedConversation());
    this.view.showConversation(conversationId);
  }

  /** Remember any newer edit before refreshing the transcript and list. */
  private async messageConfirmed(conversationId: string): Promise<void>
  {
    this.drafts.remember(this.selectedConversationId(), this.list.selectedConversation());
    this.view.focusComposer();
    await this.history.load(conversationId);
    if (this.canReadPage())
      await this.list.refresh();
  }

  /** Clear protected details after refusal but retain a previous successful read during an outage. */
  private handleReadFailure(kind: DirectFailure): void
  {
    if (kind === DirectResult.AccessChanged)
    {
      this.clearAfterAccessChange();
      return;
    }
    this.pageErrorValue.set('Direct conversations are unavailable right now.');
    this.announceRead(this.pageError());
    if (!this.hasLoadedData)
      this.pageStateValue.set(PageState.Failed);
  }

  /** Forget drafts, recipients and protected rows before reporting lost access. */
  private clearAfterAccessChange(): void
  {
    this.closeReview.clear();
    this.historyNeedsCatchUp = false;
    this.people.clear();
    this.history.cancel();
    this.list.cancel();
    this.participantManager.reset();
    this.archive.clear();
    this.childReview.clearAccess();
    this.readMarker.purge();
    this.view.clearFocus();
    this.navigationOpenValue.set(false);
    this.socketConversationId = '';
    this.socket.disconnect();
    this.pageStateValue.set(PageState.AccessChanged);
    this.sending.reset();
    this.refreshingValue.set(false);
    this.listStateValue.set(ReadState.Idle);
    this.history.resetPosition();
    this.memberId = '';
    this.drafts.discardSavedDrafts();
    this.colleagueQueryValue.set('');
    this.list.clear();
    this.drafts.clearAudience();
    this.history.clearRows();
    this.selectedConversationIdValue.set('');
    this.view.showConversation('');
    this.drafts.clearText();
    this.pageErrorValue.set('');
    this.statusTextValue.set('Your access changed. Protected conversation details were cleared.');
    this.view.focusAccess();
  }

  /** Stop delivery to a removed viewer before appending the visible row. */
  private applyParticipantEvent(change: ParticipantChange): void
  {
    if (change.type === ParticipantEvent.Removed && change.participantId === this.currentMemberId)
    {
      this.clearAfterAccessChange();
      return;
    }

    this.participantManager.applyEvent(change);
    this.list.applyParticipantEvent(change);
  }

  /** Ignore interrupted reads and catch up before the next subscription. */
  private cancelSocketHistory(): void
  {
    this.history.cancel();
    this.subscribed = false;
    this.historyNeedsCatchUp = true;
  }

  /** Resume only the current chat once its socket and saved history are ready. */
  subscribeWhenConnected(): void
  {
    if (!this.selectedConversationId() || this.pageState() === PageState.AccessChanged)
      return;
    // Track socket state before checking its saved id, so opening it runs this effect.
    if (this.socket.state() !== ConnectionState.Open)
    {
      this.subscribed = false;
      return;
    }
    // Watch readiness before catch-up so finishing it triggers the subscription.
    if (this.historyState() !== ReadState.Ready && !this.historyNeedsCatchUp)
      return;
    if (this.historyNeedsCatchUp)
    {
      this.historyNeedsCatchUp = false;
      void this.recoverAfterSocketResync();
      return;
    }
    if (this.socketConversationId !== this.selectedConversationId())
      return;
    this.sendSubscription();
  }

  /** Mark the active chat as subscribed only when the current socket accepts the request. */
  private sendSubscription(): void
  {
    const conversationId = this.selectedConversationId();
    if (!conversationId || this.subscribed)
      return;
    const subscription = this.history.subscription(conversationId);
    this.subscribed = this.socket.send(subscription);
  }

  /** Ignore late messages after access ends and apply only updates for the selected chat. */
  private receive(raw: ServerMessage): void
  {
    if (this.pageState() === PageState.AccessChanged)
      return;
    const update = this.history.readUpdate(raw);
    if (update.kind === DirectUpdateKind.Ignore)
      return;
    if (update.kind === DirectUpdateKind.AccessChanged)
    {
      this.clearAfterAccessChange();
      return;
    }
    if (update.kind === DirectUpdateKind.Reload)
    {
      void this.recoverAfterSocketResync();
      return;
    }
    if (update.participant)
      this.applyParticipantEvent(update.participant);
    if (this.pageState() === PageState.AccessChanged)
      return;
    this.history.append(update.row);
    const notice = this.view.messageNotice(update.row);
    if (notice)
      this.statusTextValue.set(notice);
  }
}
