/** @file Give Server the complete report type derived from the Computer bridge validator. */

import type { z } from 'zod';
import type { reportSchema } from './computer-report.schema.ts';

/** A Computer report after the full check for its operation. */
export type ComputerReport = z.infer<typeof reportSchema>;
