import {
  ChangeDetectionStrategy, Component, viewChild, type OnDestroy, type OnInit,
} from '@angular/core';
import { BudgetScope } from '@opencrane/protocol';
import { SpendingReadState } from '../../../../../state/models/spending/spending.types';
import { SpendingStore } from '../../../../../state/models/spending/spending.store';
import {
  heldEffects, spendingLoaded, waitingCount,
} from '../../../../../state/models/spending/spending-view';
import { OrgOpenAiConnection } from '../providers/org-openai-connection.component';
import { ChatGptConnection } from '../../account/elements/chatgpt-connection.component';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../elements/status/grain-loader.component';
import { BudgetLimitEditor } from './budget-limit-editor.component';
import { EffectResolutionDrawer } from './effect-resolution-drawer.component';
import { HeldEffectsList } from './held-effects-list.component';
import { MoneyCard } from './money-card.component';

@Component({
  selector: 'oc-spending',
  imports: [
    SharedStateComponent, GrainLoaderComponent, MoneyCard, HeldEffectsList, EffectResolutionDrawer,
    BudgetLimitEditor, ChatGptConnection, OrgOpenAiConnection,
  ],
  templateUrl: './spending.component.html',
  styleUrl: './spending.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpendingScreen implements OnInit, OnDestroy
{
  /** Keep the two spending sections independent during a partial outage. */
  protected readonly reads = SpendingReadState;
  /** Name the payer that the limit covers. */
  protected readonly scopes = BudgetScope;
  /** Announce a successful read to screen readers only. */
  protected readonly completed = spendingLoaded;
  private readonly org = viewChild(OrgOpenAiConnection);
  private readonly personal = viewChild(ChatGptConnection);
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
