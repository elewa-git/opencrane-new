/** @file Describe which records a retirement review managed to read. */
import type { providerRoutinePresence } from '@opencrane/projections-routines/presence';

import type { inventory } from '../provider-bindings.ts';

/** Hold every provider and model choice read for this review. */
export type Inventory = Awaited<ReturnType<typeof inventory>>;

/** Say whether routines exist and whether that answer is still current. */
export type RoutinePresence = Awaited<ReturnType<typeof providerRoutinePresence>>;

/** Tell the administrator which records could be read. */
export type PreviewSource = {
  /** Show whether every assistant and replacement could be checked. */
  assistants: string;
  /** Show whether routines could be checked. */
  routines: string;
};
