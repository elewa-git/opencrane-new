import {
  ChangeDetectionStrategy, Component, signal, viewChild, type OnDestroy, type OnInit,
} from '@angular/core';
import {
  budgetCommandSchema, type BudgetSummary, type EffectDetail, type EffectStatus,
} from '@opencrane/protocol';
import { z } from 'zod';
import { SharedState } from '../../../shared-state/shared-state';
import { GrainLoader } from '../../../ui/grain-loader';
import {
  EffectResolutionDrawer, type DrawerReadState, type DrawerSubmitState,
} from './effect-resolution-drawer.component';
import { HeldEffectsList } from './held-effects-list.component';
import { BudgetLimitEditor } from './budget-limit-editor.component';
import type { BudgetEditorSaveState as BudgetSaveState }
  from '../../../../../state/models/spending/budget-limit.types';
import { MoneyCard } from './money-card.component';
import {
  monthPeriod, resolutionView, utcClockTime, type PendingResolution, type ResolutionCommand,
} from '../../../../../state/models/spending/effect-rules';
import { readBudgetSave, readBudget, readEffect, readEffects } from '../../../../../state/models/spending/spending-reads';
import type { ReadResult, SpendingReadState as ReadState } from '../../../../../state/models/spending/spending-reads';
import {
  findEffect, heldEffects, linkedEffectId, lostReplyMessage, readStateFor,
  sendingResolutionMessage, spendingPageStatus, staleRead, waitingCount,
} from './spending-view';
import { ChatGptConnection } from '../../../settings/chatgpt-connection';
import { OrgOpenAiConnection } from '../../../models/org-openai-connection';

const resolutionConflictSchema = z.object({ status: z.string() });

@Component({
  selector: 'oc-spending',
  imports: [
    SharedState, GrainLoader, MoneyCard, HeldEffectsList, EffectResolutionDrawer,
    BudgetLimitEditor, ChatGptConnection, OrgOpenAiConnection,
  ],
  templateUrl: './spending.component.html',
  styleUrl: './spending.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpendingScreen implements OnInit, OnDestroy {
  protected readonly budget = signal<BudgetSummary | undefined>(undefined);
  protected readonly effects = signal<EffectStatus[]>([]);
  protected readonly budgetState = signal<ReadState>('loading');
  protected readonly budgetSaveState = signal<BudgetSaveState>('idle');
  protected readonly changeReference = signal('');
  protected readonly effectsState = signal<ReadState>('loading');
  protected readonly budgetLoadedAt = signal<string | undefined>(undefined);
  protected readonly effectsLoadedAt = signal<string | undefined>(undefined);
  protected readonly pageStatus = signal('Loading spending…');
  protected readonly drawerEffect = signal<EffectDetail | undefined>(undefined);
  protected readonly drawerReadState = signal<DrawerReadState>('idle');
  protected readonly drawerSubmitState = signal<DrawerSubmitState>('idle');
  protected readonly drawerMessage = signal('');
  protected readonly drawerListEffect = signal<EffectStatus | undefined>(undefined);
  protected readonly accessLost = signal(false);
  protected readonly returnFocusTo = signal<HTMLElement | undefined>(undefined);
  protected readonly period = signal('');

  // Ignore late replies after access is refused, even if the request keeps running.
  private accessGeneration = 0;
  private budgetReadController?: AbortController;
  private effectsReadController?: AbortController;
  private readonly detailReadControllers = new Map<string, AbortController>();
  private budgetSaveController?: AbortController;
  protected readonly activePermitId = signal<string | undefined>(undefined);
  protected readonly heldEffects = heldEffects;
  protected readonly waitingCount = waitingCount;
  private readonly pendingResolutions = new Map<string, PendingResolution>();

  /** Load the budget and the calls awaiting review when the spending page opens. */
  ngOnInit(): void {
    this.refreshSpending();
  }

  /** Cancel reads and outstanding submissions when the page closes. */
  ngOnDestroy(): void {
    this.abortReads();
    this.budgetSaveController?.abort();
    for (const pending of this.pendingResolutions.values()) pending.controller.abort();
  }

  /** Keep an old read from replacing a newer budget or restoring data after access changes. */
  protected async loadBudget(): Promise<void> {
    if (this.budgetSaveState() === 'applying') return;
    this.budgetReadController?.abort();
    const controller = new AbortController();
    this.budgetReadController = controller;
    const generation = this.accessGeneration;
    if (!this.budget()) this.budgetState.set('loading');
    const result = await readBudget(controller.signal);
    if (staleRead(generation, this.accessGeneration, controller)) return;
    if (result.state === 'access_changed') {
      this.clearProtectedData();
      return;
    }
    this.budgetState.set(readStateFor(result));
    if (result.state !== 'ready') {
      this.pageStatus.set(spendingPageStatus(this.budgetState(), this.effectsState()));
      return;
    }
    this.acceptBudget(result.value);
    this.budgetLoadedAt.set(new Date().toISOString());
    // Read again after an unclear save so the owner can see the saved values.
    if (this.budgetSaveState() === 'unknown') {
      this.budgetSaveState.set('idle');
      this.changeReference.set('');
    }
    this.pageStatus.set(spendingPageStatus(this.budgetState(), this.effectsState()));
  }

  /** Refresh review items without replacing a newer request or a new viewer’s data. */
  protected async loadEffects(): Promise<void> {
    this.effectsReadController?.abort();
    const controller = new AbortController();
    this.effectsReadController = controller;
    const generation = this.accessGeneration;
    if (!this.effectsLoadedAt()) this.effectsState.set('loading');
    const result = await readEffects(controller.signal);
    if (staleRead(generation, this.accessGeneration, controller)) return;
    if (result.state === 'access_changed') {
      this.clearProtectedData();
      return;
    }
    this.effectsState.set(readStateFor(result));
    if (result.state === 'ready') {
      this.effects.set(result.value);
      this.effectsLoadedAt.set(new Date().toISOString());
      const linkedEffect = linkedEffectId();
      if (linkedEffect && !this.activePermitId()) {
        this.openEffect({ permitId: linkedEffect, opener: document.body });
      }
    }
    this.pageStatus.set(spendingPageStatus(this.budgetState(), this.effectsState()));
  }

  private readonly org = viewChild(OrgOpenAiConnection);
  private readonly personal = viewChild(ChatGptConnection);

  /** Refresh both connection cards alongside the organisation’s spending records. */
  protected refreshReads(): void {
    this.org()?.refresh();
    this.personal()?.refresh();
    this.refreshSpending();
  }

  /** Refresh charges and unresolved calls independently after a payment or review. */
  protected refreshSpending(): void {
    if (this.accessLost()) return;
    void this.loadBudget();
    void this.loadEffects();
  }

  /** Keep the selected summary and focus target while fetching the full call record. */
  protected openEffect(event: { permitId: string; opener: HTMLElement }): void {
    this.closeDrawerRead();
    this.activePermitId.set(event.permitId);
    this.returnFocusTo.set(event.opener);
    this.drawerListEffect.set(findEffect(this.effects(), event.permitId));
    this.drawerEffect.set(undefined);
    this.drawerReadState.set('reading');
    const pending = this.pendingResolutions.get(event.permitId);
    if (pending?.inFlight) {
      this.drawerSubmitState.set('saving');
      this.drawerMessage.set(sendingResolutionMessage(pending.command.commandId));
    } else {
      this.drawerSubmitState.set('idle');
      this.drawerMessage.set(`Reading recorded evidence for ${event.permitId}…`);
    }
    void this.readDetail(event.permitId, true);
  }

  /** Keep visible reminders for unresolved decisions even while another call is open. */
  protected pendingNotices(): PendingResolution[] {
    return Array.from(this.pendingResolutions.values()).filter(pending => pending.noticeShown);
  }

  /** Check an outstanding decision from its page notice without opening the drawer. */
  protected async checkPageStatus(permitId: string): Promise<void> {
    if (!this.pendingResolutions.get(permitId)?.noticeShown) return;
    // Check the saved command status with a read; never send the change again.
    await this.readDetail(permitId, false);
  }

  /** Keep a pending submission visible on the page after the drawer closes. */
  protected closeDrawer(): void {
    const permitId = this.activePermitId();
    const saveIsPending = this.drawerSubmitState() === 'saving';
    if (saveIsPending && permitId) {
      const pending = this.pendingResolutions.get(permitId);
      if (pending) {
        pending.noticeShown = true;
        pending.noticeMessage = lostReplyMessage(permitId, pending.command.commandId);
      }
    }
    this.closeDrawerRead();
    this.activePermitId.set(undefined);
    this.drawerEffect.set(undefined);
    this.drawerReadState.set('idle');
    this.drawerSubmitState.set('idle');
  }

  /** Track one submission per call so another review can proceed independently. */
  protected async sendResolution(command: ResolutionCommand): Promise<void> {
    const effect = this.drawerEffect();
    const permitId = this.activePermitId();
    if (!effect || !permitId || this.drawerSubmitState() === 'saving'
      || this.pendingResolutions.has(permitId)) return;
    const pending: PendingResolution = {
      permitId,
      expectedSequence: command.expectedSequence,
      command,
      inFlight: true,
      noticeShown: false,
      controller: new AbortController(),
      noticeMessage: '',
    };
    this.pendingResolutions.set(permitId, pending);
    const generation = this.accessGeneration;
    const controller = pending.controller;
    // Let the save finish after the drawer closes so its reply can still be checked.
    this.drawerSubmitState.set('saving');
    this.drawerMessage.set(sendingResolutionMessage(pending.command.commandId));
    try {
      const response = await fetch(`/api/org/effects/${encodeURIComponent(permitId)}/resolve`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-CSRF-Token': effect.csrf,
        },
        body: JSON.stringify(command),
        signal: controller.signal,
      });
      if (this.accessChanged(response, generation)) return;
      if (staleRead(generation, this.accessGeneration, controller)) return;
      pending.inFlight = false;
      await this.handleResolutionResponse(response, permitId, command, generation, controller);
    } catch {
      if (staleRead(generation, this.accessGeneration, controller)) return;
      pending.inFlight = false;
      this.showLostReply(permitId, command.commandId);
      await this.rereadCommandPermit(permitId);
    } finally {
      pending.inFlight = false;
    }
  }

  /** Route the save reply to the matching call and handle conflicts before reporting success. */
  private async handleResolutionResponse(
    response: Response,
    permitId: string,
    command: ResolutionCommand,
    generation: number,
    controller: AbortController,
  ): Promise<void> {
    if (response.status === 202) {
      this.setActiveDrawerState(permitId, 'pending', 'The server accepted the resolution. Checking its state…');
      if (!this.activePermitId()) {
        const pending = this.pendingResolutions.get(permitId);
        if (pending) {
          pending.noticeShown = true;
          pending.noticeMessage = `The server accepted a resolution for ${permitId}. Check its status.`;
        }
      }
      await this.rereadCommandPermit(permitId);
      return;
    }
    if (response.status === 400 || response.status === 404) {
      this.showRejectedResolution(response.status, permitId);
      return;
    }
    if (response.status === 409) {
      await this.handleResolutionConflict(response, permitId, generation, controller);
      return;
    }
    this.showLostReply(permitId, command.commandId);
    await this.rereadCommandPermit(permitId);
  }

  /** Distinguish insufficient evidence from a competing decision that needs a fresh read. */
  private async handleResolutionConflict(
    response: Response,
    permitId: string,
    generation: number,
    controller: AbortController,
  ): Promise<void> {
    const body: unknown = await response.json();
    if (staleRead(generation, this.accessGeneration, controller)) return;
    const status = resolutionConflictSchema.parse(body).status;
    if (status === 'held') {
      this.setActiveDrawerState(permitId, 'held',
        "This evidence doesn't confirm the cost.");
      this.clearPageNotice(permitId);
      this.pendingResolutions.delete(permitId);
      return;
    }
    await this.rereadCommandPermit(permitId);
  }

  /** Stop tracking a refused decision and explain whether the entry or the call was unavailable. */
  private showRejectedResolution(status: 400 | 404, permitId: string): void {
    if (status === 400) {
      this.setActiveDrawerState(permitId, 'invalid',
        'The server refused this entry. Nothing was recorded.');
    } else {
      this.setActiveDrawerState(permitId, 'unavailable', 'This call could not be found.');
    }
    this.clearPageNotice(permitId);
    this.pendingResolutions.delete(permitId);
  }

  /** Save one validated change at a time and retain its reference if confirmation is lost. */
  protected async saveBudget(value: unknown): Promise<void> {
    const current = this.budget();
    if (!current || this.budgetState() !== 'ready'
      || this.budgetSaveState() === 'applying' || this.budgetSaveState() === 'unknown') return;
    const parsed = budgetCommandSchema.safeParse(value);
    if (!parsed.success) {
      this.budgetSaveState.set('needs_input');
      return;
    }
    const controller = new AbortController();
    this.budgetReadController?.abort();
    this.budgetSaveController = controller;
    const generation = this.accessGeneration;
    this.budgetSaveState.set('applying');
    this.changeReference.set(parsed.data.commandId);
    try {
      const response = await fetch('/api/org/models', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data), signal: controller.signal,
      });
      if (this.accessChanged(response, generation)) return;
      if (staleRead(generation, this.accessGeneration, controller)) return;
      const result = await readBudgetSave(response);
      if (staleRead(generation, this.accessGeneration, controller)) return;
      if (result.state === 'choice_unavailable') {
        this.budgetSaveState.set('choice_unavailable');
        return;
      }
      this.acceptBudget(result.budget);
      this.budgetLoadedAt.set(new Date().toISOString());
      this.budgetState.set('ready');
      this.budgetSaveState.set('confirmed');
    } catch {
      if (staleRead(generation, this.accessGeneration, controller)) return;
      this.budgetSaveState.set('unknown');
    }
  }

  /** Cancel only older reads for this call so other reviews can continue. */
  protected async readDetail(permitId: string, drawerOpen: boolean): Promise<void> {
    this.detailReadControllers.get(permitId)?.abort();
    const controller = new AbortController();
    this.detailReadControllers.set(permitId, controller);
    const generation = this.accessGeneration;
    if (drawerOpen) this.drawerReadState.set('reading');
    try {
      const result = await readEffect(permitId, controller.signal);
      if (staleRead(generation, this.accessGeneration, controller)) return;
      await this.acceptDetailRead(result, permitId, drawerOpen, generation, controller);
    } catch {
      if (staleRead(generation, this.accessGeneration, controller)) return;
      this.showDetailReadFailure('failed', permitId, drawerOpen);
    } finally {
      if (this.detailReadControllers.get(permitId) === controller) {
        this.detailReadControllers.delete(permitId);
      }
    }
  }

  /** Apply a current evidence response or report its failure to the relevant view. */
  private async acceptDetailRead(
    result: ReadResult<EffectDetail>,
    permitId: string,
    drawerOpen: boolean,
    generation: number,
    controller: AbortController,
  ): Promise<void> {
    if (result.state === 'access_changed') {
      this.clearProtectedData();
      return;
    }
    if (result.state !== 'ready') {
      this.showDetailReadFailure(result.state, permitId, drawerOpen);
      return;
    }
    const detail = result.value;
    if (this.activePermitId() !== permitId && drawerOpen) return;
    this.showDetailInDrawer(detail, permitId, drawerOpen);
    await this.refreshAfterDetailRead(detail);
    if (staleRead(generation, this.accessGeneration, controller)) return;
    this.classifyCurrentDetail(detail, permitId);
  }

  /** Ignore late evidence when the admin has closed the drawer or selected another call. */
  private showDetailInDrawer(
    detail: EffectDetail,
    permitId: string,
    drawerOpen: boolean,
  ): void {
    if (!drawerOpen || this.activePermitId() !== permitId) return;
    this.drawerEffect.set(detail);
    this.drawerReadState.set('ready');
    this.drawerMessage.set('Call details loaded.');
  }

  /** Reload the budget as well as the list once the call has a final outcome. */
  private async refreshAfterDetailRead(detail: EffectDetail): Promise<void> {
    if (detail.state === 'settled' || detail.state === 'released') {
      await Promise.all([this.loadBudget(), this.loadEffects()]);
      return;
    }
    await this.loadEffects();
  }

  /** Associate evidence with its open drawer or page notice before updating the decision. */
  private classifyCurrentDetail(detail: EffectDetail, permitId: string): void {
    const belongsToOpenView = this.activePermitId() === permitId;
    const pending = this.pendingResolutions.get(permitId);
    const belongsToPageNotice = !this.activePermitId() && pending?.noticeShown === true;
    if (!belongsToOpenView && !belongsToPageNotice) return;
    this.classifyDetail(detail, belongsToOpenView, belongsToPageNotice);
  }

  /** Prevent a late response from changing the drawer for another call. */
  private setActiveDrawerState(
    permitId: string,
    state: DrawerSubmitState,
    message: string,
  ): void {
    if (this.activePermitId() !== permitId) {
      this.pageStatus.set(message);
      return;
    }
    this.drawerSubmitState.set(state);
    this.drawerMessage.set(message);
  }

  /** Dismiss a reminder without deleting the underlying pending decision. */
  private clearPageNotice(permitId: string): void {
    const pending = this.pendingResolutions.get(permitId);
    if (!pending?.noticeShown) return;
    pending.noticeShown = false;
    pending.noticeMessage = '';
  }

  /** Keep the original reference available after a submission loses its reply. */
  private showLostReply(permitId: string, commandId: string): void {
    const message = lostReplyMessage(permitId, commandId);
    const pending = this.pendingResolutions.get(permitId);
    if (pending) {
      pending.noticeShown = true;
      pending.noticeMessage = message;
    }
    this.setActiveDrawerState(permitId, 'lost', message);
  }

  /** Refresh the affected call without disturbing a different open drawer. */
  private async rereadCommandPermit(permitId: string): Promise<void> {
    if (this.activePermitId() === permitId) {
      await this.readDetail(permitId, true);
      return;
    }
    if (!this.activePermitId()) await this.readDetail(permitId, false);
  }

  /** Compare current evidence with the pending command and retain any unresolved work. */
  private classifyDetail(
    detail: EffectDetail,
    drawerOpen: boolean,
    pageNoticeOpen: boolean,
  ): void {
    const pending = this.pendingResolutions.get(detail.permitId);
    if (pending?.inFlight) {
      if (drawerOpen) {
        this.setActiveDrawerState(
          detail.permitId,
          'saving',
          sendingResolutionMessage(pending.command.commandId),
        );
      }
      return;
    }
    const sentResolution = pending;
    const result = resolutionView(detail, sentResolution, utcClockTime(new Date()));
    if (drawerOpen) {
      this.drawerSubmitState.set(result.state);
      this.drawerMessage.set(result.message);
      if (result.state === 'idle') this.drawerReadState.set('ready');
    }
    if (pageNoticeOpen) this.pageStatus.set(result.message);
    this.clearPageNotice(detail.permitId);
    if (result.clearSentCommand) this.pendingResolutions.delete(detail.permitId);
  }

  /** Report a missing call or a temporary failure where the admin requested the status check. */
  private showDetailReadFailure(
    failureState: 'failed' | 'unavailable' | 'not_found',
    permitId: string,
    drawerOpen: boolean,
  ): void {
    if (drawerOpen) {
      const drawerFailure = failureState === 'not_found' ? 'not_found' : 'failed';
      this.drawerReadState.set(drawerFailure);
    }
    if (failureState === 'not_found') {
      this.setActiveDrawerState(permitId, 'unavailable', 'This call could not be found.');
      if (!drawerOpen && this.pendingResolutions.get(permitId)?.noticeShown) {
        this.pageStatus.set('This call could not be found.');
      }
      return;
    }
    if (drawerOpen) {
      this.drawerMessage.set('Could not read this call. Check status to read it again.');
    }
    if (!drawerOpen && this.pendingResolutions.get(permitId)?.noticeShown) {
      this.pageStatus.set('Could not read the resolution status. Try again.');
    }
  }

  /**
   * Update the displayed period together with its balance so the dates describe the same budget.
   */
  private acceptBudget(current: BudgetSummary): void {
    this.budget.set(current);
    this.period.set(current.periodStart ? monthPeriod(current.periodStart) : 'Resets at the start of each month');
  }

  /** Accept an access refusal only for the viewer who started the request. */
  private accessChanged(response: Response, generation: number): boolean {
    if (![401, 403].includes(response.status) || generation !== this.accessGeneration) return false;
    this.clearProtectedData();
    return true;
  }

  /**
   * Cancel requests and remove charges, evidence and change references when admin access is lost.
   */
  protected clearProtectedData(): void {
    this.accessGeneration += 1;
    this.abortReads();
    for (const pending of this.pendingResolutions.values()) pending.controller.abort();
    this.budget.set(undefined);
    this.budgetSaveState.set('idle');
    this.changeReference.set('');
    this.effects.set([]);
    this.drawerEffect.set(undefined);
    this.drawerReadState.set('idle');
    this.drawerSubmitState.set('idle');
    this.activePermitId.set(undefined);
    this.pendingResolutions.clear();
    this.budgetLoadedAt.set(undefined);
    this.effectsLoadedAt.set(undefined);
    this.accessLost.set(true);
    this.pageStatus.set('Spending needs the Owner or Admin role.');
  }

  /** Cancel the selected evidence read while leaving pending submissions intact. */
  private closeDrawerRead(): void {
    const permitId = this.activePermitId();
    if (!permitId) return;
    this.detailReadControllers.get(permitId)?.abort();
  }

  /** Stop budget, list and detail reads together on departure or access loss. */
  private abortReads(): void {
    this.budgetReadController?.abort();
    this.effectsReadController?.abort();
    for (const controller of this.detailReadControllers.values()) controller.abort();
    this.detailReadControllers.clear();
  }
}
