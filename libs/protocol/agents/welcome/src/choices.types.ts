/** @file Describe the saved assignment and expected result of a welcome chat. */

/** Use the assignment saved when this welcome began. */
export const WelcomeVariant = {
  /** Offer a question for the member’s personal assistant. */
  Assistant: 'assistant',
  /** Complete the welcome with the saved acknowledgement. */
  WithoutAssistant: 'no_assistant',
} as const;

/** Allow only the two welcome variants offered by Server. */
export type WelcomeVariant = typeof WelcomeVariant[keyof typeof WelcomeVariant];

/** Check that the receipt confirms the operation sent for this question. */
export const WelcomeEvent = {
  /** Confirm that Server opened the welcome. */
  Started: 'onboarding.welcome_started',
  /** Confirm the answer before checking completion. */
  Answered: 'onboarding.welcome_answer_recorded',
} as const;
