/** @file Restrict the setup destination after sign-in to pages Web can open. */

import { z } from 'zod';

/** Only accept a page the browser knows how to open after sign-in. */
export const onboardingEntrySchema = z.object({
  next: z.enum(['survey', 'persona', 'welcome', 'workspace']),
});
