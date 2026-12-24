/** @file Check changes to a member’s private survey and persona before reading their history. */

import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { surveyAnswersSchema } from '@opencrane/events/survey';
import { z } from 'zod';

/** Tie each change to the version of the survey the member saw. */
const common = { commandId: idSchema, generation: z.int().positive(),
  expectedPosition: z.int().nonnegative() };
/** Validate a new answer against the same rules used when saving its event. */
const save = z.strictObject({ ...common, operation: z.literal('save_step'),
  answers: surveyAnswersSchema });
/** Start another survey generation from the expected position. */
const restart = z.strictObject({ ...common, operation: z.literal('restart') });
/** Leave the remaining questions without submitting an answer. */
const skip = z.strictObject({ ...common, operation: z.literal('skip') });
/** Request a fresh draft or supply replacement text for the persona. */
const revise = z.strictObject({ ...common, operation: z.literal('revise'),
  mode: z.enum(['generate', 'replace']), replacement: z.string().optional() });
/** Identify the exact revision the member has reviewed. */
const approve = z.strictObject({ ...common, operation: z.literal('approve'),
  revision: z.int().positive(), revisionId: idSchema });
/** Reject extra fields and select the required fields by operation. */
const commandSchema = z.discriminatedUnion('operation', [save, restart, skip, revise, approve]);

export { commandSchema as surveyCommandSchema, revise as personaReviseCommandSchema };
