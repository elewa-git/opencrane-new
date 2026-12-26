/** @file Describe the saved assignment and expected result of a welcome chat. */

import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import { welcomeStartSchema } from './welcome-commands.ts';

const variants = welcomeStartSchema.shape.variant.enum;

/** Use the assignment saved when this welcome began. */
export const WelcomeVariant = {
  /** Offer a question for the member’s personal assistant. */
  Assistant: variants.assistant,
  /** Complete the welcome with the saved acknowledgement. */
  WithoutAssistant: variants.no_assistant,
} as const;

/** Allow only the two welcome variants offered by Server. */
export type WelcomeVariant = typeof WelcomeVariant[keyof typeof WelcomeVariant];

/** Check that the receipt confirms the operation sent for this question. */
export const WelcomeEvent = {
  /** Confirm that Server opened the welcome. */
  Started: OnboardingEventType.WelcomeStarted,
  /** Confirm the answer before checking completion. */
  Answered: OnboardingEventType.WelcomeAnswerRecorded,
  /** Confirm that the welcome moved into or out of the archive. */
  Archived: OnboardingEventType.WelcomeArchiveSet,
} as const;
