/** @file Check the saved chat default and the command that enables managed provider calls. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

const commandPosition = z.int();
const expectedSequence = commandPosition.nonnegative();

/** Bind the command to the provider revision and pause the administrator reviewed. */
export const providerSwitchOnCommandSchema = z.strictObject({
  commandId: recordIdSchema,
  expectedRevision: commandPosition.positive(),
  expectedProviderSequence: expectedSequence,
  expectedDrainSequence: expectedSequence,
});

const numberSchema = z.number();
const integerSchema = numberSchema.int();
const sequenceSchema = integerSchema.nonnegative();
const positiveIntegerSchema = integerSchema.positive();

/** Identify the provider revision and pause shown before a switch to managed calls. */
export const providerDrainStatusSchema = z.object({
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

/** Read the saved chat default, including a connection that has no default yet. */
export const providerChatBindingsSchema = z.object({
  expectedProviderSequence: sequenceSchema,
  chatDefault: chatDefaultSchema.nullable(),
});
