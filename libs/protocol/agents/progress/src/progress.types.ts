/** @file Restore the saved survey only from a checked progress reply. */

import type { z } from 'zod';
import type { progressSchema } from './progress.ts';

/** Use the checked survey to restore drafts for the current visit. */
export type Progress = z.infer<typeof progressSchema>;
