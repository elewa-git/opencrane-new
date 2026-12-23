import { signal } from '@angular/core';
import { budgetCommandSchema, type BudgetSummary } from '@opencrane/protocol';
import type { BudgetCommand, BudgetEditorSaveState as BudgetSaveState } from './budget-limit.types';
import { monthPeriod } from './effect-rules';
import { readBudgetSave, readBudget, type SpendingReadState as ReadState } from './spending-reads';
import { readStateFor, staleRead } from './spending-view';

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
  private readonly budgetStateValue = signal<ReadState>('loading');
  private readonly budgetSaveStateValue = signal<BudgetSaveState>('idle');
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
    if (this.budgetSaveState() === 'applying')
      return;
    this.budgetReadController?.abort();
    const controller = new AbortController();
    this.budgetReadController = controller;
    const generation = this.generation();
    if (!this.budget())
      this.budgetStateValue.set('loading');
    const result = await readBudget(controller.signal);
    if (staleRead(generation, this.generation(), controller))
      return;
    if (result.state === 'access_changed') {
      this.clearProtectedData();
      return;
    }
    this.budgetStateValue.set(readStateFor(result));
    if (result.state !== 'ready') {
      this.reportRead();
      return;
    }
    this.acceptBudget(result.value);
    this.budgetLoadedAtValue.set(new Date().toISOString());
    // Read again after an unclear save so the owner can see the saved values.
    if (this.budgetSaveState() === 'unknown') {
      this.budgetSaveStateValue.set('idle');
      this.changeReferenceValue.set('');
    }
    this.reportRead();
  }

  /** Save one validated change at a time and retain its reference if confirmation is lost. */
  async saveBudget(value: BudgetCommand): Promise<void>
  {
    const current = this.budget();
    if (!current || this.budgetState() !== 'ready'
      || this.budgetSaveState() === 'applying' || this.budgetSaveState() === 'unknown')
      return;
    const parsed = budgetCommandSchema.safeParse(value);
    if (!parsed.success) {
      this.budgetSaveStateValue.set('needs_input');
      return;
    }
    const controller = new AbortController();
    this.budgetReadController?.abort();
    this.budgetSaveController = controller;
    const generation = this.generation();
    this.budgetSaveStateValue.set('applying');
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
      if (result.state === 'choice_unavailable') {
        this.budgetSaveStateValue.set('choice_unavailable');
        return;
      }
      this.acceptBudget(result.budget);
      this.budgetLoadedAtValue.set(new Date().toISOString());
      this.budgetStateValue.set('ready');
      this.budgetSaveStateValue.set('confirmed');
    } catch {
      if (staleRead(generation, this.generation(), controller))
        return;
      this.budgetSaveStateValue.set('unknown');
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
    this.budgetSaveStateValue.set('idle');
    this.changeReferenceValue.set('');
    this.budgetLoadedAtValue.set(undefined);
  }
}
