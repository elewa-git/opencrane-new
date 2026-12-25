/** @file Check answers that Web can display again after a member leaves the welcome survey. */

import { z } from 'zod';

import {
  ReplyLength, SuggestedTask, SurveySaveStatus, SurveyStep, SurveyTone,
} from './choices.ts';

/** Keep a skipped optional answer distinct from an absent field. */
const text = z.string();
const nullableText = text.nullable();

/** Restore a preferred name even when the member left pronouns blank. */
export const savedName = z.object({
  step: z.literal(SurveyStep.Name),
  preferredName: z.string(), pronouns: nullableText,
});

/** Read the work description and the groups the member selected. */
export const savedWork = z.object({
  step: z.literal(SurveyStep.Work),
  workDescription: z.string(), groupIds: z.array(z.string()),
});

/** Restore the tone, answer length and citation choices the form recognises. */
export const savedStyle = z.object({
  step: z.literal(SurveyStep.Style),
  tone: z.enum([SurveyTone.Direct, SurveyTone.Warm, SurveyTone.Formal]),
  length: z.enum([ReplyLength.Brief, ReplyLength.Detailed]), citations: z.boolean(),
});
/** Accept only tasks offered by the welcome form. */
const taskChoice = z.enum([
  SuggestedTask.Draft, SuggestedTask.Compare, SuggestedTask.Summarise,
]);
/** Read the selected tasks and an optional task the member wrote. */
export const savedTasks = z.object({
  step: z.literal(SurveyStep.Tasks),
  tasks: z.array(taskChoice), ownTask: nullableText,
});

/** Read the result of a save or a later check of the same command ID. */
export const surveyReceiptSchema = z.object({ status: z.string() });

/** Recognise a save whose result the server cannot yet confirm. */
export const unknownSurveyStatusSchema = z.object({
  status: z.literal(SurveySaveStatus.Unconfirmed),
});
