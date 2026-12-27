/** @file Describe a routine after replaying its saved events. */
import type { z } from 'zod';
import type * as schemas from '@opencrane/events-routines-records';

type DefinitionRecord = z.infer<typeof schemas.routineDefinitionEventSchema>;

type RunRecord = z.infer<typeof schemas.routineDueSchema>;

type FinishedRecord = z.infer<typeof schemas.routineFinishedSchema>;

/** Name each state a routine can reach from its saved events. */
export const RoutineStatus = {
  /** New occurrences may be planned from the current definition. */
  Active: 'active',
  /** The definition is kept while new occurrences are blocked. */
  Paused: 'paused',
  /** The routine has ended and cannot be resumed. */
  Retired: 'retired',
  /** The routine was saved in an older form and needs a complete definition first. */
  NeedsMigration: 'legacy-needs-migration',
} as const;

/** Describe a routine as its saved events leave it. It never permits execution. */
export interface RoutineState {
  /** Identify the installation that owns the routine. */
  readonly silo: string;
  /** Identify the routine whose stream was read. */
  readonly routineId: string;
  /** Say whether the routine is active, paused, retired or awaiting migration. */
  readonly status: typeof RoutineStatus[keyof typeof RoutineStatus];
  /** Keep the last complete definition, or null for a legacy routine. */
  readonly definition: DefinitionRecord | null;
  /** Keep the run that has no recorded finish. */
  readonly activeRun: RunRecord | null;
  /** Keep the first recorded finish of the latest run. */
  readonly lastRun: FinishedRecord | null;
  /** Keep the admission recorded for the open run. */
  readonly activation: z.infer<typeof schemas.routineActivationSchema> | null;
  /** Record that someone asked for the open run to stop. */
  readonly stopRequested: boolean;
  /** List the accepted events so a repeat changes nothing. */
  readonly appliedEventIds: readonly string[];
  /** Keep saved facts separate from admission. No routine record grants execution permission. */
  readonly executionAvailable: false;
}
