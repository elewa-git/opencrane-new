/** @file Check each model or tool server named in the initial grants for a shared assistant. */

import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';

import { AssistantGrantResource } from './kinds.ts';

const model = z.strictObject({
  resourceType: z.literal(AssistantGrantResource.Model),
  resourceId: providerModelIdSchema,
});
const server = z.strictObject({
  resourceType: z.literal(AssistantGrantResource.ToolServer),
  resourceId: recordIdSchema,
});

/** Accept model names with dots and keep the stricter record ID rule for tool servers. */
export const assistantGrantSchema = z.discriminatedUnion('resourceType', [model, server]);
