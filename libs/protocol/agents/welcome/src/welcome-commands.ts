/** @file Check a request to open a welcome or answer the saved question. */

import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { z } from 'zod';

/** Pin the request to the survey version and script the member saw. */
const common = { commandId: idSchema, generation: z.int().positive(),
  expectedPosition: z.int().nonnegative(), scriptVersion: z.literal('welcome-v1') };
/** Check the script variant and the revision when an assistant is assigned. */
const start = z.strictObject({ ...common, operation: z.literal('start'),
  variant: z.enum(['assistant', 'no_assistant']), revision: z.int().positive().optional(),
  revisionId: idSchema.optional() });
/** Require an answer to the first question on the identified welcome. */
const answer = z.strictObject({ ...common, operation: z.literal('answer'),
  welcomeId: idSchema, stepId: z.enum(['weekly_help', 'continue_to_workspace']),
  stepNumber: z.literal(1), answer: z.string().min(1) });
/** Reject any fields outside the selected start or answer operation. */
const inputSchema = z.discriminatedUnion('operation', [start, answer]);

export { start as welcomeStartSchema, answer as welcomeAnswerSchema,
  inputSchema as welcomeCommandSchema };
