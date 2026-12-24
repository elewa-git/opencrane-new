/** @file Check answers that Web can display again after a member leaves the welcome survey. */

import { z } from 'zod';

/** Keep a skipped optional answer distinct from an absent field. */
const text = z.string();
const nullableText = text.nullable();

/** Restore a preferred name even when the member left pronouns blank. */
export const savedName = z.object({
  step: z.literal(1), preferredName: z.string(), pronouns: nullableText,
});

/** Read the work description and the groups the member selected. */
export const savedWork = z.object({
  step: z.literal(2), workDescription: z.string(), groupIds: z.array(z.string()),
});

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
  step: z.literal(4), tasks: z.array(taskChoice), ownTask: nullableText,
});

/** Read the result of a save or a later check of the same command ID. */
export const surveyReceiptSchema = z.object({ status: z.string() });

/** Recognise a save whose result the server cannot yet confirm. */
export const unknownSurveyStatusSchema = z.object({ status: z.literal('unknown') });
