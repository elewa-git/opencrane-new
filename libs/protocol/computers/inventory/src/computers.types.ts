/** @file Describe the public rows supplied by Projections and the list returned by Server. */
import type { z } from 'zod';

import type { computerRowSchema, computersResponseSchema } from './computers.ts';

/** Describe one computer as an owner or admin may see it. */
export type ComputerRow = z.infer<typeof computerRowSchema>;
/** Describe the organisation list returned after an administrator access check. */
export type ComputersResponse = z.infer<typeof computersResponseSchema>;
