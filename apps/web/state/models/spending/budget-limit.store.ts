import { signal, type Signal } from '@angular/core';
import { budgetChoicesResponseSchema } from '@opencrane/protocol-models-budgets';
import type { BudgetSummary } from '@opencrane/protocol-models-budgets/types';
import { BudgetScope } from '@opencrane/events-fields/budget';
import { z } from 'zod';
import {
  BudgetEditorSaveState, ChoiceState, InvalidAmount,
  type BudgetCommand, type BudgetEditorLoadState, type Choice,
} from './budget-limit.types';
import { parseCents } from './effect-rules';
import { SpendingReadState } from './spending.types';

/** Accept only the scope values offered in the selector. */
const scopeSchema = z.enum(Object.values(BudgetScope));
/** A configured limit can be zero. Read the setting only for this reply status. */
const configuredCap = 'set' satisfies Choice['cap']['status'];

/** Show both decimal places when bringing a saved limit into the euro amount field. */
function euros(cents: number): string
{
  const digits = String(cents).padStart(3, '0');
  return digits.slice(0, -2) + '.' + digits.slice(-2);
}

/** Accept a comma or decimal point and reject amounts that would need rounding. */
function cents(value: string): number | undefined
{
  // Join decimal digits before conversion so a value like 0.29 stays exactly 29 cents.
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/u.exec(value.trim());
  if (!match)
    return undefined;
  const digits = match[1]! + (match[2] ?? '').padEnd(2, '0');
  return parseCents(digits.replace(/^0+(?=\d)/u, ''));
}

/** Keep the limit draft and its current page of choices private to this editor. */
export class BudgetLimitStore
{
  private readonly budget: Signal<BudgetSummary>;
  private readonly loadState: Signal<BudgetEditorLoadState>;
  private readonly saveState: Signal<BudgetEditorSaveState>;
  private readonly accessRefused: () => void;
  private request?: AbortController;

  private readonly expandedValue = signal(false);
  private readonly settingsOpenValue = signal(false);
  private readonly scopeValue = signal<BudgetScope>(BudgetScope.Organisation);
  private readonly scopeIdValue = signal('');
  private readonly monthlyValue = signal('');
  private readonly dailyValue = signal('');
  private readonly defaultGroupValue = signal('');
  private readonly choicesValue = signal<Choice[]>([]);
  private readonly choiceStateValue = signal<ChoiceState>(ChoiceState.Idle);
  private readonly nextValue = signal<string | null>(null);
  private readonly invalidValue = signal<InvalidAmount>(InvalidAmount.None);

  /** Show the limit controls while the editor is open. */
  readonly expanded = this.expandedValue.asReadonly();
  /** Show group choices only while payment settings are visible. */
  readonly settingsOpen = this.settingsOpenValue.asReadonly();
  /** Keep the selected scope separate from its group or assistant ID. */
  readonly scope = this.scopeValue.asReadonly();
  /** Retain the selected group or assistant when another page arrives. */
  readonly scopeId = this.scopeIdValue.asReadonly();
  /** Keep the monthly amount exactly as typed until submission. */
  readonly monthly = this.monthlyValue.asReadonly();
  /** Keep the daily amount in euros while the admin edits it. */
  readonly daily = this.dailyValue.asReadonly();
  /** Keep a new paying group separate from the saved default. */
  readonly defaultGroup = this.defaultGroupValue.asReadonly();
  /** Offer only choices from the current lookup. */
  readonly choices = this.choicesValue.asReadonly();
  /** Tell the form when to offer another lookup. */
  readonly choiceState = this.choiceStateValue.asReadonly();
  /** Use the server’s position when requesting another page. */
  readonly next = this.nextValue.asReadonly();
  /** Tell the form which amount to highlight first. */
  readonly invalid = this.invalidValue.asReadonly();

  /** Follow new usage reports without replacing the limits currently being typed. */
  constructor(
    budget: Signal<BudgetSummary>,
    loadState: Signal<BudgetEditorLoadState>,
    saveState: Signal<BudgetEditorSaveState>,
    accessRefused: () => void,
  )
  {
    this.budget = budget;
    this.loadState = loadState;
    this.saveState = saveState;
    this.accessRefused = accessRefused;
  }

  /** Keep unsaved edits when a new usage report changes the balance but leaves limits alone. */
  showBudget(current: BudgetSummary, previous: BudgetSummary | undefined): void
  {
    // A usage receipt advances the sequence without changing the settings being edited.
    if (current.defaultPayingGroupId !== previous?.defaultPayingGroupId) {
      this.defaultGroupValue.set(current.defaultPayingGroupId ?? '');
    }
    if (current.dailyCeilingCents !== previous?.dailyCeilingCents) {
      this.dailyValue.set(euros(current.dailyCeilingCents));
      if (this.invalid() === InvalidAmount.Daily)
        this.invalidValue.set(InvalidAmount.None);
    }
    const monthly = this.monthlyLimit(current);
    if (!previous || monthly !== this.monthlyLimit(previous)) {
      this.monthlyValue.set(monthly === undefined ? '' : euros(monthly));
      if (this.invalid() === InvalidAmount.Monthly)
        this.invalidValue.set(InvalidAmount.None);
    }
  }

  /** Read the selected scope’s own limit so an unset cap stays distinct from a zero cap. */
  private monthlyLimit(budget: BudgetSummary): number | undefined
  {
    if (this.scope() === BudgetScope.Organisation)
      return budget.ceilingCents;
    const scope = this.scope();
    const scopeId = this.scopeId();
    /** Match both fields so a group ID cannot select an assistant limit. */
    function selected(row: BudgetSummary['ceilings'][number])
    {
      return row.scope === scope && row.scopeId === scopeId;
    }
    return budget.ceilings.find(selected)?.ceilingCents;
  }

  /** Cancel the list request when the editor disappears. */
  close(): void
  {
    this.request?.abort();
  }

  /** Hide nested settings when the editor closes. */
  toggle(): void
  {
    this.expandedValue.set(!this.expanded());
    if (!this.expanded())
      this.settingsOpenValue.set(false);
  }

  /** Clear an earlier warning as soon as the admin edits the monthly amount. */
  changeMonthly(amount: string): void
  {
    this.monthlyValue.set(amount);
    this.invalidValue.set(InvalidAmount.None);
  }

  /** Let the admin correct the daily amount without losing the monthly draft. */
  changeDaily(amount: string): void
  {
    this.dailyValue.set(amount);
    this.invalidValue.set(InvalidAmount.None);
  }

  /** Retain the selected payer until a limit is saved or the choice is lost. */
  changeDefaultGroup(groupId: string): void
  {
    this.defaultGroupValue.set(groupId);
  }

  /** Prevent another edit while the current budget or the outcome of a save is unknown. */
  disabled(): boolean
  {
    return this.loadState() !== SpendingReadState.Ready || this.saveState() === BudgetEditorSaveState.Applying
      || this.saveState() === BudgetEditorSaveState.Unknown;
  }

  /** Start with the saved limits for the new scope and discard choices from the previous one. */
  select(scope: string): void
  {
    this.scopeValue.set(scopeSchema.parse(scope));
    this.scopeIdValue.set('');
    this.invalidValue.set(InvalidAmount.None);
    this.clearChoices();
    this.settingsOpenValue.set(false);
    this.defaultGroupValue.set(this.budget().defaultPayingGroupId ?? '');
    this.dailyValue.set(euros(this.budget().dailyCeilingCents));
    const global = this.scope() === BudgetScope.Organisation;
    this.monthlyValue.set(global ? euros(this.budget().ceilingCents) : '');
    if (!global)
      void this.loadChoices();
  }

  /** Prefer the latest budget over a limit returned with the list of groups or assistants. */
  choose(id: string): void
  {
    this.scopeIdValue.set(id);
    this.invalidValue.set(InvalidAmount.None);
    /** Use only the selected resource on the active page. */
    function selected(row: Choice)
    {
      return row.id === id;
    }
    const choice = this.choices().find(selected);
    const current = this.monthlyLimit(this.budget());
    if (current !== undefined)
      this.monthlyValue.set(euros(current));
    else if (choice?.cap.status === configuredCap)
      this.monthlyValue.set(euros(choice.cap.ceilingCents));
    else
      this.monthlyValue.set('');
  }

  /** Fetch paying groups only when an admin opens the organisation’s payment settings. */
  paymentSettings(open: boolean): void
  {
    const global = this.scope() === BudgetScope.Organisation;
    this.settingsOpenValue.set(open && this.expanded() && global);
    if (this.settingsOpen() && this.choiceState() === ChoiceState.Idle) {
      void this.loadChoices();
    }
  }

  /** Check whether the current default group can be shown by name in the loaded choices. */
  hasDefaultChoice(): boolean
  {
    const defaultId = this.budget().defaultPayingGroupId;
    /** Keep the saved default available while the containing page is still loading. */
    function isDefault(row: Choice)
    {
      return row.id === defaultId;
    }
    return this.choices().some(isDefault);
  }

  /**
   * Fetch one page for the current scope, dropping older lookups and clearing choices on access
   * loss.
   */
  async loadChoices(after: string | null = null): Promise<void>
  {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.choiceStateValue.set(ChoiceState.Loading);
    const assistant = this.scope() === BudgetScope.Assistant;
    const kind = assistant ? BudgetScope.Assistant : BudgetScope.PayingGroup;
    const query = new URLSearchParams({ kind, limit: '50' });
    if (after)
      query.set('after', after);
    try {
      const response = await fetch('/api/org/models/scope-choices?' + query.toString(), {
        signal: request.signal, cache: 'no-store',
      });
      if (request.signal.aborted)
        return;
      if (response.status === 401 || response.status === 403) {
        this.clearChoices();
        this.accessRefused();
        return;
      }
      if (!response.ok)
        throw new Error('Choice lookup failed');
      const page = budgetChoicesResponseSchema.parse(await response.json());
      if (request.signal.aborted)
        return;
      this.mergeChoices(page.rows, after !== null);
      this.nextValue.set(page.next);
      const applying = page.status === ChoiceState.Applying;
      this.choiceStateValue.set(applying ? ChoiceState.Applying : ChoiceState.Ready);
    } catch {
      if (!request.signal.aborted)
        this.choiceStateValue.set(ChoiceState.Failed);
    }
  }

  /** Build one command only after checking the amounts in the selected scope. */
  command(): BudgetCommand | undefined
  {
    if (this.disabled() || !this.expanded())
      return;
    const monthly = cents(this.monthly());
    const daily = cents(this.daily());
    this.invalidValue.set(InvalidAmount.None);
    if (monthly === undefined)
    {
      this.invalidValue.set(InvalidAmount.Monthly);
      return;
    }
    const scope = this.scope();
    if (scope === BudgetScope.Organisation && daily === undefined)
    {
      this.invalidValue.set(InvalidAmount.Daily);
      return;
    }
    const shared = {
      commandId: crypto.randomUUID(), expectedSequence: this.budget().sequence,
      ceilingCents: monthly,
    };
    if (scope === BudgetScope.Organisation)
    {
      return {
        ...shared, scope, dailyCeilingCents: daily,
        defaultPayingGroupId: this.defaultGroup(),
      };
    }
    return { ...shared, scope, scopeId: this.scopeId() };
  }

  /** Combine pages by identifier and remove draft selections no longer present in the choices. */
  private mergeChoices(page: Choice[], append: boolean): void
  {
    const rows = new Map<string, Choice>();
    if (append)
    {
      for (const row of this.choices())
        rows.set(row.id, row);
    }
    for (const row of page)
      rows.set(row.id, row);
    this.choicesValue.set([...rows.values()]);
    if (this.scopeId() && !rows.has(this.scopeId()))
      this.choose('');
    if (this.scope() === BudgetScope.Organisation
      && this.defaultGroup() !== this.budget().defaultPayingGroupId
      && !rows.has(this.defaultGroup())) {
      this.defaultGroupValue.set('');
    }
  }

  /** Stop outstanding lookups and reset pagination before loading choices for another scope. */
  private clearChoices(): void
  {
    this.request?.abort();
    this.choicesValue.set([]);
    this.choiceStateValue.set(ChoiceState.Idle);
    this.nextValue.set(null);
  }
}
