/** @file Check changes to a member’s private survey and persona before reading their history. */

import { z } from 'zod';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { surveyAnswersSchema } from '@opencrane/events-agents-onboarding';
import { revisionModeSchema } from '@opencrane/events-agents-onboarding/choices';

import { SurveyOperation } from './choices.ts';

/** Keep generations and revisions positive while allowing the first write at position zero. */
const integer = z.int();
const version = integer.positive();
const position = integer.nonnegative();

/** Tie each change to the version of the survey the member saw. */
const common = {
  commandId: idSchema,
  generation: version,
  expectedPosition: position,
};

/** Validate a new answer against the same rules used when saving its event. */
const save = z.strictObject({
  ...common,
  operation: z.literal(SurveyOperation.SaveAnswer),
  answers: surveyAnswersSchema,
});

/** Start another survey generation from the expected position. */
const restart = z.strictObject({ ...common, operation: z.literal(SurveyOperation.Restart) });

/** Leave the remaining questions without submitting an answer. */
const skip = z.strictObject({ ...common, operation: z.literal(SurveyOperation.Skip) });

/** Allow a draft request with no replacement text. */
const text = z.string();
const replacement = text.optional();

/** Request a fresh draft or supply replacement text for the persona. */
const revise = z.strictObject({
  ...common,
  operation: z.literal(SurveyOperation.Revise),
  mode: revisionModeSchema,
  replacement,
});

/** Identify the exact revision the member has reviewed. */
const approve = z.strictObject({
  ...common,
  operation: z.literal(SurveyOperation.Approve),
  revision: version,
  revisionId: idSchema,
});

/** Reject extra fields and select the required fields by operation. */
const commandSchema = z.discriminatedUnion('operation', [save, restart, skip, revise, approve]);

export { commandSchema as surveyCommandSchema, revise as personaReviseCommandSchema };
