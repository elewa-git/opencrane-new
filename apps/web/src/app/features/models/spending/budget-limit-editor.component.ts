import { afterNextRender, ChangeDetectionStrategy, Component, type ElementRef, inject, Injector,
  input, output, signal, viewChild, type OnDestroy, type SimpleChanges } from '@angular/core';
import { budgetChoicesResponseSchema, type BudgetSummary } from '@opencrane/protocol';
import { z } from 'zod';
import { SharedState } from '../../../shared-state/shared-state';
import { parseCents } from '../../../../../state/models/spending/effect-rules';
import type { SpendingReadState } from '../../../../../state/models/spending/spending-reads';

const scopeSchema = z.enum(['global', 'paying_group', 'assistant']);
type Choice = z.infer<typeof budgetChoicesResponseSchema>['rows'][number];
type ChoiceState = 'idle' | 'loading' | 'ready' | 'applying' | 'failed';

export type BudgetEditorLoadState = SpendingReadState;
export type BudgetEditorSaveState = 'idle' | 'applying' | 'confirmed' | 'unknown' | 'needs_input'
  | 'choice_unavailable';

/** Show both decimal places when bringing a saved limit into the euro amount field. */
function euros(cents: number): string {
  const digits = String(cents).padStart(3, '0');
  return digits.slice(0, -2) + '.' + digits.slice(-2);
}

/** Accept a comma or decimal point and reject amounts that would need rounding. */
function cents(value: string): number | undefined {
  // Join decimal digits before conversion so a value like 0.29 stays exactly 29 cents.
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/u.exec(value.trim());
  if (!match) return undefined;
  const digits = match[1]! + (match[2] ?? '').padEnd(2, '0');
  return parseCents(digits.replace(/^0+(?=\d)/u, ''));
}

@Component({
  selector: 'oc-budget-limit-editor',
  imports: [SharedState],
  templateUrl: './budget-limit-editor.component.html',
  styleUrl: './budget-limit-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BudgetLimitEditor implements OnDestroy {
  readonly budget = input.required<BudgetSummary>();
  readonly loadState = input.required<BudgetEditorLoadState>();
  readonly saveState = input.required<BudgetEditorSaveState>();
  readonly evidenceAt = input<string>();
  readonly changeReference = input('');
  readonly saveRequested = output<unknown>();
  readonly checkStatus = output<void>();
  readonly accessRefused = output<void>();

  protected expanded = false;
  protected settingsOpen = false;
  protected scope: z.infer<typeof scopeSchema> = 'global';
  protected scopeId = '';
  protected monthly = '';
  protected daily = '';
  protected defaultGroup = '';
  protected readonly choices = signal<Choice[]>([]);
  protected readonly choiceState = signal<ChoiceState>('idle');
  protected readonly next = signal<string | null>(null);
  protected invalid = '';
  private readonly injector = inject(Injector);
  private readonly scopeInput = viewChild<ElementRef<HTMLSelectElement>>('scopeInput');
  private request?: AbortController;

  /** Keep unsaved edits when a new usage report changes the balance but leaves the limits alone. */
  ngOnChanges(changes: SimpleChanges<BudgetLimitEditor>): void {
    if (!changes.budget) return;
    const { currentValue: current, previousValue: previous } = changes.budget;
    // A usage receipt advances the sequence without changing the settings being edited.
    if (current.defaultPayingGroupId !== previous?.defaultPayingGroupId) {
      this.defaultGroup = current.defaultPayingGroupId ?? '';
    }
    if (current.dailyCeilingCents !== previous?.dailyCeilingCents) {
      this.daily = euros(current.dailyCeilingCents);
      if (this.invalid === 'daily-ceiling') this.invalid = '';
    }
    const monthly = this.monthlyLimit(current);
    if (!previous || monthly !== this.monthlyLimit(previous)) {
      this.monthly = monthly === undefined ? '' : euros(monthly);
      if (this.invalid === 'monthly-ceiling') this.invalid = '';
    }
  }

  /** Read the selected scope’s own limit so an unset cap stays distinct from a zero cap. */
  private monthlyLimit(budget: BudgetSummary): number | undefined {
    if (this.scope === 'global') return budget.ceilingCents;
    return budget.ceilings.find(row =>
      row.scope === this.scope && row.scopeId === this.scopeId)?.ceilingCents;
  }

  /** Cancel the list request when the editor disappears. */
  ngOnDestroy(): void {
    this.request?.abort();
  }

  /** Focus the scope selector on opening and hide nested payment settings on closing. */
  protected toggle(): void {
    this.expanded = !this.expanded;
    if (this.expanded) {
      afterNextRender(() => this.scopeInput()?.nativeElement.focus(), { injector: this.injector });
    } else {
      this.settingsOpen = false;
    }
  }

  /** Prevent another edit while the current budget or the outcome of a save is unknown. */
  protected disabled(): boolean {
    return this.loadState() !== 'ready' || this.saveState() === 'applying'
      || this.saveState() === 'unknown';
  }

  /** Start with the saved limits for the new scope and discard choices from the previous one. */
  protected select(scope: string): void {
    this.scope = scopeSchema.parse(scope);
    this.scopeId = '';
    this.invalid = '';
    this.clearChoices();
    this.settingsOpen = false;
    this.defaultGroup = this.budget().defaultPayingGroupId ?? '';
    this.daily = euros(this.budget().dailyCeilingCents);
    this.monthly = this.scope === 'global' ? euros(this.budget().ceilingCents) : '';
    if (this.scope !== 'global') void this.loadChoices();
  }

  /** Prefer the latest budget over a limit returned with the list of groups or assistants. */
  protected choose(id: string): void {
    this.scopeId = id;
    this.invalid = '';
    const choice = this.choices().find(row => row.id === id);
    const current = this.monthlyLimit(this.budget());
    if (current !== undefined) this.monthly = euros(current);
    else if (choice?.cap.status === 'set') this.monthly = euros(choice.cap.ceilingCents);
    else this.monthly = '';
  }

  /** Fetch paying groups only when an admin opens the organisation’s payment settings. */
  protected paymentSettings(open: boolean): void {
    this.settingsOpen = open && this.expanded && this.scope === 'global';
    if (this.settingsOpen && this.choiceState() === 'idle') {
      void this.loadChoices();
    }
  }

  /** Check whether the current default group can be shown by name in the loaded choices. */
  protected hasDefaultChoice(): boolean {
    return this.choices().some(row => row.id === this.budget().defaultPayingGroupId);
  }

  /**
   * Fetch one page for the current scope, dropping older lookups and clearing choices on access
   * loss.
   */
  protected async loadChoices(after: string | null = null): Promise<void> {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.choiceState.set('loading');
    const kind = this.scope === 'assistant' ? 'assistant' : 'paying_group';
    const query = new URLSearchParams({ kind, limit: '50' });
    if (after) query.set('after', after);
    try {
      const response = await fetch('/api/org/models/scope-choices?' + query.toString(), {
        signal: request.signal, cache: 'no-store',
      });
      if (request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        this.clearChoices();
        this.accessRefused.emit();
        return;
      }
      if (!response.ok) throw new Error('Choice lookup failed');
      const page = budgetChoicesResponseSchema.parse(await response.json());
      if (request.signal.aborted) return;
      this.mergeChoices(page.rows, after !== null);
      this.next.set(page.next);
      this.choiceState.set(page.status === 'applying' ? 'applying' : 'ready');
    } catch {
      if (!request.signal.aborted) this.choiceState.set('failed');
    }
  }

  /**
   * Focus the first invalid amount or submit whole cents against the budget version just edited.
   */
  protected save(event: Event): void {
    event.preventDefault();
    if (this.disabled() || !this.expanded) return;
    const monthly = cents(this.monthly);
    const daily = cents(this.daily);
    this.invalid = '';
    if (monthly === undefined) this.invalid = 'monthly-ceiling';
    else if (this.scope === 'global' && daily === undefined) this.invalid = 'daily-ceiling';
    if (this.invalid) {
      if (event.target instanceof HTMLFormElement) {
        event.target.querySelector<HTMLInputElement>('#' + this.invalid)?.focus();
      }
      return;
    }
    const shared = {
      commandId: crypto.randomUUID(), expectedSequence: this.budget().sequence,
      scope: this.scope, ceilingCents: monthly,
    };
    if (this.scope === 'global') {
      this.saveRequested.emit({ ...shared, dailyCeilingCents: daily,
        defaultPayingGroupId: this.defaultGroup });
    } else {
      this.saveRequested.emit({ ...shared, scopeId: this.scopeId });
    }
  }

  /** Combine pages by identifier and remove draft selections no longer present in the choices. */
  private mergeChoices(page: Choice[], append: boolean): void {
    const rows = new Map<string, Choice>();
    if (append) for (const row of this.choices()) rows.set(row.id, row);
    for (const row of page) rows.set(row.id, row);
    this.choices.set([...rows.values()]);
    if (this.scopeId && !rows.has(this.scopeId)) this.choose('');
    if (this.scope === 'global' && this.defaultGroup !== this.budget().defaultPayingGroupId
      && !rows.has(this.defaultGroup)) {
      this.defaultGroup = '';
    }
  }

  /** Stop outstanding lookups and reset pagination before loading choices for another scope. */
  private clearChoices(): void {
    this.request?.abort();
    this.choices.set([]);
    this.choiceState.set('idle');
    this.next.set(null);
  }
}
