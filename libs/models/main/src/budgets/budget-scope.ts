import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { CommandAccessRefused } from '@opencrane/auth';
import type { EventStore } from '@opencrane/event-store';
import { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';
import { budgetCommandSchema } from '@opencrane/protocol-models-budgets';
import { history } from '@opencrane/event-store';
import type { UnverifiedCommand } from '../admission/decision-operations.types.ts';
import { readBudgetResource } from './budget-resource.ts';
import { MemberAccessRefused } from '@opencrane/people';

export class BudgetChoiceRefused extends Error {}

/** Distinguish a stale spending choice from a command that has lost access. */
function budgetRefusal(error: Error) {
  if (error instanceof BudgetChoiceRefused) {
    return { statusCode: 422,
      body: { status: 'refused', reason: 'spending_choice_unavailable' } };
  }
  let statusCode = 503;
  if (error instanceof CommandAccessRefused) {
    statusCode = 403;
  } else if (error instanceof z.ZodError) {
    statusCode = 400;
  }
  return { statusCode, body: { status: 'refused' } };
}

/** Send a refusal without exposing signed claims or internal validation errors. */
export function respondBudgetRefusal(response: ServerResponse, error: Error) {
  const refusal = budgetRefusal(error);
  response.writeHead(refusal.statusCode);
  response.end(JSON.stringify(refusal.body));
}

/** Collect the resource revisions that must remain current until the budget is saved. */
export async function budgetScope(store: EventStore, silo: string, raw: UnverifiedCommand) {
  const command = budgetCommandSchema.parse(raw);
  const deadline = performance.now() + 10_000;
  const positions = new Map<string, number>();
  /** Require the selected assistant or group to exist in the same silo. */
  async function checkResource(kind: Parameters<typeof readBudgetResource>[2], id: string) {
    const choice = await readBudgetResource(store, silo, kind, id, deadline, positions);
    if (!choice) throw new MemberAccessRefused('Spending choice unavailable');
  }
  /** Skip the group lookup only for the installation payer already saved as default. */
  async function checkPayer(groupId: string) {
    if (groupId === 'installation-default') {
      const savedDefault = await savedDefaultPayer(store, silo, deadline);
      if (savedDefault === groupId) return;
    }
    await checkResource('paying_group', groupId);
  }
  if (command.scope === 'paying_group') {
    await checkPayer(command.scopeId);
  }
  if (command.scope === 'assistant') {
    await checkResource('assistant', command.scopeId);
  }
  if (command.scope === 'global' && command.defaultPayingGroupId !== undefined) {
    await checkPayer(command.defaultPayingGroupId);
  }
  return positions;
}

/** Find the last explicit default because later ceiling changes may omit that field. */
async function savedDefaultPayer(store: EventStore, silo: string, deadline: number) {
  const subject = `budget-${silo}`;
  const rows = await history(store, subject, silo, deadline);
  let defaultPayer: string | undefined;
  for (const { event } of rows) {
    if (event.subject !== subject) {
      throw new MemberAccessRefused('Spending choice unavailable');
    }
    if (event.type !== 'budget.ceiling_set') continue;
    const ceiling = budgetCeilingSetDataSchema.parse(event.data);
    if (ceiling.scope === 'global' && ceiling.defaultPayingGroupId !== undefined) {
      defaultPayer = ceiling.defaultPayingGroupId;
    }
  }
  return defaultPayer;
}
