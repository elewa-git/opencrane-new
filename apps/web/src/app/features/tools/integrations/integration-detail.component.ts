import {
  ChangeDetectionStrategy, Component, input, output, type OnDestroy, type OnInit,
} from '@angular/core';
import type { ToolPolicy } from '@opencrane/protocol';
import { IntegrationDetailStore } from '../../../../../state/tools/integration-detail.store';
import { IntegrationFactsComponent } from '../../../elements/integrations/integration-facts.component';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { AddFlowStepsComponent } from '../elements/add-flow-steps.component';
import { IntegrationsAccessLostComponent } from '../elements/integrations-access-lost.component';
import { AccountReviewComponent } from './account-review.component';
import { InitialReviewConfirmationComponent } from './initial-review-confirmation.component';
import { focusAccessHeading, focusHeaderRefresh } from './integration-detail-view';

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
export class IntegrationDetailComponent implements OnInit, OnDestroy {
  readonly serverId = input.required<string>();
  readonly initialPolicy = input<ToolPolicy>();
  readonly accessEnded = output<Response>();
  readonly view = input<'detail' | 'changes'>('detail');
  protected readonly skeletonWidths = ['78%', '52%', '66%', '44%'];
  protected readonly store = new IntegrationDetailStore(
    this.serverId, this.initialPolicy, this.view, {
      accessEnded: this.refuseAccess.bind(this),
      focusAccessHeading: this.focusAccessHeading.bind(this),
      focusHeaderRefresh: this.focusHeaderRefresh.bind(this),
    },
  );

  /** Open the current server and recover any publication already in progress. */
  ngOnInit(): void {
    this.store.start();
  }

  /** Cancel outstanding checks when the page closes. */
  ngOnDestroy(): void {
    this.store.close();
  }

  /** Let a refusal in the audience panel close the whole review. */
  isAccessRefusal(response: Response): boolean {
    return this.store.isAccessRefusal(response);
  }

  /** Let the containing policy page discard any protected details. */
  private refuseAccess(response: Response): void {
    this.accessEnded.emit(response);
  }

  /** Wait for the refusal to replace content before moving focus. */
  private focusAccessHeading(): void {
    requestAnimationFrame(focusAccessHeading);
  }

  /** Restore focus to the header after the temporary retry button disappears. */
  private focusHeaderRefresh(): void {
    requestAnimationFrame(focusHeaderRefresh);
  }
}
