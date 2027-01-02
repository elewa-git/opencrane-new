/** @file Share the checked child request with Server and the workers that recover it. */
import type { z } from 'zod';

import type { childRequestedDataSchema } from './child-request.ts';

/** Describe the saved choices that all attempts to start the child must preserve. */
export type ChildRequest = z.infer<typeof childRequestedDataSchema>;
