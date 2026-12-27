/**
 * @file
 * Read a request to change a model choice and compare it with what was saved.
 *
 * A lost reply can lead to the same request arriving twice. The comparison returns the first result
 * only when both requests ask for the same thing.
 */
import { z } from 'zod';

import { providerBindingSchema } from '@opencrane/events-models-providers';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ProviderConflict } from '@opencrane/models-providers-registry';

import type { BindingIdentity, BindingPayload } from './models/provider-choice.model.ts';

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

const select = { ...selection, ...identity, action: z.literal('select') };

const selectChatDefault = { ...selection, action: z.literal('select_chat_default') };

const pause = { ...common, action: z.literal('pause') };

/** Accept a choice, a pause or a new chat default, with the positions the administrator saw. */
export const commandSchema = z.discriminatedUnion('action', [
  z.strictObject(select), z.strictObject(pause), z.strictObject(selectChatDefault),
]);

/** Hold a checked request with the assistant or installation it applies to. */
export type BindingInput = z.infer<typeof commandSchema> & BindingIdentity;

/** Validate the fields of a saved binding before comparing choices. */
export function parseBinding(row: StoredEvent): BindingPayload
{
  if (row.event.type !== 'provider.model_binding_set') {
    throw new ProviderConflict();
  }
  const parsed = providerBindingSchema.safeParse(row.event.data);
  if (!parsed.success) {
    throw new ProviderConflict();
  }
  return parsed.data;
}

/** Compare the choices recorded for the same binding request. */
function sameBinding(left: BindingPayload, right: BindingPayload): boolean {
  return left.providerId === right.providerId && left.revision === right.revision &&
    left.kind === right.kind &&
    left.dependantId === right.dependantId && left.task === right.task &&
    left.expectedProviderSequence === right.expectedProviderSequence &&
    left.previousBindingSequence === right.previousBindingSequence &&
    left.sourceRevision === right.sourceRevision && left.state === right.state &&
    left.model === right.model && left.reason === right.reason;
}

/** Confirm that the saved event matches the requested change. */
export function reconcileBinding(saved: StoredEvent, silo: string, commandId: string,
  recorded: BindingPayload, payload: BindingPayload)
{
  const event = saved.event;
  if (event.silo !== silo || event.subject !== `provider-${payload.providerId}` ||
    event.commandId !== commandId || event.principal?.kind !== 'human' ||
    recorded.changedBy !== event.principal.id || event.principal.id !== payload.changedBy ||
    !sameBinding(recorded, payload)) {
    throw new ProviderConflict();
  }
}

/** Keep the previous model when pausing a binding. */
export function bindingPayload(input: BindingInput, providerId: string, memberId: string,
  previous: BindingPayload | undefined, hasSourceRevision: boolean)
{
  const model = input.action === 'pause' ? previous?.model : input.model;
  const payload = {
    providerId, revision: input.expectedRevision, changedBy: memberId,
    kind: input.kind, dependantId: input.dependantId, task: input.task,
    previousBindingSequence: input.expectedBindingSequence,
    expectedProviderSequence: input.expectedProviderSequence,
    ...(hasSourceRevision ? { sourceRevision: input.expectedSourceRevision } : {}),
    state: input.action === 'pause' ? 'paused' : 'active', model,
    ...(input.action === 'pause' ? { reason: 'Paused by an administrator' } : {}),
  };
  return providerBindingSchema.parse(payload);
}
