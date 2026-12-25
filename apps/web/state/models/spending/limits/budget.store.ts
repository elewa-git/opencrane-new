/** @file Read the current budget and check the outcome of changes before replacing the summary. */

import { signal } from '@angular/core';
import { budgetCommandSchema } from '@opencrane/protocol-models-budgets';
import type { BudgetSummary } from '@opencrane/protocol-models-budgets/types';
import { BudgetEditorSaveState, type BudgetCommand } from './budget-limit.types';
import { monthPeriod } from '../effects/effect-rules';
import { readBudgetSave, readBudget } from '../requests/spending-reads';
import { ReadStatus, SpendingReadState } from '../spending.types';
import { readStateFor, staleRead } from '../spending-view';

/** Keep the saved budget independent of charge reviews while sharing this visit's access checks. */
export class BudgetStore
{
  private budgetReadController?: AbortController;
  private budgetSaveController?: AbortController;
  private readonly generation: () => number;
  private readonly accessChanged: (response: Response, generation: number) => boolean;
  private readonly clearProtectedData: () => void;
  private readonly reportRead: () => void;
  private readonly budgetValue = signal<BudgetSummary | undefined>(undefined);
  private readonly budgetStateValue = signal<SpendingReadState>(SpendingReadState.Loading);
  private readonly budgetSaveStateValue = signal<BudgetEditorSaveState>(BudgetEditorSaveState.Idle);
  private readonly changeReferenceValue = signal('');
  private readonly budgetLoadedAtValue = signal<string | undefined>(undefined);
  private readonly periodValue = signal('');

  /** Use the last checked budget until another read succeeds or access ends. */
  readonly budget = this.budgetValue.asReadonly();
  /** Show a failed refresh separately from an empty budget. */
  readonly budgetState = this.budgetStateValue.asReadonly();
  /** Block another change while the previous result is uncertain. */
  readonly budgetSaveState = this.budgetSaveStateValue.asReadonly();
  /** Identify the current save when the server reply goes missing. */
  readonly changeReference = this.changeReferenceValue.asReadonly();
  /** Show when the figures on screen were last confirmed. */
  readonly budgetLoadedAt = this.budgetLoadedAtValue.asReadonly();
  /** Display the reset date for the same budget as the current balance. */
  readonly period = this.periodValue.asReadonly();

  /** Use the page's access version so a refusal also invalidates late budget replies. */
  constructor(
    generation: () => number,
    accessChanged: (response: Response, generation: number) => boolean,
    clearProtectedData: () => void,
    reportRead: () => void,
  )
  {
    this.generation = generation;
    this.accessChanged = accessChanged;
    this.clearProtectedData = clearProtectedData;
    this.reportRead = reportRead;
  }

  /** Keep an old read from replacing a newer budget or restoring data after access changes. */
  async loadBudget(): Promise<void>
  {
    if (this.budgetSaveState() === BudgetEditorSaveState.Applying)
      return;
    this.budgetReadController?.abort();
    const controller = new AbortController();
    this.budgetReadController = controller;
    const generation = this.generation();
    if (!this.budget())
      this.budgetStateValue.set(SpendingReadState.Loading);
    const result = await readBudget(controller.signal);
    if (staleRead(generation, this.generation(), controller))
      return;
    if (result.state === ReadStatus.AccessChanged)
    {
      this.clearProtectedData();
      return;
    }
    this.budgetStateValue.set(readStateFor(result));
    if (result.state !== ReadStatus.Ready)
    {
      this.reportRead();
      return;
    }
    this.acceptBudget(result.value);
    this.budgetLoadedAtValue.set(new Date().toISOString());
    // Read again after an unclear save so the owner can see the saved values.
    if (this.budgetSaveState() === BudgetEditorSaveState.Unknown)
    {
      this.budgetSaveStateValue.set(BudgetEditorSaveState.Idle);
      this.changeReferenceValue.set('');
    }
    this.reportRead();
  }

  /** Save one validated change at a time and retain its reference if confirmation is lost. */
  async saveBudget(value: BudgetCommand): Promise<void>
  {
    const current = this.budget();
    if (!current || this.budgetState() !== SpendingReadState.Ready
      || this.budgetSaveState() === BudgetEditorSaveState.Applying
      || this.budgetSaveState() === BudgetEditorSaveState.Unknown)
      return;
    const parsed = budgetCommandSchema.safeParse(value);
    if (!parsed.success)
    {
      this.budgetSaveStateValue.set(BudgetEditorSaveState.NeedsInput);
      return;
    }
    const controller = new AbortController();
    this.budgetReadController?.abort();
    this.budgetSaveController = controller;
    const generation = this.generation();
    this.budgetSaveStateValue.set(BudgetEditorSaveState.Applying);
    this.changeReferenceValue.set(parsed.data.commandId);
    try {
      const response = await fetch('/api/org/models', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data), signal: controller.signal,
      });
      if (this.accessChanged(response, generation))
        return;
      if (staleRead(generation, this.generation(), controller))
        return;
      const result = await readBudgetSave(response);
      if (staleRead(generation, this.generation(), controller))
        return;
      if (result.state === BudgetEditorSaveState.ChoiceUnavailable)
      {
        this.budgetSaveStateValue.set(BudgetEditorSaveState.ChoiceUnavailable);
        return;
      }
      this.acceptBudget(result.budget);
      this.budgetLoadedAtValue.set(new Date().toISOString());
      this.budgetStateValue.set(SpendingReadState.Ready);
      this.budgetSaveStateValue.set(BudgetEditorSaveState.Confirmed);
    } catch {
      if (staleRead(generation, this.generation(), controller))
        return;
      this.budgetSaveStateValue.set(BudgetEditorSaveState.Unknown);
    }
  }

  /**
   * Update the displayed period together with its balance so the dates describe the same budget.
   */
  private acceptBudget(current: BudgetSummary): void
  {
    this.budgetValue.set(current);
    this.periodValue.set(current.periodStart ? monthPeriod(current.periodStart) : 'Resets at the start of each month');
  }

  /** Cancel the read when the page closes or the viewer loses access. */
  abortRead(): void
  {
    this.budgetReadController?.abort();
  }

  /** Stop waiting for a save when the spending page closes. */
  abortSave(): void
  {
    this.budgetSaveController?.abort();
  }

  /** Drop the visible budget and its pending command reference on refusal. */
  clear(): void
  {
    this.budgetValue.set(undefined);
    this.budgetSaveStateValue.set(BudgetEditorSaveState.Idle);
    this.changeReferenceValue.set('');
    this.budgetLoadedAtValue.set(undefined);
  }
}
