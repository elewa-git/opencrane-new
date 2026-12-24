/** @file Describe the checked group Web uses in the directory and when selecting a payer. */
import type { z } from 'zod';

import type { groupRowSchema } from './groups.ts';

/** Describe one checked group and the access it explains. */
export type GroupRow = z.infer<typeof groupRowSchema>;
