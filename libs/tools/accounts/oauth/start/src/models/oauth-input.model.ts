/** @file Describe a checked sign-in request and its session. */
import type { z } from 'zod';

import type { sessionSchema, inputSchema } from '../oauth-request.schema.ts';

/** Session details after they have been checked. */
export type Session = z.infer<typeof sessionSchema>;

/** Account details after they have been checked. */
export type Input = z.infer<typeof inputSchema>;
