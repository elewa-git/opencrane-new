/** @file Describe a checked request to change who owns the installation. */
import type { z } from 'zod';

import type { commandSchema } from '../ownership-request.schema.ts';

/** Carry a checked request to the code that records it. */
export type Command = z.infer<typeof commandSchema>;
