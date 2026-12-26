/** @file Identify the saved run and the authority used to check its company tool call. */

import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';

/** Read the event history of one installation without consulting another silo. */
export type RoutineStore = {
  /** Read the recorded grants, calls and charges from this store. */
  store: EventStore;
  /** Require each event to belong to this silo. */
  silo: string;
};

/** Check both recorded grants and current permissions in the same installation. */
export type RoutineAuthority = RoutineStore & {
  /** Select the current OpenFGA permission records for the silo. */
  binding: Binding;
};

/** Identify the model call charged to an existing routine turn. */
export type RoutineModelCall = {
  /** Identify the member who requested the run. */
  requesterId: string;
  /** Require the same assistant on the call and the budget allocation. */
  assistantId: string;
  /** Match the Computer that ran the turn. */
  computerId: string;
  /** Reject a charge from a replacement Computer. */
  generation: number;
  /** Match the conversation that owns the private result. */
  conversationId: string;
  /** Distinguish the active turn from other turns in the conversation. */
  turnId: string;
  /** Require the thread prepared for this occurrence. */
  threadId: string;
  /** Charge the group named by the original allocation. */
  payingGroupId: string;
};

/** Tie the call to the budget reserved for this run. */
export type RoutineBudgetRoot = RoutineModelCall & {
  /** Select the allowance against which spending was reserved. */
  rootId: string;
};

/** Keep the company connection and profile checked when the routine was saved. */
export type RoutineCompanyAccount = {
  /** Identify the owner who selected the connection. */
  ownerId: string;
  /** Match the company account on the saved credential release. */
  companyAccountId: string;
  /** Identify the tool connection approved by the owner. */
  connectionId: string;
  /** Reject changes to the approved connection. */
  connectionRevision: number;
  /** Identify the saved company profile. */
  profileId: string;
  /** Require the reviewed version of that profile. */
  profileRevision: number;
};

/** Check a result against the original occurrence, company account and allowance. */
export type RoutineSuccessRun = {
  /** Match the routine on the approval. */
  routineId: string;
  /** Refuse evidence from a different occurrence of the same routine. */
  occurrenceId: string;
  /** Pin the approved connection and profile to the saved definition. */
  definition: RoutineCompanyAccount;
  /** Match the spending to the original turn and payer. */
  root: RoutineBudgetRoot;
};
