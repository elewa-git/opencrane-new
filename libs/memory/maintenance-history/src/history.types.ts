/** @file Keep nightly history and preparation responses separate from a request to start work. */

import type { z } from 'zod';

import {
  MaintenanceAction,
  MaintenanceReason,
  type memoryMaintenanceBoundDataSchema,
  type memoryMaintenanceRecordedDataSchema,
} from '@opencrane/events-memory-records';

import type { maintenanceDispatch } from '@opencrane/protocol-memory-receipts/values';

/** Show eligibility separately from a recorded result. Neither starts work. */
export const MaintenanceState = {
  /** The member has not saved settings for this scope. */
  NotConfigured: 'not_configured',
  /** The member switched off nightly review. */
  Disabled: 'disabled',
  /** No eligible fact has changed since its review. */
  Clean: 'clean',
  /** The installation cannot yet dispatch a review of the waiting facts. */
  Blocked: MaintenanceReason.QualificationBlocked,
  /** An allowance was saved for this night. */
  Preparing: 'preparing',
  /** A recorded refusal takes precedence over the next expected check. */
  Refused: MaintenanceAction.Refused,
} as const;

/** Share the same response values between the history and eligibility checks. */
export type VisibleState = typeof MaintenanceState[keyof typeof MaintenanceState];

/** Keep a page request within the deadline the route started when checking the scope. */
export type MaintenancePage = {
  /** Use the original read deadline if the caller already resolved a scope. */
  deadline?: number;
  /** Continue from the last visible run on a page for the same member and scope. */
  cursor?: string | undefined;
};

/** Keep both fact queries at the checked position, under one deadline. */
export type CheckedPosition = {
  /** Ignore changes saved later than this event. */
  position: number;
  /** Stop both queries when the original read time runs out. */
  deadline: number;
};

/** Explain the current settings next to the requested page of earlier decisions. */
export type MaintenanceSummary = {
  /** State of the review for this scope. */
  status: VisibleState;
  /** Only the permitted reader can see which assistant and payer were chosen. */
  binding: z.output<typeof memoryMaintenanceBoundDataSchema> | null;
  /** Keep the permission to start work separate from the saved settings. */
  dispatch: typeof maintenanceDispatch;
  /** Show the next candidate time only when facts are waiting. */
  nextAt: string | null;
  /** Number of eligible facts requiring another review. */
  waitingCount: number;
};

/** Read only the data needed to display a saved choice or look up its receipt. */
export type SavedRun = {
  /** Derive the public reference from this private event id and its position. */
  event_id: string;
  /** Validate the stored choice with the event schema before revealing any fields. */
  data: z.input<typeof memoryMaintenanceRecordedDataSchema>;
  /** The receipt may not include a storage time. */
  saved_at: string | null;
  /** PostgreSQL returns the saved sequence as decimal text. */
  position: string;
};
