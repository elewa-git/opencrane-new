/** @file Describe the saved spending rows, their transaction and the optional replay check. */

import type { Query } from '@opencrane/projections/db';
import type { SpendingCallsResponse } from '@opencrane/protocol-models-spending/types';

import type { currentEffectBudget } from './current-effects.ts';

/** Require the version that rebuilds calls and effects from reported usage. */
export const budgetProjectionVersion = 7;

/** Share two seconds across the event position, spending rows and final generation check. */
export const spendingPageTimeoutMs = 2_000;

/** Retain the silo beside each public call until the page reader selects its public fields. */
export type SpendingCall = SpendingCallsResponse['rows'][number] & {
  /** Identify which installation owns the reservation and charge. */
  silo: string;
};

/** Store only the checked result of applying a newer budget entry to a permit. */
export type CurrentEffect = NonNullable<ReturnType<typeof currentEffectBudget>>;

/** Keep writes for one event in the same silo and projection transaction. */
export interface AccountingWrite {
  /** Use the transaction supplied by the projection runner. */
  db: Query;
  /** Match the installation named by the event. */
  silo: string;
}

/** Choose whether to stop the rebuild when replay differs from the live tables. */
export interface RebuildOptions {
  /** Refuse a difference at the original checkpoint before replacing any live rows. */
  verify?: boolean;
}
