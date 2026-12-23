import { z } from 'zod';

export const onboardingEntrySchema = z.object({
  next: z.enum(['survey', 'persona', 'welcome', 'workspace']),
});

const savedStep = z.object({
  time: z.iso.datetime(),
  answers: z.object({ step: z.number() }).passthrough(),
});

// Review and welcome count completed steps without reading private answers.
export const surveySummarySchema = z.object({
  generation: z.number().int().positive(), position: z.number().int().nonnegative(),
  steps: z.array(z.unknown()),
});

const progressSchema = z.object({
  state: z.enum(['not_started', 'survey', 'review', 'welcome_active',
    'completion_pending', 'completed']),
  allowedActions: z.array(z.string()).optional(),
  survey: z.object({
    generation: z.number().int().positive(),
    position: z.number().int().nonnegative(),
    nextStep: z.number().int().min(1).max(4).nullable(),
    steps: z.array(savedStep),
  }),
});
type Progress = z.infer<typeof progressSchema>;

export { progressSchema, type Progress };
