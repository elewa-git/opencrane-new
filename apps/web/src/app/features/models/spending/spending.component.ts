/** @file Connect spending totals and limits to the calls awaiting a decision. */

import {
  ChangeDetectionStrategy, Component, viewChild, type OnDestroy, type OnInit,
} from '@angular/core';
import { BudgetScope } from '../../../../../state/models/spending/limits/budget-limit.types';
import { SpendingReadState } from '../../../../../state/models/spending/spending.types';
import { SpendingStore } from '../../../../../state/models/spending/spending.store';
import {
  heldEffects, spendingLoaded, waitingCount,
} from '../../../../../state/models/spending/spending-view';
import { OrgOpenAiConnectionComponent } from '../providers/spending/org-openai-connection.component';
import { ChatGptConnectionComponent } from '../../account/elements/connection/chatgpt-connection.component';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { BudgetLimitEditorComponent } from './limits/budget-limit-editor.component';
import { EffectResolutionDrawerComponent } from './effects/resolution/effect-resolution-drawer.component';
import { HeldEffectsListComponent } from './effects/held-effects-list.component';
import { MoneyCardComponent } from './elements/money/money-card.component';

/** Keep the selected charge review alongside the organisation’s current spending. */
@Component({
  selector: 'oc-spending',
  imports: [
    SharedStateComponent, GrainLoaderComponent, MoneyCardComponent, HeldEffectsListComponent, EffectResolutionDrawerComponent,
    BudgetLimitEditorComponent, ChatGptConnectionComponent, OrgOpenAiConnectionComponent,
  ],
  templateUrl: './spending.component.html',
  styleUrl: './spending.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpendingComponent implements OnInit, OnDestroy
{
  /** Keep the two spending sections independent during a partial outage. */
  protected readonly reads = SpendingReadState;
  /** Name the payer that the limit covers. */
  protected readonly scopes = BudgetScope;
  /** Announce a successful read to screen readers only. */
  protected readonly completed = spendingLoaded;
  private readonly org = viewChild(OrgOpenAiConnectionComponent);
  private readonly personal = viewChild(ChatGptConnectionComponent);
  protected readonly heldEffects = heldEffects;
  protected readonly waitingCount = waitingCount;
  protected readonly store = new SpendingStore(document.body);

  /** Read the budget and the unresolved calls independently when the page opens. */
  ngOnInit(): void
  {
    this.store.refreshSpending();
  }

  /** Release requests and pending submissions when leaving this visit. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Refresh the two visible connection controls alongside the spending data. */
  protected refreshReads(): void
  {
    this.org()?.refresh();
    this.personal()?.refresh();
    this.store.refreshSpending();
  }
}
