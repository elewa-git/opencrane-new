/** @file Check how a model is used and which assistants appear in its usage report. */
import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';

/** Identify the target of a model choice and count the assistants using it. */
const bindingSchema = z.object({ kind: z.enum(['assistant', 'silo_default']),
  dependantId: z.string(), task: z.string(), state: z.enum(['active', 'paused']),
  model: z.string(), assistantCount: z.number().int().nonnegative() }).catchall(messageJsonSchema);
/** Read the complete list of model choices returned for one connection. */
const bindingsSchema = z.object({ rows: z.array(bindingSchema) });
/** Keep each assistant ID with its optional display name and any additional JSON fields. */
const assistantsSchema = z.object({ rows: z.array(z.object({ assistantId: z.string(),
  name: z.string().optional() }).catchall(messageJsonSchema)) });

export {
  assistantsSchema as modelAssistantsSchema,
  bindingSchema as modelBindingSchema,
  bindingsSchema as modelBindingsSchema,
};
