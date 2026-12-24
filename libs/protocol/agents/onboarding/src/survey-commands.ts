import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { surveyAnswersSchema } from '@opencrane/events/survey';
import { z } from 'zod';

const common = { commandId: idSchema, generation: z.int().positive(),
  expectedPosition: z.int().nonnegative() };
const save = z.strictObject({ ...common, operation: z.literal('save_step'),
  answers: surveyAnswersSchema });
const restart = z.strictObject({ ...common, operation: z.literal('restart') });
const skip = z.strictObject({ ...common, operation: z.literal('skip') });
const revise = z.strictObject({ ...common, operation: z.literal('revise'),
  mode: z.enum(['generate', 'replace']), replacement: z.string().optional() });
const approve = z.strictObject({ ...common, operation: z.literal('approve'),
  revision: z.int().positive(), revisionId: idSchema });
const commandSchema = z.discriminatedUnion('operation', [save, restart, skip, revise, approve]);

export { commandSchema as surveyCommandSchema, revise as personaReviseCommandSchema };
