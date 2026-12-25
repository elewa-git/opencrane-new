/** @file Check how a model is used and which assistants appear in its usage report. */
import { z } from 'zod';

import {
  providerBindingStateSchema, providerBindingTargetSchema,
} from '@opencrane/events-models-providers/choices';
import { messageJsonSchema } from '@opencrane/protocol-json';

const text = z.string();
const number = z.number();
const integer = number.int();
const binding = z.object({
  kind: providerBindingTargetSchema,
  dependantId: text,
  task: text,
  state: providerBindingStateSchema,
  model: text,
  assistantCount: integer.nonnegative(),
});

/** Identify the target of a model choice and count the assistants using it. */
export const modelBindingSchema = binding.catchall(messageJsonSchema);

/** Read the complete list of model choices returned for one connection. */
export const modelBindingsSchema = z.object({ rows: z.array(modelBindingSchema) });

const assistant = z.object({ assistantId: text, name: text.optional() });
const assistantRow = assistant.catchall(messageJsonSchema);

/** Keep each assistant ID with its optional display name and any additional JSON fields. */
export const modelAssistantsSchema = z.object({ rows: z.array(assistantRow) });
