import { z } from 'zod';

export const savedName = z.object({
  step: z.literal(1), preferredName: z.string(), pronouns: z.string().nullable(),
});
export type NameAnswers = z.infer<typeof savedName>;

export const savedWork = z.object({
  step: z.literal(2), workDescription: z.string(), groupIds: z.array(z.string()),
});
export type WorkAnswers = z.infer<typeof savedWork>;

export const savedStyle = z.object({
  step: z.literal(3), tone: z.enum(['direct', 'warm', 'formal']),
  length: z.enum(['brief', 'detailed']), citations: z.boolean(),
});
const taskChoice = z.enum([
  'draft_documents', 'compare_supplier_proposals', 'summarise_meetings',
]);
export const savedTasks = z.object({
  step: z.literal(4), tasks: z.array(taskChoice), ownTask: z.string().nullable(),
});
export type StyleAnswers = z.infer<typeof savedStyle>;
export type TaskAnswers = z.infer<typeof savedTasks>;

type SurveyAnswers = NameAnswers | WorkAnswers | StyleAnswers | TaskAnswers;
type SurveyAction = { operation: 'skip' } | { operation: 'save_step'; answers: SurveyAnswers };
type SurveyCommand = SurveyAction & { commandId: string; generation: number;
  expectedPosition: number };

export type { SurveyAction, SurveyCommand };

export const surveyIdentitySchema = z.object({
  authenticated: z.boolean(),
  user: z.object({ name: z.string().optional() }).nullable(),
});

export const surveyReceiptSchema = z.object({ status: z.string() });

export const unknownSurveyStatusSchema = z.object({ status: z.literal('unknown') });
