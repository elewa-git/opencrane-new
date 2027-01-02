/**
 * @file Work out what one provider event changes.
 *
 * The saved provider list and the Models commands both use these rules. They need no database, so
 * a command can replay the events itself and reach the same answer as the list.
 */
import { z } from 'zod';

import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  administratorPause, providerDrainSchema, providerKeySchema, providerModelsSchema,
  providerResultSchema, providerRetiredSchema,
} from '@opencrane/events-models-providers';
import {
  ProviderBindingState, ProviderCheckKind, ProviderCheckOutcome, ProviderEventType,
  providerServiceSchema,
} from '@opencrane/events-models-providers/choices';
import { unconfirmedProviderCheck } from '@opencrane/protocol-models-providers/settings';
import { parseEventByType } from '@opencrane/events/parse';

import type { ProviderFact } from './models/provider-fact.model.ts';
import type { ProviderState } from './models/provider-state.model.ts';

/** Describe a saved setting that does not represent a provider check. */
const recordedChange = 'recorded';

/** Use the same fields for a pending check and its eventual result. */
const checkFields = providerResultSchema.shape;

/** Preserve the spelling and whitespace of the validated name during replay. */
const savedName = z.string();

/** Identify binding changes that leave the current key and model selection in place. */
const routingTypes = new Set<string>([
  ProviderEventType.ModelBindingSet,
  ProviderEventType.ManagedCallsEnabled,
  ProviderEventType.ManagedCallsDrainSet,
]);

/** Apply the next event. Throw when it cannot follow the facts already recorded. */
export function applyProvider(state: ProviderState | undefined,
  event: EventEnvelope, position: number): ProviderState
{
  if (!parseEventByType(event).success) {
    throw new Error('Invalid provider event');
  }
  const data = event.data;
  const providerId = providerKeySchema.shape.providerId.parse(data['providerId']);
  requireProviderSubject(event, providerId);
  const revision = providerKeySchema.shape.revision.parse(data['revision']);
  if (event.type === ProviderEventType.Created) {
    if (state || revision !== 1) {
      throw new Error('Invalid provider creation');
    }
    return { providerId, provider: providerServiceSchema.parse(data['provider']),
      name: savedName.parse(data['name']), revision, position, enabledModels: [] };
  }
  if (!state || state.providerId !== providerId) {
    throw new Error('Missing provider');
  }
  requireOpenForChange(state, event);
  if (event.type === ProviderEventType.Retired) {
    return retireProvider(state, event, revision, position);
  }
  if (applyRoutingChange(state, event, revision, position)) {
    return state;
  }
  const fact: ProviderFact = {
    changeId: event.id, time: event.time, revision, outcome: changeOutcome(event),
  };
  if (event.type === ProviderEventType.KeySaved ||
      event.type === ProviderEventType.ModelsSelected) {
    if (revision !== state.revision + 1) {
      throw new Error('Invalid configuration revision');
    }
    state.revision = revision;
    if (event.type === ProviderEventType.KeySaved) {
      state.reachable = undefined;
      state.modelAnswer = undefined;
      state.lastReachable = undefined;
      state.lastModelAnswer = undefined;
      state.secretRef = providerKeySchema.shape.secretRef.parse(data['secretRef']);
      state.saved = fact;
    } else {
      state.enabledModels = providerModelsSchema.shape.models.parse(data['models']);
      state.modelsChanged = fact;
    }
  } else {
    applyVerification(state, data, fact);
  }
  state.position = position;
  return state;
}

/** Keep an unfinished attempt separate from a completed check and a setting change. */
function changeOutcome(event: EventEnvelope)
{
  if (event.type === ProviderEventType.VerificationRecorded)
    return checkFields.outcome.parse(event.data['outcome']);
  if (event.type === ProviderEventType.VerificationRequested ||
      event.type === ProviderEventType.VerificationDispatched) {
    return unconfirmedProviderCheck;
  }
  return recordedChange;
}

/** Refuse changes after retirement, but still accept the result of a check already running. */
function requireOpenForChange(state: ProviderState, event: EventEnvelope)
{
  if (state.retired && event.type !== ProviderEventType.VerificationRecorded) {
    throw new Error('Retired provider cannot change');
  }
}

/** Keep the replacement choices with the retirement so they can be shown together. */
function retireProvider(state: ProviderState, event: EventEnvelope,
  revision: number, position: number)
{
  const retirement = providerRetiredSchema.parse(event.data);
  if (revision !== state.revision) {
    throw new Error('Invalid retirement revision');
  }
  state.retired = { changeId: event.id, time: event.time, revision,
    outcome: recordedChange, choices: retirement.choices };
  state.position = position;
  return state;
}

/** Require each event on its own provider stream. Turning calls on belongs to the budget stream. */
function requireProviderSubject(event: EventEnvelope, providerId: string)
{
  let expectedSubject = `provider-${providerId}`;
  if (event.type === ProviderEventType.ManagedCallsEnabled) {
    expectedSubject = `budget-${event.silo}`;
  }
  if (event.subject !== expectedSubject) {
    throw new Error('Provider subject mismatch');
  }
}

/** Record a connection or model check without letting an old key look healthy. */
function applyVerification(state: ProviderState, data: EventEnvelope['data'],
  fact: ProviderFact)
{
  fact.attemptId = checkFields.attemptId.parse(data['attemptId']);
  const kind = checkFields.kind.parse(data['kind']);
  const current = kind === ProviderCheckKind.Reachability ? state.reachable : state.modelAnswer;
  // A late result can complete the same attempt after model selection.
  // Rotation or a newer attempt prevents old evidence from replacing current-key facts.
  if (fact.revision < state.revision && current?.attemptId !== fact.attemptId) {
    return;
  }
  if (fact.revision > state.revision) {
    throw new Error('Future verification revision');
  }
  fact.model = checkFields.model.parse(data['model']);
  fact.reservationId = checkFields.reservationId.parse(data['reservationId']);
  fact.reservedCents = checkFields.reservedCents.parse(data['reservedCents']);
  fact.settledCents = checkFields.settledCents.parse(data['settledCents']);
  if (kind === ProviderCheckKind.Reachability) {
    state.reachable = fact;
  } else {
    state.modelAnswer = fact;
  }
  if (fact.outcome === ProviderCheckOutcome.Pass) {
    if (kind === ProviderCheckKind.Reachability) {
      state.lastReachable = fact;
    } else {
      state.lastModelAnswer = fact;
    }
  }
}

/** Apply changes to where calls go. Return false when the event is about something else. */
function applyRoutingChange(state: ProviderState, event: EventEnvelope, revision: number,
  position: number)
{
  const type = event.type;
  if (!routingTypes.has(type)) {
    return false;
  }
  if (revision !== state.revision) {
    throw new Error('Invalid binding configuration revision');
  }
  if (type === ProviderEventType.ManagedCallsEnabled) {
    state.managedCallsEnabled = true;
    state.managedCallsDraining = false;
    // Keep the provider position on its own stream for later configuration commands.
    return true;
  }
  if (type === ProviderEventType.ManagedCallsDrainSet) {
    const data = providerDrainSchema.parse(event.data);
    state.managedCallsDraining = data.draining;
  }
  state.position = position;
  return true;
}

/** Build the model choice that replaces one from a retired provider. */
export function retirementBinding(retirement: z.infer<typeof providerRetiredSchema>,
  choice: z.infer<typeof providerRetiredSchema>['choices'][number], position: number)
{
  const next = choice.next;
  const active = next.state === ProviderBindingState.Active;
  const providerId = active ? next.providerId : choice.old.providerId;
  const revision = active ? next.revision : retirement.revision;
  const reason = next.state === ProviderBindingState.Paused
    ? { reason: administratorPause } as const : {};
  return { providerId, revision, changedBy: retirement.changedBy,
    kind: choice.kind, dependantId: choice.dependantId, task: choice.task,
    expectedProviderSequence: retirement.expectedProviderSequence,
    previousBindingSequence: choice.old.bindingSequence, state: next.state,
    model: next.model, position, ...reason };
}
