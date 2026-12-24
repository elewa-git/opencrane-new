/** @file Connect assistant conversations to the composer, transcript and session panels. */

import { PersonalConnectionNoticeComponent } from '../../tools/personal/personal-connection-notice.component';
// Workspace grid and messages follow OpenCrane 1, commit 10abd0ef6 (AGPL-3.0-or-later).
// The bridge supplies all state; the screen follows the owner's Workspace Live design.
import { SignOutComponent } from '../../identity/elements/sign-out.component';
import { isOwnerOrAdmin } from '../../../core/organisation-menu';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import { NavigationMenuComponent } from '../../../elements/dialogs/menu/navigation-menu.component';
import { PaperSurface, DogEar } from '../../../elements/appearance/paper';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { FlutterLoaderComponent } from '../../../elements/status/loaders/flutter-loader.component';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { ApprovalsComponent } from '../../tools/approvals/approvals.component';
import { AssistantMarkdownComponent } from '../markdown/assistant-markdown.component';
import { BudgetStopNoticeComponent } from '../../models/spending/budget-stop-notice.component';
import { ConversationFileCardComponent } from '../../files/card/conversation-file-card.component';
import { CaptureStatusComponent } from '../../computers/capture-status.component';
import { ToolActivityLineComponent } from './activity/tool-activity-line.component';
import { TranscriptScrollStore } from '../../../../../state/conversations/workspace/transcript-scroll.store';
import { ActivityPanelStore } from '../../../../../state/conversations/workspace/activity-panel.store';
import { ReadState } from '../../../../../state/conversations/read-state.types';
import { RecoveryNoticeComponent } from './recovery/recovery-notice.component';
import { MemoryFreeNoticeComponent } from './memory/memory-free-notice.component';
import { MemoryPanelComponent } from '../../memory/memory-panel.component';
import { movePanelTab } from './panel/panel-tab-keyboard';
import {
  ChangeDetectionStrategy, Component, ElementRef, HostListener, afterEveryRender,
  computed, effect, inject,
  viewChild, type OnInit,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { ChatConversation } from '@opencrane/protocol';
import { ChatIconComponent } from '../../../elements/chat-icon.component';
import { BrandMarkComponent } from '../../../elements/appearance/brand-mark.component';
import { personalSessions, teamSessions } from '../../../../../state/conversations/list/session-search';
import { isTeamConversation, workspaceTitle } from '../../../../../state/conversations/conversations-data';
import { AiUsage } from '../../../../../state/conversations/usage/ai-usage';
import { UsageRecoveryComponent } from './usage/usage-recovery.component';
import { UsageToggleComponent } from './usage/usage-toggle.component';
import { ChatSession } from '../../../../../state/conversations/chat-session';
import { canShareFile, requestFileShare } from '../../../../../state/conversations/files/file-sharing';
import { turnLabel } from '../../../../../state/conversations/turns/chat-announcement';
import { PayingGroupNameStore } from '../../../../../state/conversations/usage/paying-group-name.store';
import { ScreenshotCaptureStore } from '../../../../../state/files/screenshots/screenshot-capture.store';
import { WorkspacePanelStore } from '../../../../../state/conversations/workspace/workspace-panel.store';
import { WorkspaceTab, type TranscriptPosition } from '../../../../../state/conversations/workspace/workspace.types';
import { WorkspaceFilesStore } from '../../../../../state/files/workspace/workspace-files.store';
import {
  budgetStoppedTurnIds, isAgentTurn,
  toolKind as getToolKind, turnContent, turnOutcome, turnStatusIcon,
} from '../../../../../state/conversations/turns/chat-state';
import { TurnAuthor, type ToolActivityRecord } from '../../../../../state/conversations/turns/chat-state.types';
import { ChatComposerComponent, composerReason } from '../elements/chat-composer.component';
import { ChatSetupComponent } from '../../../elements/chat/chat-setup.component';
import { DraftWelcomeComponent } from './welcome/draft-welcome.component';
import { CloseReviewStore } from '../../../../../state/conversations/controls/close-review.store';
import { CloseReviewDialogComponent } from '../elements/close/close-review-dialog.component';
import { FileDrop } from '../../files/file-drop.directive';
import { WebSocketService } from '../../../../../state/connection/websocket.service';
import { FoldLoaderComponent } from '../../../elements/status/loaders/fold-loader.component';
import { FilePreviewComponent } from '../../files/preview/file-preview.component';
import { LiveViewComponent } from '../../computers/live-view/live-view.component';
import { organisationName } from '../../../core/organisation-name';

import {
  fileCreator, fileName, fileType, hasScreenshotFile, imageThumbnailUrl,
  savedScanWarning, screenshotFacts,
} from '../../../../../state/files/file-presentation';
import { knownLabel, shortTime, utcDateTime } from '../../../../../state/presentation';
import { fileUrl } from '../../../../../state/files/file-url';

// A lost turn uses the failed status before the list looks up its label.
const readThresholdPixels = 80;
const earlierPageThresholdPixels = 120;
const sessionStatusLabels = {
  working: 'Working',
  done: 'Done',
  stopped: 'Stopped',
  failed: 'Failed',
  closed: 'Closed',
  open: 'Open',
} satisfies Record<Exclude<ChatConversation['status'], 'lost' | undefined>, string>;

/** Present one assistant workspace and restore focus when a panel or conversation changes. */
@Component({
  selector: 'oc-workspace',
  imports: [
    PersonalConnectionNoticeComponent, OverlayPanelComponent, NavigationMenuComponent, PaperSurface, DogEar, GrainLoaderComponent, FlutterLoaderComponent,
    SharedStateComponent, ApprovalsComponent, BudgetStopNoticeComponent, ConversationFileCardComponent, CaptureStatusComponent,
    ToolActivityLineComponent, RecoveryNoticeComponent, MemoryFreeNoticeComponent, MemoryPanelComponent, AssistantMarkdownComponent,
    FoldLoaderComponent, ChatComposerComponent, DraftWelcomeComponent, ChatSetupComponent, FileDrop, FilePreviewComponent, LiveViewComponent, CloseReviewDialogComponent,
    NgTemplateOutlet, ChatIconComponent, BrandMarkComponent, SignOutComponent, UsageToggleComponent, UsageRecoveryComponent,
  ],
  providers: [ChatSession, AiUsage, WebSocketService, ScreenshotCaptureStore],
  templateUrl: './workspace.component.html',
  styleUrls: [
    './workspace.component.css', '../markdown/transcript.css', './panel.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'shortcut($event)',
    '(document:click)': 'clearToolHighlight($event)',
    '(window:resize)': 'resized()',
  },
})
export class WorkspaceComponent implements OnInit
{
  protected readonly chat = inject(ChatSession);
  protected readonly usage = inject(AiUsage);
  protected readonly isOwnerOrAdmin = isOwnerOrAdmin;
  // Opening a draft makes the workspace ignore unfinished reads.
  /** Wait for the member and conversation list before creating a new draft. */
  protected readonly canOpenDraft = () =>
    Boolean(this.chat.memberId()) && this.chat.sessionListLoaded() && !this.chat.railLoading();
  protected readonly closeReview = new CloseReviewStore(
    this.chat.load.bind(this.chat), this.chat.clearAfterAccessChange.bind(this.chat));
  protected readonly capture = inject(ScreenshotCaptureStore);
  protected readonly draft = this.chat.drafts.text;
  protected readonly view = new WorkspacePanelStore(this.chat, globalThis.innerWidth);
  protected readonly tabs = WorkspaceTab;
  protected readonly organisation = organisationName() || 'Your organisation';
  protected readonly initials = computed(() => this.chat.displayName().split(/\s+/).map(word => word[0]).slice(0, 2).join('').toUpperCase());
  protected readonly activityPanel = new ActivityPanelStore(this.chat);
  protected readonly activity = this.activityPanel.activity;
  protected readonly readState = ReadState;
  protected readonly toolKind = getToolKind;
  protected readonly transcriptElement = viewChild<ElementRef<HTMLElement>>('transcript');
  private readonly scroll = new TranscriptScrollStore();
  protected readonly toolDetails = this.activityPanel.details;
  protected readonly nativeDetailState = this.activityPanel.detailState;
  protected toolOpener: HTMLElement | undefined;
  protected readonly searchDialog = viewChild<ElementRef<HTMLDialogElement>>('searchDialog');
  protected readonly authors = TurnAuthor;
  protected readonly turnLabel = turnLabel;
  protected readonly fileView = new WorkspaceFilesStore(
    this.chat, this.capture, this.isClosedConversation.bind(this), this.view.showFiles.bind(this.view));
  protected readonly title = computed(this.currentTitle.bind(this));
  protected readonly payingGroup = new PayingGroupNameStore(
    this.chat.clearAfterAccessChange.bind(this.chat));
  protected readonly teamConversations = computed(teamSessions.bind(null, this.chat.conversations));
  protected readonly personalConversations = computed(personalSessions.bind(null, this.chat.conversations));
  protected readonly reason = computed(this.composerRestriction.bind(this));
  protected readonly lastConfirmedTurnAt = this.chat.lastConfirmedTurnAt;
  protected readonly teamSession = this.chat.teamSession;
  protected readonly composerPlaceholder = computed(this.messagePlaceholder.bind(this));
  private restoreComposerAfterRecovery = false;
  private previousComputerState = this.chat.computer();
  private pendingToolFocus = '';
  private focusComposerAfterNavigation = false;
  private previousCaptureConversation = this.chat.selected();
  private previousCaptureDenied = this.chat.denied();
  private readonly accessNotice = viewChild<ElementRef<HTMLElement>>('accessNotice');
  private readonly unavailableLink = viewChild<ElementRef<HTMLElement>>('unavailableLink');
  private focusAccess = false;
  private focusedUnavailable = false;
  /** Track selections, access and focus changes for the lifetime of this workspace. */
  constructor() {
    effect(this.rememberRecoveryFocus.bind(this));
    effect(this.resetCaptureWhenSessionChanges.bind(this));
    effect(this.clearCloseAfterDenial.bind(this));
    effect(this.followOpenToolDetails.bind(this));
    effect(this.checkPayingGroupName.bind(this));
    afterEveryRender(this.afterRender.bind(this));
  }
  /** Load the member and their saved conversations when the page opens. */
  ngOnInit(): void { void this.chat.load(); }

  /** Show the current payer only while this conversation remains available. */
  private checkPayingGroupName(): void {
    this.payingGroup.update(this.chat.selectedPayingGroupId(), this.chat.denied());
  }

  /** Dismiss a close review when the member can no longer see the conversation. */
  private clearCloseAfterDenial(): void {
    if (this.chat.denied()) this.closeReview.clear();
  }

  protected readonly send = this.chat.send.bind(this.chat);
  protected readonly shareFile = requestFileShare.bind(null, this.chat);
  protected readonly canShareFile = canShareFile.bind(null, this.chat);
  /** Request a turn without earlier context and return focus to the message box. */
  protected selectMemoryFree(): void {
    this.chat.chooseMemoryFree();
    this.focusComposer();
  }
  /** Explain why this session or recipient cannot currently receive a message. */
  private composerRestriction(): string
  {
    return composerReason(this.chat, this.isClosedConversation(), this.view.recipient());
  }

  /** Offer a starter only in an empty new session and leave sending to the member. */
  protected useStarter(prompt: string): void {
    if (this.draft() || this.reason() || this.chat.selected() || this.chat.busy() || this.chat.queued()) return;
    this.chat.drafts.edit(prompt);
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
  /** Distinguish a private session with a shared assistant from a personal chat. */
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
  /** Close navigation and focus the new draft after the session list has loaded. */
  protected newSession(): void {
    if (!this.canOpenDraft()) return;
    this.focusComposerAfterNavigation = this.view.navigation.open();
    this.chat.newSession();
    this.view.newDraft();
    if (!this.focusComposerAfterNavigation) this.focusComposer();
  }
  /** Wait for navigation and open dialogs to finish before moving focus to the composer. */
  private focusPendingComposer(): void {
    if (!this.focusComposerAfterNavigation || this.view.navigation.open() || this.chat.loading()) {
      return;
    }
    if (document.querySelector('dialog[open]')) {
      return;
    }
    // Wait until the selected session shows an enabled composer outside the dialog.
    this.focusComposerAfterNavigation = false;
    this.focusComposer();
  }
  /** Close the session picker while the selected conversation loads. */
  protected select(id: string): void {
    this.focusComposerAfterNavigation = true;
    void this.chat.select(id);
    this.view.navigation.close();
    this.searchDialog()?.nativeElement.close();
  }
  /** Close the activity drawer before moving focus into the transcript. */
  protected jumpToTool(id: string): void {
    if (this.view.overlay()) {
      // Keep the transcript inactive until the drawer has closed.
      this.pendingToolFocus = id;
      this.view.closeDrawer();
    } else {
      this.focusTool(id);
    }
  }
  /** Expand a preview or jump to the original tool action when no preview is available. */
  protected showActivity(tool: ToolActivityRecord): void {
    if (!tool.preview) {
      this.jumpToTool(tool.id);
      return;
    }
    this.activityPanel.toggle(tool.id);
  }
  /** Return focus to the requested tool when the phone drawer finishes closing. */
  protected sessionPanelClosed(): void {
    this.view.closeDrawer();
    const targetId = this.pendingToolFocus;
    this.pendingToolFocus = '';
    if (targetId) this.focusTool(targetId);
  }
  /** Highlight a tool action and bring its button into view. */
  private focusTool(id: string): void {
    this.activityPanel.highlight(id);
    const target = document.getElementById('tool-' + id);
    if (!(target instanceof HTMLButtonElement)) return;
    target.scrollIntoView({ block: 'center' });
    target.focus();
  }
  /** Keep the current highlight only while the person clicks within tool activity. */
  protected clearToolHighlight(event: MouseEvent): void {
    const target = event.target;
    if (target instanceof Element && target.closest('.tool-line, .activity-row')) return;
    this.activityPanel.clearHighlight();
  }
  /** Only native requests use the drawer. Keep the opener here for focus restoration. */
  protected openToolDetails(record: ToolActivityRecord, opener: HTMLElement): void
  {
    if (!record.nativeRequestId)
      return;
    this.toolOpener = opener;
    this.activityPanel.open(record);
  }

  /** Release the opener when the drawer closes. */
  protected closeToolDetails(): void
  {
    this.activityPanel.close();
    this.toolOpener = undefined;
  }

  /** Display the saved tool time in UTC. */
  protected toolTime(record: ToolActivityRecord): string {
    return utcDateTime(record.time);
  }
  /** Return to the transcript if the saved request has disappeared. */
  private followOpenToolDetails(): void
  {
    if (!this.activityPanel.requestDisappeared())
      return;
    this.toolOpener = undefined;
    requestAnimationFrame(this.focusTranscript.bind(this));
  }

  /** Restore keyboard focus when the selected action disappears. */
  private focusTranscript(): void {
    this.transcriptElement()?.nativeElement.focus();
  }
  protected readonly hasScreenshotFile = hasScreenshotFile;
  protected readonly screenshotFacts = screenshotFacts;
  protected readonly savedScanWarning = savedScanWarning;
  /** Show the file fallback when the browser cannot load a thumbnail. */
  protected hideBrokenThumbnail(event: Event): void {
    const image = event.currentTarget;
    if (!(image instanceof HTMLImageElement)) return;
    const fallback = image.nextElementSibling;
    if (fallback instanceof HTMLElement) fallback.hidden = false;
    image.hidden = true;
  }
  /** Let the workspace decide which controls still fit on screen. */
  protected resized(): void
  {
    this.view.resized(globalThis.innerWidth);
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
      this.view.closePreview();
    }
    if (accessWasRevoked) {
      this.focusAccess = true;
      this.view.searchFor('');
      this.activityPanel.clearAccess();
      this.toolOpener = undefined;
      this.view.closeAfterAccessLoss();
    }
    this.previousCaptureConversation = conversationId;
    this.previousCaptureDenied = denied;
  }
  /** Remember whether the message box had focus when computer recovery started. */
  private rememberRecoveryFocus(): void {
    const state = this.chat.computer();
    if (state === 'recovering' && this.previousComputerState !== 'recovering') {
      this.restoreComposerAfterRecovery = document.activeElement?.id === 'message';
    }
    this.previousComputerState = state;
  }
  /** Restore typing after recovery only if the user has not moved focus elsewhere. */
  private restoreRecoveryFocus(): void {
    if (!this.restoreComposerAfterRecovery || this.chat.computer() !== 'ready') return;
    this.restoreComposerAfterRecovery = false;
    const active = document.activeElement;
    if (active === document.body || active?.id === 'message') this.focusComposer();
  }
  /** Apply focus, scrolling and read updates once the new content is visible. */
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
    if (this.scroll.contentChanged(content)) {
      this.scrollAfterContentChange();
    }
    this.markReadAfterRender();
    this.focusPendingComposer();
    this.restoreRecoveryFocus();
  }
  /** Keep the current scroll position while earlier messages are still loading. */
  private scrollAfterContentChange(): void {
    const element = this.transcriptElement()?.nativeElement;
    if (!element || this.chat.denied()) return;
    const snapshot = this.scroll.pending;
    if (snapshot?.conversationId === this.chat.selected()) {
      // Wait for the older page before using its saved scroll position.
      if (this.chat.olderLoading()) return;
      requestAnimationFrame(this.restoreOlderScroll.bind(this, element, snapshot));
      return;
    }
    requestAnimationFrame(this.scrollTranscriptToBottom.bind(this, element));
  }
  /** Show the latest content and check whether the message can be marked read. */
  private scrollTranscriptToBottom(element: HTMLElement): void {
    if (this.chat.denied()) return;
    element.scrollTop = element.scrollHeight;
    this.markReadAfterRender();
  }
  /** Keep the same message visible after prepending an older page. */
  private restoreOlderScroll(
    element: HTMLElement,
    snapshot: TranscriptPosition,
  ): void {
    if (!this.scroll.release(snapshot))
      return;
    if (snapshot.conversationId !== this.chat.selected()) return;
    element.scrollTop = snapshot.top + element.scrollHeight - snapshot.height;
    this.markReadAfterRender();
  }
  /** Report whether the rendered transcript is close to the newest message. */
  private markReadAfterRender(): void {
    const element = this.transcriptElement()?.nativeElement;
    if (!element) return;
    const remaining = element.scrollHeight - element.scrollTop - element.clientHeight;
    void this.chat.markRendered(remaining < readThresholdPixels);
  }
  /** Check for newly visible messages when the person returns to the page. */
  @HostListener('document:visibilitychange')
  protected visibilityChanged(): void {
    if (document.visibilityState === 'visible') this.markReadAfterRender();
  }
  /** Request an older page near the top and update which messages have been seen. */
  protected transcriptScrolled(): void {
    this.markReadAfterRender();
    const element = this.transcriptElement()?.nativeElement;
    if (!element || element.scrollTop > earlierPageThresholdPixels || this.chat.loading()
      || this.chat.olderLoading() || this.chat.olderFailure()) return;
    void this.loadOlder(element);
  }
  /** Remember the scroll position only for a page that adds visible messages. */
  private async loadOlder(element: HTMLElement): Promise<void> {
    const oldestTurnId = this.chat.turns()[0]?.id;
    const snapshot = this.scroll.remember(
      this.chat.selected(), element.scrollHeight, element.scrollTop,
    );
    const loaded = await this.chat.loadOlder();
    if (!loaded || this.chat.turns()[0]?.id === oldestTurnId) {
      this.scroll.release(snapshot);
      return;
    }
    // Restore after the page has rendered, even if a live update rendered first.
    requestAnimationFrame(this.restoreOlderScroll.bind(this, element, snapshot));
  }
  /** Retry the older page while the transcript remains on screen. */
  protected retryOlder(): void {
    const element = this.transcriptElement()?.nativeElement;
    if (element) void this.loadOlder(element);
  }
  /** Avoid exposing a title after access loss or a failed saved link. */
  private currentTitle(): string {
    const unavailable = this.chat.denied() || this.chat.requestedUnavailable()
      || this.chat.requestedLookupFailed();
    return workspaceTitle(unavailable, this.chat.selected(),
      this.chat.turns(), this.chat.conversations());
  }
  /** Show elapsed whole seconds without displaying negative durations. */
  protected duration(start: string, end: string): number { return Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 1000)); }
  /** Leave open dialogs in control of keyboard shortcuts. */
  protected shortcut(event: KeyboardEvent): void {
    // Keep workspace shortcuts out of a dialog while it handles the keyboard.
    if (document.querySelector('dialog[open]')) return;
    if ((event.metaKey || event.ctrlKey) && (event.key.toLowerCase() === 'n' || (event.shiftKey && event.key.toLowerCase() === 'a'))) { event.preventDefault(); this.newSession(); }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); this.searchDialog()?.nativeElement.showModal(); }
  }
  /** Return the keyboard to the message box when it exists. */
  protected focusComposer(): void { document.getElementById('message')?.focus(); }
  /** Follow the active session and leave other sessions on their saved list status. */
  protected rowStatus(id: string, status = 'open'): string
  {
    if (id !== this.chat.selected())
      return this.displayStatus(status);
    if (this.isClosedConversation())
      return 'closed';
    if (this.chat.active())
      return 'working';
    const replies = this.chat.turns().filter(isAgentTurn);
    const current = replies.at(-1)?.state ?? status;
    return this.displayStatus(current);
  }
  /** Show a lost turn as a failure in the conversation list. */
  private displayStatus(status: string): string { return status === 'lost' ? 'failed' : status; }
  /** Use the open label when a saved status has no display text. */
  protected words(status: string): string
  {
    return knownLabel(sessionStatusLabels, status, sessionStatusLabels.open);
  }
  /** Display message times using the reader’s local clock. */
  protected time(value: string): string { return shortTime(value); }
  /** Give the latest announcement priority over the general loading status. */
  protected conversationStatus(): string {
    const announcement = this.chat.announcement();
    if (announcement) return announcement;
    if (this.chat.loading()) return 'Loading conversation…';
    if (this.chat.denied()) return 'Conversation access changed';
    return 'Conversation loaded';
  }
  /** Check both the saved session and new events before allowing a write. */
  protected isClosedConversation(): boolean {
    return this.closeReview.isClosed(this.chat.selectedConversation(), this.chat.rows());
  }
  protected readonly fileCreator = fileCreator;
  protected readonly fileUrl = fileUrl;
  protected readonly imageThumbnailUrl = imageThumbnailUrl;
  /** Show the file name without the workspace directory. */
  protected name(path: string): string { return fileName(path); }
  /** Provide the file label used by the attachment list. */
  protected type(path: string): string { return fileType(path); }
}
