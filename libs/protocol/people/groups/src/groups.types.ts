/** @file Describe the checked group Web uses in the directory and when selecting a payer. */
import type { z } from 'zod';

import type { groupCommandSchema } from './group-command.ts';
import type { groupRowSchema } from './groups.ts';

/** Describe one checked group and the access it explains. */
export type GroupRow = z.infer<typeof groupRowSchema>;

/** Supply both the action and the target when asking People to check the change. */
export type GroupCommand = z.output<typeof groupCommandSchema>;
