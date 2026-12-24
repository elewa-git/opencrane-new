/** @file Keep one assistant chat in step with saved history, access and the live connection. */

import { SessionDraftsStore } from '../drafts/session-drafts.store';
import { PersonalAssignmentStore } from '../personal/personal-assignment.store';
import { PrivateReplyStore } from '../personal/private-reply.store';
import { canStartUpload, uploadWaitReason } from '../files/chat-session-upload';
import { UploadBatchStore } from '../../files/uploads/upload-batch.store';
import { ChatHistoryStore } from '../history/chat-history.store';
import { Injectable, computed, effect, inject, signal, type OnDestroy } from '@angular/core';
import { sessionDefaults, chatListSchema, type ChatRow, type ChatConversation }
  from '@opencrane/protocol';
import type { ChatContext, ComputerState, MemoryAdmission } from '@opencrane/protocol';
import { WebSocketService } from '../../connection/websocket.service';
import { waitForRead } from '../../connection/reads/read-retry';
import { isActiveTurn, lastConfirmedTurnAt, shouldShowMaintenance,
  recoveredLostTurn, transcript, uploadedFile, hasSavedClose }
  from '../turns/chat-state';
import { ChatSendFailure, type SendFailure } from '../requests/chat-session-http.types';
import { ChatSessionStopStore } from '../progress/chat-session-stop.store';
import type { StopScreen } from '../progress/chat-session-stop.types';
import { sessionWaiting } from '../progress/chat-session-status';
import { chatError, isChatAccessFailure, readChatIdentity, MessageRefused,
  failedChatSend, chatFailureMessage, postChat, requestChat, savedChatChange, sendChatMessage } from '../requests/chat-session-http';
import { ReadMarkerStore } from '../history/read-marker.store';
import type { PendingChatMessage } from '../requests/pending-message.types';
import { displayAgentSessions, includeRequestedConversation, isTeamConversation,
  resumeAgentSession, selectedSessionPayingGroupId,
  selectedSessionAssistant }
  from '../conversations-data';

/** Coordinate the selected assistant session for the lifetime of its workspace. */
@Injectable()
export class ChatSessionStore implements OnDestroy {
  private readonly socket = inject(WebSocketService);
  /** Offer sessions the current member can open. */
  readonly conversations = signal<ChatConversation[]>([]);
  /** Keep the saved rows used to build the visible transcript. */
  readonly rows = signal<ChatRow[]>([]);
  private readonly privateState = new PrivateReplyStore(this);
  /** Show a private answer only while it is available on this connection. */
  readonly privateReply = this.privateState.reply;
  /** Identify the reply whose private content can no longer be shown. */
  readonly unavailablePrivateTurnId = this.privateState.unavailableTurnId;
  /** Identify the current conversation or leave it empty for a new draft. */
  readonly selected = signal('');
  /** Identify the sender of this member’s own messages. */
  readonly memberId = signal('');
  /** Use the member’s checked name in the chat. */
  readonly displayName = signal('You');
  /** Offer personal connections only when the member may set them up. */
  readonly personalConnections = signal(false);
  /** Use the signed-in member’s role from the chat context. */
  readonly role = signal<ChatContext['role']>(undefined);
  /** Use the personal assistant assigned to this member, if any. */
  readonly assistantId = signal<string | null>(null);
  /** Show the current state of the computer running the assistant. */
  readonly computer = signal<ComputerState>('ready');
  /** Check that the service responsible for starting computers is ready. */
  readonly dispatcherReady = signal(true);
  /** Offer recovery after the session regains its computer. */
  readonly computerRecovered = signal(false);
  /** Identify which reply was interrupted by the loss of the computer. */
  readonly computerLostAt = signal('');
  /** Keep Memory disabled until the private checks succeed. */
  readonly memoryAdmission = signal<MemoryAdmission>({
    state: 'disabled', failing: ['Private memory checks have not all passed.'],
  });
  /** Identify the interrupted turn that the member can resume. */
  readonly recoveredLostTurn = computed(() =>
    recoveredLostTurn(this.computerRecovered(), this.computerLostAt(), this.turns()));
  /** Record whether the current session runs without Memory. */
  readonly executionMode = signal<'restricted' | 'memory_free'>('restricted');
  /** Wait for the initial session checks before showing chat controls. */
  readonly loading = signal(true);
  /** Show progress while fetching the session list. */
  readonly railLoading = signal(true);
  /** Show a retry when the session list cannot be read. */
  readonly railUnavailable = signal(false);
  /** Distinguish an empty result from a list still waiting for its first reply. */
  readonly sessionListLoaded = signal(false);
  /** Indicate that the current list is only part of the available sessions. */
  readonly listHasMore = signal(false);
  /** Report that the conversation in the link cannot be opened. */
  readonly requestedUnavailable = signal(false);
  /** Offer another check if a linked conversation could not be read. */
  readonly requestedLookupFailed = signal(false);
  /** Show the seconds left before the next attempt to load the session. */
  readonly retryIn = signal(6);
  /** Measure the current delay before suggesting a maintenance problem. */
  readonly waitSeconds = signal(0);
  /** Explain why this assistant cannot yet accept the next message. */
  readonly waiting = sessionWaiting(this);
  /** Show a longer delay only when the current wait warrants it. */
  readonly waitingForMaintenance = computed(() => shouldShowMaintenance(
    this.waiting(), this.waitSeconds(), this.dispatcherReady()));
  /** Keep a second action from starting during a pending request. */
  readonly busy = signal(false);
  /** Show the latest failure that the member can act on. */
  readonly error = signal('');
  /** Tell a screen reader about changes to the active conversation. */
  readonly announcement = signal('');
  /** Record when the live conversation last reconnected. */
  readonly reconnectedAt = signal('');
  /** Prevent further display and requests after the member loses access. */
  readonly denied = signal(false);
  private readonly sendFailure = signal<SendFailure>(undefined);
  /** Keep a failed or uncertain send available for another check. */
  readonly queued = computed(() => this.sendFailure() !== undefined);
  /** Check for a saved receipt before offering to send again. */
  readonly messageOutcomeUnknown = computed(() => this.sendFailure() === ChatSendFailure.Unconfirmed);
  /** Use the state of this workspace’s live connection. */
  readonly connected = this.socket.isConnected;
  /** Show the recorded messages, files and assistant progress in reading order. */
  readonly turns = computed(() =>
    transcript(this.rows(), this.memberId(), this.stopState.stoppingTurnId(),
      [...this.uploadBatch.confirmedIds(), ...this.uploadBatch.hiddenIds()]));
  /** Resolve the current id against the checked list of sessions. */
  readonly selectedConversation = computed(() =>
    this.conversations().find(row => row.conversationId === this.selected()));
  /** Use the shared assistant’s payer when the selected conversation requires it. */
  readonly teamSession = computed(() => isTeamConversation(this.selectedConversation()));
  /** Resolve the assistant for the current session or the member’s draft. */
  readonly selectedAssistantId = computed(
    selectedSessionAssistant.bind(null, this.selectedConversation, this.assistantId));
  /** Indicate how recently a reply was confirmed. */
  readonly lastConfirmedTurnAt = computed(() => lastConfirmedTurnAt(this.turns()));
  /** Identify the latest unfinished turn before offering Stop. */
  readonly active = computed(() => this.turns().filter(isActiveTurn).at(-1));
  // Create Stop after its active turn signal exists.
  private readonly stopState: ChatSessionStopStore = new ChatSessionStopStore(this.stopScreen());
  /** List files from the conversation’s recorded uploads. */
  readonly attachments = computed(() => this.rows().flatMap(row => { const file = uploadedFile(row); return file ? [file] : []; }));
  /** Keep queued and confirmed uploads with their original conversation. */
  readonly uploadBatch = new UploadBatchStore(
    this.upload.bind(this), this.currentRevision.bind(this), this.rows);
  /** Explain why a message must wait for file delivery. */
  readonly uploadWaitReason = computed(() =>
    uploadWaitReason(this.uploadBatch.batchRunning() || this.uploadBatch.uploading()
      || this.uploadBatch.hasQueued(),
      this.uploadBatch.awaitingDelivery()));
  /** Follow the member’s checked personal assignment and plan. */
  readonly assignment = new PersonalAssignmentStore(this.socket, this);
  /** Show only setup requirements that apply to this type of session. */
  readonly setupIssue = computed(() => this.assignment.issueFor(this.teamSession()));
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
  private pending: PendingChatMessage | undefined;
  private readonly subscription = this.socket.received.subscribe(
    this.history.receive.bind(this.history));
  private readonly accessLossSubscription = this.socket.accessLost.subscribe(this.clearDenied.bind(this));
  private readonly connectionCloseSubscription = this.socket.connectionClosed.subscribe(
    this.history.socketClosed.bind(this.history));

  /** Track retry and maintenance waits and subscribe when the connection opens. */
  constructor() {
    effect(onCleanup => {
      if (!this.railUnavailable()) return;
      this.retryIn.set(6);
      const timer = setInterval(() => {
        this.retryIn.update(value => value - 1);
        if (this.retryIn() === 0) void this.load();
      }, 1000);
      onCleanup(() => clearInterval(timer));
    });
    effect(onCleanup => {
      const waiting = this.waiting();
      this.waitSeconds.set(0);
      if (!waiting) return;
      const timer = setInterval(() => this.waitSeconds.update(value => value + 1), 1000);
      onCleanup(() => clearInterval(timer));
    });
    effect(this.history.subscribeWhenConnected.bind(this.history));
  }
  /** Load identity before session history and ignore replies from an older workspace request. */
  async load(): Promise<void> {
    if (this.denied()) return;
    const revision = this.revision;
    const attempt = ++this.loadAttempt;
    this.error.set('');
    this.announcement.set('');
    this.loading.set(true);
    this.railLoading.set(true);
    this.railUnavailable.set(false);
    try {
      const identity = await readChatIdentity();
      if (!this.isCurrentLoad(revision, attempt)) return;
      this.assignment.apply(identity.context);
      this.displayName.set(identity.displayName);
      await this.list(revision, attempt);
      if (!this.isCurrentLoad(revision, attempt)) return;
      this.railLoading.set(false);
      const params = new URL(location.href).searchParams;
      const id = params.get('conversation');
      if (id) await this.resumeRequested(id, revision, attempt);
      else if (params.get('new') !== '1' && this.conversations()[0]) {
        await this.select(this.conversations()[0]!.conversationId);
      }
      if (attempt === this.loadAttempt && !this.selected()) this.assignment.watch();
    } catch (error) {
      if (!this.isCurrentLoad(revision, attempt)) return;
      this.fail(chatError.parse(error));
      this.railUnavailable.set(!this.denied() && !this.selected() && !this.requestedLookupFailed());
    } finally {
      // A session switch takes over the transcript. Only a newer load takes over the rail.
      if (attempt === this.loadAttempt) this.railLoading.set(false);
      if (this.isCurrentLoad(revision, attempt)) this.loading.set(false);
    }
  }
  /** Reject late identity or saved session replies from an earlier visit or load. */
  private isCurrentLoad(revision: number, attempt: number): boolean {
    return revision === this.revision && attempt === this.loadAttempt;
  }
  /** Open a saved link only after checking the latest list and the member’s access. */
  private async resumeRequested(id: string, revision: number, attempt: number): Promise<void> {
    const requested = await resumeAgentSession(id, this.conversations());
    if (!this.isCurrentLoad(revision, attempt)) return;
    if (requested.kind === 'denied') {
      this.clearDenied();
      return;
    }
    if (requested.kind === 'unavailable') {
      this.requestedLookupFailed.set(true);
      throw new Error('Conversation lookup unavailable');
    }
    if (requested.kind === 'changed') {
      this.requestedLookupFailed.set(true);
      this.error.set('Conversation list changed again. Retry.');
      return;
    }
    if (requested.kind === 'missing') {
      this.requestedUnavailable.set(true);
      return;
    }
    const conversations = includeRequestedConversation(this.conversations(), requested.row);
    this.conversations.set(conversations);
    this.requestedUnavailable.set(false);
    this.requestedLookupFailed.set(false);
    await this.select(id);
  }
  /**
   * Carry each conversation’s unsent text and upload receipts across a switch, clearing the
   * previous stop and reconnect state.
   */
  private switchDraft(id: string): void {
    this.requestedUnavailable.set(false);
    this.requestedLookupFailed.set(false);
    this.history.switchSession();
    this.uploadBatch.open(this.selected(), id);
    this.drafts.open(this.selected(), id);
  }
  /**
   * Open a saved conversation only after queued work and uploads have finished in the current
   * one.
   */
  async select(id: string): Promise<void> {
    if (this.busy() || this.pending || this.uploadBatch.uploading()) { this.error.set('↻ Retry the queued message before changing sessions.'); return; }
    const revision = ++this.revision;
    this.switchDraft(id);
    this.socket.disconnect();
    this.selected.set(id);
    this.rows.set([]);
    this.history.resetPosition();
    const conversation = this.conversations().find(row => row.conversationId === id);
    this.readMarker.setRow(conversation);
    const configuration = conversation?.mode === 'agent_session'
      ? sessionDefaults(conversation.assistantKind)
      : sessionDefaults(undefined);
    this.executionMode.set(configuration.executionMode);
    this.error.set(''); this.loading.set(true); this.computer.set('ready');
    this.computerRecovered.set(false);
    this.computerLostAt.set('');
    history.replaceState({}, '', `/workspace?conversation=${encodeURIComponent(id)}`);
    try {
      await this.catchUp(id, revision);
      if (revision === this.revision) this.socket.connect();
    } catch (error) {
      if (revision === this.revision)
        this.fail(chatError.parse(error));
    }
    finally { if (revision === this.revision) this.loading.set(false); }
  }
  /** Let the next turn start without earlier context when no message is pending. */
  chooseMemoryFree(): void {
    if (this.busy() || this.queued()) return;
    this.executionMode.set('memory_free');
    this.announcement.set(
      'Memory-free selected. This turn has no earlier context and writes to the shared disk.');
  }
  /** Keep the existing execution mode until the current send has finished. */
  choosePrivate(): void {
    if (this.busy() || this.queued()) return;
    this.executionMode.set('restricted');
  }
  /** Start an empty personal draft without moving pending work out of its original chat. */
  newSession(): void {
    if (this.busy() || this.pending || this.uploadBatch.uploading()) { this.error.set('↻ Retry the queued message before changing sessions.'); return; }
    ++this.revision;
    this.switchDraft('');
    this.assignment.openDraft();
    this.selected.set(''); this.rows.set([]); this.error.set('');
    this.readMarker.clear();
    this.history.resetPosition();
    this.computer.set('ready');
    this.loading.set(false);
    this.computerRecovered.set(false);
    this.computerLostAt.set('');
    this.executionMode.set('restricted');
    history.replaceState({}, '', '/workspace');
  }
  /** Keep the original text and file references together so a retry sends the same request. */
  async send(text: string): Promise<boolean> {
    if (!this.canSend(text)) return false;
    this.reconnectedAt.set('');
    if (!this.pending) {
      const memoryFree = this.teamSession() && this.executionMode() === 'memory_free';
      const attachmentIds = this.uploadBatch.readyIds();
      this.pending = this.drafts.prepare(text, this.selected(), memoryFree, attachmentIds);
    }
    this.busy.set(true); this.error.set('');
    const revision = this.revision;
    try {
      await this.deliver(revision);
      if (revision !== this.revision) return false;
      this.sendFailure.set(undefined);
      this.uploadBatch.sent();
      this.executionMode.set('restricted');
      return true;
    } catch (error) {
      if (revision === this.revision) await this.sendFailed(chatError.parse(error));
      return false;
    }
    finally { if (revision === this.revision) this.busy.set(false); }
  }
  /** Release a refused command so the member can correct the draft without replaying it. */
  private async sendFailed(error: Error): Promise<void> {
    this.sendFailure.set(failedChatSend(error, this.sendFailure()));
    if (error instanceof MessageRefused) {
      this.pending = undefined;
      this.socket.connect();
      if (error.reason === 'personal_plan_refused') {
        return this.assignment.planRefused();
      }
    }
    this.fail(error);
  }
  /**
   * Allow a file-only message once its uploads are ready and the selected assistant can accept
   * work.
   */
  canSend(text: string): boolean {
    const hasContent = Boolean(text.trim() || this.uploadBatch.readyIds().length);
    return Boolean(hasContent && !this.setupIssue() && !this.assignment.paymentIssue()
      && !this.busy() && !this.active() && !this.uploadWaitReason()
      && !this.denied() && this.computer() !== 'recovering'
      && this.selectedAssistantId()
      && !hasSavedClose(this.selectedConversation(), this.rows()));
  }
  /** Discard protected data when another request reports that access changed. */
  clearAfterAccessChange(): void { this.clearDenied(); }
  /** Refresh the active chat without changing the selection after a late reply. */
  async refresh(): Promise<boolean> {
    if (this.denied() || !this.selected()) return false;
    const revision = this.revision;
    this.error.set('');
    try {
      await this.catchUp(this.selected(), revision);
      if (revision === this.revision && !this.connected()) this.socket.connect();
      return revision === this.revision;
    } catch (error) {
      if (revision === this.revision) this.fail(chatError.parse(error));
      return false;
    }
  }
  /** Retry the selected history or load the conversation list for a new draft. */
  async retryRead(): Promise<void> {
    if (this.selected()) await this.refresh();
    else await this.load();
  }
  /** Keep the scroll position when the current page has an older part to load. */
  loadOlder(): Promise<boolean>
  {
    return this.history.loadOlder();
  }
  /** Let the read marker advance only after the browser has shown the newest messages. */
  async markRendered(nearNewest: boolean): Promise<void> {
    await this.readMarker.rendered(this.rows(), this.caughtUp(),
      document.visibilityState === 'visible', nearNewest);
  }
  /** Reconnect only while the member still has access. */
  reconnect(): void { if (!this.denied()) this.socket.connect(); }
  /** Look up the payer of the selected assistant session for the group name. */
  selectedPayingGroupId(): string {
    return selectedSessionPayingGroupId(this.conversations(), this.selected());
  }
  /** Clear the private reply before asking the assistant to stop. */
  async stop(): Promise<void> {
    this.privateState.clear();
    await this.stopState.stop();
  }
  /**
   * Drop private drafts, close the live feed and invalidate outstanding reads when the session
   * ends.
   */
  ngOnDestroy(): void {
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

  /** Distinguish a missing Stop confirmation from a saved ending for this turn. */
  stopNotConfirmedFor(turnId = this.active()?.id ?? ''): boolean {
    return this.stopState.notConfirmedFor(turnId);
  }

  /** Keep stop recovery tied to the selected chat and its current revision. */
  private stopScreen(): StopScreen {
    return {
      active: this.active, busy: this.busy, error: this.error,
      selected: this.selected.bind(this), revision: this.currentRevision.bind(this),
      request: postChat, catchUp: this.catchUp.bind(this),
      recorded: savedChatChange, fail: this.fail.bind(this),
    };
  }
  /** Identify the open session even if the member leaves and returns to the same chat. */
  currentRevision(): number { return this.revision; }

  /** Refresh the member’s conversations only while the original visit remains active. */
  private async list(revision = this.revision, attempt?: number): Promise<void> {
    const previous = this.selectedConversation();
    const value = await requestChat('/api/conversations', chatListSchema);
    if (revision !== this.revision || this.denied()) return;
    if (attempt !== undefined && attempt !== this.loadAttempt) return;
    this.listHasMore.set(Boolean(value.nextCursor));
    this.conversations.set(displayAgentSessions(value.rows));
    this.sessionListLoaded.set(true);
    const current = this.selectedConversation();
    if (previous?.joinEventId && current?.joinEventId
      && previous.joinEventId !== current.joinEventId) this.history.resetForNewJoin();
    this.readMarker.setRow(current);
  }
  /** Require a visible page and a current transcript before marking a message read. */
  private readAllowed(): boolean {
    return !this.denied() && this.caughtUp() && document.visibilityState === 'visible'
      && Boolean(this.selected());
  }
  /** Refresh the transcript after a new join before returning its read position. */
  private async reloadReadRow(): Promise<ChatConversation | undefined> {
    const previousJoin = this.selectedConversation()?.joinEventId;
    await this.list();
    const currentJoin = this.selectedConversation()?.joinEventId;
    if (previousJoin && currentJoin && previousJoin !== currentJoin) await this.refresh();
    return this.selectedConversation();
  }
  /** Match the saved message to its draft before reconnecting for the reply. */
  private async deliver(revision: number): Promise<void> {
    const command = this.pending!;
    await this.ensureConversation(command.conversationId);
    if (revision !== this.revision) return;
    const confirmed = this.messageOutcomeUnknown() && await savedChatChange(command);
    if (revision !== this.revision) return;
    if (!confirmed) {
      await sendChatMessage(command);
      if (revision !== this.revision) return;
    }
    // Give the temporary row the saved event's id so the later event replaces it.
    this.rows.update(rows => rows.some(row => row.id === command.id) ? rows : [...rows, {
      id: command.id, position: 0, type: 'message.posted', time: new Date().toISOString(),
      data: { text: command.text, authorId: this.memberId(),
        attachmentIds: command.attachmentIds },
    }]);
    this.drafts.confirmed(command.id);
    this.pending = undefined;
    this.socket.connect();
  }
  /** Wait for the new conversation to be readable before sending its first message. */
  private async ensureConversation(conversationId: string): Promise<void> {
    const revision = this.revision;
    if (this.selected() && this.selected() !== conversationId) throw new Error('Retry belongs to another session');
    if (!this.selected()) {
      await postChat('/api/conversations', { id: `create-${conversationId}`,
        conversationId, assistantId: this.selectedAssistantId(), mode: 'agent_session' });
      if (revision !== this.revision) return;
      // Access details appear after creation. Read again until they appear or the deadline passes.
      for (let attempt = 0; attempt < 50; attempt++) {
        await this.list();
        if (revision !== this.revision) return;
        if (this.conversations().some(row => row.conversationId === conversationId)) break;
        if (attempt === 49) throw new Error('Creation catch-up timed out');
        await waitForRead(200);
      }
      this.selected.set(conversationId);
      history.replaceState({}, '', `/workspace?conversation=${conversationId}`);
    }
  }
  /** Link each receipt to the intended draft even before the first message creates the chat. */
  async upload(file?: File, key?: string): Promise<void> {
    if (this.setupIssue()) return;
    const status = {
      pendingMessage: Boolean(this.pending),
      uploading: this.uploadBatch.uploading(),
      busy: this.busy(),
      denied: this.denied(),
      closed: hasSavedClose(this.selectedConversation(), this.rows()),
      hasAssistant: Boolean(this.assistantId()),
    };
    const allowed = canStartUpload(status);
    if (!allowed) return;
    const conversation = this.drafts.uploadId(this.selected());
    const pending = this.uploadBatch.start(file, conversation, key);
    if (!pending) return;
    const revision = this.revision;
    try {
      if (pending.file.size > 20 * 1024 * 1024) {
        throw new Error('File too large. Maximum size is 20 MiB.');
      }
      await this.ensureConversation(pending.conversation);
      if (revision !== this.revision) return;
      if (!this.uploadBatch.hasChip(pending.key)) return;
      if (!this.connected()) this.socket.connect();
      const receipt = await this.uploadBatch.sendFile(pending);
      if (revision !== this.revision) return;
      if (!this.uploadBatch.hasChip(pending.key)) return;
      this.uploadBatch.confirmed(receipt.fileId, receipt.scanWarning);
    } catch (error) {
      if (revision === this.revision) {
        const message = error instanceof Error ? error.message : 'Upload unavailable. Retry.';
        this.uploadBatch.failed(pending, message);
      }
    }
    finally {
      if (revision === this.revision)
        this.uploadBatch.finish();
    }
  }
  /** Retry only a file that still belongs to the current draft. */
  retryUpload(key: string): Promise<void> {
    return this.uploadBatch.retryKey(key, this.queued());
  }
  /** Let Stop request the current history after both parts of the session exist. */
  private catchUp(id: string, revision: number): Promise<void>
  {
    return this.history.catchUp(id, revision);
  }
  /** Keep the original command id available while a message awaits confirmation. */
  queuedReference(): string {
    return this.pending?.id ?? '';
  }
  /** Clear protected chat details on access loss and keep recoverable drafts otherwise. */
  private fail(error: Error): void {
    if (isChatAccessFailure(error)) {
      this.clearDenied();
    } else this.error.set(chatFailureMessage(error, Boolean(this.pending)));
  }
  /** Remove private chat data and invalidate late replies as soon as access is denied. */
  private clearDenied(): void {
    ++this.revision;
    this.denied.set(true);
    this.drafts.clear();
    this.uploadBatch.clear();
    this.rows.set([]);
    this.conversations.set([]);
    this.listHasMore.set(false);
    this.sessionListLoaded.set(false);
    this.assignment.clear();
    this.computer.set('ready');
    this.computerRecovered.set(false);
    this.computerLostAt.set('');
    this.selected.set('');
    this.history.clearDenied();
    this.readMarker.purge();
    this.pending = undefined;
    this.stopState.reset();
    this.sendFailure.set(undefined);
    this.busy.set(false);
    this.announcement.set('');
    this.reconnectedAt.set('');
    this.history.disconnect();
    history.replaceState({}, '', '/workspace');
    this.error.set('');
    this.loading.set(false);
    this.railLoading.set(false);
    this.railUnavailable.set(false);
  }
}
