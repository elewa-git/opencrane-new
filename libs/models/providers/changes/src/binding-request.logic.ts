/**
 * @file
 * Compare a request to change a model choice with what was saved.
 *
 * A lost reply can lead to the same request arriving twice. The comparison returns the first result
 * only when both requests ask for the same thing.
 */
import { providerBindingSchema } from '@opencrane/events-models-providers';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ProviderConflict } from '@opencrane/models-providers-registry';
import { ProviderEventType, ProviderBindingState } from '@opencrane/events-models-providers/choices';
import { PrincipalKind } from '@opencrane/events-envelope';

import type { BindingPayload } from './models/provider-choice.model.ts';
import type { BindingInput } from './models/binding-input.model.ts';
import { BindingAction } from './binding-command.schema.ts';

/** Explain a paused choice to the people whose assistants used it. */
const pausedByAdministrator = 'Paused by an administrator';

/** Validate the fields of a saved binding before comparing choices. */
export function parseBinding(row: StoredEvent): BindingPayload
{
  if (row.event.type !== ProviderEventType.ModelBindingSet) {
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
    event.commandId !== commandId || event.principal?.kind !== PrincipalKind.Human ||
    recorded.changedBy !== event.principal.id || event.principal.id !== payload.changedBy ||
    !sameBinding(recorded, payload)) {
    throw new ProviderConflict();
  }
}

/** Keep the previous model when pausing a binding. */
export function bindingPayload(input: BindingInput, providerId: string, memberId: string,
  previous: BindingPayload | undefined, hasSourceRevision: boolean)
{
  const model = input.action === BindingAction.Pause ? previous?.model : input.model;
  const payload = {
    providerId, revision: input.expectedRevision, changedBy: memberId,
    kind: input.kind, dependantId: input.dependantId, task: input.task,
    previousBindingSequence: input.expectedBindingSequence,
    expectedProviderSequence: input.expectedProviderSequence,
    ...(hasSourceRevision ? { sourceRevision: input.expectedSourceRevision } : {}),
    state: input.action === BindingAction.Pause
      ? ProviderBindingState.Paused : ProviderBindingState.Active,
    model,
    ...(input.action === BindingAction.Pause ? { reason: pausedByAdministrator } : {}),
  };
  return providerBindingSchema.parse(payload);
}
