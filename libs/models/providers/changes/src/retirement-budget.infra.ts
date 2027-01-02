/**
 * @file
 * Read the payer and spending limits that a replacement model would use.
 *
 * Without a payer and limits, no replacement can be offered.
 */
import { BudgetEventType, BudgetScope } from '@opencrane/events-fields/budget';
import { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';

import type { BudgetConfiguration, BudgetStatus } from './models/retirement-budget.model.ts';

/** Start with no configured payer or spending limits. */
function emptyBudgetConfiguration(): BudgetConfiguration {
  return { dailyCents: 0, monthlyCents: 0 };
}

/** Update only the budget settings that affect replacement choices. */
function addBudgetConfiguration(summary: BudgetConfiguration, row: StoredEvent)
{
  // Keep spending activity out of the review; only changed settings can alter eligibility.
  if (row.event.type !== BudgetEventType.CeilingSet)
    return;
  const ceiling = budgetCeilingSetDataSchema.parse(row.event.data);
  if (ceiling.scope !== BudgetScope.Organisation)
    return;
  summary.monthlyCents = ceiling.ceilingCents;
  if (ceiling.dailyCeilingCents !== undefined) summary.dailyCents = ceiling.dailyCeilingCents;
  if (ceiling.defaultPayingGroupId !== undefined) {
    summary.defaultPayer = ceiling.defaultPayingGroupId;
  }
}

const previewBudget: SummaryKind<BudgetConfiguration> = {
  name: 'provider-retirement-budget', keep: 4,
  empty: emptyBudgetConfiguration, add: addBudgetConfiguration,
};

/** Read the payer and limits that determine whether replacements are usable. */
export async function readBudgetStatus(store: EventStore, silo: string): Promise<BudgetStatus>
{
  const subject = `budget-${silo}`;
  const deadline = performance.now() + 10_000;
  /** Copy only the budget settings needed for this review. */
  function take(summary: BudgetConfiguration)
  {
    const configured = Boolean(summary.defaultPayer) &&
      summary.dailyCents > 0 && summary.monthlyCents > 0;
    return { configured, defaultPayer: summary.defaultPayer,
      dailyCents: summary.dailyCents, monthlyCents: summary.monthlyCents };
  }
  return readStreamSummary(store, silo, subject, previewBudget, deadline, take);
}

/** Detect changes to the reviewed payer or spending limits. */
export function sameBudget(left: BudgetStatus, right: BudgetStatus)
{
  return left.defaultPayer === right.defaultPayer &&
    left.dailyCents === right.dailyCents && left.monthlyCents === right.monthlyCents;
}
