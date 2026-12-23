import { z } from 'zod';
import { savedName, savedStyle, savedTasks, savedWork } from './survey.ts';

export const onboardingEntrySchema = z.object({
  next: z.enum(['survey', 'persona', 'welcome', 'workspace']),
});

const stepNumber = z.int().min(1).max(4);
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
    if (entry.answers.step !== index + 1)
      return false;
  }
  return true;
}

// Review and welcome count completed steps without reading private answers.
export const surveySummarySchema = z.object({
  generation: z.number().int().positive(), position: z.number().int().nonnegative(),
  steps: z.array(summaryStep).refine(inSurveyOrder),
});

const progressSchema = z.object({
  state: z.enum(['not_started', 'survey', 'review', 'welcome_active',
    'completion_pending', 'completed']),
  allowedActions: z.array(z.string()).optional(),
  survey: z.object({
    generation: z.number().int().positive(),
    position: z.number().int().nonnegative(),
    nextStep: stepNumber.nullable(),
    steps: z.array(savedStep).refine(inSurveyOrder),
  }),
});
type Progress = z.infer<typeof progressSchema>;

export { progressSchema, type Progress };
