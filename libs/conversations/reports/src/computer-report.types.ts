/** @file Give Server the complete report type derived from the Computer bridge validator. */

import type { z } from 'zod';
import type {
  turnExecutionModeSchema, turnSharingClassSchema,
} from '@opencrane/events-conversations-turns/fields';
import type { reportSchema } from './computer-report.schema.ts';

/** A Computer report after the full check for its operation. */
export type ComputerReport = z.infer<typeof reportSchema>;

/** Fields the writer adds to the turn and conversation IDs for a verified start. */
export type TurnStartDetails = {
  /** Use the assistant from the connection after checking the turn. */
  assistantId: string;
  /** Keep the thread when the Computer has opened one. */
  threadId?: string;
  /** Record the restrictions selected for this turn when available. */
  executionMode?: z.infer<typeof turnExecutionModeSchema>;
  /** Record the restriction to shared material when the Computer supplies it. */
  sharingClass?: z.infer<typeof turnSharingClassSchema>;
};
