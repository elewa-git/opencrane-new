/** @file Show a tool server and the policy changes awaiting review. */

import {
  ChangeDetectionStrategy, Component, input, output, type OnDestroy, type OnInit,
} from '@angular/core';
import type { ToolPolicy } from '@opencrane/protocol';
import {
  DetailState, IntegrationView,
} from '../../../../../../state/tools/details/integration-detail.types';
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
