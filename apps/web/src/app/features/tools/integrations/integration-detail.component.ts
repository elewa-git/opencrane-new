import { focusAccessHeading, focusHeaderRefresh, findIntegrationRow }
  from './integration-detail-view';
import { AccountReview, type AccountReviewChoice } from './account-review.component';
import { canReviewUnpublished } from '../../../../../state/tools/tool-policy-choices';
import { isReadyPublication, isRecord, isOlderPublication, savedSequence }
  from '../../../../../state/tools/publication-ready';
import { isPublicationIdentifier, readStoredPublication, removeStoredPublication, storePublication }
  from '../../../../../state/tools/publication-reference';
import { AddFlowSteps } from '../elements/add-flow-steps.component';
import { InitialReviewConfirmation } from './initial-review-confirmation.component';
import {
  ChangeDetectionStrategy, Component, computed, input, output, signal,
  type OnDestroy, type OnInit,
} from '@angular/core';
import {
  integrationsResponseSchema, toolPolicySchema,
  type IntegrationRow, type ToolPolicy,
} from '@opencrane/protocol';
import { SharedState } from '../../../shared-state/shared-state';
import { GrainLoader } from '../../../ui/grain-loader';
import { IntegrationsAccessLost } from '../elements/integrations-access-lost.component';
import { IntegrationFacts } from '../../../elements/integration-facts.component';
import { buildIntegrationFacts, type ToolsReadState } from '../../../../../state/tools/integration-facts-map';
import { needsReview } from '../../../../../state/tools/integration-filters';
import { publicationMessage, publicationHeading, publicationKind,
  publicationStatusMessage, type PublicationChangeState } from '../../../../../state/tools/integration-status';
import { compareToolCatalogues, hasRecordedToolChanges, initialToolMode,
  toolChangeSummary } from '../../../../../state/tools/tool-changes';
import { reviewCommand, bindInitialToolModes } from '../../../../../state/tools/review-command';

type DetailState = 'loading' | 'ready' | 'failed' | 'not-found' | 'access';


@Component({
  selector: 'oc-integration-detail',
  imports: [AccountReview, SharedState, GrainLoader, IntegrationsAccessLost, IntegrationFacts,
    InitialReviewConfirmation, AddFlowSteps],
  templateUrl: './integration-detail.component.html',
  styleUrl: './integration-detail.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationDetail implements OnInit, OnDestroy {
  readonly serverId = input.required<string>();
  readonly initialPolicy = input<ToolPolicy>();
  readonly accessEnded = output<Response>();
  readonly view = input<'detail' | 'changes'>('detail');
  protected readonly row = signal<IntegrationRow | undefined>(undefined);
  protected readonly policy = signal<ToolPolicy | undefined>(undefined);
  protected readonly loadedAt = signal('');
  protected readonly state = signal<DetailState>('loading');
  protected readonly toolsReadState = signal<ToolsReadState>('loading');
  protected readonly refreshing = signal(false);
  protected readonly showRefresh = signal(false);
  protected readonly hasRenderedProtectedContent = signal(false);
  protected readonly facts = computed(this.integrationFacts.bind(this));
  protected readonly comparison = computed(this.toolComparison.bind(this));
  protected readonly changeState = signal<PublicationChangeState>('loading');
  protected readonly changeRef = signal('');
  protected readonly needsReview = needsReview;
  protected readonly skeletonWidths = ['78%', '52%', '66%', '44%'];

  private readonly request = new AbortController();
  private accessLost = false;
  private publicationCommandId = '';
  private publicationCheckSequence = 0;

  /** Restore the original publication reference before loading changes. */
  ngOnInit(): void {
    if (this.view() === 'changes') {
      this.publicationCommandId = readStoredPublication(this.serverId());
      this.changeRef.set(this.publicationCommandId);
    }
    void this.load();
  }

  /** Stop outstanding reads so a closed page cannot restore private details. */
  ngOnDestroy(): void {
    // Stop both reads so a removed page cannot use protected data from an old reply.
    this.request.abort();
  }

  /** Avoid overlapping reads or another request after access is lost. */
  protected refresh(): void {
    if (this.refreshing() || this.state() === 'loading' || this.accessLost) return;
    if (this.changeState() === 'reviewing') return;
    if (this.publicationCommandId) {
      void this.checkPublicationChange();
      return;
    }
    this.refreshing.set(true);
    this.toolsReadState.set('loading');
    this.changeState.set('loading');
    void this.load();
  }

  /** Require a current tool list and a reviewable comparison before saving. */
  protected canReviewChanges(): boolean {
    const policy = this.policy();
    return this.view() === 'changes' && this.toolsReadState() === 'loaded' &&
      this.changeState() === 'disabled' && !!policy &&
      (this.initialPolicy() ? canReviewUnpublished(policy) : policy.driftHeld === true) &&
      policy.connectionId !== null && policy.accountMode !== null &&
      (policy.accountMode !== 'personal' || !!policy.identityTool) &&
      policy.catalogue?.tools !== undefined && this.comparison()?.reviewable === true &&
      !this.checkExpired();
  }

  /** Apply the chosen account settings only while the policy can still be edited. */
  protected accountSelected(choice: AccountReviewChoice): void {
    const policy = this.policy();
    if (!policy || this.changeState() !== 'disabled') {
      return;
    }
    const selectedPolicy = { ...policy, ...choice, identityTool: choice.identityTool };
    this.policy.set(selectedPolicy);
  }

  protected readonly changeMessage = publicationMessage;
  protected readonly publicationHeading = publicationHeading;
  protected readonly publicationKind = publicationKind;
  protected readonly publicationMessage = publicationStatusMessage;

  /** Show the shorter status panel once the publication process has started. */
  protected compactPublication(): boolean {
    const state = this.changeState();
    return state !== 'loading' && state !== 'disabled' && state !== 'failed';
  }

  /** Bind the review to the current tools and wait for its receipt before publishing. */
  protected async reviewAndPublish(): Promise<void> {
    const policy = this.policy();
    if (!policy || !this.canReviewChanges()) return;
    this.changeState.set('reviewing');
    const reviewId = globalThis.crypto.randomUUID();
    if (this.initialPolicy()) {
      this.publicationCommandId = reviewId;
      storePublication(this.serverId(), reviewId);
      this.changeRef.set(reviewId);
    }
    try {
      const body = await reviewCommand(policy, reviewId);
      if (this.shouldIgnoreResult()) return;
      const response = await this.sendChange('review', body);
      if (!response || this.shouldIgnoreResult()) return;
      if (response.status === 409) {
        this.clearPublicationReference();
        this.changeState.set('conflict');
        return;
      }
      if (!response.ok) {
        this.changeState.set('unknown-review');
        return;
      }
      const receipt: unknown = await response.json();
      if (this.shouldIgnoreResult()) return;
      const sequence = savedSequence(receipt);
      if (sequence === null || sequence <= policy.sequence) {
        this.changeState.set('unknown-review');
        return;
      }
      await this.publish(sequence);
    } catch {
      if (!this.shouldIgnoreResult()) this.changeState.set('unknown-review');
    }
  }

  /** Keep the original command ID so a missing reply can be checked without resending. */
  private async publish(reviewRevision: number): Promise<void> {
    const commandId = globalThis.crypto.randomUUID();
    this.publicationCommandId = commandId;
    storePublication(this.serverId(), commandId);
    this.changeRef.set(commandId);
    this.changeState.set('publishing');
    const body = { commandId, expectedSequence: reviewRevision, reviewRevision };
    try {
      const response = await this.sendChange('publication', body);
      if (!response || this.shouldIgnoreResult()) return;
      if (response.status === 409) {
        this.clearPublicationReference();
        this.changeState.set('conflict');
        return;
      }
      if (!response.ok) {
        this.changeState.set('unknown-publication');
        return;
      }
      const receipt: unknown = await response.json();
      if (this.shouldIgnoreResult()) return;
      const sequence = savedSequence(receipt);
      if (sequence === null || sequence <= reviewRevision) {
        this.changeState.set('unknown-publication');
        return;
      }
      await this.checkPublicationChange();
    } catch {
      if (!this.shouldIgnoreResult()) this.changeState.set('unknown-publication');
    }
  }

  /** Send the reviewed settings to the selected server and cancel on departure. */
  private async sendChange(path: string, body: unknown): Promise<Response | undefined> {
    const url = `/api/org/integrations/${encodeURIComponent(this.serverId())}/${path}`;
    const response = await fetch(url, { method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      signal: this.request.signal });
    if (this.shouldIgnoreResult() || this.isAccessRefusal(response)) return undefined;
    return response;
  }

  /** Follow the saved publication request before offering another decision. */
  protected async checkPublicationChange(): Promise<void> {
    if (!this.publicationCommandId || this.accessLost) {
      return;
    }
    const originalId = this.publicationCommandId;
    // Let only the latest check update the policy and publication outcome.
    const checkSequence = ++this.publicationCheckSequence;
    const url = `/api/org/integrations/changes/${encodeURIComponent(originalId)}`;
    const options = {
      headers: { accept: 'application/json' },
      signal: this.request.signal,
    };
    try {
      if (this.initialPolicy()) {
        const policyLoaded = await this.readPublicationPolicy(checkSequence);
        if (!policyLoaded) {
          return;
        }
      }
      const response = await fetch(url, options);
      if (this.shouldIgnoreResult() || this.isAccessRefusal(response)) {
        return;
      }
      if (this.ignorePublicationCheck(checkSequence)) {
        return;
      }
      if (!response.ok) {
        throw new Error('Change status unavailable');
      }
      const status: unknown = await response.json();
      if (this.ignorePublicationCheck(checkSequence) ||
          this.publicationCommandId !== originalId) {
        return;
      }
      this.setPublicationState(status, originalId);
    } catch {
      if (!this.ignorePublicationCheck(checkSequence)) {
        this.changeState.set('unknown-publication');
      }
    }
  }

  /** Discard a late check after a newer request or loss of access. */
  private ignorePublicationCheck(checkSequence: number): boolean {
    return this.shouldIgnoreResult() || checkSequence !== this.publicationCheckSequence;
  }

  /** Check the current policy before deciding which publication the receipt covers. */
  private async readPublicationPolicy(checkSequence: number): Promise<boolean> {
    const options = { signal: this.request.signal };
    const response = await fetch(this.toolsUrl(), options);
    if (this.shouldIgnoreResult() || this.isAccessRefusal(response)) {
      return false;
    }
    if (this.ignorePublicationCheck(checkSequence)) {
      return false;
    }
    if (!response.ok) {
      throw new Error('Tool policy unavailable');
    }
    const raw: unknown = await response.json();
    if (this.ignorePublicationCheck(checkSequence)) {
      return false;
    }
    const policy = toolPolicySchema.parse(raw);
    if (policy.serverId !== this.serverId()) {
      throw new Error('Different server');
    }
    // Keep newer saved evidence when a later read reaches a delayed projection.
    const currentSequence = this.policy()?.sequence ?? 0;
    if (policy.sequence < currentSequence) {
      throw new Error('Older tool policy');
    }
    this.policy.set(policy);
    return true;
  }

  /** Distinguish a confirmed publication from an older or uncertain change. */
  private setPublicationState(raw: unknown, originalId: string): void {
    if (!isRecord(raw)) {
      this.changeState.set('unknown-publication');
      return;
    }
    if (raw['changeRef'] !== originalId) {
      this.changeState.set('unknown-publication');
      return;
    }
    const policy = this.policy();
    const oldPublication = isOlderPublication(policy) &&
      policy?.publication?.commandId === originalId;
    const ready = isReadyPublication(raw, policy, this.initialPolicy() !== undefined);
    if (raw['status'] === 'ready' && ready) {
      this.clearPublicationReference();
      this.changeState.set(oldPublication ? 'disabled' : 'confirmed');
      return;
    }
    if (oldPublication && (raw['status'] === 'applying' || raw['status'] === 'unknown')) {
      // Release only the checked command when the policy has moved past its review.
      this.clearPublicationReference();
      this.changeState.set('disabled');
      return;
    }
    if (raw['status'] === 'applying') {
      this.changeState.set('applying');
      return;
    }
    this.changeState.set('unknown-publication');
  }

  /** Forget the saved change in memory and in this tab. */
  private clearPublicationReference(): void {
    this.publicationCommandId = '';
    this.changeRef.set('');
    removeStoredPublication(this.serverId());
  }

  /** Announce the current read or publication result to assistive technology. */
  protected announcementText(): string {
    if (this.refreshing()) return 'Refreshing integration…';
    if (this.state() === 'loading') return 'Loading integration…';
    if (this.state() === 'failed' && this.row()) {
      return "Couldn't load this integration. The details below are from the last successful read.";
    }
    if (this.state() === 'failed') return "Couldn't load this integration.";
    if (this.toolsReadState() === 'failed' || this.toolsReadState() === 'list-failed') {
      return "Couldn't check the tool policy.";
    }
    if (this.state() === 'access') return 'You no longer have access to Integrations.';
    if (this.state() === 'not-found') return 'Integration not found.';
    if (this.toolsReadState() === 'loaded') return 'Integration details loaded.';
    return '';
  }

  /** Count the reviewed tools for the summary shown to the administrator. */
  protected toolsReviewedCount(): number {
    const policy = this.policy();
    if (!policy) return 0;
    let count = 0;
    for (const tool of policy.tools) {
      if (tool.reviewed) count += 1;
    }
    return count;
  }

  /** Explain which settings the administrator can review before publication. */
  protected reviewDetail(): string {
    const policy = this.policy();
    if (!policy) return 'Nothing is available to an assistant yet.';
    const count = this.toolsReviewedCount();
    const total = policy.tools.length;
    const noun = total === 1 ? 'tool' : 'tools';
    return `Nothing is available to an assistant yet. ${count} of ${total} ${noun} reviewed.`;
  }

  protected readonly initialMode = initialToolMode;

  /** Show when the saved catalogue is on hold. */
  protected driftHeld(): boolean {
    return this.policy()?.driftHeld === true;
  }

  protected readonly toolsChanged = hasRecordedToolChanges;

  protected readonly driftSummary = toolChangeSummary;

  /** Warn when the recorded catalogue check is out of date. */
  protected checkExpired(): boolean {
    const policy = this.policy();
    if (!policy?.catalogue) return false;
    return policy.expiresAt === null || Date.parse(policy.expiresAt) <= Date.now();
  }

  /** Use the catalogue check time when available to date the displayed details. */
  protected checkedTime(): string {
    const checkedAt = this.policy()?.catalogue?.checkedAt ?? this.policy()?.checkedAt;
    if (!checkedAt) return 'unknown';
    return new Date(checkedAt).toLocaleString('en-GB', { dateStyle: 'medium',
      timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
  }

  /** Compare the relevant saved versions before showing what changed. */
  private toolComparison() {
    const policy = this.policy();
    return policy ? compareToolCatalogues(policy, this.initialPolicy() !== undefined) : null;
  }

  /** Keep the server row and tool check together when explaining availability. */
  private integrationFacts() {
    const row = this.row();
    if (!row) return [];
    return buildIntegrationFacts(row, this.policy(), this.toolsReadState(), this.loadedAt());
  }

  /** Read the register before looking up tool settings for the selected server. */
  private async load(): Promise<void> {
    try {
      const listResponse = await fetch('/api/org/integrations', {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (this.shouldIgnoreResult()) return;
      if (this.isAccessRefusal(listResponse)) return;
      if (!listResponse.ok) throw new Error('register read failed');
      const listRaw: unknown = await listResponse.json();
      if (this.shouldIgnoreResult()) return;
      const integrations = integrationsResponseSchema.parse(listRaw);
      const row = findIntegrationRow(integrations.rows, this.serverId());
      if (!row) {
        this.row.set(undefined);
        this.policy.set(undefined);
        this.state.set('not-found');
        this.refreshing.set(false);
        return;
      }
      this.row.set(row);
      this.loadedAt.set(integrations.loadedAt);
      this.state.set('ready');
      this.hasRenderedProtectedContent.set(true);
      this.focusHeaderRefreshAfterMessageRetry();
      await this.loadToolPolicy();
    } catch {
      if (this.shouldIgnoreResult()) return;
      this.state.set('failed');
      this.toolsReadState.set(this.row() ? 'list-failed' : 'failed');
      this.refreshing.set(false);
      this.showRefresh.set(true);
    }
  }

  /** Check the selected server’s tools and keep the last usable result on failure. */
  private async loadToolPolicy(): Promise<void> {
    try {
      const toolsResponse = await fetch(this.toolsUrl(), {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (this.shouldIgnoreResult() || this.isAccessRefusal(toolsResponse)) return;
      if (!toolsResponse.ok) {
        this.markToolsReadFailed();
        return;
      }
      const toolsRaw: unknown = await toolsResponse.json();
      if (this.shouldIgnoreResult()) return;
      const policy = toolPolicySchema.parse(toolsRaw);
      if (!bindInitialToolModes(policy, this.initialPolicy(), !!this.publicationCommandId)) {
        this.changeState.set('conflict');
      }
      this.policy.set(policy);
      this.toolsReadState.set('loaded');
      this.state.set('ready');
      this.refreshing.set(false);
      this.hasRenderedProtectedContent.set(true);
      if (this.view() === 'changes' && this.changeState() !== 'conflict') {
        if (this.publicationCommandId) await this.checkPublicationChange();
        else await this.readPublicationStatus();
      }
    } catch {
      if (!this.shouldIgnoreResult()) this.markToolsReadFailed();
    }
  }

  /** Keep existing details visible while reporting that the tool check failed. */
  private markToolsReadFailed(): void {
    this.toolsReadState.set('failed');
    this.state.set('ready');
    this.refreshing.set(false);
    this.showRefresh.set(true);
    this.hasRenderedProtectedContent.set(true);
  }

  /** Read the saved publication result and ignore a reply that is no longer current. */
  private async readPublicationStatus(): Promise<void> {
    const url = `/api/org/integrations/${encodeURIComponent(this.serverId())}/publication`;
    try {
      const response = await fetch(url, { headers: { accept: 'application/json' },
        signal: this.request.signal });
      if (this.shouldIgnoreResult() || this.isAccessRefusal(response)) return;
      if (!response.ok) throw new Error('Publication status unavailable');
      const status: unknown = await response.json();
      if (this.shouldIgnoreResult()) return;
      if (!isRecord(status)) throw new Error('Invalid publication status');
      this.setCurrentPublicationState(status);
    } catch {
      if (!this.shouldIgnoreResult()) this.changeState.set('failed');
    }
  }

  /** Keep an older publication from blocking review of newer tool changes. */
  private setCurrentPublicationState(status: Record<string, unknown>): void {
    const policy = this.policy();
    // Let a newer drifted policy be reviewed when its saved publication belongs to the old one.
    if (isOlderPublication(policy)) {
      this.changeState.set('disabled');
      return;
    }
    if (status['status'] === 'disabled') {
      this.changeState.set('disabled');
      return;
    }
    const ready = isReadyPublication(status, policy, this.initialPolicy() !== undefined);
    if (status['status'] === 'ready' && ready) {
      this.changeState.set('confirmed');
      return;
    }
    const reference = status['changeRef'];
    if (!isPublicationIdentifier(reference)) {
      this.changeState.set('failed');
      return;
    }
    if (status['status'] === 'applying' || status['status'] === 'unknown') {
      this.publicationCommandId = reference;
      this.changeRef.set(reference);
      storePublication(this.serverId(), reference);
      if (status['status'] === 'unknown') {
        this.changeState.set('unknown-publication');
      } else {
        this.changeState.set('applying');
      }
      return;
    }
    this.changeState.set('failed');
  }

  /** Use the selected server ID as one escaped path segment. */
  private toolsUrl(): string {
    return `/api/org/integrations/${encodeURIComponent(this.serverId())}/tools`;
  }

  /** Keep a late reply from reopening a closed or refused page. */
  private shouldIgnoreResult(): boolean {
    return this.accessLost || this.request.signal.aborted;
  }

  // Keep this public so the test can check a reply after access has ended.
  /** Clear private details and the saved reference when the server refuses access. */
  isAccessRefusal(response: Response): boolean {
    if (response.status !== 401 && response.status !== 403) return false;
    this.accessLost = true;
    this.accessEnded.emit(response);
    this.request.abort();
    this.row.set(undefined);
    this.policy.set(undefined);
    this.changeState.set('loading');
    this.changeRef.set('');
    this.publicationCommandId = '';
    removeStoredPublication(this.serverId());
    this.loadedAt.set('');
    this.toolsReadState.set('loading');
    this.refreshing.set(false);
    this.state.set('access');
    this.focusAccessHeading();
    return true;
  }

  /** Focus the refusal after it replaces previously visible details. */
  private focusAccessHeading(): void {
    if (!this.hasRenderedProtectedContent()) return;
    requestAnimationFrame(focusAccessHeading);
  }

  /** Return focus to the header when a retry removes its own button. */
  private focusHeaderRefreshAfterMessageRetry(): void {
    if (!this.refreshing()) return;
    requestAnimationFrame(focusHeaderRefresh);
  }
}
