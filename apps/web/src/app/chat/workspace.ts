import { PersonalConnectionNoticeComponent } from '../features/tools/personal/personal-connection-notice.component';
// Workspace grid and messages follow OpenCrane 1, commit 10abd0ef6 (AGPL-3.0-or-later).
// The bridge supplies all state; the screen follows the owner's Workspace Live design.
/* eslint max-lines: ["error", { max: 600, skipBlankLines: true, skipComments: true }] */
import { SignOutComponent } from '../elements/sign-out.component';
import { isOwnerOrAdmin } from '../../../state/navigation/organisation-pages';
import { HingeDrawerComponent } from '../elements/dialogs/hinge-drawer.component';
import { NavigationMenuComponent } from '../elements/dialogs/navigation-menu.component';
import { PaperSurface, DogEar } from '../elements/paper';
import { GrainLoaderComponent } from '../elements/status/grain-loader.component';
import { FlutterLoaderComponent } from '../elements/status/flutter-loader.component';
import { SharedStateComponent } from '../elements/status/shared-state.component';
import { ApprovalCards } from '../features/tools/approvals/approvals.component';
import { AssistantMarkdownComponent } from '../features/conversations/markdown/assistant-markdown.component';
import { BudgetStopNotice } from '../features/models/spending/budget-stop-notice.component';
import { ConversationFileCardComponent } from '../features/files/conversation-file-card.component';
import { CaptureStatusComponent } from '../features/computers/capture-status.component';
import { ToolActivityLineComponent } from '../features/conversations/workspace/tool-activity-line.component';
import { activityExpanded, nextExpandedActivity, turnTools } from '../features/conversations/workspace/activity-panel';
import { RecoveryNoticeComponent } from '../features/conversations/workspace/recovery-notice.component';
import { MemoryFreeNoticeComponent } from '../features/conversations/workspace/memory-free-notice.component';
import { MemoryPanelComponent } from '../features/memory/memory-panel.component';
import { movePanelTab } from '../features/conversations/workspace/panel-tab-keyboard';
import {
  ChangeDetectionStrategy, Component, ElementRef, HostListener, afterEveryRender,
  computed, effect, inject, signal,
  viewChild, type OnInit,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ChatIconComponent } from '../elements/chat-icon.component';
import { BrandMarkComponent } from '../elements/brand-mark.component';
import { findSessions, personalSessions, teamSessions } from '../../../state/conversations/session-search';
import { isTeamConversation, workspaceTitle } from '../../../state/conversations/conversations-data';
import { AiUsage } from './ai-usage';
import { UsageRecovery } from './usage-recovery';
import { UsageToggle } from './usage-toggle';
import { ChatSession } from './chat-session';
import { canShareFile, requestFileShare } from './file-sharing';
import { PayingGroupName } from '../../../state/conversations/paying-group-name';
import { ScreenshotCapture, captureView } from '../../../state/files/screenshot-capture';
import {
  budgetStoppedTurnIds, findToolRecord, hasHighlightedTool, rejectedScreenshotIds,
  toolKind as getToolKind, turnContent, turnOutcome, turnStatusIcon,
  type ChatAttachment,
} from '../../../state/conversations/chat-state';
import type { ToolActivityRecord, Turn } from '../../../state/conversations/chat-state.types';
import { ChatComposerComponent, composerReason } from '../features/conversations/elements/chat-composer.component';
import { ChatSetupComponent } from '../elements/chat-setup.component';
import { DraftWelcomeComponent } from '../features/conversations/workspace/draft-welcome.component';
import { CloseReview } from '../../../state/conversations/close-review.store';
import { CloseReviewDialogComponent } from '../features/conversations/elements/close-review-dialog.component';
import { FileDrop } from '../features/files/file-drop.directive';
import { WebSocketService } from '../../../state/connection/websocket.service';
import { FoldLoaderComponent } from '../elements/status/fold-loader.component';
import { FilePreviewComponent } from '../features/files/preview/file-preview.component';
import { LiveViewComponent } from '../features/computers/live-view/live-view.component';
import { organisationName } from '../core/organisation-name';

import {
  attachmentForPath, capturedByLine, fileCreator, fileName, fileType,
  hasScreenshotFile, hasTranscriptScreenshot, imageThumbnailUrl,
  isOwnedAgentFile, isScreenshotAttachment, savedScanWarning, screenshotFacts, screenshotIdFromFile,
} from '../../../state/files/file-presentation';
import { shortTime, utcDateTime } from '../../../state/presentation';
import { fileUrl } from '../../../state/files/file-url';

@Component({
  selector: 'oc-workspace',
  imports: [
    PersonalConnectionNoticeComponent, HingeDrawerComponent, NavigationMenuComponent, PaperSurface, DogEar, GrainLoaderComponent, FlutterLoaderComponent,
    SharedStateComponent, ApprovalCards, BudgetStopNotice, ConversationFileCardComponent, CaptureStatusComponent,
    ToolActivityLineComponent, RecoveryNoticeComponent, MemoryFreeNoticeComponent, MemoryPanelComponent, AssistantMarkdownComponent,
    FoldLoaderComponent, ChatComposerComponent, DraftWelcomeComponent, ChatSetupComponent, FileDrop, FilePreviewComponent, LiveViewComponent, CloseReviewDialogComponent,
    NgTemplateOutlet, ChatIconComponent, BrandMarkComponent, SignOutComponent, UsageToggle, UsageRecovery,
  ],
  providers: [ChatSession, AiUsage, WebSocketService, ScreenshotCapture],
  templateUrl: './workspace.html',
  styleUrls: [
    './workspace.css', '../features/conversations/markdown/transcript.css', './panel.css', './tool-details.css',
    './approval-header.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'shortcut($event)',
    '(document:click)': 'clearToolHighlight($event)',
    '(window:resize)': 'resized()',
  },
})
export class Workspace implements OnInit {
  protected readonly chat = inject(ChatSession);
  protected readonly usage = inject(AiUsage);
  protected readonly isOwnerOrAdmin = isOwnerOrAdmin;
  // Opening a draft makes the workspace ignore unfinished reads.
  protected readonly canOpenDraft = () =>
    Boolean(this.chat.memberId()) && this.chat.sessionListLoaded() && !this.chat.railLoading();
  protected readonly closeReview = new CloseReview(
    this.chat.load.bind(this.chat), this.chat.clearAfterAccessChange.bind(this.chat));
  protected readonly capture = inject(ScreenshotCapture);
  protected readonly draft = this.chat.drafts.text;
  protected readonly recipient = signal(true);
  protected readonly organisation = organisationName() || 'Your organisation';
  protected readonly initials = computed(() => this.chat.displayName().split(/\s+/).map(word => word[0]).slice(0, 2).join('').toUpperCase());
  protected readonly rail = signal(false);
  protected readonly panelTab = signal<'files' | 'activity' | 'memory'>('files');
  protected readonly approvalWaiting = signal(false);
  protected readonly activity = computed(() => {
    const tools = this.chat.turns().flatMap(turnTools);
    return tools.reverse();
  });
  protected readonly expandedActivity = signal('');
  protected readonly activityExpanded = activityExpanded;
  protected readonly toolKind = getToolKind;
  protected readonly desktop = signal(globalThis.innerWidth >= 1100);
  private readonly panel = signal<boolean | undefined>(undefined);
  protected readonly panelExpanded = computed(this.isPanelExpanded.bind(this));
  protected readonly preview = signal('');
  protected readonly search = signal('');
  protected readonly matchingSessions = computed(
    findSessions.bind(null, this.chat.conversations, this.search));
  protected readonly transcriptElement = viewChild<ElementRef<HTMLElement>>('transcript');
  private olderScroll: { height: number; top: number; conversationId: string } | undefined;
  protected readonly toolDetails = signal<{
    record: ToolActivityRecord;
    opener: HTMLElement;
  } | undefined>(undefined);
  protected readonly nativeDetailState = signal<'ready' | 'loading' | 'failed'>('ready');
  protected readonly highlightedToolId = signal('');
  protected readonly panelOverlay = signal(false);
  protected readonly searchDialog = viewChild<ElementRef<HTMLDialogElement>>('searchDialog');
  protected readonly screenshots = computed(this.screenshotFiles.bind(this));
  protected readonly uploads = computed(this.memberUploads.bind(this));
  protected readonly screenshotIds = computed(this.screenshotFileIds.bind(this));
  protected readonly rejectedScreenshotIds = computed(() => rejectedScreenshotIds(this.chat.rows()));
  protected readonly captureViewModel = computed(this.capturePresentation.bind(this));
  protected readonly statusChecking = signal(false);
  protected readonly files = computed(() => [...new Set(this.chat.turns().filter(turn => turn.author === 'agent').flatMap(turn => turn.files))]);
  protected readonly readableFiles = computed(this.publishedFiles.bind(this));
  protected readonly title = computed(this.currentTitle.bind(this));
  protected readonly payingGroup = new PayingGroupName(
    this.chat.clearAfterAccessChange.bind(this.chat));
  protected readonly teamConversations = computed(teamSessions.bind(null, this.chat.conversations));
  protected readonly personalConversations = computed(personalSessions.bind(null, this.chat.conversations));
  protected readonly reason = computed(() =>
    composerReason(this.chat, this.isClosedConversation(), this.recipient()));
  protected readonly lastConfirmedTurnAt = this.chat.lastConfirmedTurnAt;
  protected readonly teamSession = this.chat.teamSession;
  protected readonly composerPlaceholder = computed(this.messagePlaceholder.bind(this));
  private restoreComposerAfterRecovery = false;
  private previousComputerState = this.chat.computer();
  private lastTranscript = '';
  private pendingToolFocus = '';
  private focusComposerAfterNavigation = false;
  private previousCaptureConversation = this.chat.selected();
  private previousCaptureDenied = this.chat.denied();
  private readonly accessNotice = viewChild<ElementRef<HTMLElement>>('accessNotice');
  private readonly unavailableLink = viewChild<ElementRef<HTMLElement>>('unavailableLink');
  private focusAccess = false;
  private focusedUnavailable = false;
  private nativeDetailGeneration = 0;
  constructor() {
    effect(this.rememberRecoveryFocus.bind(this));
    effect(this.resetCaptureWhenSessionChanges.bind(this));
    effect(this.clearCloseAfterDenial.bind(this));
    effect(this.followOpenToolDetails.bind(this));
    effect(this.checkPayingGroupName.bind(this));
    afterEveryRender(this.afterRender.bind(this));
  }
  ngOnInit(): void { void this.chat.load(); }

  private checkPayingGroupName(): void {
    this.payingGroup.update(this.chat.selectedPayingGroupId(), this.chat.denied());
  }

  private clearCloseAfterDenial(): void {
    if (this.chat.denied()) this.closeReview.clear();
  }

  protected readonly send = this.chat.send.bind(this.chat);
  protected readonly shareFile = requestFileShare.bind(null, this.chat);
  protected readonly canShareFile = canShareFile.bind(null, this.chat);
  protected selectMemoryFree(): void {
    this.chat.chooseMemoryFree();
    this.focusComposer();
  }
  /** Offer a starter only in an empty new session and leave sending to the member. */
  protected useStarter(prompt: string): void {
    if (this.draft() || this.reason() || this.chat.selected() || this.chat.busy() || this.chat.queued()) return;
    this.draft.set(prompt);
    this.focusComposer();
  }
  protected readonly panelTabKeydown = movePanelTab;
  protected readonly turnOutcome = turnOutcome;
  protected readonly turnStatusIcon = turnStatusIcon;
  protected readonly stoppedTurnIds = computed(() => budgetStoppedTurnIds(this.chat.turns()));
  /** Give the memory notice the server’s reasons for blocking access. */
  protected memoryAdmissionDetail(): string {
    return this.chat.memoryAdmission().failing.join(' ');
  }
  private messagePlaceholder(): string {
    if (!this.teamSession()) return 'Message your agent…';
    const sessionTitle = this.chat.selectedConversation()?.title;
    if (!sessionTitle) return 'Message this private session…';
    return `Message #${sessionTitle}`;
  }
  protected readonly isTeamConversation = isTeamConversation;
  /** Return focus to the composer after setup succeeds unless the member has moved elsewhere. */
  protected async checkSetup(): Promise<void> {
    const session = this.chat.selected();
    await this.chat.assignment.recheck();
    if (session !== this.chat.selected() || this.chat.setupIssue() || this.chat.denied()) return;
    if (document.activeElement === document.body || document.activeElement?.closest('oc-chat-setup')) {
      this.focusComposerAfterNavigation = true;
      if (document.getElementById('message')) this.focusPendingComposer();
    }
  }
  protected newSession(): void {
    if (!this.canOpenDraft()) return;
    this.focusComposerAfterNavigation = this.rail();
    this.chat.newSession();
    this.recipient.set(true);
    this.rail.set(false);
    if (!this.focusComposerAfterNavigation) this.focusComposer();
  }
  private focusPendingComposer(): void {
    if (!this.focusComposerAfterNavigation || this.rail() || this.chat.loading()) {
      return;
    }
    if (document.querySelector('dialog[open]')) {
      return;
    }
    // Wait until the selected session shows an enabled composer outside the dialog.
    this.focusComposerAfterNavigation = false;
    this.focusComposer();
  }
  protected select(id: string): void {
    this.focusComposerAfterNavigation = true;
    void this.chat.select(id);
    this.rail.set(false);
    this.searchDialog()?.nativeElement.close();
  }
  /** Open an overlay on small screens without changing the desktop panel preference. */
  protected togglePanel(): void {
    if (this.chat.requestedUnavailable() || this.chat.requestedLookupFailed()) return;
    if (!this.desktop()) {
      this.panelOverlay.set(true);
    } else {
      this.panel.set(!this.panelExpanded());
    }
  }
  protected jumpToTool(id: string): void {
    if (this.panelOverlay()) {
      // Keep the transcript inactive until the drawer has closed.
      this.pendingToolFocus = id;
      this.panelOverlay.set(false);
    } else {
      this.focusTool(id);
    }
  }
  protected showActivity(tool: ToolActivityRecord): void {
    if (!tool.preview) {
      this.jumpToTool(tool.id);
      return;
    }
    const next = nextExpandedActivity(this.expandedActivity(), this.chat.selected(), tool.id);
    this.expandedActivity.set(next);
  }
  protected sessionPanelClosed(): void {
    this.panelOverlay.set(false);
    const targetId = this.pendingToolFocus;
    this.pendingToolFocus = '';
    if (targetId) this.focusTool(targetId);
  }
  private focusTool(id: string): void {
    this.highlightedToolId.set(id);
    const target = document.getElementById('tool-' + id);
    if (!(target instanceof HTMLButtonElement)) return;
    target.scrollIntoView({ block: 'center' });
    target.focus();
  }
  protected clearToolHighlight(event: MouseEvent): void {
    const target = event.target;
    if (target instanceof Element && target.closest('.tool-line, .activity-row')) return;
    this.highlightedToolId.set('');
  }
  protected isHighlighted(tools: ToolActivityRecord[]): boolean {
    return hasHighlightedTool(tools, this.highlightedToolId());
  }
  protected openToolDetails(record: ToolActivityRecord, opener: HTMLElement): void {
    if (!record.nativeRequestId) {
      return;
    }
    const generation = ++this.nativeDetailGeneration;
    this.toolDetails.set({ record, opener });
    this.nativeDetailState.set('loading');
    void this.refreshNativeDetails(record.id, generation);
  }
  protected closeToolDetails(): void {
    this.nativeDetailGeneration += 1;
    this.toolDetails.set(undefined);
    this.nativeDetailState.set('ready');
  }
  private async refreshNativeDetails(recordId: string, generation: number): Promise<void> {
    const conversationId = this.chat.selected();
    const refreshed = await this.chat.refresh();
    if (generation !== this.nativeDetailGeneration) return;
    if (this.chat.denied() || this.chat.selected() !== conversationId) return;
    if (this.toolDetails()?.record.id !== recordId) return;
    this.nativeDetailState.set(refreshed ? 'ready' : 'failed');
  }
  protected toolTime(record: ToolActivityRecord): string {
    return utcDateTime(record.time);
  }
  private followOpenToolDetails(): void {
    const details = this.toolDetails();
    if (!details) return;
    const currentRecord = findToolRecord(this.activity(), details.record.id);
    if (currentRecord === details.record) return;
    if (currentRecord) {
      this.toolDetails.set({ ...details, record: currentRecord });
      return;
    }
    this.toolDetails.set(undefined);
    requestAnimationFrame(this.focusTranscript.bind(this));
  }
  private focusTranscript(): void {
    this.transcriptElement()?.nativeElement.focus();
  }
  protected showFiles(): void {
    this.panelTab.set('files');
    if (!this.desktop()) {
      this.panelOverlay.set(true);
    } else {
      this.panel.set(true);
    }
  }
  protected captureBusy(): boolean {
    return this.capture.state().phase === 'saving' || this.statusChecking();
  }
  protected captureCanStart(): boolean {
    const state = this.capture.state();
    return state.phase !== 'unknown' || Boolean(state.checkedAt);
  }
  protected async startCapture(): Promise<void> {
    if (this.isClosedConversation()) return;
    await this.capture.start(this.chat.selected(), this.screenshotIds());
    await this.chat.refresh();
  }
  protected async repeatCapture(): Promise<void> {
    if (this.isClosedConversation()) return;
    await this.capture.repeat(this.chat.selected(), this.screenshotIds());
    await this.chat.refresh();
  }
  protected async checkCaptureStatus(): Promise<void> {
    const state = this.capture.state();
    if (state.phase !== 'unknown' || this.statusChecking()) return;
    this.statusChecking.set(true);
    try {
      const readSucceeded = await this.chat.refresh();
      if (!readSucceeded) {
        this.capture.markCheckFailed(state.startedAt);
        return;
      }
      this.capture.markChecked(state.startedAt);
      this.showFiles();
    } finally {
      this.statusChecking.set(false);
    }
  }
  protected showCaptureLine(): boolean {
    const state = this.capture.state();
    const model = this.captureViewModel();
    if (!model || this.chat.denied()) return false;
    if (state.phase === 'rejected' && this.rejectedScreenshotIds().includes(state.fileId)) {
      return false;
    }
    return true;
  }
  protected captureLineVisuallyHidden(): boolean {
    const state = this.capture.state();
    return state.phase === 'saved'
      && hasTranscriptScreenshot(state.fileId, this.screenshots(), this.chat.turns());
  }
  protected readonly hasScreenshotFile = hasScreenshotFile;
  protected captureAction(): void {
    if (this.isClosedConversation()) return;
    const model = this.captureViewModel();
    if (model?.kind === 'unknown') {
      void this.checkCaptureStatus();
      return;
    }
    if (model?.kind === 'failed' && model.safeToRetry) void this.repeatCapture();
  }
  protected readonly screenshotFacts = screenshotFacts;
  protected readonly savedScanWarning = savedScanWarning;
  /** Read attachment details only from this chat's visible records. */
  protected attachment(path: string) {
    return attachmentForPath(path, this.chat.attachments());
  }
  private memberUploads() {
    function isMemberUpload(file: ChatAttachment) { return !file.screenshot && !file.turnId; }
    const attachments = this.chat.attachments();
    return attachments.filter(isMemberUpload);
  }

  protected capturedLine(file: ChatAttachment): string {
    const facts = this.screenshotFacts(file);
    if (!facts) return 'Saved';
    const createdBy = file.uploadedBy === this.chat.memberId() ? 'you' : 'participant';
    return capturedByLine(createdBy, facts);
  }
  protected hideBrokenThumbnail(event: Event): void {
    const image = event.currentTarget;
    if (!(image instanceof HTMLImageElement)) return;
    const fallback = image.nextElementSibling;
    if (fallback instanceof HTMLElement) fallback.hidden = false;
    image.hidden = true;
  }
  /** Never identify the reader as the sender of someone else's screenshot. */
  protected screenshotCreator(path: string): 'you' | 'participant' {
    return this.attachment(path)?.uploadedBy === this.chat.memberId() ? 'you' : 'participant';
  }
  protected resized(): void {
    this.desktop.set(globalThis.innerWidth >= 1100);
    if (this.desktop()) this.panelOverlay.set(false);
    if (globalThis.innerWidth > 700) this.rail.set(false);
  }
  /**
   * Discard screenshots on a conversation change and clear private search and tool details on
   * access loss.
   */
  private resetCaptureWhenSessionChanges(): void {
    const conversationId = this.chat.selected();
    const denied = this.chat.denied();
    const conversationChanged = conversationId !== this.previousCaptureConversation;
    const accessWasRevoked = !this.previousCaptureDenied && denied;
    if (conversationChanged || accessWasRevoked) {
      this.capture.reset();
      this.preview.set('');
    }
    if (accessWasRevoked) {
      this.focusAccess = true;
      this.search.set('');
      this.toolDetails.set(undefined);
      this.nativeDetailState.set('ready');
      this.highlightedToolId.set('');
      this.approvalWaiting.set(false);
      this.panelOverlay.set(false);
      this.rail.set(false);
    }
    this.previousCaptureConversation = conversationId;
    this.previousCaptureDenied = denied;
  }
  private rememberRecoveryFocus(): void {
    const state = this.chat.computer();
    if (state === 'recovering' && this.previousComputerState !== 'recovering') {
      this.restoreComposerAfterRecovery = document.activeElement?.id === 'message';
    }
    this.previousComputerState = state;
  }
  private restoreRecoveryFocus(): void {
    if (!this.restoreComposerAfterRecovery || this.chat.computer() !== 'ready') return;
    this.restoreComposerAfterRecovery = false;
    const active = document.activeElement;
    if (active === document.body || active?.id === 'message') this.focusComposer();
  }
  private afterRender(): void {
    if (this.chat.requestedUnavailable() && !this.focusedUnavailable) {
      this.focusedUnavailable = true;
      this.unavailableLink()?.nativeElement.focus({ preventScroll: true });
    }
    if (!this.chat.requestedUnavailable()) this.focusedUnavailable = false;
    if (this.focusAccess) {
      this.focusAccess = false;
      const transcript = this.transcriptElement()?.nativeElement;
      if (transcript) transcript.scrollTop = 0;
      this.accessNotice()?.nativeElement.focus({ preventScroll: true });
    }
    const turns = this.chat.turns();
    const recovery = this.chat.computer() + String(this.chat.recoveredLostTurn());
    const renderedTurns = turns.map(turnContent);
    const privateTurnId = this.chat.privateReply()?.turnId ?? '';
    const content = recovery + privateTurnId + renderedTurns.join('');
    if (content !== this.lastTranscript) {
      this.lastTranscript = content;
      this.scrollAfterContentChange();
    }
    this.markReadAfterRender();
    this.focusPendingComposer();
    this.restoreRecoveryFocus();
  }
  private scrollAfterContentChange(): void {
    const element = this.transcriptElement()?.nativeElement;
    if (!element || this.chat.denied()) return;
    const snapshot = this.olderScroll;
    if (snapshot?.conversationId === this.chat.selected()) {
      // Wait for the older page before using its saved scroll position.
      if (this.chat.olderLoading()) return;
      requestAnimationFrame(this.restoreOlderScroll.bind(this, element, snapshot));
      return;
    }
    requestAnimationFrame(this.scrollTranscriptToBottom.bind(this, element));
  }
  private scrollTranscriptToBottom(element: HTMLElement): void {
    if (this.chat.denied()) return;
    element.scrollTop = element.scrollHeight;
    this.markReadAfterRender();
  }
  private restoreOlderScroll(
    element: HTMLElement,
    snapshot: NonNullable<Workspace['olderScroll']>,
  ): void {
    if (this.olderScroll !== snapshot) return;
    this.olderScroll = undefined;
    if (snapshot.conversationId !== this.chat.selected()) return;
    element.scrollTop = snapshot.top + element.scrollHeight - snapshot.height;
    this.markReadAfterRender();
  }
  private markReadAfterRender(): void {
    const element = this.transcriptElement()?.nativeElement;
    if (!element) return;
    const remaining = element.scrollHeight - element.scrollTop - element.clientHeight;
    void this.chat.markRendered(remaining < 80);
  }
  @HostListener('document:visibilitychange')
  protected visibilityChanged(): void {
    if (document.visibilityState === 'visible') this.markReadAfterRender();
  }
  protected transcriptScrolled(): void {
    this.markReadAfterRender();
    const element = this.transcriptElement()?.nativeElement;
    if (!element || element.scrollTop > 120 || this.chat.loading()
      || this.chat.olderLoading() || this.chat.olderFailure()) return;
    void this.loadOlder(element);
  }
  private async loadOlder(element: HTMLElement): Promise<void> {
    const oldestTurnId = this.chat.turns()[0]?.id;
    const snapshot = { height: element.scrollHeight, top: element.scrollTop,
      conversationId: this.chat.selected() };
    this.olderScroll = snapshot;
    const loaded = await this.chat.loadOlder();
    if (!loaded || this.chat.turns()[0]?.id === oldestTurnId) {
      if (this.olderScroll === snapshot) this.olderScroll = undefined;
      return;
    }
    // Restore after the page has rendered, even if a live update rendered first.
    requestAnimationFrame(this.restoreOlderScroll.bind(this, element, snapshot));
  }
  protected retryOlder(): void {
    const element = this.transcriptElement()?.nativeElement;
    if (element) void this.loadOlder(element);
  }
  /** Keep the side panel closed while the requested conversation cannot be shown. */
  private isPanelExpanded(): boolean {
    if (this.chat.requestedUnavailable() || this.chat.requestedLookupFailed()) return false;
    if (this.desktop()) return this.panel() ?? (!!this.chat.selected() || this.chat.denied());
    return this.panelOverlay();
  }
  private currentTitle(): string {
    const unavailable = this.chat.denied() || this.chat.requestedUnavailable()
      || this.chat.requestedLookupFailed();
    return workspaceTitle(unavailable, this.chat.selected(),
      this.chat.turns(), this.chat.conversations());
  }
  protected duration(start: string, end: string): number { return Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 1000)); }
  protected shortcut(event: KeyboardEvent): void {
    // Keep workspace shortcuts out of a dialog while it handles the keyboard.
    if (document.querySelector('dialog[open]')) return;
    if ((event.metaKey || event.ctrlKey) && (event.key.toLowerCase() === 'n' || (event.shiftKey && event.key.toLowerCase() === 'a'))) { event.preventDefault(); this.newSession(); }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); this.searchDialog()?.nativeElement.showModal(); }
  }
  protected focusComposer(): void { document.getElementById('message')?.focus(); }
  protected rowStatus(id: string, status = 'open'): string {
    if (id !== this.chat.selected()) return this.displayStatus(status);
    if (this.isClosedConversation()) return 'closed';
    if (this.chat.active()) return 'working';
    const current = this.chat.turns().filter(this.isAgentTurn.bind(this)).at(-1)?.state ?? status;
    return this.displayStatus(current);
  }
  private isAgentTurn(turn: Turn): boolean { return turn.author === 'agent'; }
  private displayStatus(status: string): string { return status === 'lost' ? 'failed' : status; }
  protected words(status: string): string { return ({ working: 'Working', done: 'Done', stopped: 'Stopped', failed: 'Failed', closed: 'Closed', open: 'Open' } as Record<string, string>)[status] ?? 'Open'; }
  protected time(value: string): string { return shortTime(value); }
  protected conversationStatus(): string {
    const announcement = this.chat.announcement();
    if (announcement) return announcement;
    if (this.chat.loading()) return 'Loading conversation…';
    if (this.chat.denied()) return 'Conversation access changed';
    return 'Conversation loaded';
  }
  protected isClosedConversation(): boolean {
    return this.closeReview.isClosed(this.chat.selectedConversation(), this.chat.rows());
  }
  protected readonly fileCreator = fileCreator;
  protected readonly fileUrl = fileUrl;
  protected readonly imageThumbnailUrl = imageThumbnailUrl;
  private publishedFiles(): string[] {
    return this.files().filter(this.canDownloadPreview.bind(this));
  }
  private screenshotFiles(): ChatAttachment[] {
    return this.chat.attachments().filter(isScreenshotAttachment);
  }
  private screenshotFileIds(): string[] {
    return this.screenshots().map(screenshotIdFromFile);
  }
  private capturePresentation() {
    return captureView(this.capture.state(), this.chat.attachments());
  }
  /** Check whether the current reader can download this attachment. */
  protected canDownload(path: string): boolean {
    const file = this.attachment(path);
    // Only the uploader can read regular uploads. Session members can read screenshots.
    return !!file && (!!file.screenshot || file.uploadedBy === this.chat.memberId());
  }
  /** Require a saved attachment before showing a preview. */
  protected canDownloadPreview(path: string): boolean {
    if (!this.attachment(path)) return false;
    // Keep downloads available for files made by this conversation's owner.
    const ownedAgentFile = isOwnedAgentFile(
      path, this.files(), this.chat.selected(), this.chat.conversations(), this.chat.memberId());
    return this.canDownload(path) || ownedAgentFile;
  }
  protected name(path: string): string { return fileName(path); }
  protected type(path: string): string { return fileType(path); }
}
