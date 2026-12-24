import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { z } from 'zod';

const common = { commandId: idSchema, generation: z.int().positive(),
  expectedPosition: z.int().nonnegative(), scriptVersion: z.literal('welcome-v1') };
const start = z.strictObject({ ...common, operation: z.literal('start'),
  variant: z.enum(['assistant', 'no_assistant']), revision: z.int().positive().optional(),
  revisionId: idSchema.optional() });
const answer = z.strictObject({ ...common, operation: z.literal('answer'),
  welcomeId: idSchema, stepId: z.enum(['weekly_help', 'continue_to_workspace']),
  stepNumber: z.literal(1), answer: z.string().min(1) });
const inputSchema = z.discriminatedUnion('operation', [start, answer]);

export { start as welcomeStartSchema, answer as welcomeAnswerSchema,
  inputSchema as welcomeCommandSchema };
