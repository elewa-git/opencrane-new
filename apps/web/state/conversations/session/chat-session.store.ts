/** @file Keep one assistant chat in step with saved history, access and the live connection. */

import { Injectable, computed, effect, inject, signal, type OnDestroy } from '@angular/core';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { sessionDefaults } from '@opencrane/protocol-conversations/session-defaults';

import { WebSocketStore } from '../../connection/websocket.store';
import { UploadBatchStore } from '../../files/uploads/upload-batch.store';
import { workspaceLink } from '../../navigation/personal-pages';
import { pageIsVisible } from '../../viewport';
import {
  resumeAgentSession, selectedSessionAssistant, selectedSessionPayingGroupId,
} from '../conversations-data';
import { SessionDeliveryStore } from '../drafts/session-delivery.store';
import { SessionDraftsStore } from '../drafts/session-drafts.store';
import { ChatHistoryStore } from '../history/chat-history.store';
import { ReadMarkerStore } from '../history/read-marker.store';
import { TranscriptStore } from '../history/transcript.store';
import { ConversationMode, SessionLookup } from '../list/conversation-list.types';
import { PersonalAssignmentStore } from '../personal/personal-assignment.store';
import { PrivateReplyStore } from '../personal/private-reply.store';
import { sessionWaiting } from '../progress/chat-session-status';
import { ChatSessionStopStore } from '../progress/chat-session-stop.store';
import type { StopScreen } from '../progress/chat-session-stop.types';
import {
  chatError, chatFailureMessage, isChatAccessFailure, MessageRefused, postChat,
  readChatIdentity, requestChat, savedChatChange,
} from '../requests/chat-session-http';
import { ChatMessageRefusal } from '../requests/chat-session-http.types';
import { SessionExecutionMode } from '../session-mode.types';
import { hasSavedClose } from '../turns/chat-state';
import { SessionDelayStore } from './session-delay.store';
import { SessionListStore } from './session-list.store';
import { SessionProgressStore } from './session-progress.store';
import { SessionTurnStore } from './session-turn.store';

const startNewSession = '1';
const noActiveTurn = '';

/** Coordinate the selected assistant session for the lifetime of its workspace. */
@Injectable()
export class ChatSessionStore implements OnDestroy
{
  private readonly socket = inject(WebSocketStore);
  private readonly selectedValue = signal('');
  /** Identify the current conversation or leave it empty for a new draft. */
  readonly selected = this.selectedValue.asReadonly();
  /** Keep session titles and link checks separate from the selected transcript. */
  readonly sessions = new SessionListStore(this.selected);
  /** Offer sessions the current member can open. */
  readonly conversations = this.sessions.conversations;
  /** Combine saved, earlier and pending messages for this visit. */
  readonly transcript = new TranscriptStore();
  /** Keep the saved rows used to build the visible transcript. */
  readonly rows = this.transcript.rows;
  private readonly privateState = new PrivateReplyStore(this);
  /** Show a private answer only while it is available on this connection. */
  readonly privateReply = this.privateState.reply;
  /** Identify the reply whose private content can no longer be shown. */
  readonly unavailablePrivateTurnId = this.privateState.unavailableTurnId;
  /** Follow the member’s checked personal assignment and plan. */
  readonly assignment: PersonalAssignmentStore = new PersonalAssignmentStore(this.socket, this);
  /** Identify the sender of this member’s own messages. */
  readonly memberId = this.assignment.memberId;
  /** Use the member’s checked name in the chat. */
  readonly displayName = this.assignment.displayName;
  /** Offer personal connections only when the member may set them up. */
  readonly personalConnections = this.assignment.personalConnections;
  /** Use the signed-in member’s role from the chat context. */
  readonly role = this.assignment.role;
  /** Use the personal assistant assigned to this member, if any. */
  readonly assistantId = this.assignment.assistantId;
  /** Follow computer status and the latest reconnect across history and live updates. */
  readonly progress = new SessionProgressStore();
  /** Show the current state of the computer running the assistant. */
  readonly computer = this.progress.computer;
  /** Check that the service responsible for starting computers is ready. */
  readonly dispatcherReady = this.progress.dispatcherReady;
  /** Offer recovery after the session regains its computer. */
  readonly computerRecovered = this.progress.computerRecovered;
  /** Identify which reply was interrupted by the loss of the computer. */
  readonly computerLostAt = this.progress.computerLostAt;
  /** Keep Memory disabled until the private checks succeed. */
  readonly memoryAdmission = this.assignment.memoryAdmission;
  /** Keep queued and confirmed uploads with their original conversation. */
  readonly uploadBatch = new UploadBatchStore(
    this.upload.bind(this), this.currentRevision.bind(this), this.rows);
  private readonly timeline: SessionTurnStore = new SessionTurnStore(
    this.rows, this.memberId, this.stoppingTurnId.bind(this), this.uploadBatch, this.progress);
  /** Identify the interrupted turn that the member can resume. */
  readonly recoveredLostTurn = this.timeline.recoveredLostTurn;
  private readonly executionModeValue = signal<SessionExecutionMode>(SessionExecutionMode.restricted);
  /** Record whether the current session runs without Memory. */
  readonly executionMode = this.executionModeValue.asReadonly();
  private readonly loadingValue = signal(true);
  /** Wait for the initial session checks before showing chat controls. */
  readonly loading = this.loadingValue.asReadonly();
  /** Show progress while fetching the session list. */
  readonly railLoading = this.sessions.railLoading;
  /** Show a retry when the session list cannot be read. */
  readonly railUnavailable = this.sessions.railUnavailable;
  /** Distinguish an empty result from a list still waiting for its first reply. */
  readonly sessionListLoaded = this.sessions.sessionListLoaded;
  /** Indicate that the current list is only part of the available sessions. */
  readonly listHasMore = this.sessions.listHasMore;
  /** Report that the conversation in the link cannot be opened. */
  readonly requestedUnavailable = this.sessions.requestedUnavailable;
  /** Offer another check if a linked conversation could not be read. */
  readonly requestedLookupFailed = this.sessions.requestedLookupFailed;
  /** Explain why this assistant cannot yet accept the next message. */
  readonly waiting = sessionWaiting(this);
  private readonly delay = new SessionDelayStore(
    this.railUnavailable, this.waiting, this.dispatcherReady, this.load.bind(this));
  /** Show the seconds left before the next attempt to load the session. */
  readonly retryIn = this.delay.retryIn;
  /** Measure the current delay before suggesting a maintenance problem. */
  readonly waitSeconds = this.delay.waitSeconds;
  /** Show a longer delay only when the current wait warrants it. */
  readonly waitingForMaintenance = this.delay.waitingForMaintenance;
  private readonly busyValue = signal(false);
  /** Keep a second action from starting during a pending request. */
  readonly busy = this.busyValue.asReadonly();
  private readonly errorValue = signal('');
  /** Show the latest failure that the member can act on. */
  readonly error = this.errorValue.asReadonly();
  /** Tell a screen reader about changes to the active conversation. */
  readonly announcement = this.progress.announcement;
  /** Record when the live conversation last reconnected. */
  readonly reconnectedAt = this.progress.reconnectedAt;
  private readonly deniedValue = signal(false);
  /** Prevent further display and requests after the member loses access. */
  readonly denied = this.deniedValue.asReadonly();
  private readonly delivery: SessionDeliveryStore = new SessionDeliveryStore(
    this, this.socket, this.list.bind(this), this.openCreated.bind(this));
  /** Keep a failed or uncertain send available for another check. */
  readonly queued = this.delivery.queued;
  /** Check for a saved receipt before offering to send again. */
  readonly messageOutcomeUnknown = this.delivery.messageOutcomeUnknown;
  /** Use the state of this workspace’s live connection. */
  readonly connected = this.socket.isConnected;
  /** Show the recorded messages, files and assistant progress in reading order. */
  readonly turns = this.timeline.turns;
  /** Resolve the current id against the checked list of sessions. */
  readonly selectedConversation = this.sessions.selectedConversation;
  /** Use the shared assistant’s payer when the selected conversation requires it. */
  readonly teamSession = this.sessions.teamSession;
  /** Resolve the assistant for the current session or the member’s draft. */
  readonly selectedAssistantId = computed(
    selectedSessionAssistant.bind(null, this.selectedConversation, this.assistantId));
  /** Indicate how recently a reply was confirmed. */
  readonly lastConfirmedTurnAt = this.timeline.lastConfirmedTurnAt;
  /** Identify the latest unfinished turn before offering Stop. */
  readonly active = this.timeline.active;
  // Create Stop after its active turn signal exists.
  private readonly stopState: ChatSessionStopStore = new ChatSessionStopStore(this.stopScreen());
  /** List files from the conversation’s recorded uploads. */
  readonly attachments = this.timeline.attachments;
  /** Explain why a message must wait for file delivery. */
  readonly uploadWaitReason = this.timeline.uploadWaitReason;
  /** Show only setup requirements that apply to this type of session. */
  readonly setupIssue = computed(this.currentSetupIssue.bind(this));
  /** Retain unsent text and the selected payer for each visited conversation. */
  readonly drafts = new SessionDraftsStore();
  /** Change on session switch or destroy so old async work can be ignored. */
  private revision = 0;
  private loadAttempt = 0;
  private readonly history = new ChatHistoryStore(
    this, this.socket, this.privateState, this.stopState, this.fail.bind(this));
  /** Permit live updates once the history has caught up with the saved rows. */
  readonly caughtUp = this.history.caughtUp;
  /** Offer a fresh read after a failed attempt to load the transcript. */
  readonly historyFailure = this.history.historyFailure;
  /** Request the next page before the oldest loaded rows. */
  readonly olderBefore = this.history.olderBefore;
  /** Prevent duplicate requests for the same earlier messages. */
  readonly olderLoading = this.history.olderLoading;
  /** Allow another attempt without losing the visible transcript. */
  readonly olderFailure = this.history.olderFailure;
  private readonly readMarker = new ReadMarkerStore(
    this.selected.bind(this), this.readAllowed.bind(this),
    this.reloadReadRow.bind(this), this.clearDenied.bind(this));
  private readonly subscription = this.socket.received.subscribe(
    this.history.receive.bind(this.history));
  private readonly accessLossSubscription = this.socket.accessLost.subscribe(
    this.clearDenied.bind(this));
  private readonly connectionCloseSubscription = this.socket.connectionClosed.subscribe(
    this.history.socketClosed.bind(this.history));

  /** Track retry and maintenance waits and subscribe when the connection opens. */
  constructor()
  {
    this.delay.start();
    effect(this.history.subscribeWhenConnected.bind(this.history));
  }

  /** Suppress personal setup notices when the group supplies its own assistant. */
  private currentSetupIssue()
  {
    return this.assignment.issueFor(this.teamSession());
  }

  /** Load identity before session history and ignore replies from an older workspace request. */
  async load(): Promise<void>
  {
    if (this.denied())
      return;
    const revision = this.revision;
    const attempt = ++this.loadAttempt;
    this.errorValue.set('');
    this.progress.announce('');
    this.loadingValue.set(true);
    this.sessions.beginRead();
    try {
      const identity = await readChatIdentity();
      if (!this.isCurrentLoad(revision, attempt))
        return;
      this.assignment.applyIdentity(identity);
      await this.list(revision, attempt);
      if (!this.isCurrentLoad(revision, attempt))
        return;
      this.sessions.finishRead();
      const params = new URL(location.href).searchParams;
      const id = params.get('conversation');
      const first = this.conversations()[0];
      if (id)
        await this.resumeRequested(id, revision, attempt);
      else if (params.get('new') !== startNewSession && first)
        await this.select(first.conversationId);
      if (attempt === this.loadAttempt && !this.selected())
        this.assignment.watch();
    } catch (error) {
      if (!this.isCurrentLoad(revision, attempt))
        return;
      this.fail(chatError.parse(error));
      this.sessions.failedRead(this.denied(), this.selected());
    } finally {
      // A session switch takes over the transcript. Only a newer load takes over the rail.
      if (attempt === this.loadAttempt)
        this.sessions.finishRead();
      if (this.isCurrentLoad(revision, attempt))
        this.loadingValue.set(false);
    }
  }

  /** Reject late identity or saved session replies from an earlier visit or load. */
  private isCurrentLoad(revision: number, attempt: number): boolean
  {
    return revision === this.revision && attempt === this.loadAttempt;
  }

  /** Open a saved link only after checking the latest list and the member’s access. */
  private async resumeRequested(id: string, revision: number, attempt: number): Promise<void>
  {
    const requested = await resumeAgentSession(id, this.conversations());
    if (!this.isCurrentLoad(revision, attempt))
      return;
    if (requested.kind === SessionLookup.Denied) {
      this.clearDenied();
      return;
    }
    if (requested.kind === SessionLookup.Unavailable) {
      this.sessions.lookupFailed();
      throw new Error('Conversation lookup unavailable');
    }
    if (requested.kind === SessionLookup.Changed) {
      this.sessions.lookupFailed();
      this.errorValue.set('Conversation list changed again. Retry.');
      return;
    }
    if (requested.kind === SessionLookup.Missing) {
      this.sessions.linkMissing();
      return;
    }
    this.sessions.includeLinked(requested.row);
    await this.select(id);
  }

  /** Keep an outstanding send and its files in the session where they were created. */
  private canSwitchSession(): boolean
  {
    if (!this.busy() && !this.delivery.hasPending() && !this.uploadBatch.uploading())
      return true;
    this.errorValue.set('↻ Retry the queued message before changing sessions.');
    return false;
  }

  /**
   * Carry each conversation’s unsent text and upload receipts across a switch, clearing the
   * previous stop and reconnect state.
   */
  private switchDraft(id: string): void
  {
    this.sessions.clearLink();
    this.history.switchSession();
    this.uploadBatch.open(this.selected(), id);
    this.drafts.open(this.selected(), id);
  }

  /**
   * Open a saved conversation only after queued work and uploads have finished in the current
   * one.
   */
  async select(id: string): Promise<void>
  {
    if (!this.canSwitchSession())
      return;
    const revision = ++this.revision;
    this.switchDraft(id);
    this.socket.disconnect();
    this.selectedValue.set(id);
    this.transcript.replace([]);
    this.history.resetPosition();
    const conversation = this.selectedConversation();
    this.readMarker.setRow(conversation);
    const configuration = conversation?.mode === ConversationMode.Assistant
      ? sessionDefaults(conversation.assistantKind)
      : sessionDefaults(undefined);
    this.executionModeValue.set(configuration.executionMode);
    this.errorValue.set('');
    this.loadingValue.set(true);
    this.progress.resetComputer();
    history.replaceState({}, '', workspaceLink(id));
    try {
      await this.catchUp(id, revision);
      if (revision === this.revision)
        this.socket.connect();
    } catch (error) {
      if (revision === this.revision)
        this.fail(chatError.parse(error));
    } finally {
      if (revision === this.revision)
        this.loadingValue.set(false);
    }
  }

  /** Let the next turn start without earlier context when no message is pending. */
  chooseMemoryFree(): void
  {
    if (this.busy() || this.queued())
      return;
    this.executionModeValue.set(SessionExecutionMode.memory_free);
    this.progress.announce(
      'Memory-free selected. This turn has no earlier context and writes to the shared disk.');
  }

  /** Keep the existing execution mode until the current send has finished. */
  choosePrivate(): void
  {
    if (this.busy() || this.queued())
      return;
    this.executionModeValue.set(SessionExecutionMode.restricted);
  }

  /** Start an empty personal draft without moving pending work out of its original chat. */
  newSession(): void
  {
    if (!this.canSwitchSession())
      return;
    ++this.revision;
    this.switchDraft('');
    this.assignment.openDraft();
    this.selectedValue.set('');
    this.transcript.replace([]);
    this.errorValue.set('');
    this.readMarker.clear();
    this.history.resetPosition();
    this.progress.resetComputer();
    this.loadingValue.set(false);
    this.executionModeValue.set(SessionExecutionMode.restricted);
    history.replaceState({}, '', workspaceLink());
  }

  /** Keep the original text and file references together so a retry sends the same request. */
  async send(text: string): Promise<boolean>
  {
    if (!this.canSend(text))
      return false;
    this.progress.clearReconnect();
    const memoryFree = this.teamSession() && this.executionMode() === SessionExecutionMode.memory_free;
    this.delivery.prepare(text, memoryFree);
    this.busyValue.set(true);
    this.errorValue.set('');
    const revision = this.revision;
    try {
      await this.delivery.deliver(revision);
      if (revision !== this.revision)
        return false;
      this.delivery.clear();
      this.uploadBatch.sent();
      this.executionModeValue.set(SessionExecutionMode.restricted);
      return true;
    } catch (error) {
      if (revision === this.revision)
        await this.sendFailed(chatError.parse(error));
      return false;
    } finally {
      if (revision === this.revision)
        this.busyValue.set(false);
    }
  }

  /** Release a refused command so the member can correct the draft without replaying it. */
  private async sendFailed(error: Error): Promise<void>
  {
    this.delivery.failed(error);
    if (error instanceof MessageRefused
      && error.reason === ChatMessageRefusal.personal_plan_refused)
      return this.assignment.planRefused();
    this.fail(error);
  }

  /**
   * Allow a file-only message once its uploads are ready and the selected assistant can accept
   * work.
   */
  canSend(text: string): boolean
  {
    const hasContent = Boolean(text.trim() || this.uploadBatch.readyIds().length);
    return Boolean(hasContent && !this.setupIssue() && !this.assignment.paymentIssue()
      && !this.busy() && !this.active() && !this.uploadWaitReason()
      && !this.denied() && !this.progress.recovering()
      && this.selectedAssistantId()
      && !hasSavedClose(this.selectedConversation(), this.rows()));
  }

  /** Discard protected data when another request reports that access changed. */
  clearAfterAccessChange(): void
  {
    this.clearDenied();
  }

  /** Refresh the active chat without changing the selection after a late reply. */
  async refresh(): Promise<boolean>
  {
    if (this.denied() || !this.selected())
      return false;
    const revision = this.revision;
    this.errorValue.set('');
    try {
      await this.catchUp(this.selected(), revision);
      if (revision === this.revision && !this.connected())
        this.socket.connect();
      return revision === this.revision;
    } catch (error) {
      if (revision === this.revision)
        this.fail(chatError.parse(error));
      return false;
    }
  }

  /** Retry the selected history or load the conversation list for a new draft. */
  async retryRead(): Promise<void>
  {
    if (this.selected())
      await this.refresh();
    else
      await this.load();
  }

  /** Keep the scroll position when the current page has an older part to load. */
  loadOlder(): Promise<boolean>
  {
    return this.history.loadOlder();
  }

  /** Let the read marker advance only after the browser has shown the newest messages. */
  async markRendered(nearNewest: boolean): Promise<void>
  {
    await this.readMarker.rendered(this.rows(), this.caughtUp(),
      pageIsVisible(), nearNewest);
  }

  /** Reconnect only while the member still has access. */
  reconnect(): void
  {
    if (!this.denied())
    this.socket.connect();
  }

  /** Look up the payer of the selected assistant session for the group name. */
  selectedPayingGroupId(): string
  {
    return selectedSessionPayingGroupId(this.conversations(), this.selected());
  }

  /** Clear the private reply before asking the assistant to stop. */
  async stop(): Promise<void>
  {
    this.privateState.clear();
    await this.stopState.stop();
  }

  /**
   * Drop private drafts, close the live feed and invalidate outstanding reads when the session
   * ends.
   */
  ngOnDestroy(): void
  {
    this.assignment.destroy();
    this.privateState.destroy();
    this.drafts.clear();
    this.uploadBatch.clear();
    this.stopState.reset();
    ++this.revision;
    this.subscription.unsubscribe();
    this.accessLossSubscription.unsubscribe();
    this.connectionCloseSubscription.unsubscribe();
    this.readMarker.clear();
    this.socket.disconnect();
  }

  /** Read the current Stop request only when the transcript needs it. */
  private stoppingTurnId(): string
  {
    return this.stopState.stoppingTurnId();
  }

  /** Distinguish a missing Stop confirmation from a saved ending for this turn. */
  stopNotConfirmedFor(turnId = this.active()?.id ?? noActiveTurn): boolean
  {
    return this.stopState.notConfirmedFor(turnId);
  }

  /** Keep stop recovery tied to the selected chat and its current revision. */
  private stopScreen(): StopScreen
  {
    return {
      active: this.active, busy: this.busyValue, error: this.errorValue,
      selected: this.selected.bind(this), revision: this.currentRevision.bind(this),
      request: postChat, catchUp: this.catchUp.bind(this),
      recorded: savedChatChange, fail: this.fail.bind(this),
    };
  }

  /** Identify the open session even if the member leaves and returns to the same chat. */
  currentRevision(): number
  {
    return this.revision;
  }

  /** Refresh the member’s conversations only while the original visit remains active. */
  private async list(revision = this.revision, attempt?: number): Promise<void>
  {
    const previous = this.selectedConversation();
    const value = await requestChat('/api/conversations', chatListSchema);
    if (revision !== this.revision || this.denied())
      return;
    if (attempt !== undefined && attempt !== this.loadAttempt)
      return;
    this.sessions.acceptPage(value.rows, Boolean(value.nextCursor));
    const current = this.selectedConversation();
    if (previous?.joinEventId && current?.joinEventId
      && previous.joinEventId !== current.joinEventId)
      this.history.resetForNewJoin();
    this.readMarker.setRow(current);
  }

  /** Require a visible page and a current transcript before marking a message read. */
  private readAllowed(): boolean
  {
    return !this.denied() && this.caughtUp() && pageIsVisible()
      && Boolean(this.selected());
  }

  /** Refresh the transcript after a new join before returning its read position. */
  private async reloadReadRow(): Promise<ChatConversation | undefined>
  {
    const previousJoin = this.selectedConversation()?.joinEventId;
    await this.list();
    const currentJoin = this.selectedConversation()?.joinEventId;
    if (previousJoin && currentJoin && previousJoin !== currentJoin)
      await this.refresh();
    return this.selectedConversation();
  }

  /** Keep the new conversation and the location bar in step after the checked list includes it. */
  private openCreated(conversationId: string): void
  {
    this.selectedValue.set(conversationId);
    history.replaceState({}, '', workspaceLink(conversationId));
  }

  /** Link the file to the selected draft before creating or retrying a transfer. */
  upload(file?: File, key?: string): Promise<void>
  {
    return this.delivery.upload(file, key);
  }

  /** Retry only a file that still belongs to the current draft. */
  retryUpload(key: string): Promise<void>
  {
    return this.uploadBatch.retryKey(key, this.queued());
  }

  /** Let Stop request the current history after both parts of the session exist. */
  private catchUp(id: string, revision: number): Promise<void>
  {
    return this.history.catchUp(id, revision);
  }

  /** Keep the original command id available while a message awaits confirmation. */
  queuedReference(): string
  {
    return this.delivery.queuedReference();
  }

  /** Clear protected chat details on access loss and keep recoverable drafts otherwise. */
  private fail(error: Error): void
  {
    if (isChatAccessFailure(error)) {
      this.clearDenied();
    } else
      this.errorValue.set(chatFailureMessage(error, this.delivery.hasPending()));
  }

  /** Remove private chat data and invalidate late replies as soon as access is denied. */
  private clearDenied(): void
  {
    ++this.revision;
    this.deniedValue.set(true);
    this.drafts.clear();
    this.uploadBatch.clear();
    this.transcript.replace([]);
    this.sessions.clear();
    this.assignment.clear();
    this.progress.resetComputer();
    this.selectedValue.set('');
    this.history.clearDenied();
    this.readMarker.purge();
    this.stopState.reset();
    this.delivery.clear();
    this.busyValue.set(false);
    this.progress.announce('');
    this.progress.clearReconnect();
    this.history.disconnect();
    history.replaceState({}, '', workspaceLink());
    this.errorValue.set('');
    this.loadingValue.set(false);
    this.sessions.endRead();
  }
}
