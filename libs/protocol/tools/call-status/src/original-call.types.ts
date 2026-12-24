/** @file Keep the participant's status reply in step with the checked public fields. */
import type { z } from 'zod';

import type { originalCallStatusSchema } from './original-call.ts';

/** Describe what the saved attempts and the original computer establish about a retry. */
export const CallRetry = {
  /** Enough evidence exists to request another decision. */
  Eligible: 'eligible',
  /** Missing or conflicting evidence means that retrying could repeat an action. */
  Unknown: 'unknown',
  /** The original approval or turn can no longer accept a retry. */
  Ended: 'ended',
} as const;

/** Describe the status of the original request and its saved attempts. */
export type OriginalCallStatus = z.infer<typeof originalCallStatusSchema>;
