import type { z } from 'zod';
import type { reportSchema } from './computer-report.schema.ts';

/** A Computer report after the full check for its operation. */
export type ComputerReport = z.infer<typeof reportSchema>;
