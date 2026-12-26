/** @file Check answers that Web can display again after a member leaves the welcome survey. */

import { z } from 'zod';

import {
  answerStep,
  replyLengthSchema,
  suggestedTaskSchema,
  toneSchema,
} from '@opencrane/events-agents-onboarding/choices';
import { SurveySaveStatus } from './choices.ts';

/** Keep a skipped optional answer distinct from an absent field. */
const text = z.string();
const nullableText = text.nullable();

/** Restore a preferred name even when the member left pronouns blank. */
export const savedName = z.object({
  step: answerStep.Name,
  preferredName: z.string(), pronouns: nullableText,
});

/** Read the work description and the groups the member selected. */
export const savedWork = z.object({
  step: answerStep.Work,
  workDescription: z.string(), groupIds: z.array(z.string()),
});

/** Restore the tone, answer length and citation choices the form recognises. */
export const savedStyle = z.object({
  step: answerStep.Style,
  tone: toneSchema,
  length: replyLengthSchema, citations: z.boolean(),
});

/** Read the selected tasks and an optional task the member wrote. */
export const savedTasks = z.object({
  step: answerStep.Tasks,
  tasks: z.array(suggestedTaskSchema), ownTask: nullableText,
});

/** Read the result of a save or a later check of the same command ID. */
export const surveyReceiptSchema = z.object({ status: z.string() });

/** Recognise a save whose result the server cannot yet confirm. */
export const unknownSurveyStatusSchema = z.object({
  status: z.literal(SurveySaveStatus.Unconfirmed),
});
