/**
 * @file Show administrators the calls whose final cost is uncertain and save their decision.
 *
 * A provider may charge for a call without sending a usable reply. The server uses this code to
 * list the evidence for such calls. An owner or administrator can then settle or release each one.
 */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { currentMembership } from '@opencrane/people-ownership/state';
import { effectResolvedDataSchema } from '@opencrane/events-effects';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { applyBudget } from '@opencrane/budgets-replay';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import type { BudgetState } from '@opencrane/budgets-replay/types';

import {
  originalResolutionReceipt, resolutionCommandSchema, resolutionInput, savedResolutionReceipt,
  sufficient,
} from './effect-resolution.logic.ts';
import { effectStatus } from './effect-status.logic.ts';

const id = recordIdSchema;

/** Read the saved resolution only; it does not prove settlement or external success. */
export async function readEffectChange(store: EventStore, silo: string, permitId: string,
  changeRef: string) {
  id.parse(permitId);
  id.parse(changeRef);
  const deadline = performance.now() + 10_000;
  const subject = `effect-${permitId}`;
  const rows = await history(store, subject, silo, deadline);
  if (performance.now() >= deadline) throw new Error('Effect read expired');
  return savedResolutionReceipt(rows, silo, permitId, changeRef);
}

/** Find the amount held for this permit in the saved spending history. */
async function reservation(store: EventStore, silo: string, permitId: string, deadline: number) {
  const state = emptyBudget();
  const rows = await history(store, `budget-${silo}`, silo, deadline);
  for (const row of rows) {
    applyBudget(state, row.event, row.sequence);
  }
  /** Match the reservation to the permit being reviewed. */
  function matchesPermit(held: BudgetState['reservations'][number]) {
    return held.id === permitId;
  }
  const held = state.reservations.find(matchesPermit);
  return { held, state, sequence: state.sequence };
}

/** Check spending changes that arrived while the operator reviewed the evidence. */
async function applyNewBudgetEvents(store: EventStore, silo: string, state: BudgetState,
  seen: number, deadline: number) {
  const rows = store.readStream(`budget-${silo}`, seen + 1, deadline);
  for await (const row of rows) {
    if (row.event.silo !== silo) {
      throw new Error('Wrong silo');
    }
    applyBudget(state, row.event, row.sequence);
  }
}

/** Reads recorded evidence only. No provider call or external-action retry belongs here. */
export async function readEffect(store: EventStore, silo: string, permitId: string) {
  id.parse(permitId);
  const deadline = performance.now() + 10_000;
  const records = await effectRecords(store, silo, permitId, deadline);
  if (!records) return undefined;
  const resolutionReceipt = originalResolutionReceipt(records.rows, silo, permitId);
  return { ...records.current, resolutionReceipt };
}

/** Read the reservation and provider reports within the same deadline. */
async function effectRecords(store: EventStore, silo: string, permitId: string, deadline: number) {
  const { held, state, sequence } = await reservation(store, silo, permitId, deadline);
  if (!held) return undefined;
  const rows = await history(store, `effect-${permitId}`, silo, deadline);
  if (performance.now() >= deadline) throw new Error('Effect read expired');
  return { current: effectStatus(held, rows), rows, held, budget: state, budgetSequence: sequence };
}

/**
 * Rebuild each call’s status from the log under one deadline. Refuse an incomplete list when time
 * runs out.
 */
export async function listEffects(store: EventStore, silo: string) {
  const deadline = performance.now() + 10_000;
  const budget = emptyBudget();
  const budgetRows = await history(store, `budget-${silo}`, silo, deadline);
  for (const row of budgetRows) {
    applyBudget(budget, row.event, row.sequence);
  }
  const effects = [];
  for (const reservation of budget.reservations) {
    const rows = await history(store, `effect-${reservation.id}`, silo, deadline);
    effects.push(effectStatus(reservation, rows));
  }
  if (performance.now() >= deadline) {
    throw new Error('Effect read expired');
  }
  return effects;
}

/** The HTTP adapter supplies session identity; the command rechecks the event-backed role. */
export async function resolveEffect(store: EventStore, silo: string, permitId: string, memberId: string, raw: unknown,
  fresh?: () => Promise<void>) {
  id.parse(permitId);
  const command = resolutionCommandSchema.parse(resolutionInput(raw));
  const deadline = performance.now() + 10_000;
  const records = await effectRecords(store, silo, permitId, deadline);
  // Start HTTP access checks after history; call them again immediately before saving.
  await fresh?.();
  const memberFresh = await authorityFence(store, performance.now(), [`member-${memberId}`]);
  const membership = await currentMembership(store, silo, memberId, memberFresh);
  if (!['owner', 'admin'].includes(membership.role)) {
    throw new Error('Access changed');
  }
  if (!records) return { status: 'not_found' } as const;
  const { rows, held, budget, budgetSequence } = records;
  let current = records.current;
  // Recheck for settlement while the evidence and permissions were being read.
  const budgetHead = await store.head(`budget-${silo}`, memberFresh.deadline);
  if (budgetHead !== budgetSequence) {
    await applyNewBudgetEvents(store, silo, budget, budgetSequence, memberFresh.deadline);
    current = effectStatus(held, rows);
  }
  const { commandId, expectedSequence, ...fields } = command;
  const payload = effectResolvedDataSchema.parse({ ...fields, permitId, reservationId: current.reservationId, resolvedBy: memberId });
  const prior = rows.find(r => r.event.commandId === commandId);
  if (prior) return { status: JSON.stringify(prior.event.data) === JSON.stringify(payload) ? 'appended' : 'conflict' } as const;
  if (current.sequence !== expectedSequence || current.resolution || current.state !== 'outcome_unknown') return { status: 'conflict' } as const;
  if (!sufficient(payload) || current.observations.some(o => o.costCents !== payload.settledCents)) return { status: 'held' } as const;
  await fresh?.(); await memberFresh();
  return store.append({ event: serverEvent({ ...envelope(silo, `effect-${permitId}`, 'effect.resolved', payload, commandId),
    principal: { kind: 'human', id: memberId } }), expectedSequence });
}
