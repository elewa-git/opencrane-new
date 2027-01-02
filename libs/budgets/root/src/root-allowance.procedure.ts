/**
 * @file Give a run its spending limit and refuse more work once that limit is used up.
 *
 * A run is one turn together with the child tasks it starts. The budget actor saves the limit
 * here, and nightly Memory work uses the same refusals when it cannot reserve its allowance.
 */
import { BudgetEventType } from '@opencrane/events-fields/budget';
import type { AppendBudgetChange } from '@opencrane/budgets-writer/types';
import { sha256HexOfJson } from '@opencrane/events-digest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';
import {
  BudgetRootStopReason, budgetRootAllowanceSetDataSchema, nightlyAllowanceCents,
  type budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';
import { applyBudget } from '@opencrane/budgets-replay';
import { budgetStopId, exceededReasons } from '@opencrane/budgets-replay/active-stops';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import { settledUnits, wholeCents } from '@opencrane/budgets-replay/totals';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { roundedCents } from '@opencrane/models-pricing';

import type { Root } from './models/root.model.ts';

const allowanceInput = budgetRootAllowanceSetDataSchema.omit({ rootId: true });
type RefusalReason = z.infer<typeof budgetRootStoppedDataSchema>['reason'];
/** Report that a run may not spend more, either because of its own limit or a wider stop. */
export class RootBudgetRefused extends Error
{
  /** Say why the run was refused, in the words saved on its stop event. */
  readonly reason: RefusalReason;
  /** Show how much of the run's limit was left when it was refused. */
  readonly availableCents: number;
  /**
   * Carry the reason and remaining allowance so callers can distinguish an exhausted run from a
   * wider spending stop.
   */
  constructor(reason: RefusalReason, availableCents: number)
  {
    super('Root budget refused');
    this.reason = reason;
    this.availableCents = availableCents;
  }
}
/**
 * Give repeated attempts for the same installation, conversation and turn one stable run
 * identifier.
 */
function rootIdentity(silo: string, conversationId: string, turnId: string) {
  return sha256HexOfJson([silo, conversationId, turnId]);
}
/**
 * Add exact charges for the run before rounding the displayed total. Compare the unrounded usage
 * with the allowance.
 */
export function rootTotals(state: BudgetState, rootId: string) {
  const root = findRoot(state, rootId);
  let settled = 0n;
  for (const reservation of state.reservations) {
    if (reservation.rootId !== rootId) continue;
    settled += settledUnits(reservation);
  }
  const availableCents = Math.max(0, root.allowanceCents - wholeCents(settled));
  return { settledCents: roundedCents(settled), heldCents: 0, availableCents };
}
/** Require a previously saved run before reading its allowance or recording a stop. */
function findRoot(state: BudgetState, rootId: string)
{
  /** Select the run whose allowance the caller is asking to inspect or stop. */
  function matches(root: Root)
  {
    return root.rootId === rootId;
  }
  const root = state.roots.find(matches);
  if (!root) throw new Error('Root binding conflict');
  return root;
}
/**
 * Attach one limit to the first turn of a run before any call starts. Accept a retry only if it
 * describes the same run and allowance.
 */
export async function setRootAllowance(state: BudgetState, silo: string, now: Date,
  raw: z.input<typeof allowanceInput>, append: AppendBudgetChange)
{
  const parsed = allowanceInput.safeParse(raw);
  if (!parsed.success) {
    throw new Error('Invalid root allowance');
  }
  const binding = parsed.data;
  if (binding.maintenance && binding.allowanceCents !== nightlyAllowanceCents) {
    throw new Error('Invalid maintenance allowance');
  }
  const rootId = rootIdentity(silo, binding.conversationId, binding.turnId);
  const payload = { ...binding, rootId };
  /** Find any prior allowance for this turn so a retry cannot replace it with different terms. */
  function matches(root: Root)
  {
    return root.rootId === rootId;
  }
  const prior = state.roots.find(matches);
  if (prior) {
    const saved = budgetRootAllowanceSetDataSchema.strip().parse(prior);
    if (!isDeepStrictEqual(saved, payload))
      throw new Error('Root binding conflict');
    return prior;
  }
  for (const reservation of state.reservations) {
    if (reservation.call.conversationId === binding.conversationId &&
        reservation.call.turnId === binding.turnId) {
      throw new Error('Root binding conflict');
    }
  }
  if (budgetStopId(state, binding, now) !== undefined ||
      exceededReasons(state, binding, now).length > 0) {
    throw new RootBudgetRefused(BudgetRootStopReason.CeilingStop, 0);
  }
  await append(BudgetEventType.RootAllowanceSet, payload);
  return findRoot(state, rootId);
}
/** Refuse the next paid call once earlier usage has consumed the run’s allowance. */
export function requireAllowance(state: BudgetState, root: Root)
{
  if (rootTotals(state, root.rootId).availableCents === 0) {
    throw new RootBudgetRefused(BudgetRootStopReason.AllowanceExhausted, 0);
  }
}
/** Check both the run’s own stop and the wider spending limits before starting work. */
export function requireRootStartCapacity(state: BudgetState, rootId: string, now: Date)
{
  const root = findRoot(state, rootId);
  if (root.stop) {
    throw new RootBudgetRefused(root.stop.reason, rootTotals(state, rootId).availableCents);
  }
  requireAllowance(state, root);
  if (budgetStopId(state, root, now, root.position) !== undefined ||
      exceededReasons(state, root, now).length > 0) {
    throw new RootBudgetRefused(BudgetRootStopReason.CeilingStop, 0);
  }
}

/**
 * Read the initial budget history before the short access check starts. Apply later changes with
 * the same rules as the running budget writer.
 */
export function rootStartBudget(rows: StoredEvent[]) {
  const state = emptyBudget();
  /** Advance the local budget by one saved change so the next check can use its position. */
  function apply(row: StoredEvent) {
    applyBudget(state, row.event, row.sequence);
  }
  for (const row of rows) apply(row);
  /** Check the updated totals at the time of the proposed start, including any period reset. */
  function requireStart(rootId: string, now: Date) {
    requireRootStartCapacity(state, rootId, now);
  }
  return { apply, requireStart };
}
/** Save the first reason a run stopped and report that same reason on repeated attempts. */
async function stopRoot(state: BudgetState,
  payload: z.infer<typeof budgetRootStoppedDataSchema>, append: AppendBudgetChange)
{
  const root = findRoot(state, payload.rootId);
  if (!root.stop)
    await append(BudgetEventType.RootStopped, payload);
  const availableCents = rootTotals(state, root.rootId).availableCents;
  throw new RootBudgetRefused(root.stop!.reason, availableCents);
}
/** Attach a spending stop to the whole run when the call belongs to one. */
export async function stopRootAtCeiling(state: BudgetState, root: Root | undefined,
  stopId: string, append: AppendBudgetChange)
{
  if (!root)
    return;
  const stop = { rootId: root.rootId, reason: BudgetRootStopReason.CeilingStop, stopId };
  await stopRoot(state, stop, append);
}
/** Look up the saved run for a turn so callers do not need to trust a supplied identifier. */
export function turnRootId(state: BudgetState, conversationId: string, turnId: string) {
  /** Check both the conversation and turn so separate chats cannot share a run by accident. */
  function matchesTurn(root: Root) {
    return root.conversationId === conversationId && root.turnId === turnId;
  }
  return state.roots.find(matchesTurn)?.rootId;
}
/** Include a run identifier in a command only when the turn has a saved allowance. */
export function turnRootBinding(state: BudgetState, conversationId: string,
  turnId: string): { rootId?: string } {
  const rootId = turnRootId(state, conversationId, turnId);
  if (rootId === undefined) {
    return {};
  }
  return { rootId };
}
