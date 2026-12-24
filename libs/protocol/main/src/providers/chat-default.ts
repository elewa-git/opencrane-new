import { z } from 'zod';
import { recordIdSchema as providerIdSchema } from '@opencrane/events-fields/ids';

/** Bind the command to the provider revision and pause the administrator reviewed. */
export const providerSwitchOnCommandSchema = z.object({
  commandId: providerIdSchema, expectedRevision: z.int().positive(),
  expectedProviderSequence: z.int().nonnegative(), expectedDrainSequence: z.int().nonnegative(),
}).strict();

const numberSchema = z.number();
const integerSchema = numberSchema.int();
const sequenceSchema = integerSchema.nonnegative();
const positiveIntegerSchema = integerSchema.positive();
const drainSchema = z.object({
  revision: sequenceSchema,
  sequence: sequenceSchema,
  expectedProviderSequence: sequenceSchema,
  draining: z.boolean(),
  enabled: z.boolean(),
});
const chatDefaultSchema = z.object({
  position: sequenceSchema,
  sourceRevision: positiveIntegerSchema.optional(),
});
const bindingsSchema = z.object({
  expectedProviderSequence: sequenceSchema,
  chatDefault: chatDefaultSchema.nullable(),
});

export {
  bindingsSchema as providerChatBindingsSchema,
  drainSchema as providerDrainStatusSchema,
};
