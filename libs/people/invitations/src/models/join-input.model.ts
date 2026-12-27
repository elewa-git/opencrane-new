/** @file Describe a checked request to accept an invitation. */
import type { z } from 'zod';

import type { joinInputSchema } from '../join-request.schema.ts';

/** Name the invitation being accepted and the name the person chose. */
export type JoinInput = z.infer<typeof joinInputSchema>;
