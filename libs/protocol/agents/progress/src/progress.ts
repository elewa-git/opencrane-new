/** @file Restore a member’s saved survey in step order. */

import { z } from 'zod';
import { savedName, savedStyle, savedTasks, savedWork } from '@opencrane/protocol-agents-survey';
import { SurveyStep, surveyStepCount } from '@opencrane/protocol-agents-survey/choices';

import { SetupPage, WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';

/** Distinguish survey and review from the states of the welcome conversation. */
export const OnboardingState = {
  ...WelcomeStatus,
  /** Collect the next answer or correct a previously saved step. */
  Survey: SetupPage.Survey,
  /** Wait for the member to review the current persona. */
  Review: 'review',
} as const;

const integer = z.int();
const positiveStep = integer.min(SurveyStep.Name);
const stepNumber = positiveStep.max(surveyStepCount);
const stepIdentity = z.object({ step: stepNumber });
const summaryStep = z.object({ answers: stepIdentity });
const recognised = z.discriminatedUnion('step', [savedName, savedWork, savedStyle, savedTasks]);

// Keep the position of an unreadable answer so the person can correct that step.
const savedStep = z.object({
  time: z.iso.datetime(),
  answers: z.union([recognised, stepIdentity]),
});

/** A repeated step must never count as completion of a later step. */
function inSurveyOrder(steps: z.infer<typeof summaryStep>[]): boolean
{
  for (const [index, entry] of steps.entries())
  {
    if (entry.answers.step !== index + SurveyStep.Name)
      return false;
  }
  return true;
}

const number = z.number();
const whole = number.int();
const generation = whole.positive();
const position = whole.nonnegative();
const stepNumbers = z.array(summaryStep);
const savedSteps = z.array(savedStep);
const actions = z.array(z.string());

/** Check step order for persona review and welcome without exposing private answers. */
export const surveySummarySchema = z.object({
  generation,
  position,
  steps: stepNumbers.refine(inSurveyOrder),
});

/** Read the state and next step even when a saved answer needs correcting. */
const progressSchema = z.object({
  state: z.enum([
    OnboardingState.NotStarted,
    OnboardingState.Survey,
    OnboardingState.Review,
    OnboardingState.Active,
    OnboardingState.Pending,
    OnboardingState.Completed,
  ]),
  allowedActions: actions.optional(),
  survey: z.object({
    generation,
    position,
    nextStep: stepNumber.nullable(),
    steps: savedSteps.refine(inSurveyOrder),
  }),
});

export { progressSchema };
