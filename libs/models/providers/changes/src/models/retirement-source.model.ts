/** @file Describe which records a retirement review managed to read. */
import type { providerRoutinePresence } from '@opencrane/projections-routines/presence';

import type { inventory } from '../provider-bindings.ts';

/** Hold every provider and model choice read for this review. */
export type Inventory = Awaited<ReturnType<typeof inventory>>;

/** Say whether routines exist and whether that answer is still current. */
export type RoutinePresence = Awaited<ReturnType<typeof providerRoutinePresence>>;

/** Describe how much of a provider's usage the reviewer could inspect. */
export const PreviewStatus = {
  /** The review read every dependency in this source. */
  Complete: 'complete',
  /** The review could not read this source. */
  Unavailable: 'unavailable',
  /** Routine model choices are not supported yet. */
  NotAvailable: 'not_available',
} as const;

type PreviewStatus = typeof PreviewStatus[keyof typeof PreviewStatus];

/** Tell the administrator which records could be read. */
export type PreviewSource = {
  /** Show whether every assistant and replacement could be checked. */
  assistants: Exclude<PreviewStatus, typeof PreviewStatus.NotAvailable>;
  /** Show whether routines could be checked. */
  routines: PreviewStatus;
};
