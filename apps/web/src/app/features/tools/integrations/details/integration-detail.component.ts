/** @file Show a tool server and the policy changes awaiting review. */

import {
  ChangeDetectionStrategy, Component, input, output, type OnDestroy, type OnInit,
} from '@angular/core';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import {
  hasRecordedToolChanges, initialToolMode, toolChangeSummary,
} from '../../../../../../state/tools/comparison/tool-changes';
import { needsReview } from '../../../../../../state/tools/register/integration-filters';
import {
  DetailState, IntegrationView,
} from '../../../../../../state/tools/details/integration-detail.types';
import { publicationMessage, publicationHeading, publicationKind,
  publicationStatusMessage } from '../../../../../../state/tools/details/integration-status';
import { PublicationChangeState }
  from '../../../../../../state/tools/details/integration-status.types';
import { ToolsReadState }
  from '../../../../../../state/tools/details/facts/integration-facts.types';
import { IntegrationDetailStore } from '../../../../../../state/tools/details/integration-detail.store';
import { PresentationState } from '../../../../core/presentation.types';
import { IntegrationFactsComponent } from '../../../../elements/integrations/integration-facts.component';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../../elements/status/loaders/grain-loader.component';
import { AddFlowStepsComponent } from '../../elements/steps/add-flow-steps.component';
import { IntegrationsAccessLostComponent } from '../../elements/integrations-access-lost.component';
import { AccountReviewComponent } from '../review/account-review.component';
import { InitialReviewConfirmationComponent } from '../review/initial-review-confirmation.component';
import { focusAccessHeading, focusHeaderRefresh } from './integration-detail-view';

const oneTool = 'tool';
const severalTools = 'tools';
const missingCheckTime = 'unknown';

/** Keep the selected tool server in view while a saved publication is checked. */
@Component({
  selector: 'oc-integration-detail',
  imports: [
    AccountReviewComponent, SharedStateComponent, GrainLoaderComponent, IntegrationsAccessLostComponent,
    IntegrationFactsComponent, InitialReviewConfirmationComponent, AddFlowStepsComponent,
  ],
  templateUrl: './integration-detail.component.html',
  styleUrl: './integration-detail.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationDetailComponent implements OnInit, OnDestroy
{
  protected readonly DetailState = DetailState;
  protected readonly IntegrationView = IntegrationView;
  protected readonly PublicationChangeState = PublicationChangeState;
  protected readonly ToolsReadState = ToolsReadState;
  protected readonly PresentationState = PresentationState;

  /** Read details for this tool server only. */
  readonly serverId = input.required<string>();
  /** Use the saved policy supplied by the page when available. */
  readonly initialPolicy = input<ToolPolicy>();
  /** Close the protected review when a read is refused. */
  readonly accessEnded = output<Response>();
  /** Choose the server details or the changes awaiting review. */
  readonly view = input<IntegrationView>(IntegrationView.Detail);
  protected readonly uncertainPublication =
    'The change may or may not have applied. Check status before doing anything else.';
  protected readonly missingComparison =
    'No saved tool comparison is available. Refresh to try again.';
  protected readonly skeletonWidths = ['78%', '52%', '66%', '44%'];
  protected readonly store = new IntegrationDetailStore(
    this.serverId, this.initialPolicy, this.view, {
      accessEnded: this.refuseAccess.bind(this),
      focusAccessHeading: this.focusAccessHeading.bind(this),
      focusHeaderRefresh: this.focusHeaderRefresh.bind(this),
    },
  );

  /** Identify the changes that require a fresh review before publication. */
  protected readonly needsReview = needsReview;

  /** Display the starting permission choice for each tool under review. */
  protected readonly initialMode = initialToolMode;

  /** Show when the saved catalogue is on hold. */
  protected driftHeld(): boolean
  {
    return this.store.policy()?.driftHeld === true;
  }

  /** Check for recorded differences before offering another review. */
  protected readonly toolsChanged = hasRecordedToolChanges;

  /** Explain which entries differ from the previously reviewed list. */
  protected readonly driftSummary = toolChangeSummary;

  /** Explain the next step after a review or publication attempt. */
  protected readonly changeMessage = publicationMessage;
  /** Identify which publication result the member is viewing. */
  protected readonly publicationHeading = publicationHeading;
  /** Select the notice style for the publication result. */
  protected readonly publicationKind = publicationKind;
  /** Explain the current availability of the published tools. */
  protected readonly publicationMessage = publicationStatusMessage;

  /** Show the shorter status panel once the publication process has started. */
  protected compactPublication(): boolean
  {
    const state = this.store.changeState();
    return state !== PublicationChangeState.Loading
      && state !== PublicationChangeState.Disabled
      && state !== PublicationChangeState.Failed;
  }

  /** Announce the current read or publication result to assistive technology. */
  protected announcementText(): string
  {
    if (this.store.refreshing())
      return 'Refreshing integration…';
    if (this.store.state() === DetailState.Loading)
      return 'Loading integration…';
    if (this.store.state() === DetailState.Failed && this.store.row()) {
      return "Couldn't load this integration. The details below are from the last successful read.";
    }
    if (this.store.state() === DetailState.Failed)
      return "Couldn't load this integration.";
    if (this.store.toolsReadState() === ToolsReadState.Failed || this.store.toolsReadState() === ToolsReadState.ListFailed) {
      return "Couldn't check the tool policy.";
    }
    if (this.store.state() === DetailState.Access)
      return 'You no longer have access to Integrations.';
    if (this.store.state() === DetailState.NotFound)
      return 'Integration not found.';
    if (this.store.toolsReadState() === ToolsReadState.Loaded)
      return 'Integration details loaded.';
    return '';
  }

  /** Count the reviewed tools for the summary shown to the administrator. */
  private toolsReviewedCount(): number
  {
    const policy = this.store.policy();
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
  protected reviewDetail(): string
  {
    const policy = this.store.policy();
    if (!policy)
      return 'Nothing is available to an assistant yet.';
    const count = this.toolsReviewedCount();
    const total = policy.tools.length;
    const noun = total === 1 ? oneTool : severalTools;
    return `Nothing is available to an assistant yet. ${count} of ${total} ${noun} reviewed.`;
  }

  /** Use the catalogue check time when available to date the displayed details. */
  protected checkedTime(): string
  {
    const policy = this.store.policy();
    const checkedAt = policy?.catalogue?.checkedAt ?? policy?.checkedAt;
    if (!checkedAt)
      return missingCheckTime;
    return new Date(checkedAt).toLocaleString('en-GB', { dateStyle: 'medium',
      timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
  }

  /** Open the current server and recover any publication already in progress. */
  ngOnInit(): void
  {
    this.store.start();
  }

  /** Cancel outstanding checks when the page closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Let a refusal in the audience panel close the whole review. */
  isAccessRefusal(response: Response): boolean
  {
    return this.store.isAccessRefusal(response);
  }

  /** Let the containing policy page discard any protected details. */
  private refuseAccess(response: Response): void
  {
    this.accessEnded.emit(response);
  }

  /** Wait for the refusal to replace content before moving focus. */
  private focusAccessHeading(): void
  {
    requestAnimationFrame(focusAccessHeading);
  }

  /** Restore focus to the header after the temporary retry button disappears. */
  private focusHeaderRefresh(): void
  {
    requestAnimationFrame(focusHeaderRefresh);
  }
}
