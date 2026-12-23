import { z } from 'zod';

const bindingSchema = z.object({ kind: z.enum(['assistant', 'silo_default']),
  dependantId: z.string(), task: z.string(), state: z.enum(['active', 'paused']),
  model: z.string(), assistantCount: z.number().int().nonnegative() }).passthrough();
const bindingsSchema = z.object({ rows: z.array(bindingSchema) });
const assistantsSchema = z.object({ rows: z.array(z.object({ assistantId: z.string(),
  name: z.string().optional() }).passthrough()) });

export {
  assistantsSchema as modelAssistantsSchema,
  bindingSchema as modelBindingSchema,
  bindingsSchema as modelBindingsSchema,
};
