/** @file Keep the participant's status reply in step with the checked public fields. */
import type { z } from 'zod';

import type { originalCallStatusSchema } from './original-call.ts';

/** Describe the status of the original request and its saved attempts. */
export type OriginalCallStatus = z.infer<typeof originalCallStatusSchema>;
