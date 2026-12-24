/** @file Name the saved welcome states and the setup pages Web can open after sign-in. */

import { z } from 'zod';

/** Identify which welcome record Server has returned. */
export const WelcomeStatus = {
  /** Read the assignment and any missing survey or review steps. */
  NotStarted: 'not_started',
  /** Resume the saved question without starting a second welcome. */
  Active: 'welcome_active',
  /** Wait for Server to record completion after an answer. */
  Pending: 'completion_pending',
  /** Display the saved completion without a composer. */
  Completed: 'completed',
} as const;

/** Only accept a page the browser knows how to open after sign-in. */
export const onboardingEntrySchema = z.object({
  next: z.enum(['survey', 'persona', 'welcome', 'workspace']),
});
