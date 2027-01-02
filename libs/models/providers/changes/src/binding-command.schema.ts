/** @file Check a request to choose a model, pause a choice or set a chat default. */
import { z } from 'zod';

import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Name what an administrator can do with a model choice. */
export const BindingAction = {
  /** Use this model for an assistant or for the whole installation. */
  Select: 'select',
  /** Use this model for every new chat. */
  SelectChatDefault: 'select_chat_default',
  /** Stop using the current choice without choosing another. */
  Pause: 'pause',
} as const;

const integer = z.int();
const sequence = integer.nonnegative();

const positions = {
  commandId: recordIdSchema,
  expectedProviderSequence: sequence,
  expectedRevision: z.int().positive(),
  expectedSourceRevision: z.int().positive().optional(),
  expectedBindingSequence: sequence,
};

const identity = {
  kind: z.enum(['assistant', 'silo_default']),
  dependantId: recordIdSchema,
  task: z.literal('chat_turn'),
};

const common = { ...positions, ...identity };

const selection = { ...positions, model: providerModelIdSchema };

const select = { ...selection, ...identity, action: z.literal(BindingAction.Select) };

const selectChatDefault = { ...selection, action: z.literal(BindingAction.SelectChatDefault) };

const pause = { ...common, action: z.literal(BindingAction.Pause) };

/** Accept a choice, a pause or a new chat default, with the positions the administrator saw. */
export const commandSchema = z.discriminatedUnion('action', [
  z.strictObject(select), z.strictObject(pause), z.strictObject(selectChatDefault),
]);
