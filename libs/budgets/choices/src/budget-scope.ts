/** @file Check the selected payer before a signed budget change and return safe refusals. */

import type { ServerResponse } from 'node:http';
import { z } from 'zod';

import { CommandAccessRefused } from '@opencrane/auth';
import { history, type EventStore } from '@opencrane/event-store';
import { budgetCeilingSet, budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';
import { BudgetScope } from '@opencrane/events-fields/budget';
import { MemberAccessRefused } from '@opencrane/people';
import { budgetCommandSchema } from '@opencrane/protocol-models-budgets';
import { BudgetChoiceRefusal } from '@opencrane/protocol-models-budgets/choices';
import type { UnverifiedCommand } from '@opencrane/models-decision-request/types';

import { readBudgetResource } from './budget-resource.ts';
import type { ChoiceKind } from './budget-resource.types.ts';

const installationDefaultPayer = 'installation-default';
const spendingChoiceUnavailable = 'Spending choice unavailable';
const payerHistoryTimeoutMs = 10_000;

/** Let an authorised administrator pick another payer when the original choice is unavailable. */
export class BudgetChoiceRefused extends Error
{}

/** Distinguish a stale spending choice from a command that has lost access. */
function budgetRefusal(error: Error)
{
  if (error instanceof BudgetChoiceRefused)
  {
    const body = {
      status: BudgetChoiceRefusal.Refused,
      reason: BudgetChoiceRefusal.PayerUnavailable,
    };
    return { statusCode: 422, body };
  }
  let statusCode = 503;
  if (error instanceof CommandAccessRefused)
  {
    statusCode = 403;
  }
  else if (error instanceof z.ZodError)
  {
    statusCode = 400;
  }
  return { statusCode, body: { status: BudgetChoiceRefusal.Refused } };
}

/** Send a refusal without exposing signed claims or internal validation errors. */
export function respondBudgetRefusal(response: ServerResponse, error: Error)
{
  const refusal = budgetRefusal(error);
  response.writeHead(refusal.statusCode);
  response.end(JSON.stringify(refusal.body));
}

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
    if (event.type !== budgetCeilingSet)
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
