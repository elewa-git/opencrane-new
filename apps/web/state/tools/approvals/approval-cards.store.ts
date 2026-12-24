/** @file Track pending tool decisions and check saved approval cards for one conversation. */

import { computed, effect, signal, untracked, type EffectCleanupRegisterFn } from '@angular/core';
import { approvalPageSchema, type ApprovalCard, type ApprovalPage } from '@opencrane/protocol';
import {
  ApprovalStatus, CardState, Decision, ReadPurpose,
  type ApprovalConversation, type ApprovalMessages, type ApprovalRead, type ApprovalReadPurpose,
  type CardFocus, type LastingChoice, type LocalState,
} from './approval-cards.types';
import { startApprovalPolling } from './requests/approval-read-signal';
import type { ApprovalDrawerStore } from './approval-drawer.store';
import { approvalResponse, requestApprovalPage, submitApprovalDecision } from './requests/approval-requests';
import { canSaveApprovalToolChoice, saveApprovalToolChoice } from './requests/approval-tool-choice';
import {
  canDenyCard, checkedState, findApprovalCard, hasApprovalWaitingOnViewer, isCurrentConversation,
  localStatesAfterRead, missingFieldReason, newRequestAnnouncement,
  orderedApprovalCards, statesDuringAccessCheck,
} from './approval-state';

/** Keep each decision and its status checks with the visit that started them. */
export class ApprovalCardsStore
{
  private readonly conversation: ApprovalConversation;
  private readonly focus: CardFocus;
  private readonly presentation: ApprovalMessages;
  private readonly details: ApprovalDrawerStore;
  private readonly cards = signal<ApprovalCard[]>([]);
  private readonly loadingValue = signal(true);
  private readonly loadedValue = signal(false);
  private readonly readFailedValue = signal(false);
  private readonly checkingAccessValue = signal(false);
  private readonly hadCards = signal(false);
  private readonly busyChecks = signal<Record<string, boolean>>({});
  private readonly checkingReadFailureValue = signal(false);
  private readonly states = signal<Record<string, LocalState>>({});
  private readonly announcedValue = signal('');

  /** Wait for the first list before offering a decision. */
  readonly loading = this.loadingValue.asReadonly();
  /** Distinguish a confirmed empty list from a missing response. */
  readonly loaded = this.loadedValue.asReadonly();
  /** Report a failed read without discarding earlier evidence. */
  readonly readFailed = this.readFailedValue.asReadonly();
  /** Pause decisions until the server confirms the current viewer. */
  readonly checkingAccess = this.checkingAccessValue.asReadonly();
  /** Prevent a second refresh while a failed read is being checked. */
  readonly checkingReadFailure = this.checkingReadFailureValue.asReadonly();
  /** Notify assistive technology about changes to the pending requests. */
  readonly announced = this.announcedValue.asReadonly();
  /** Keep open requests closest to the conversation composer. */
  readonly orderedCards = computed(this.orderCards.bind(this));

  /** Keep pending cards together next to the composer. */
  private orderCards(): ApprovalCard[]
  {
    return orderedApprovalCards(this.cards());
  }

  private csrf = '';
  private latestRead: ApprovalRead | undefined;
  private readonly pendingReads = new Set<ApprovalRead>();
  private conversationVersion = 0;
  private lastWaitingOnViewer = false;
  private readonly announcedApprovalIds = new Set<string>();

  /** Follow the conversation inputs while the view handles focus and wording. */
  constructor(
    conversation: ApprovalConversation,
    focus: CardFocus,
    presentation: ApprovalMessages,
    details: ApprovalDrawerStore,
  )
  {
    this.conversation = conversation;
    this.focus = focus;
    this.presentation = presentation;
    this.details = details;
    effect(this.watchConversation.bind(this));
    effect(this.emitWaitingOnViewer.bind(this));
  }

  /** Start one poll timer for the visit. Manual reads must never restart it. */
  private watchConversation(onCleanup: EffectCleanupRegisterFn): void
  {
    const conversationId = this.conversation.conversationId();
    untracked(this.reset.bind(this));
    if (!conversationId)
      return;

    const refresh = this.read.bind(this, conversationId);
    onCleanup(startApprovalPolling(refresh));
  }

  /** Invalidate pending saves and reads even if the next visit uses the same id. */
  close(): void
  {
    this.conversationVersion += 1;
    this.latestRead = undefined;
    this.clearWaitingOnViewer();
  }

  /** Drop private data and outstanding checks from the previous visit. */
  private reset(): void
  {
    this.close();
    this.checkingReadFailureValue.set(false);
    this.pendingReads.clear();
    this.announcedApprovalIds.clear();
    this.cards.set([]);
    this.states.set({});
    this.busyChecks.set({});
    this.csrf = '';
    this.loadedValue.set(false);
    this.loadingValue.set(true);
    this.readFailedValue.set(false);
    this.checkingAccessValue.set(false);
    this.hadCards.set(false);
    this.details.clear();
    this.announcedValue.set('');
  }

  /** Match the latest card to the decision the viewer made on this page. */
  localState(card: ApprovalCard): LocalState | undefined
  {
    return this.states()[card.approvalId];
  }

  /** Keep the decision controls locked while the request is in flight. */
  isSubmitting(card: ApprovalCard): boolean
  {
    return this.localState(card)?.kind === ApprovalStatus.Submitting;
  }

  /** Prevent a second decision during a stop, access check or uncertain result. */
  isBlocked(card: ApprovalCard): boolean
  {
    const state = this.localState(card);
    return this.isStopped(card) || this.readFailed() || this.checkingAccess()
      || state?.kind === ApprovalStatus.Submitting
      || state?.kind === ApprovalStatus.Recorded || state?.kind === ApprovalStatus.Unconfirmed
      || state?.kind === ApprovalStatus.Conflict;
  }

  /** Require the requester, complete review fields and current permission. */
  canApprove(card: ApprovalCard): boolean
  {
    return card.requesterId === this.conversation.viewerId()
      && !card.missingFields?.length && (card.canApprove ?? card.canDecide);
  }

  /** Apply the same denial rules on the card and in its details. */
  canDeny(card: ApprovalCard): boolean
  {
    return canDenyCard(card, this.conversation.viewerId());
  }

  /** Combine approval permission with the current request state. */
  approveBlocked(card: ApprovalCard): boolean
  {
    return !this.canApprove(card) || this.isBlocked(card);
  }

  /** Combine denial permission with the current request state. */
  denyBlocked(card: ApprovalCard): boolean
  {
    return !this.canDeny(card) || this.isBlocked(card);
  }

  readonly missingFieldReason = missingFieldReason;

  /** Recheck the latest card before sending the choice once. */
  async decide(heldCard: ApprovalCard, decision: Decision, fromDrawer = false,
    mode?: LastingChoice): Promise<void>
  {
    // A poll may have replaced the card after its click handler was created.
    const card = this.findCard(heldCard.approvalId);
    if (!card || !this.canStartDecision(card, decision, mode)) {
      return;
    }
    const conversationId = this.conversation.conversationId();
    const submitting: LocalState = { kind: ApprovalStatus.Submitting, decision };
    this.setState(card.approvalId, submitting);
    const sending = decision === Decision.approved ? 'Sending your approval…' : 'Sending your denial…';
    this.announcedValue.set(sending);
    const version = this.conversationVersion;
    try {
      if (mode) {
        // Save the lasting choice before deciding this action so an unconfirmed save
        // cannot approve it.
        const saved = await saveApprovalToolChoice(card, mode);
        if (!isCurrentConversation(conversationId, this.conversation.conversationId(), version,
          this.conversationVersion)) {
          return;
        }
        if (!saved.ok) {
          await this.applyDecisionResponse(saved, card, decision, fromDrawer, conversationId);
          return;
        }
      }
      const command = { approvalId: card.approvalId, decision };
      const response = await submitApprovalDecision(conversationId, this.csrf, command);
      if (!isCurrentConversation(conversationId, this.conversation.conversationId(), version,
        this.conversationVersion)) {
        return;
      }
      await this.applyDecisionResponse(response, card, decision, fromDrawer, conversationId);
    } catch (error) {
      const cause = error instanceof Error ? error.name : 'ApprovalDecisionFailure';
      const failure = { cause };
      console.warn('Approval decision unavailable', failure);
      this.applyUnknownDecisionReply(card, decision, conversationId, version);
    }
  }

  /** Reject a stale click or an unavailable personal tool choice. */
  private canStartDecision(card: ApprovalCard, decision: Decision, mode?: LastingChoice): boolean
  {
    if (mode && !canSaveApprovalToolChoice(card, mode)) {
      return false;
    }
    if (decision === Decision.approved && !this.canApprove(card)) {
      return false;
    }
    if (decision === Decision.rejected && !this.canDeny(card)) {
      return false;
    }
    const state = this.localState(card);
    if (this.isBlocked(card) || card.state !== CardState.requested) {
      return false;
    }
    if (!state) {
      return true;
    }
    if (state.kind === ApprovalStatus.StepUp) {
      return decision === Decision.rejected;
    }
    return state.kind === ApprovalStatus.NotRecorded || state.kind === ApprovalStatus.Conflict
      || state.kind === ApprovalStatus.StillOpen || state.kind === ApprovalStatus.ConflictStillOpen;
  }

  /** Separate confirmed saves from conflicts, refusals and lost replies. */
  private async applyDecisionResponse(
    response: Response,
    card: ApprovalCard,
    decision: Decision,
    fromDrawer: boolean,
    conversationId: string,
  ): Promise<void>
  {
    if (response.status === approvalResponse.PreconditionRequired)
      return this.applyStepUp(card, decision);
    if (response.status === approvalResponse.Conflict) {
      await this.applyConflict(card, decision, fromDrawer, conversationId);
      return;
    }
    if (response.status === approvalResponse.BadRequest
      || response.status === approvalResponse.Forbidden) {
      await this.applyKnownRefusal(card, decision, conversationId);
      return;
    }
    if (!response.ok) {
      this.applyUnknownDecision(card, decision);
      return;
    }
    this.setState(card.approvalId, { kind: ApprovalStatus.Recorded, decision });
    // Keep the accepted decision visible if the status read fails or shows an older state.
    this.announcedValue.set(this.presentation.statusMessage(card));
    const visit = this.conversationVersion;
    await this.read(conversationId, undefined, ReadPurpose.Decision);
    if (visit !== this.conversationVersion)
      return;
    this.announceDecision(this.findCard(card.approvalId));
    this.focus.focusIfTerminal(card.approvalId, fromDrawer);
  }

  /** Keep the intended choice while the requester signs in again. */
  private applyStepUp(card: ApprovalCard, decision: Decision): void
  {
    this.setState(card.approvalId, { kind: ApprovalStatus.StepUp, decision });
    this.announcedValue.set('Your sign-in is older than this approval allows.');
  }

  /** Read the card after a conflict before offering another decision. */
  private async applyConflict(
    card: ApprovalCard,
    decision: Decision,
    fromDrawer: boolean,
    conversationId: string,
  ): Promise<void>
  {
    this.setState(card.approvalId, { kind: ApprovalStatus.Conflict, decision });
    const visit = this.conversationVersion;
    await this.read(conversationId, undefined, ReadPurpose.Decision);
    if (visit !== this.conversationVersion)
      return;
    const current = this.findCard(card.approvalId);
    if (current?.state === CardState.requested && this.canDeny(current)) {
      this.setState(card.approvalId, { kind: ApprovalStatus.ConflictStillOpen, decision });
    }
    this.announceDecision(current);
    this.focus.focusIfTerminal(card.approvalId, fromDrawer);
  }

  /** Refresh the card before allowing a new choice after a refusal. */
  private async applyKnownRefusal(
    card: ApprovalCard,
    decision: Decision,
    conversationId: string,
  ): Promise<void>
  {
    this.setState(card.approvalId, { kind: ApprovalStatus.NotRecorded, decision });
    const visit = this.conversationVersion;
    await this.read(conversationId, undefined, ReadPurpose.Decision);
    if (visit !== this.conversationVersion)
      return;
    const current = this.findCard(card.approvalId);
    if (current?.state !== CardState.requested)
      return;
    if (this.canDeny(current)) {
      this.setState(card.approvalId, { kind: ApprovalStatus.NotRecorded, decision });
      this.announcedValue.set('Your decision was not recorded. You can decide again.');
      return;
    }
    this.setState(card.approvalId, { kind: ApprovalStatus.NotDecidable, decision });
  }

  /** Keep an unconfirmed choice locked until its status is checked. */
  private applyUnknownDecision(card: ApprovalCard, decision: Decision): void
  {
    if (this.findCard(card.approvalId)?.state !== CardState.requested)
      return;
    // Keep the decision locked until someone checks whether the server saved it.
    this.setState(card.approvalId, { kind: ApprovalStatus.Unconfirmed, decision });
    this.announcedValue.set('Decision not confirmed');
  }

  /** Ignore a lost reply when the viewer has already left the conversation. */
  private applyUnknownDecisionReply(
    card: ApprovalCard,
    decision: Decision,
    conversationId: string,
    version: number,
  ): void
  {
    if (!isCurrentConversation(conversationId, this.conversation.conversationId(), version,
      this.conversationVersion)) return;
    this.applyUnknownDecision(card, decision);
  }

  /** Read the same approval without repeating its decision. */
  async checkStatus(card: ApprovalCard): Promise<void>
  {
    const conversationId = this.conversation.conversationId();
    const conversationVersion = this.conversationVersion;
    if (this.busyChecks()[card.approvalId])
      return;
    this.setCheckBusy(card.approvalId, true);
    try {
      await this.read(conversationId, undefined, ReadPurpose.Check, card.approvalId);
      if (!isCurrentConversation(conversationId, this.conversation.conversationId(), conversationVersion,
        this.conversationVersion)) return;
      const updatedCard = this.findCard(card.approvalId);
      const updatedState = this.localStateById(card.approvalId);
      if (updatedCard?.state === CardState.outcome_unknown) {
        this.announcedValue.set(this.presentation.resultMessage(updatedCard));
      }
      if (updatedCard?.state === CardState.approved)
        this.announcedValue.set('Approved');
      if (updatedCard?.state === CardState.denied)
        this.announcedValue.set('Denied');
      if (updatedState?.kind === ApprovalStatus.StillOpen) {
        this.announcedValue.set(this.presentation.statusMessage(updatedCard ?? card));
      }
    } finally {
      if (this.conversationVersion === conversationVersion)
        this.setCheckBusy(card.approvalId, false);
    }
  }

  /** Show details from the most recent version of the selected approval. */
  drawerCard(): ApprovalCard | undefined
  {
    const drawer = this.details.current();
    if (!drawer)
      return undefined;
    return this.findCard(drawer.approvalId);
  }

  /** Prevent a second check of the same request. */
  checkBusy(card: ApprovalCard): boolean
  {
    return this.busyChecks()[card.approvalId] ?? false;
  }

  /** Allow the member to request a new read after a failure. */
  async checkReadFailure(): Promise<void>
  {
    if (this.checkingReadFailure())
      return;
    const visit = this.conversationVersion;
    this.checkingReadFailureValue.set(true);
    try {
      await this.read(this.conversation.conversationId(), undefined, ReadPurpose.Check);
    } finally {
      if (visit === this.conversationVersion)
        this.checkingReadFailureValue.set(false);
    }
  }

  /** Refresh the cards without letting an older reply replace a newer decision. */
  async read(
    conversationId: string,
    abortSignal?: AbortSignal,
    purpose: ApprovalReadPurpose = ReadPurpose.Poll,
    checkingApprovalId?: string,
  ): Promise<void>
  {
    if (purpose === ReadPurpose.Poll && this.pendingReads.size > 0)
      return;

    const request = { conversationId, abortSignal, purpose, checkingApprovalId };
    this.latestRead = request;
    this.pendingReads.add(request);
    try
    {
      const response = await requestApprovalPage(request);
      await this.applyReadResponse(response, request);
    }
    catch (error)
    {
      if (!this.readIsCurrent(request))
        return;
      const cause = error instanceof Error ? error.name : 'ApprovalReadFailure';
      console.warn('Approval read unavailable', { cause });
      this.loadingValue.set(false);
      this.loadedValue.set(true);
      this.readFailedValue.set(true);
    }
    finally
    {
      this.pendingReads.delete(request);
    }
  }

  /** Handle a refusal before exposing any card details. */
  private async applyReadResponse(response: Response, read: ApprovalRead): Promise<void>
  {
    if (!this.readIsCurrent(read))
      return;
    if (response.status === approvalResponse.Unauthorized
      || response.status === approvalResponse.Forbidden) {
      this.applyAccessChange();
      return;
    }
    if (!response.ok)
      throw new Error('Approval read failed');
    const result = approvalPageSchema.parse(await response.json());
    if (!this.readIsCurrent(read))
      return;
    this.applyReadResult(result, read.checkingApprovalId);
  }

  /** Update the cards, pending choices and focus together after a checked read. */
  private applyReadResult(
    result: ApprovalPage,
    checkingApprovalId: string | undefined,
  ): void
  {
    const firstRead = !this.loaded();
    const oldCards = this.cards();
    this.focus.focusFoldedFocusedCard(oldCards, result.cards);
    this.cards.set(result.cards);
    this.csrf = result.csrf;
    this.loadedValue.set(true);
    this.loadingValue.set(false);
    this.readFailedValue.set(false);
    this.checkingAccessValue.set(false);
    if (result.cards.length > 0)
      this.hadCards.set(true);
    this.states.set(localStatesAfterRead(result.cards, this.states(), this.conversation.viewerId()));
    const message = newRequestAnnouncement(
      oldCards, result.cards, firstRead, this.announcedApprovalIds, this.conversation.viewerId(),
    );
    if (message)
      this.announcedValue.set(message);
    this.followDrawer(result.cards);
    if (checkingApprovalId)
      this.finishCheckStatus(checkingApprovalId);
  }

  /** Release the control once the requested status check has finished. */
  private finishCheckStatus(approvalId: string): void
  {
    const current = this.localStateById(approvalId);
    const checked = checkedState(current, this.findCard(approvalId));
    if (checked)
      this.setState(approvalId, checked);
  }

  /** Clear private details without unlocking an uncertain decision. */
  private applyAccessChange(): void
  {
    const showNotice = this.hadCards();
    const focusedPendingCard = this.focus.focusedPendingCard();
    this.cards.set([]);
    this.csrf = '';
    this.states.set(statesDuringAccessCheck(this.states()));
    this.readFailedValue.set(false);
    this.checkingAccessValue.set(showNotice);
    this.loadingValue.set(false);
    const drawer = this.details.current();
    this.details.clear();
    if (drawer || focusedPendingCard)
      this.focus.requestTranscriptFocus();
    this.latestRead = undefined;
  }

  /** Keep the open details tied to the latest card or close them if it disappeared. */
  private followDrawer(cards: ApprovalCard[]): void
  {
    const drawer = this.details.current();
    if (!drawer)
      return;
    if (findApprovalCard(cards, drawer.approvalId))
      return;
    this.details.clear();
    this.focus.requestTranscriptFocus();
  }

  /** Track a status check independently for each approval. */
  private setCheckBusy(approvalId: string, busy: boolean): void
  {
    const nextChecks = { ...this.busyChecks(), [approvalId]: busy };
    this.busyChecks.set(nextChecks);
  }

  /** Notify the workspace only when the viewer's need to act changes. */
  private emitWaitingOnViewer(): void
  {
    const waiting = hasApprovalWaitingOnViewer(
      this.cards(), this.states(), this.conversation.viewerId(), this.conversation.stoppedTurnIds(),
    );
    if (waiting === this.lastWaitingOnViewer)
      return;
    this.lastWaitingOnViewer = waiting;
    this.conversation.waitingOnViewer.emit(waiting);
  }

  /** Disable decisions for an approval whose turn has stopped. */
  isStopped(card: ApprovalCard): boolean
  {
    return Boolean(card.turnId && this.conversation.stoppedTurnIds().includes(card.turnId));
  }

  /** Clear the workspace indicator when the current conversation is no longer active. */
  private clearWaitingOnViewer(): void
  {
    if (!this.lastWaitingOnViewer)
      return;
    this.lastWaitingOnViewer = false;
    this.conversation.waitingOnViewer.emit(false);
  }

  /** Resolve a saved id against the current list before performing an action. */
  private findCard(approvalId: string): ApprovalCard | undefined
  {
    return findApprovalCard(this.cards(), approvalId);
  }

  /** Look up a pending choice when the card itself may have been replaced. */
  private localStateById(approvalId: string): LocalState | undefined
  {
    return this.states()[approvalId];
  }

  /** Update the choice for this approval while preserving other open requests. */
  private setState(approvalId: string, state: LocalState): void
  {
    const nextStates = { ...this.states(), [approvalId]: state };
    this.states.set(nextStates);
  }

  /** Tell screen readers when a saved choice is confirmed. */
  private announceDecision(card: ApprovalCard | undefined): void
  {
    const message = this.presentation.decisionAnnouncement(card);
    if (message)
      this.announcedValue.set(message);
  }

  /** Ignore replies that no longer belong to the active conversation and read. */
  private readIsCurrent(read: ApprovalRead): boolean
  {
    return this.latestRead === read && !read.abortSignal?.aborted
      && this.conversation.conversationId() === read.conversationId;
  }
}
