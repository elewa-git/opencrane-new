import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';

const bindingSchema = z.object({ kind: z.enum(['assistant', 'silo_default']),
  dependantId: z.string(), task: z.string(), state: z.enum(['active', 'paused']),
  model: z.string(), assistantCount: z.number().int().nonnegative() }).catchall(messageJsonSchema);
const bindingsSchema = z.object({ rows: z.array(bindingSchema) });
const assistantsSchema = z.object({ rows: z.array(z.object({ assistantId: z.string(),
  name: z.string().optional() }).catchall(messageJsonSchema)) });

export {
  assistantsSchema as modelAssistantsSchema,
  bindingSchema as modelBindingSchema,
  bindingsSchema as modelBindingsSchema,
};
