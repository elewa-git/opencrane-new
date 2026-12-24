import {
  afterNextRender, ChangeDetectionStrategy, Component, type ElementRef, inject, Injector,
  input, output, viewChild, type OnChanges, type OnDestroy, type SimpleChanges,
} from '@angular/core';
import type { BudgetSummary } from '@opencrane/protocol-models-budgets/types';
import { BudgetScope } from '@opencrane/events-fields/budget';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { BudgetLimitStore } from '../../../../../state/models/spending/budget-limit.store';
import {
  BudgetEditorSaveState, ChoiceState, InvalidAmount,
  type BudgetCommand, type BudgetEditorLoadState,
} from '../../../../../state/models/spending/budget-limit.types';

@Component({
  selector: 'oc-budget-limit-editor',
  imports: [SharedStateComponent],
  templateUrl: './budget-limit-editor.component.html',
  styleUrl: './budget-limit-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BudgetLimitEditorComponent implements OnChanges, OnDestroy
{
  readonly budget = input.required<BudgetSummary>();
  readonly loadState = input.required<BudgetEditorLoadState>();
  readonly saveState = input.required<BudgetEditorSaveState>();
  readonly evidenceAt = input<string>();
  readonly changeReference = input('');
  readonly saveRequested = output<BudgetCommand>();
  readonly checkStatus = output<void>();
  readonly accessRefused = output<void>();

  private readonly injector = inject(Injector);
  private readonly scopeInput = viewChild<ElementRef<HTMLSelectElement>>('scopeInput');
  protected readonly saved = BudgetEditorSaveState;
  protected readonly scopes = BudgetScope;
  protected readonly lookup = ChoiceState;
  protected readonly amount = InvalidAmount;
  protected readonly store = new BudgetLimitStore(
    this.budget, this.loadState, this.saveState, this.accessRefused.emit.bind(this.accessRefused),
  );

  /** Pass both readings so a usage update cannot overwrite unsaved edits. */
  ngOnChanges(changes: SimpleChanges<BudgetLimitEditorComponent>): void
  {
    if (changes.budget)
      this.store.showBudget(changes.budget.currentValue, changes.budget.previousValue);
  }

  /** Stop the active lookup before the editor disappears. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Wait for the scope selector to render before giving it keyboard focus. */
  protected toggle(): void
  {
    this.store.toggle();
    if (this.store.expanded())
      afterNextRender(this.focusScope.bind(this), { injector: this.injector });
  }

  /** Skip the focus change if the editor has already closed. */
  private focusScope(): void
  {
    this.scopeInput()?.nativeElement.focus();
  }

  /** Send a checked draft or focus the first invalid amount on the open form. */
  protected save(event: Event): void
  {
    event.preventDefault();
    const command = this.store.command();
    if (command)
    {
      this.saveRequested.emit(command);
      return;
    }
    const invalid = this.store.invalid();
    if (!invalid || this.store.disabled() || !this.store.expanded())
      return;
    if (event.target instanceof HTMLFormElement)
      event.target.querySelector<HTMLInputElement>('#' + invalid)?.focus();
  }
}
