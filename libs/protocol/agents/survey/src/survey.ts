/** @file Check answers that Web can display again after a member leaves the welcome survey. */

import { z } from 'zod';

/** Restore a preferred name even when the member left pronouns blank. */
export const savedName = z.object({
  step: z.literal(1), preferredName: z.string(), pronouns: z.string().nullable(),
});
/** Fields available to the name and pronoun form. */
export type NameAnswers = z.infer<typeof savedName>;

/** Read the work description and the groups the member selected. */
export const savedWork = z.object({
  step: z.literal(2), workDescription: z.string(), groupIds: z.array(z.string()),
});
/** Saved work details before Web checks the current group list. */
export type WorkAnswers = z.infer<typeof savedWork>;

/** Restore the tone, answer length and citation choices the form recognises. */
export const savedStyle = z.object({
  step: z.literal(3), tone: z.enum(['direct', 'warm', 'formal']),
  length: z.enum(['brief', 'detailed']), citations: z.boolean(),
});
/** Accept only tasks offered by the welcome form. */
const taskChoice = z.enum([
  'draft_documents', 'compare_supplier_proposals', 'summarise_meetings',
]);
/** Read the selected tasks and an optional task the member wrote. */
export const savedTasks = z.object({
  step: z.literal(4), tasks: z.array(taskChoice), ownTask: z.string().nullable(),
});
/** Saved writing preferences for the third step. */
export type StyleAnswers = z.infer<typeof savedStyle>;
/** Saved tasks for the last step. */
export type TaskAnswers = z.infer<typeof savedTasks>;

/** Associate each answer with its numbered step. */
type SurveyAnswers = NameAnswers | WorkAnswers | StyleAnswers | TaskAnswers;
/** Allow the form to skip the survey or submit one answer. */
type SurveyAction = {
  /** Leave the remaining answers blank. */
  operation: 'skip'
} | {
  /** Submit one step for the current survey. */
  operation: 'save_step';
  /** Include the step number and the fields for that step. */
  answers: SurveyAnswers
};
export type { SurveyAction };

/** Read the result of a save or a later check of the same command ID. */
export const surveyReceiptSchema = z.object({ status: z.string() });

/** Recognise a save whose result the server cannot yet confirm. */
export const unknownSurveyStatusSchema = z.object({ status: z.literal('unknown') });
