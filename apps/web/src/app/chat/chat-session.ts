/* eslint max-lines: ["error", { max: 750, skipBlankLines: true, skipComments: true }] */
import { SessionDrafts } from '../../../state/conversations/session-drafts';
import { PersonalAssignment } from '../../../state/conversations/personal-assignment';
import { PrivateReplyState } from '../../../state/conversations/private-reply';
import { sendUpload } from '../../../state/files/upload';
import { canStartUpload, uploadWaitReason } from '../../../state/conversations/chat-session-upload';
import { UploadBatch } from '../../../state/files/upload-batch';
import { toolTransitionAnnouncement } from '../../../state/conversations/chat-announcement';
import { Injectable, computed, effect, inject, signal, type OnDestroy } from '@angular/core';
import { sessionDefaults, chatFeedSchema, chatListSchema, chatSubscribeSchema, chatUpdateKind,
  type ChatRow, type ChatConversation, type ServerMessage } from '@opencrane/protocol';
import type { ChatContext, ComputerState, MemoryAdmission } from '@opencrane/protocol';
import { conversationSubscription } from '../../../state/conversations/direct-update';
import { isPrivateFrame } from '../../../state/connection/private-frame';
import { ConnectionState, WebSocketService } from '../../../state/connection/websocket.service';
import { waitForRead } from '../../../state/connection/read-retry';
import { isActiveTurn, lastConfirmedTurnAt, shouldShowMaintenance,
  recoveredLostTurn, shouldAnnounceBudgetStop, transcript, uploadedFile, hasSavedClose }
  from '../../../state/conversations/chat-state';
import { shortTime } from '../../../state/files/file-presentation';
import { ChatSendFailure, type SendFailure } from '../../../state/conversations/chat-session-http.types';
import { ChatSessionStop, type StopScreen } from '../../../state/conversations/chat-session-stop';
import {
  sessionWaiting, updateComputerStatus, applyComputerMessage,
} from '../../../state/conversations/chat-session-status';
import { chatError, isChatAccessFailure, readChatIdentity, readChatTail, ReadFailure, MessageRefused,
  failedChatSend, chatFailureMessage, postChat, requestChat, savedChatChange, sendChatMessage } from '../../../state/conversations/chat-session-http';
import { ReadMarker } from '../../../state/conversations/read-marker.store';
import type { PendingChatMessage } from '../../../state/conversations/pending-message.types';
import { displayAgentSessions, includeRequestedConversation, isTeamConversation,
  resumeAgentSession, selectedSessionPayingGroupId,
  updateSessionSummaries, selectedSessionAssistant }
  from '../../../state/conversations/conversations-data';

@Injectable()
export class ChatSession implements OnDestroy {
  private readonly socket = inject(WebSocketService);
  readonly conversations = signal<ChatConversation[]>([]);
  readonly rows = signal<ChatRow[]>([]);
  private readonly privateState = new PrivateReplyState(this);
  readonly privateReply = this.privateState.reply;
  readonly unavailablePrivateTurnId = this.privateState.unavailableTurnId.asReadonly();
  readonly selected = signal('');
  readonly memberId = signal('');
  readonly displayName = signal('You');
  readonly personalConnections = signal(false);
  readonly role = signal<ChatContext['role']>(undefined);
  readonly assistantId = signal<string | null>(null);
  readonly computer = signal<ComputerState>('ready');
  readonly dispatcherReady = signal(true);
  readonly computerRecovered = signal(false);
  readonly computerLostAt = signal('');
  readonly memoryAdmission = signal<MemoryAdmission>({
    state: 'disabled', failing: ['Private memory checks have not all passed.'],
  });
  readonly recoveredLostTurn = computed(() =>
    recoveredLostTurn(this.computerRecovered(), this.computerLostAt(), this.turns()));
  readonly executionMode = signal<'restricted' | 'memory_free'>('restricted');
  readonly loading = signal(true);
  readonly railLoading = signal(true);
  readonly railUnavailable = signal(false);
  readonly sessionListLoaded = signal(false);
  readonly listHasMore = signal(false);
  readonly requestedUnavailable = signal(false);
  readonly requestedLookupFailed = signal(false);
  readonly retryIn = signal(6);
  readonly waitSeconds = signal(0);
  readonly waiting = sessionWaiting(this);
  readonly waitingForMaintenance = computed(() => shouldShowMaintenance(
    this.waiting(), this.waitSeconds(), this.dispatcherReady()));
  readonly busy = signal(false);
  readonly error = signal('');
  readonly announcement = signal('');
  readonly reconnectedAt = signal('');
  readonly caughtUp = signal(false);
  readonly historyFailure = signal(false);
  readonly olderBefore = signal<number | null>(null);
  readonly olderLoading = signal(false);
  readonly olderFailure = signal(false);
  readonly denied = signal(false);
  private readonly sendFailure = signal<SendFailure>(undefined);
  readonly queued = computed(() => this.sendFailure() !== undefined);
  readonly messageOutcomeUnknown = computed(() => this.sendFailure() === ChatSendFailure.Unconfirmed);
  readonly connected = this.socket.isConnected;
  readonly turns = computed(() =>
    transcript(this.rows(), this.memberId(), this.stopState.stoppingTurnId(),
      [...this.uploadBatch.confirmedIds(), ...this.uploadBatch.hiddenIds()]));
  readonly selectedConversation = computed(() =>
    this.conversations().find(row => row.conversationId === this.selected()));
  readonly teamSession = computed(() => isTeamConversation(this.selectedConversation()));
  readonly selectedAssistantId = computed(
    selectedSessionAssistant.bind(null, this.selectedConversation, this.assistantId));
  readonly lastConfirmedTurnAt = computed(() => lastConfirmedTurnAt(this.turns()));
  readonly active = computed(() => this.turns().filter(isActiveTurn).at(-1));
  // Create Stop after its active turn signal exists.
  private readonly stopState: ChatSessionStop = new ChatSessionStop(this.stopScreen());
  readonly attachments = computed(() => this.rows().flatMap(row => { const file = uploadedFile(row); return file ? [file] : []; }));
  readonly uploadBatch = new UploadBatch(
    this.upload.bind(this), this.currentRevision.bind(this), this.rows);
  readonly uploadWaitReason = computed(() =>
    uploadWaitReason(this.uploadBatch.batchRunning() || this.uploadBatch.uploading()
      || this.uploadBatch.hasQueued(),
      this.uploadBatch.awaitingDelivery()));
  readonly assignment = new PersonalAssignment(this.socket, this);
  readonly setupIssue = computed(() => this.assignment.issueFor(this.teamSession()));
  readonly drafts = new SessionDrafts();
  /** Change this when the feed changes; old event positions and transcript then become invalid. */
  private generation = 0;
  /** Latest event position applied; resume the feed after this position. */
  private position = 0;
  /** Change on session switch or destroy so old async work can be ignored. */
  private revision = 0;
  private loadAttempt = 0;
  private sawReconnecting = false;
  private conversationReady = false;
  private historyLoading = false;
  private historyRun = 0;
  private needsReplacement = false;
  private bufferedRows: ChatRow[] = [];
  private readonly readMarker = new ReadMarker(
    this.selected.bind(this), this.readAllowed.bind(this),
    this.reloadReadRow.bind(this), this.clearDenied.bind(this));
  private reconnectCount = 0;
  private pending: PendingChatMessage | undefined;
  private subscription = this.socket.received.subscribe(message => this.receive(message));
  private readonly accessLossSubscription = this.socket.accessLost.subscribe(this.clearDenied.bind(this));
  private readonly connectionCloseSubscription = this.socket.connectionClosed.subscribe(
    this.socketClosed.bind(this));

  private readonly computerMessages = {
    computer: this.computer, announcement: this.announcement,
    dispatcherReady: this.dispatcherReady, computerRecovered: this.computerRecovered,
    computerLostAt: this.computerLostAt,
  };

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
    effect(this.subscribeWhenConnected.bind(this));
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
  private isCurrentLoad(revision: number, attempt: number): boolean {
    return revision === this.revision && attempt === this.loadAttempt;
  }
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
    this.sawReconnecting = false;
    this.resetHistoryRead();
    this.needsReplacement = false;
    this.stopState.reset();
    this.reconnectCount = 0;
    this.reconnectedAt.set('');
    this.announcement.set('');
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
    this.selected.set(id); this.rows.set([]); this.position = 0; this.generation = 0;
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
  chooseMemoryFree(): void {
    if (this.busy() || this.queued()) return;
    this.executionMode.set('memory_free');
    this.announcement.set(
      'Memory-free selected. This turn has no earlier context and writes to the shared disk.');
  }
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
    this.position = 0; this.generation = 0; this.computer.set('ready'); this.loading.set(false);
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
  async retryRead(): Promise<void> {
    if (this.selected()) await this.refresh();
    else await this.load();
  }
  /** Prepend earlier rows only while the member still has access to the same history. */
  async loadOlder(): Promise<boolean> {
    const before = this.olderBefore();
    if (!before || this.olderLoading() || this.denied() || !this.selected()) return false;
    const revision = this.revision;
    const conversationId = this.selected();
    const generation = this.generation;
    this.olderLoading.set(true);
    this.olderFailure.set(false);
    try {
      const path = `/api/conversations/${conversationId}/messages?before=${before}&limit=50`;
      const feed = await requestChat(path, chatFeedSchema);
      if (revision !== this.revision || conversationId !== this.selected()) return false;
      if (feed.generation !== generation) {
        this.needsReplacement = true;
        await this.catchUp(conversationId, revision);
        return false;
      }
      this.rows.update(rows => [...feed.rows, ...rows]);
      this.olderBefore.set(feed.before ?? null);
      return true;
    } catch (error) {
      if (revision === this.revision) {
        if (error instanceof Error && isChatAccessFailure(error)) {
          this.clearDenied();
        } else {
          this.olderFailure.set(true);
        }
      }
      return false;
    } finally {
      if (revision === this.revision) this.olderLoading.set(false);
    }
  }
  async markRendered(nearNewest: boolean): Promise<void> {
    await this.readMarker.rendered(this.rows(), this.caughtUp(),
      document.visibilityState === 'visible', nearNewest);
  }
  reconnect(): void { if (!this.denied()) this.socket.connect(); }
  selectedPayingGroupId(): string {
    return selectedSessionPayingGroupId(this.conversations(), this.selected());
  }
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
      && previous.joinEventId !== current.joinEventId) this.resetForNewJoin();
    this.readMarker.setRow(current);
  }
  private resetForNewJoin(): void {
    // Clear old rows before the new join can acknowledge anything on screen.
    this.resetHistoryRead();
    this.rows.set([]);
    this.position = 0;
    this.generation = 0;
    this.socket.disconnect();
  }
  private resetHistoryRead(): void {
    // Discard the old read and the live rows that were waiting for it.
    this.caughtUp.set(false);
    this.conversationReady = false;
    this.historyRun += 1;
    this.historyLoading = false;
    this.historyFailure.set(false);
    this.olderBefore.set(null);
    this.olderLoading.set(false);
    this.olderFailure.set(false);
    this.bufferedRows = [];
  }
  private readAllowed(): boolean {
    return !this.denied() && this.caughtUp() && document.visibilityState === 'visible'
      && Boolean(this.selected());
  }
  private async reloadReadRow(): Promise<ChatConversation | undefined> {
    const previousJoin = this.selectedConversation()?.joinEventId;
    await this.list();
    const currentJoin = this.selectedConversation()?.joinEventId;
    if (previousJoin && currentJoin && previousJoin !== currentJoin) await this.refresh();
    return this.selectedConversation();
  }
  private socketClosed(): void {
    this.conversationReady = false;
    this.caughtUp.set(false);
    this.reconnectedAt.set('');
    if (this.announcement().includes("You're caught up")) this.announcement.set('');
  }
  /** Follow the selected conversation only when its socket is open. */
  private subscribeWhenConnected(): void
  {
    if (this.denied() || !this.selected())
      return;
    const state = this.socket.state();
    if (state === ConnectionState.Reconnecting)
      this.sawReconnecting = true;
    if (state === ConnectionState.Reconnecting || state === ConnectionState.Connecting)
    {
      this.conversationReady = false;
      this.caughtUp.set(false);
    }
    if (state !== ConnectionState.Open)
      return;
    this.socket.send(conversationSubscription(this.selected(), this.position, this.generation));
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
      const reportProgress = this.uploadBatch.reportProgress.bind(this.uploadBatch);
      this.uploadBatch.transfer = sendUpload(
        pending.conversation, pending.file, pending.key, reportProgress,
      );
      const receipt = await this.uploadBatch.transfer.completed;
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
      if (revision === this.revision) this.uploadBatch.uploading.set(false);
    }
  }
  retryUpload(key: string): Promise<void> {
    return this.uploadBatch.retryKey(key, this.queued());
  }
  /** Read successive pages until the saved history reaches the current live position. */
  private async catchUp(id: string, revision: number): Promise<void> {
    const run = ++this.historyRun;
    this.historyLoading = true;
    this.caughtUp.set(false);
    try {
      if (this.needsReplacement || this.position === 0) {
        await this.readTail(id, revision, run);
      } else {
        let more = true;
        while (more) {
          const path = `/api/conversations/${id}/messages?since=${this.position}`;
          const feed = await requestChat(path, chatFeedSchema);
          if (!this.isCurrentHistoryRun(revision, run)) return;
          this.privateState.checkProjection(feed.generation);
          if (this.resetChangedGeneration(feed.generation)) {
            await this.readTail(id, revision, run);
            break;
          }
          this.generation = feed.generation;
          updateComputerStatus(this.computer, this.announcement, feed.computerState);
          this.dispatcherReady.set(feed.dispatcherReady ?? true);
          this.computerRecovered.set(feed.computerRecovered ?? false);
          this.computerLostAt.set(feed.computerLostAt ?? '');
          for (const row of feed.rows) this.apply(row);
          // Keep the saved position when a page contains only hidden records.
          if (feed.rows.length === 0) this.position = Math.max(this.position, feed.position);
          more = feed.rows.length > 0 && this.position < feed.position;
        }
      }
      this.historyFailure.set(false);
    } catch (error) {
      if (revision === this.revision && run === this.historyRun) this.historyFailure.set(true);
      throw error;
    } finally {
      this.endHistoryRun(run, revision);
    }
  }
  private isCurrentHistoryRun(revision: number, run: number): boolean {
    return revision === this.revision && run === this.historyRun;
  }
  /** Replace the transcript only if this is still the active history read. */
  private async readTail(id: string, revision: number, run: number): Promise<void> {
    const feed = await readChatTail(id, 50);
    if (!this.isCurrentHistoryRun(revision, run)) return;
    this.privateState.checkProjection(feed.generation);
    this.rows.set(feed.rows);
    this.position = feed.position;
    this.generation = feed.generation;
    this.olderBefore.set(feed.before ?? null);
    updateComputerStatus(this.computer, this.announcement, feed.computerState);
    this.dispatcherReady.set(feed.dispatcherReady ?? true);
    this.computerRecovered.set(feed.computerRecovered ?? false);
    this.computerLostAt.set(feed.computerLostAt ?? '');
    this.needsReplacement = false;
    for (const row of feed.rows) {
      this.privateState.apply(row, false);
      this.stopState.apply(row);
    }
    const summaries = updateSessionSummaries(
      this.conversations(), this.selected(), this.rows(), this.turns());
    this.conversations.set(summaries);
  }
  private endHistoryRun(run: number, revision: number): void {
    if (revision !== this.revision || run !== this.historyRun) return;
    this.historyLoading = false;
    if (!this.historyFailure()) this.finishCatchUp();
  }
  private resetChangedGeneration(generation: number): boolean {
    if (!this.position || generation === this.generation) return false;
    this.position = 0;
    this.rows.set([]);
    this.bufferedRows = [];
    this.olderBefore.set(null);
    return true;
  }
  private finishCatchUp(): void {
    const buffered = this.bufferedRows.sort((left, right) => left.position - right.position);
    this.bufferedRows = [];
    for (const row of buffered) this.apply(row);
    if (!this.conversationReady || !this.connected()) return;
    this.caughtUp.set(true);
    if (!this.sawReconnecting) return;
    this.sawReconnecting = false;
    this.reconnectCount += 1;
    const connectedAt = new Date().toISOString();
    this.reconnectedAt.set(connectedAt);
    const words = this.reconnectCount === 1 ? 'Reconnected at' : 'Reconnected again at';
    this.announcement.set(`${words} ${shortTime(connectedAt)}. You're caught up.`);
  }
  /** Apply only public messages for the open conversation while the member has access. */
  private receive(message: ServerMessage): void
  {
    if (isPrivateFrame(message) || this.denied() || !this.selected())
      return;
    if (!('topic' in message) || message.topic !== chatSubscribeSchema.shape.topic.value
      || message.conversationId !== this.selected())
      return;
    if (message.type === chatUpdateKind.refused)
      return this.fail(new ReadFailure(403));
    if (message.type === chatUpdateKind.resync)
    {
      this.conversationReady = false;
      this.caughtUp.set(false);
      // Keep the checked transcript until every replacement page has arrived.
      this.needsReplacement = true;
      this.bufferedRows = [];
      this.sawReconnecting = true;
      this.socket.disconnect();
      const revision = this.revision;
      void this.reloadAfterResync(this.selected(), revision);
      return;
    }
    this.conversationReady = message.type === chatUpdateKind.ready || this.conversationReady;
    this.generation = message.generation;
    applyComputerMessage(this.computerMessages, message);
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
  private async reloadAfterResync(id: string, revision: number): Promise<void> {
    try {
      await this.catchUp(id, revision);
      if (revision === this.revision) this.socket.connect();
    } catch (error) {
      if (revision === this.revision) this.fail(chatError.parse(error));
    }
  }
  /** Apply a checked live update before announcing new tool or spending activity. */
  private receiveRow(row: ChatRow): void {
    const announceBudgetStop = shouldAnnounceBudgetStop(row, this.turns);
    const added = this.apply(row, this.conversationReady);
    const toolAnnouncement = toolTransitionAnnouncement(
      added, this.conversationReady, row, this.turns());
    if (toolAnnouncement) this.announcement.set(toolAnnouncement);
    if (added && announceBudgetStop) {
      this.announcement.set(`Spending limit reached · ${shortTime(row.time)}`);
    }
  }
  queuedReference(): string {
    return this.pending?.id ?? '';
  }
  private apply(row: ChatRow, liveStart = false): boolean {
    if (row.position <= this.position) return false;
    this.privateState.apply(row, liveStart);
    this.position = row.position;
    this.rows.update(rows => [...rows.filter(existing => existing.id !== row.id), row].sort((a, b) => (a.position || Infinity) - (b.position || Infinity)));
    const summaries = updateSessionSummaries(
      this.conversations(), this.selected(), this.rows(), this.turns());
    this.conversations.set(summaries);
    this.stopState.apply(row);
    return true;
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
    this.position = 0;
    this.generation = 0;
    this.historyRun += 1;
    this.historyLoading = false;
    this.needsReplacement = false;
    this.olderBefore.set(null);
    this.olderLoading.set(false);
    this.olderFailure.set(false);
    this.bufferedRows = [];
    this.caughtUp.set(false);
    this.historyFailure.set(false);
    this.readMarker.purge();
    this.pending = undefined;
    this.stopState.reset();
    this.sendFailure.set(undefined);
    this.busy.set(false);
    this.announcement.set('');
    this.reconnectedAt.set('');
    this.conversationReady = false;
    this.socket.disconnect();
    history.replaceState({}, '', '/workspace');
    this.error.set('');
    this.loading.set(false);
    this.railLoading.set(false);
    this.railUnavailable.set(false);
  }
}
