/** @file Let an admin review the current budget and edit limits in euros. */

import {
  afterNextRender, ChangeDetectionStrategy, Component, type ElementRef, inject, Injector,
  input, output, viewChild, type OnChanges, type OnDestroy, type SimpleChanges,
} from '@angular/core';
import type { BudgetSummary } from '@opencrane/protocol-models-budgets/types';
import { PresentationState } from '../../../../core/presentation.types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import type { SpendingReadState } from '../../../../../../state/models/spending/spending.types';
import { BudgetLimitStore } from '../../../../../../state/models/spending/limits/budget-limit.store';
import {
  BudgetEditorSaveState, BudgetScope, ChoiceState, InvalidAmount,
  type BudgetCommand,
} from '../../../../../../state/models/spending/limits/budget-limit.types';

/** Show a checked budget draft and request a save or a check of an earlier change. */
@Component({
  selector: 'oc-budget-limit-editor',
  imports: [SharedStateComponent],
  templateUrl: './budget-limit-editor.component.html',
  styleUrl: './budget-limit-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BudgetLimitEditorComponent implements OnChanges, OnDestroy
{
  /** Display the last budget the server returned. */
  readonly budget = input.required<BudgetSummary>();
  /** Indicate whether the page has finished reading the current budget. */
  readonly loadState = input.required<SpendingReadState>();
  /** Keep the form in step with the outcome of the latest request. */
  readonly saveState = input.required<BudgetEditorSaveState>();
  /** Show when the last confirmed change was recorded. */
  readonly evidenceAt = input<string>();
  /** Identify the change when reporting its progress. */
  readonly changeReference = input('');
  /** Send the checked limits and their scope to the parent page. */
  readonly saveRequested = output<BudgetCommand>();
  /** Ask the page to check a save whose outcome is uncertain. */
  readonly checkStatus = output<void>();
  /** Ask the page to hide spending details after a refused lookup. */
  readonly accessRefused = output<void>();

  private readonly injector = inject(Injector);
  private readonly scopeInput = viewChild<ElementRef<HTMLSelectElement>>('scopeInput');
  protected readonly notices = PresentationState;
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
    const input = this.scopeInput();
    input?.nativeElement.focus();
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
    {
      const field = event.target.querySelector<HTMLInputElement>('#' + invalid);
      field?.focus();
    }
  }
}
