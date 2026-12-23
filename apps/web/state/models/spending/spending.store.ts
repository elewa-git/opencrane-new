import { signal } from '@angular/core';
import { resolutionConflictSchema, type EffectDetail, type EffectStatus } from '@opencrane/protocol';
import { BudgetStore } from './budget.store';
import {
  resolutionView, utcClockTime, type PendingResolution, type ResolutionCommand,
} from './effect-rules';
import {
  readEffect, readEffects, type ReadResult, type SpendingReadState as ReadState,
} from './spending-reads';
import type { DrawerReadState, DrawerSubmitState, PendingNotice } from './spending.types';
import {
  findEffect, linkedEffectId, lostReplyMessage, readStateFor, sendingResolutionMessage,
  spendingPageStatus, staleRead,
} from './spending-view';

/** Show a call in the drawer without losing track of decisions for other calls. */
export class SpendingStore
{
  private accessGeneration = 0;
  private effectsReadController?: AbortController;
  private readonly detailReadControllers = new Map<string, AbortController>();
  private readonly pendingResolutions = new Map<string, PendingResolution>();
  private readonly pageOpener: HTMLElement;
  private readonly effectsValue = signal<EffectStatus[]>([]);
  private readonly effectsStateValue = signal<ReadState>('loading');
  private readonly effectsLoadedAtValue = signal<string | undefined>(undefined);
  private readonly pageStatusValue = signal('Loading spending…');
  private readonly drawerEffectValue = signal<EffectDetail | undefined>(undefined);
  private readonly drawerReadStateValue = signal<DrawerReadState>('idle');
  private readonly drawerSubmitStateValue = signal<DrawerSubmitState>('idle');
  private readonly drawerMessageValue = signal('');
  private readonly drawerListEffectValue = signal<EffectStatus | undefined>(undefined);
  private readonly accessLostValue = signal(false);
  private readonly returnFocusToValue = signal<HTMLElement | undefined>(undefined);
  private readonly activePermitIdValue = signal<string | undefined>(undefined);

  /** Keep the last checked list while refreshing unresolved calls. */
  readonly effects = this.effectsValue.asReadonly();
  /** Report the list read independently of the budget. */
  readonly effectsState = this.effectsStateValue.asReadonly();
  /** Identify the last successful refresh of the list. */
  readonly effectsLoadedAt = this.effectsLoadedAtValue.asReadonly();
  /** Give the page a single result to announce after a read or review. */
  readonly pageStatus = this.pageStatusValue.asReadonly();
  /** Show detailed evidence for the selected call only. */
  readonly drawerEffect = this.drawerEffectValue.asReadonly();
  /** Keep a missing call distinct from a failed evidence request. */
  readonly drawerReadState = this.drawerReadStateValue.asReadonly();
  /** Block a second decision for an unresolved submission. */
  readonly drawerSubmitState = this.drawerSubmitStateValue.asReadonly();
  /** Explain what happened to the decision under review. */
  readonly drawerMessage = this.drawerMessageValue.asReadonly();
  /** Keep the selected summary visible while loading evidence. */
  readonly drawerListEffect = this.drawerListEffectValue.asReadonly();
  /** Hide protected information when an admin request is refused. */
  readonly accessLost = this.accessLostValue.asReadonly();
  /** Remember the originating control. The drawer restores keyboard focus. */
  readonly returnFocusTo = this.returnFocusToValue.asReadonly();
  /** Bind the drawer and its pending decision to the selected call. */
  readonly activePermitId = this.activePermitIdValue.asReadonly();

  /** Keep limits and call evidence on the same access check for this visit. */
  readonly limits = new BudgetStore(
    this.generation.bind(this), this.accessChanged.bind(this),
    this.clearProtectedData.bind(this), this.reportRead.bind(this),
  );

  /** A link to a call has no opener button. Let the page supply the return target. */
  constructor(pageOpener: HTMLElement)
  {
    this.pageOpener = pageOpener;
  }

  /** Discard replies started before an access refusal. */
  private generation(): number
  {
    return this.accessGeneration;
  }

  /** Announce the result only after checking the state of both sections. */
  private reportRead(): void
  {
    this.pageStatusValue.set(spendingPageStatus(this.limits.budgetState(), this.effectsState()));
  }

  /** Cancel reads and outstanding submissions when the page closes. */
  close(): void
  {
    this.abortReads();
    this.limits.abortSave();
    for (const pending of this.pendingResolutions.values())
      pending.controller.abort();
  }

  /** Refresh review items without replacing a newer request or a new viewer’s data. */
  async loadEffects(): Promise<void>
  {
    this.effectsReadController?.abort();
    const controller = new AbortController();
    this.effectsReadController = controller;
    const generation = this.accessGeneration;
    if (!this.effectsLoadedAt())
      this.effectsStateValue.set('loading');
    const result = await readEffects(controller.signal);
    if (staleRead(generation, this.accessGeneration, controller))
      return;
    if (result.state === 'access_changed') {
      this.clearProtectedData();
      return;
    }
    this.effectsStateValue.set(readStateFor(result));
    if (result.state === 'ready') {
      this.effectsValue.set(result.value);
      this.effectsLoadedAtValue.set(new Date().toISOString());
      const linkedEffect = linkedEffectId();
      if (linkedEffect && !this.activePermitId()) {
        this.openEffect({ permitId: linkedEffect, opener: this.pageOpener });
      }
    }
    this.reportRead();
  }

  /** Refresh charges and unresolved calls independently after a payment or review. */
  refreshSpending(): void
  {
    if (this.accessLost())
      return;
    void this.limits.loadBudget();
    void this.loadEffects();
  }

  /** Keep the selected summary and focus target while fetching the full call record. */
  openEffect(event: { permitId: string; opener: HTMLElement }): void
  {
    this.closeDrawerRead();
    this.activePermitIdValue.set(event.permitId);
    this.returnFocusToValue.set(event.opener);
    this.drawerListEffectValue.set(findEffect(this.effects(), event.permitId));
    this.drawerEffectValue.set(undefined);
    this.drawerReadStateValue.set('reading');
    const pending = this.pendingResolutions.get(event.permitId);
    if (pending?.inFlight) {
      this.drawerSubmitStateValue.set('saving');
      this.drawerMessageValue.set(sendingResolutionMessage(pending.command.commandId));
    } else {
      this.drawerSubmitStateValue.set('idle');
      this.drawerMessageValue.set(`Reading recorded evidence for ${event.permitId}…`);
    }
    void this.readDetail(event.permitId, true);
  }

  /** Keep visible reminders for unresolved decisions even while another call is open. */
  pendingNotices(): PendingNotice[]
  {
    /** Only a decision without its own drawer needs a page reminder. */
    function visible(pending: PendingResolution)
    {
      return pending.noticeShown;
    }
    /** Keep the submitted evidence and live request controller inside this visit. */
    function reminder(pending: PendingResolution): PendingNotice
    {
      return { permitId: pending.permitId, noticeMessage: pending.noticeMessage };
    }
    const pending = Array.from(this.pendingResolutions.values());
    const shown = pending.filter(visible);
    return shown.map(reminder);
  }

  /** Check an outstanding decision from its page notice without opening the drawer. */
  async checkPageStatus(permitId: string): Promise<void>
  {
    if (!this.pendingResolutions.get(permitId)?.noticeShown)
      return;
    // Check the saved command status with a read; never send the change again.
    await this.readDetail(permitId, false);
  }

  /** Keep a pending submission visible on the page after the drawer closes. */
  closeDrawer(): void
  {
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
    this.activePermitIdValue.set(undefined);
    this.drawerEffectValue.set(undefined);
    this.drawerReadStateValue.set('idle');
    this.drawerSubmitStateValue.set('idle');
  }

  /** Track one submission per call so another review can proceed independently. */
  async sendResolution(command: ResolutionCommand): Promise<void>
  {
    const effect = this.drawerEffect();
    const permitId = this.activePermitId();
    if (!effect || !permitId || this.drawerSubmitState() === 'saving'
      || this.pendingResolutions.has(permitId))
      return;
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
    this.drawerSubmitStateValue.set('saving');
    this.drawerMessageValue.set(sendingResolutionMessage(pending.command.commandId));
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
      if (this.accessChanged(response, generation))
        return;
      if (staleRead(generation, this.accessGeneration, controller))
        return;
      pending.inFlight = false;
      await this.handleResolutionResponse(response, permitId, command, generation, controller);
    } catch {
      if (staleRead(generation, this.accessGeneration, controller))
        return;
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
  ): Promise<void>
  {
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
  ): Promise<void>
  {
    const reply = resolutionConflictSchema.safeParse(await response.json());
    if (staleRead(generation, this.accessGeneration, controller))
      return;
    if (!reply.success)
      throw reply.error;
    const status = reply.data.status;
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
  private showRejectedResolution(status: 400 | 404, permitId: string): void
  {
    if (status === 400) {
      this.setActiveDrawerState(permitId, 'invalid',
        'The server refused this entry. Nothing was recorded.');
    } else {
      this.setActiveDrawerState(permitId, 'unavailable', 'This call could not be found.');
    }
    this.clearPageNotice(permitId);
    this.pendingResolutions.delete(permitId);
  }

  /** Cancel only older reads for this call so other reviews can continue. */
  async readDetail(permitId: string, drawerOpen: boolean): Promise<void>
  {
    this.detailReadControllers.get(permitId)?.abort();
    const controller = new AbortController();
    this.detailReadControllers.set(permitId, controller);
    const generation = this.accessGeneration;
    if (drawerOpen)
      this.drawerReadStateValue.set('reading');
    try {
      const result = await readEffect(permitId, controller.signal);
      if (staleRead(generation, this.accessGeneration, controller))
        return;
      await this.acceptDetailRead(result, permitId, drawerOpen, generation, controller);
    } catch {
      if (staleRead(generation, this.accessGeneration, controller))
        return;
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
  ): Promise<void>
  {
    if (result.state === 'access_changed') {
      this.clearProtectedData();
      return;
    }
    if (result.state !== 'ready') {
      this.showDetailReadFailure(result.state, permitId, drawerOpen);
      return;
    }
    const detail = result.value;
    if (this.activePermitId() !== permitId && drawerOpen)
      return;
    this.showDetailInDrawer(detail, permitId, drawerOpen);
    await this.refreshAfterDetailRead(detail);
    if (staleRead(generation, this.accessGeneration, controller))
      return;
    this.classifyCurrentDetail(detail, permitId);
  }

  /** Ignore late evidence when the admin has closed the drawer or selected another call. */
  private showDetailInDrawer(
    detail: EffectDetail,
    permitId: string,
    drawerOpen: boolean,
  ): void
  {
    if (!drawerOpen || this.activePermitId() !== permitId)
      return;
    this.drawerEffectValue.set(detail);
    this.drawerReadStateValue.set('ready');
    this.drawerMessageValue.set('Call details loaded.');
  }

  /** Reload the budget as well as the list once the call has a final outcome. */
  private async refreshAfterDetailRead(detail: EffectDetail): Promise<void>
  {
    if (detail.state === 'settled' || detail.state === 'released') {
      await Promise.all([this.limits.loadBudget(), this.loadEffects()]);
      return;
    }
    await this.loadEffects();
  }

  /** Associate evidence with its open drawer or page notice before updating the decision. */
  private classifyCurrentDetail(detail: EffectDetail, permitId: string): void
  {
    const belongsToOpenView = this.activePermitId() === permitId;
    const pending = this.pendingResolutions.get(permitId);
    const belongsToPageNotice = !this.activePermitId() && pending?.noticeShown === true;
    if (!belongsToOpenView && !belongsToPageNotice)
      return;
    this.classifyDetail(detail, belongsToOpenView, belongsToPageNotice);
  }

  /** Prevent a late response from changing the drawer for another call. */
  private setActiveDrawerState(
    permitId: string,
    state: DrawerSubmitState,
    message: string,
  ): void
  {
    if (this.activePermitId() !== permitId) {
      this.pageStatusValue.set(message);
      return;
    }
    this.drawerSubmitStateValue.set(state);
    this.drawerMessageValue.set(message);
  }

  /** Dismiss a reminder without deleting the underlying pending decision. */
  private clearPageNotice(permitId: string): void
  {
    const pending = this.pendingResolutions.get(permitId);
    if (!pending?.noticeShown)
      return;
    pending.noticeShown = false;
    pending.noticeMessage = '';
  }

  /** Keep the original reference available after a submission loses its reply. */
  private showLostReply(permitId: string, commandId: string): void
  {
    const message = lostReplyMessage(permitId, commandId);
    const pending = this.pendingResolutions.get(permitId);
    if (pending) {
      pending.noticeShown = true;
      pending.noticeMessage = message;
    }
    this.setActiveDrawerState(permitId, 'lost', message);
  }

  /** Refresh the affected call without disturbing a different open drawer. */
  private async rereadCommandPermit(permitId: string): Promise<void>
  {
    if (this.activePermitId() === permitId) {
      await this.readDetail(permitId, true);
      return;
    }
    if (!this.activePermitId())
      await this.readDetail(permitId, false);
  }

  /** Compare current evidence with the pending command and retain any unresolved work. */
  private classifyDetail(
    detail: EffectDetail,
    drawerOpen: boolean,
    pageNoticeOpen: boolean,
  ): void
  {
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
      this.drawerSubmitStateValue.set(result.state);
      this.drawerMessageValue.set(result.message);
      if (result.state === 'idle')
        this.drawerReadStateValue.set('ready');
    }
    if (pageNoticeOpen)
      this.pageStatusValue.set(result.message);
    this.clearPageNotice(detail.permitId);
    if (result.clearSentCommand)
      this.pendingResolutions.delete(detail.permitId);
  }

  /** Report a missing call or a temporary failure where the admin requested the status check. */
  private showDetailReadFailure(
    failureState: 'failed' | 'unavailable' | 'not_found',
    permitId: string,
    drawerOpen: boolean,
  ): void
  {
    if (drawerOpen) {
      const drawerFailure = failureState === 'not_found' ? 'not_found' : 'failed';
      this.drawerReadStateValue.set(drawerFailure);
    }
    if (failureState === 'not_found') {
      this.setActiveDrawerState(permitId, 'unavailable', 'This call could not be found.');
      if (!drawerOpen && this.pendingResolutions.get(permitId)?.noticeShown) {
        this.pageStatusValue.set('This call could not be found.');
      }
      return;
    }
    if (drawerOpen) {
      this.drawerMessageValue.set('Could not read this call. Check status to read it again.');
    }
    if (!drawerOpen && this.pendingResolutions.get(permitId)?.noticeShown) {
      this.pageStatusValue.set('Could not read the resolution status. Try again.');
    }
  }

  /** Accept an access refusal only for the viewer who started the request. */
  private accessChanged(response: Response, generation: number): boolean
  {
    if (![401, 403].includes(response.status) || generation !== this.accessGeneration)
      return false;
    this.clearProtectedData();
    return true;
  }

  /**
   * Cancel requests and remove charges, evidence and change references when admin access is lost.
   */
  clearProtectedData(): void
  {
    this.accessGeneration += 1;
    this.abortReads();
    for (const pending of this.pendingResolutions.values())
      pending.controller.abort();
    this.limits.clear();
    this.effectsValue.set([]);
    this.drawerEffectValue.set(undefined);
    this.drawerReadStateValue.set('idle');
    this.drawerSubmitStateValue.set('idle');
    this.activePermitIdValue.set(undefined);
    this.pendingResolutions.clear();
    this.effectsLoadedAtValue.set(undefined);
    this.accessLostValue.set(true);
    this.pageStatusValue.set('Spending needs the Owner or Admin role.');
  }

  /** Cancel the selected evidence read while leaving pending submissions intact. */
  private closeDrawerRead(): void
  {
    const permitId = this.activePermitId();
    if (!permitId)
      return;
    this.detailReadControllers.get(permitId)?.abort();
  }

  /** Stop budget, list and detail reads together on departure or access loss. */
  private abortReads(): void
  {
    this.limits.abortRead();
    this.effectsReadController?.abort();
    for (const controller of this.detailReadControllers.values())
      controller.abort();
    this.detailReadControllers.clear();
  }
}
