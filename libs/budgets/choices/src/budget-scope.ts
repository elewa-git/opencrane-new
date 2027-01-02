/** @file Check the selected payer before the writer saves a signed budget change. */

import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';
import { BudgetEventType, BudgetScope } from '@opencrane/events-fields/budget';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { budgetCommandSchema } from '@opencrane/protocol-models-budgets';
import type { UnverifiedCommand } from '@opencrane/models-decision-request/types';

import { readBudgetResource } from './budget-resource.ts';
import type { ChoiceKind } from './budget-resource.types.ts';
import { spendingChoiceUnavailable } from './refusal.ts';

const installationDefaultPayer = 'installation-default';
const payerHistoryTimeoutMs = 10_000;

/** Collect the resource revisions that must remain current until the budget is saved. */
export async function budgetScope(store: EventStore, silo: string, raw: UnverifiedCommand)
{
  const command = budgetCommandSchema.parse(raw);
  const deadline = performance.now() + payerHistoryTimeoutMs;
  const positions = new Map<string, number>();
  const lookup = { store, silo, deadline, positions };
  /** Require the selected assistant or group to exist in the same silo. */
  async function checkResource(kind: ChoiceKind, id: string)
  {
    const choice = await readBudgetResource(lookup, kind, id);
    if (!choice)
      throw new MemberAccessRefused(spendingChoiceUnavailable);
  }
  /** Skip the group lookup only for the installation payer already saved as default. */
  async function checkPayer(groupId: string)
  {
    if (groupId === installationDefaultPayer)
    {
      const savedDefault = await savedDefaultPayer(store, silo, deadline);
      if (savedDefault === groupId)
        return;
    }
    await checkResource(BudgetScope.PayingGroup, groupId);
  }
  if (command.scope === BudgetScope.PayingGroup)
  {
    await checkPayer(command.scopeId);
  }
  if (command.scope === BudgetScope.Assistant)
  {
    await checkResource(BudgetScope.Assistant, command.scopeId);
  }
  const isOrganisation = command.scope === BudgetScope.Organisation;
  if (isOrganisation && command.defaultPayingGroupId !== undefined)
  {
    await checkPayer(command.defaultPayingGroupId);
  }
  return positions;
}

/** Find the last explicit default because later ceiling changes may omit that field. */
async function savedDefaultPayer(store: EventStore, silo: string, deadline: number)
{
  const subject = `budget-${silo}`;
  const rows = await history(store, subject, silo, deadline);
  let defaultPayer: string | undefined;
  for (const { event } of rows)
  {
    if (event.subject !== subject)
    {
      throw new MemberAccessRefused(spendingChoiceUnavailable);
    }
    if (event.type !== BudgetEventType.CeilingSet)
      continue;
    const ceiling = budgetCeilingSetDataSchema.parse(event.data);
    const isOrganisation = ceiling.scope === BudgetScope.Organisation;
    if (isOrganisation && ceiling.defaultPayingGroupId !== undefined)
    {
      defaultPayer = ceiling.defaultPayingGroupId;
    }
  }
  return defaultPayer;
}
