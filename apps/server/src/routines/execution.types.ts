/** @file Keep each prepared thread, sender attempt and budget owner with its own checks. */
import type { requireRootComputer } from '@opencrane/conversations-children-requests/root';
import type { BudgetActor } from '@opencrane/models/budget-actor';

import type { connectBridge } from '../chat/bridge.ts';
import type { bindRoutineBudgetOwner } from './delivery/routine-delivery-owner.ts';
import type { loadRoutineInput } from './preparation/routine-input.ts';

/** Identify a Computer returned by wake before choosing a thread for the routine. */
export type ReadyRoutineComputer = {
  /** Use the same bridge connection for thread preparation and delivery. */
  link: Awaited<ReturnType<typeof connectBridge>>;
  /** Match the running Computer with its saved generation. */
  generation: number;
};

/** Recheck the selected company account before allocating money to the thread. */
type CompanyCheck = {
  /** Revalidate the credential and account when this delivery uses a company profile. */
  confirmCompany?: (() => Promise<void>) | undefined;
};

/** Pair a woken Computer with any company access check required for this occurrence. */
export type RoutineComputer = ReadyRoutineComputer & CompanyCheck;

/** Keep the company check with the selected thread until the allowance is saved. */
export type RoutineSelection = CompanyCheck & {
  /** Identify the selected thread and the Computer generation that owns it. */
  selection: Parameters<typeof requireRootComputer>[2];
};

/** Require the bound budget owner and the exact actor it was issued for. */
export type RoutineBudget = {
  /** Reserve and stop spending only through this actor. */
  actor: BudgetActor;
  /** Confirm the actor still owns this organisation’s budget before sending. */
  owner: ReturnType<typeof bindRoutineBudgetOwner>;
};

/** Identify the claimed occurrence and the one attempt permitted to start its turn. */
export type RoutineAttempt = {
  /** Validate the routine and occurrence before looking up the saved run. */
  input: Parameters<typeof loadRoutineInput>[2];
  /** Reuse this identity to detect a duplicate or competing attempt. */
  senderAttemptId: string;
};
