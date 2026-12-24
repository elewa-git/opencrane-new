/** @file Keep a tool server’s saved policy and the catalogue under review together. */

import { computed, signal, type Signal } from '@angular/core';
import type { z } from 'zod';
import {
  toolPublicationStatusSchema, type toolPublicationCommandSchema,
  integrationsResponseSchema, isReadyPublication, toolPolicySchema,
  type IntegrationRow, type ToolPolicy,
} from '@opencrane/protocol';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import { canReviewUnpublished } from '../policy/tool-policy-choices';
import { isOlderPublication, publicationRecordSchema } from '../publication/publication-ready';
import { readStoredPublication, removeStoredPublication, storePublication }
  from '../publication/publication-reference';
import { buildIntegrationFacts } from './facts/integration-facts-map';
import { findIntegrationRow, needsReview } from '../register/integration-filters';
import { publicationMessage, publicationHeading, publicationKind,
  publicationStatusMessage } from './integration-status';
import { PublicationChangeState, PublicationResult } from './integration-status.types';
import { DetailState, IntegrationView, type IntegrationDetailEvents } from './integration-detail.types';
import { ToolsReadState } from './facts/integration-facts.types';
import { compareToolCatalogues, hasRecordedToolChanges, initialToolMode,
  toolChangeSummary } from '../comparison/tool-changes';
import { ToolAccount, type AccountReviewChoice } from '../policy/tool-policy.types';
import { reviewCommand, bindInitialToolModes } from '../publication/review-command';

const oneTool = 'tool';
const severalTools = 'tools';

/** Read one server and follow its current review through publication or refusal. */
export class IntegrationDetailStore
{
  private readonly rowValue = signal<IntegrationRow | undefined>(undefined);
  private readonly policyValue = signal<ToolPolicy | undefined>(undefined);
  private readonly loadedAtValue = signal('');
  private readonly stateValue = signal<DetailState>(DetailState.Loading);
  private readonly toolsReadStateValue = signal<ToolsReadState>(ToolsReadState.Loading);
  private readonly refreshingValue = signal(false);
  private readonly showRefreshValue = signal(false);
  private readonly hasRenderedProtectedContentValue = signal(false);
  private readonly changeStateValue = signal<PublicationChangeState>(PublicationChangeState.Loading);
  private readonly changeRefValue = signal('');

  /** Identify the server and its reported connection state. */
  readonly row = this.rowValue.asReadonly();
  /** Show only the policy read for the selected tool server. */
  readonly policy = this.policyValue.asReadonly();
  /** Indicate when the visible connection details were checked. */
  readonly loadedAt = this.loadedAtValue.asReadonly();
  /** Select the page to show while reading or after a refusal. */
  readonly state = this.stateValue.asReadonly();
  /** Distinguish a missing tool list from a failure to read server details. */
  readonly toolsReadState = this.toolsReadStateValue.asReadonly();
  /** Keep the last readable details on screen while checking them again. */
  readonly refreshing = this.refreshingValue.asReadonly();
  /** Offer another read when the current state permits it. */
  readonly showRefresh = this.showRefreshValue.asReadonly();
  private readonly hasRenderedProtectedContent = this.hasRenderedProtectedContentValue.asReadonly();
  /** Explain whether a review or publication is recorded and ready to use. */
  readonly changeState = this.changeStateValue.asReadonly();
  /** Check the original change if a publication reply is lost. */
  readonly changeRef = this.changeRefValue.asReadonly();
  /** Describe installation, connection and permissions separately. */
  readonly facts = computed(this.integrationFacts.bind(this));
  /** Show differences between the checked catalogue and the saved tool list. */
  readonly comparison = computed(this.toolComparison.bind(this));
  /** Identify the changes that require a fresh review before publication. */
  readonly needsReview = needsReview;

  private readonly request = new AbortController();
  private accessLost = false;
  private publicationCommandId = '';
  private publicationCheckSequence = 0;

  private readonly serverId: Signal<string>;
  private readonly initialPolicy: Signal<ToolPolicy | undefined>;
  private readonly view: Signal<IntegrationView>;
  private readonly events: IntegrationDetailEvents;

  /** Tie the reviewed policy and publication to this visit and its selected server. */
  constructor(serverId: Signal<string>, initialPolicy: Signal<ToolPolicy | undefined>,
    view: Signal<IntegrationView>, events: IntegrationDetailEvents)
  {
    this.serverId = serverId;
    this.initialPolicy = initialPolicy;
    this.view = view;
    this.events = events;
  }

  /** Restore the original publication reference before loading changes. */
  start(): void
  {
    if (this.view() === IntegrationView.Changes) {
      this.publicationCommandId = readStoredPublication(this.serverId());
      this.changeRefValue.set(this.publicationCommandId);
    }
    void this.load();
  }

  /** Stop outstanding reads so a closed page cannot restore private details. */
  close(): void
  {
    // Stop both reads so a removed page cannot use protected data from an old reply.
    this.request.abort();
  }

  /** Avoid overlapping reads or another request after access is lost. */
  refresh(): void
  {
    if (this.refreshing() || this.state() === DetailState.Loading || this.accessLost)
      return;
    if (this.changeState() === PublicationChangeState.Reviewing)
      return;
    if (this.publicationCommandId) {
      void this.checkPublicationChange();
      return;
    }
    this.refreshingValue.set(true);
    this.toolsReadStateValue.set(ToolsReadState.Loading);
    this.changeStateValue.set(PublicationChangeState.Loading);
    void this.load();
  }

  /** Require a current tool list and a reviewable comparison before saving. */
  canReviewChanges(): boolean
  {
    const policy = this.policy();
    return this.view() === IntegrationView.Changes && this.toolsReadState() === ToolsReadState.Loaded &&
      this.changeState() === PublicationChangeState.Disabled && !!policy &&
      (this.initialPolicy() ? canReviewUnpublished(policy) : policy.driftHeld === true) &&
      policy.connectionId !== null && policy.accountMode !== null &&
      (policy.accountMode !== ToolAccount.personal || !!policy.identityTool) &&
      policy.catalogue?.tools !== undefined && this.comparison()?.reviewable === true &&
      !this.checkExpired();
  }

  /** Apply the chosen account settings only while the policy can still be edited. */
  accountSelected(choice: AccountReviewChoice): void
  {
    const policy = this.policy();
    if (!policy || this.changeState() !== PublicationChangeState.Disabled) {
      return;
    }
    const selectedPolicy = { ...policy, ...choice, identityTool: choice.identityTool };
    this.policyValue.set(selectedPolicy);
  }

  /** Explain the next step after a review or publication attempt. */
  readonly changeMessage = publicationMessage;
  /** Identify which publication result the member is viewing. */
  readonly publicationHeading = publicationHeading;
  /** Select the notice style for the publication result. */
  readonly publicationKind = publicationKind;
  /** Explain the current availability of the published tools. */
  readonly publicationMessage = publicationStatusMessage;

  /** Show the shorter status panel once the publication process has started. */
  compactPublication(): boolean
  {
    const state = this.changeState();
    return state !== PublicationChangeState.Loading && state !== PublicationChangeState.Disabled && state !== PublicationChangeState.Failed;
  }

  /** Bind the review to the current tools and wait for its receipt before publishing. */
  async reviewAndPublish(): Promise<void>
  {
    const policy = this.policy();
    if (!policy || !this.canReviewChanges())
      return;
    this.changeStateValue.set(PublicationChangeState.Reviewing);
    const reviewId = globalThis.crypto.randomUUID();
    if (this.initialPolicy()) {
      this.publicationCommandId = reviewId;
      storePublication(this.serverId(), reviewId);
      this.changeRefValue.set(reviewId);
    }
    try {
      const body = await reviewCommand(policy, reviewId);
      if (this.shouldIgnoreResult())
        return;
      const response = await this.sendChange('review', body);
      if (!response || this.shouldIgnoreResult())
        return;
      if (response.status === 409) {
        this.clearPublicationReference();
        this.changeStateValue.set(PublicationChangeState.Conflict);
        return;
      }
      if (!response.ok) {
        this.changeStateValue.set(PublicationChangeState.ReviewUnconfirmed);
        return;
      }
      const receipt = appendReceiptSchema.safeParse(await response.json());
      if (this.shouldIgnoreResult())
        return;
      if (!receipt.success || receipt.data.sequence <= policy.sequence) {
        this.changeStateValue.set(PublicationChangeState.ReviewUnconfirmed);
        return;
      }
      await this.publish(receipt.data.sequence);
    } catch {
      if (!this.shouldIgnoreResult())
        this.changeStateValue.set(PublicationChangeState.ReviewUnconfirmed);
    }
  }

  /** Keep the original command ID so a missing reply can be checked without resending. */
  private async publish(reviewRevision: number): Promise<void>
  {
    const commandId = globalThis.crypto.randomUUID();
    this.publicationCommandId = commandId;
    storePublication(this.serverId(), commandId);
    this.changeRefValue.set(commandId);
    this.changeStateValue.set(PublicationChangeState.Publishing);
    const body = { commandId, expectedSequence: reviewRevision, reviewRevision };
    try {
      const response = await this.sendChange('publication', body);
      if (!response || this.shouldIgnoreResult())
        return;
      if (response.status === 409) {
        this.clearPublicationReference();
        this.changeStateValue.set(PublicationChangeState.Conflict);
        return;
      }
      if (!response.ok) {
        this.changeStateValue.set(PublicationChangeState.PublicationUnconfirmed);
        return;
      }
      const receipt = appendReceiptSchema.safeParse(await response.json());
      if (this.shouldIgnoreResult())
        return;
      if (!receipt.success || receipt.data.sequence <= reviewRevision) {
        this.changeStateValue.set(PublicationChangeState.PublicationUnconfirmed);
        return;
      }
      await this.checkPublicationChange();
    } catch {
      if (!this.shouldIgnoreResult())
        this.changeStateValue.set(PublicationChangeState.PublicationUnconfirmed);
    }
  }

  /** Send the reviewed settings to the selected server and cancel on departure. */
  private async sendChange(
    path: string,
    body: Awaited<ReturnType<typeof reviewCommand>> | z.input<typeof toolPublicationCommandSchema>,
  ): Promise<Response | undefined>
  {
    const url = `/api/org/integrations/${encodeURIComponent(this.serverId())}/${path}`;
    const response = await fetch(url, { method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      signal: this.request.signal });
    if (this.shouldIgnoreResult() || this.isAccessRefusal(response))
      return undefined;
    return response;
  }

  /** Follow the saved publication request before offering another decision. */
  async checkPublicationChange(): Promise<void>
  {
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
      const status = toolPublicationStatusSchema.safeParse(await response.json());
      if (this.ignorePublicationCheck(checkSequence) ||
          this.publicationCommandId !== originalId) {
        return;
      }
      this.setPublicationState(status.data, originalId);
    } catch {
      if (!this.ignorePublicationCheck(checkSequence)) {
        this.changeStateValue.set(PublicationChangeState.PublicationUnconfirmed);
      }
    }
  }

  /** Discard a late check after a newer request or loss of access. */
  private ignorePublicationCheck(checkSequence: number): boolean
  {
    return this.shouldIgnoreResult() || checkSequence !== this.publicationCheckSequence;
  }

  /** Check the current policy before deciding which publication the receipt covers. */
  private async readPublicationPolicy(checkSequence: number): Promise<boolean>
  {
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
    const policy = toolPolicySchema.parse(await response.json());
    if (this.ignorePublicationCheck(checkSequence)) {
      return false;
    }
    if (policy.serverId !== this.serverId()) {
      throw new Error('Different server');
    }
    // Keep newer saved evidence when a later read reaches a delayed projection.
    const currentSequence = this.policy()?.sequence ?? 0;
    if (policy.sequence < currentSequence) {
      throw new Error('Older tool policy');
    }
    this.policyValue.set(policy);
    return true;
  }

  /** Distinguish a confirmed publication from an older or uncertain change. */
  private setPublicationState(
    raw: z.output<typeof toolPublicationStatusSchema> | undefined,
    originalId: string,
  ): void
  {
    if (!raw || raw.status === PublicationResult.Disabled || raw.changeRef !== originalId) {
      this.changeStateValue.set(PublicationChangeState.PublicationUnconfirmed);
      return;
    }
    const policy = this.policy();
    const oldPublication = isOlderPublication(policy) &&
      policy?.publication?.commandId === originalId;
    if (raw.status === PublicationResult.Ready && isReadyPublication(raw, policy, this.initialPolicy() !== undefined)) {
      this.clearPublicationReference();
      this.changeStateValue.set(oldPublication ? PublicationChangeState.Disabled : PublicationChangeState.Confirmed);
      return;
    }
    if (oldPublication && (raw.status === PublicationResult.Applying || raw.status === PublicationResult.Unknown)) {
      // Release only the checked command when the policy has moved past its review.
      this.clearPublicationReference();
      this.changeStateValue.set(PublicationChangeState.Disabled);
      return;
    }
    if (raw.status === PublicationResult.Applying) {
      this.changeStateValue.set(PublicationChangeState.Applying);
      return;
    }
    this.changeStateValue.set(PublicationChangeState.PublicationUnconfirmed);
  }

  /** Forget the saved change in memory and in this tab. */
  private clearPublicationReference(): void
  {
    this.publicationCommandId = '';
    this.changeRefValue.set('');
    removeStoredPublication(this.serverId());
  }

  /** Announce the current read or publication result to assistive technology. */
  announcementText(): string
  {
    if (this.refreshing())
      return 'Refreshing integration…';
    if (this.state() === DetailState.Loading)
      return 'Loading integration…';
    if (this.state() === DetailState.Failed && this.row()) {
      return "Couldn't load this integration. The details below are from the last successful read.";
    }
    if (this.state() === DetailState.Failed)
      return "Couldn't load this integration.";
    if (this.toolsReadState() === ToolsReadState.Failed || this.toolsReadState() === ToolsReadState.ListFailed) {
      return "Couldn't check the tool policy.";
    }
    if (this.state() === DetailState.Access)
      return 'You no longer have access to Integrations.';
    if (this.state() === DetailState.NotFound)
      return 'Integration not found.';
    if (this.toolsReadState() === ToolsReadState.Loaded)
      return 'Integration details loaded.';
    return '';
  }

  /** Count the reviewed tools for the summary shown to the administrator. */
  toolsReviewedCount(): number
  {
    const policy = this.policy();
    if (!policy)
      return 0;
    let count = 0;
    for (const tool of policy.tools) {
      if (tool.reviewed)
        count += 1;
    }
    return count;
  }

  /** Explain which settings the administrator can review before publication. */
  reviewDetail(): string
  {
    const policy = this.policy();
    if (!policy)
      return 'Nothing is available to an assistant yet.';
    const count = this.toolsReviewedCount();
    const total = policy.tools.length;
    const noun = total === 1 ? oneTool : severalTools;
    return `Nothing is available to an assistant yet. ${count} of ${total} ${noun} reviewed.`;
  }

  /** Display the starting permission choice for each tool under review. */
  readonly initialMode = initialToolMode;

  /** Show when the saved catalogue is on hold. */
  driftHeld(): boolean
  {
    return this.policy()?.driftHeld === true;
  }

  /** Check for recorded differences before offering another review. */
  readonly toolsChanged = hasRecordedToolChanges;

  /** Explain which entries differ from the previously reviewed list. */
  readonly driftSummary = toolChangeSummary;

  /** Warn when the recorded catalogue check is out of date. */
  checkExpired(): boolean
  {
    const policy = this.policy();
    if (!policy?.catalogue)
      return false;
    return policy.expiresAt === null || Date.parse(policy.expiresAt) <= Date.now();
  }

  /** Use the catalogue check time when available to date the displayed details. */
  checkedTime(): string
  {
    const checkedAt = this.policy()?.catalogue?.checkedAt ?? this.policy()?.checkedAt;
    if (!checkedAt)
      return 'unknown';
    return new Date(checkedAt).toLocaleString('en-GB', { dateStyle: 'medium',
      timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
  }

  /** Compare the relevant saved versions before showing what changed. */
  private toolComparison()
  {
    const policy = this.policy();
    return policy ? compareToolCatalogues(policy, this.initialPolicy() !== undefined) : null;
  }

  /** Keep the server row and tool check together when explaining availability. */
  private integrationFacts()
  {
    const row = this.row();
    if (!row)
      return [];
    return buildIntegrationFacts(row, this.policy(), this.toolsReadState(), this.loadedAt());
  }

  /** Read the register before looking up tool settings for the selected server. */
  private async load(): Promise<void>
  {
    try {
      const listResponse = await fetch('/api/org/integrations', {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (this.shouldIgnoreResult())
        return;
      if (this.isAccessRefusal(listResponse))
        return;
      if (!listResponse.ok)
        throw new Error('register read failed');
      const integrations = integrationsResponseSchema.parse(await listResponse.json());
      if (this.shouldIgnoreResult())
        return;
      const row = findIntegrationRow(integrations.rows, this.serverId());
      if (!row) {
        this.rowValue.set(undefined);
        this.policyValue.set(undefined);
        this.stateValue.set(DetailState.NotFound);
        this.refreshingValue.set(false);
        return;
      }
      this.rowValue.set(row);
      this.loadedAtValue.set(integrations.loadedAt);
      this.stateValue.set(DetailState.Ready);
      this.hasRenderedProtectedContentValue.set(true);
      this.focusHeaderRefreshAfterMessageRetry();
      await this.loadToolPolicy();
    } catch {
      if (this.shouldIgnoreResult())
        return;
      this.stateValue.set(DetailState.Failed);
      this.toolsReadStateValue.set(this.row() ? ToolsReadState.ListFailed : ToolsReadState.Failed);
      this.refreshingValue.set(false);
      this.showRefreshValue.set(true);
    }
  }

  /** Check the selected server’s tools and keep the last usable result on failure. */
  private async loadToolPolicy(): Promise<void>
  {
    try {
      const toolsResponse = await fetch(this.toolsUrl(), {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (this.shouldIgnoreResult() || this.isAccessRefusal(toolsResponse))
        return;
      if (!toolsResponse.ok) {
        this.markToolsReadFailed();
        return;
      }
      const policy = toolPolicySchema.parse(await toolsResponse.json());
      if (this.shouldIgnoreResult())
        return;
      if (!bindInitialToolModes(policy, this.initialPolicy(), !!this.publicationCommandId)) {
        this.changeStateValue.set(PublicationChangeState.Conflict);
      }
      this.policyValue.set(policy);
      this.toolsReadStateValue.set(ToolsReadState.Loaded);
      this.stateValue.set(DetailState.Ready);
      this.refreshingValue.set(false);
      this.hasRenderedProtectedContentValue.set(true);
      if (this.view() === IntegrationView.Changes && this.changeState() !== PublicationChangeState.Conflict) {
        if (this.publicationCommandId)
          await this.checkPublicationChange();
        else
          await this.readPublicationStatus();
      }
    } catch {
      if (!this.shouldIgnoreResult())
        this.markToolsReadFailed();
    }
  }

  /** Keep existing details visible while reporting that the tool check failed. */
  private markToolsReadFailed(): void
  {
    this.toolsReadStateValue.set(ToolsReadState.Failed);
    this.stateValue.set(DetailState.Ready);
    this.refreshingValue.set(false);
    this.showRefreshValue.set(true);
    this.hasRenderedProtectedContentValue.set(true);
  }

  /** Read the saved publication result and ignore a reply that is no longer current. */
  private async readPublicationStatus(): Promise<void>
  {
    const url = `/api/org/integrations/${encodeURIComponent(this.serverId())}/publication`;
    try {
      const response = await fetch(url, { headers: { accept: 'application/json' },
        signal: this.request.signal });
      if (this.shouldIgnoreResult() || this.isAccessRefusal(response))
        return;
      if (!response.ok)
        throw new Error('Publication status unavailable');
      const record = publicationRecordSchema.parse(await response.json());
      if (this.shouldIgnoreResult())
        return;
      const reply = toolPublicationStatusSchema.safeParse(record);
      this.setCurrentPublicationState(reply.data);
    } catch {
      if (!this.shouldIgnoreResult())
        this.changeStateValue.set(PublicationChangeState.Failed);
    }
  }

  /** Keep an older publication from blocking review of newer tool changes. */
  private setCurrentPublicationState(status: z.output<typeof toolPublicationStatusSchema> | undefined): void
  {
    const policy = this.policy();
    // Let a newer drifted policy be reviewed when its saved publication belongs to the old one.
    if (isOlderPublication(policy)) {
      this.changeStateValue.set(PublicationChangeState.Disabled);
      return;
    }
    if (!status)
    {
      this.changeStateValue.set(PublicationChangeState.Failed);
      return;
    }
    if (status.status === PublicationResult.Disabled) {
      this.changeStateValue.set(PublicationChangeState.Disabled);
      return;
    }
    if (status.status === PublicationResult.Ready &&
        isReadyPublication(status, policy, this.initialPolicy() !== undefined)) {
      this.changeStateValue.set(PublicationChangeState.Confirmed);
      return;
    }
    if (status.status === PublicationResult.Applying || status.status === PublicationResult.Unknown) {
      const reference = status.changeRef;
      this.publicationCommandId = reference;
      this.changeRefValue.set(reference);
      storePublication(this.serverId(), reference);
      if (status.status === PublicationResult.Unknown) {
        this.changeStateValue.set(PublicationChangeState.PublicationUnconfirmed);
      } else {
        this.changeStateValue.set(PublicationChangeState.Applying);
      }
      return;
    }
    this.changeStateValue.set(PublicationChangeState.Failed);
  }

  /** Use the selected server ID as one escaped path segment. */
  private toolsUrl(): string
  {
    return `/api/org/integrations/${encodeURIComponent(this.serverId())}/tools`;
  }

  /** Keep a late reply from reopening a closed or refused page. */
  private shouldIgnoreResult(): boolean
  {
    return this.accessLost || this.request.signal.aborted;
  }

  /** Clear private details and the saved reference when the server refuses access. */
  isAccessRefusal(response: Response): boolean
  {
    if (response.status !== 401 && response.status !== 403)
      return false;
    this.accessLost = true;
    this.events.accessEnded(response);
    this.request.abort();
    this.rowValue.set(undefined);
    this.policyValue.set(undefined);
    this.changeStateValue.set(PublicationChangeState.Loading);
    this.changeRefValue.set('');
    this.publicationCommandId = '';
    removeStoredPublication(this.serverId());
    this.loadedAtValue.set('');
    this.toolsReadStateValue.set(ToolsReadState.Loading);
    this.refreshingValue.set(false);
    this.stateValue.set(DetailState.Access);
    this.focusAccessHeading();
    return true;
  }

  /** Focus the refusal after it replaces previously visible details. */
  private focusAccessHeading(): void
  {
    if (!this.hasRenderedProtectedContent())
      return;
    this.events.focusAccessHeading();
  }

  /** Return focus to the header when a retry removes its own button. */
  private focusHeaderRefreshAfterMessageRetry(): void
  {
    if (!this.refreshing())
      return;
    this.events.focusHeaderRefresh();
  }
}
