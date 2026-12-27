/**
 * @file Work out what one provider event changes.
 *
 * The saved provider list and the Models commands both use these rules. They need no database, so
 * a command can replay the events itself and reach the same answer as the list.
 */
import { z } from 'zod';

import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { providerDrainSchema, providerRetiredSchema } from '@opencrane/events-models-providers';
import { parseEventByType } from '@opencrane/events/parse';

import type { ProviderFact } from './models/provider-fact.model.ts';
import type { ProviderState } from './models/provider-state.model.ts';

/** Apply the next event. Throw when it cannot follow the facts already recorded. */
export function applyProvider(state: ProviderState | undefined,
  event: EventEnvelope, position: number): ProviderState {
  if (!parseEventByType(event).success) {
    throw new Error('Invalid provider event');
  }
  const data = z.record(z.string(), z.unknown()).parse(event.data);
  const providerId = z.string().parse(data['providerId']);
  requireProviderSubject(event, providerId);
  const revision = z.int().positive().parse(data['revision']);
  if (event.type === 'provider.created') {
    if (state || revision !== 1) {
      throw new Error('Invalid provider creation');
    }
    return { providerId, provider: z.enum(['openai', 'anthropic']).parse(data['provider']),
      name: z.string().parse(data['name']), revision, position, enabledModels: [] };
  }
  if (!state || state.providerId !== providerId) {
    throw new Error('Missing provider');
  }
  requireOpenForChange(state, event);
  if (event.type === 'provider.retired') {
    return retireProvider(state, event, revision, position);
  }
  if (applyRoutingChange(state, event, revision, position)) {
    return state;
  }
  const fact: ProviderFact = { changeId: event.id, time: event.time, revision,
    outcome: z.string().optional().parse(data['outcome']) ??
      (event.type.startsWith('provider.verification_') ? 'outcome_unknown' : 'recorded') };
  if (event.type === 'provider.key_saved' || event.type === 'provider.models_selected') {
    if (revision !== state.revision + 1) {
      throw new Error('Invalid configuration revision');
    }
    state.revision = revision;
    if (event.type === 'provider.key_saved') {
      state.reachable = undefined;
      state.modelAnswer = undefined;
      state.lastReachable = undefined;
      state.lastModelAnswer = undefined;
      state.secretRef = z.string().parse(data['secretRef']);
      state.saved = fact;
    } else {
      state.enabledModels = z.array(z.string()).parse(data['models']);
      state.modelsChanged = fact;
    }
  } else {
    applyVerification(state, data, fact);
  }
  state.position = position;
  return state;
}
/** Refuse changes after retirement, but still accept the result of a check already running. */
function requireOpenForChange(state: ProviderState, event: EventEnvelope) {
  if (state.retired && event.type !== 'provider.verification_recorded') {
    throw new Error('Retired provider cannot change');
  }
}
/** Keep the replacement choices with the retirement so they can be shown together. */
function retireProvider(state: ProviderState, event: EventEnvelope,
  revision: number, position: number) {
  const retirement = providerRetiredSchema.parse(event.data);
  if (revision !== state.revision) {
    throw new Error('Invalid retirement revision');
  }
  state.retired = { changeId: event.id, time: event.time, revision,
    outcome: 'recorded', choices: retirement.choices };
  state.position = position;
  return state;
}
/** Require each event on its own provider stream. Turning calls on belongs to the budget stream. */
function requireProviderSubject(event: EventEnvelope, providerId: string) {
  let expectedSubject = `provider-${providerId}`;
  if (event.type === 'provider.managed_calls_enabled') {
    expectedSubject = `budget-${event.silo}`;
  }
  if (event.subject !== expectedSubject) {
    throw new Error('Provider subject mismatch');
  }
}
/** Record a connection or model check without letting an old key look healthy. */
function applyVerification(state: ProviderState, data: Record<string, unknown>,
  fact: ProviderFact) {
  fact.attemptId = z.string().optional().parse(data['attemptId']);
  const kind = z.enum(['reachability', 'model']).parse(data['kind']);
  const current = kind === 'reachability' ? state.reachable : state.modelAnswer;
  // A late result can complete the same attempt after model selection.
  // Rotation or a newer attempt prevents old evidence from replacing current-key facts.
  if (fact.revision < state.revision && current?.attemptId !== fact.attemptId) {
    return;
  }
  if (fact.revision > state.revision) {
    throw new Error('Future verification revision');
  }
  fact.model = z.string().optional().parse(data['model']);
  fact.reservationId = z.string().optional().parse(data['reservationId']);
  fact.reservedCents = z.int().optional().parse(data['reservedCents']);
  fact.settledCents = z.int().optional().parse(data['settledCents']);
  if (kind === 'reachability') {
    state.reachable = fact;
  } else {
    state.modelAnswer = fact;
  }
  if (fact.outcome === 'pass') {
    if (kind === 'reachability') {
      state.lastReachable = fact;
    } else {
      state.lastModelAnswer = fact;
    }
  }
}
/** Apply changes to where calls go. Return false when the event is about something else. */
function applyRoutingChange(state: ProviderState, event: EventEnvelope, revision: number,
  position: number) {
  const type = event.type;
  const routingTypes = ['provider.model_binding_set', 'provider.managed_calls_enabled',
    'provider.managed_calls_drain_set'];
  if (!routingTypes.includes(type)) {
    return false;
  }
  if (revision !== state.revision) {
    throw new Error('Invalid binding configuration revision');
  }
  if (type === 'provider.managed_calls_enabled') {
    state.managedCallsEnabled = true;
    state.managedCallsDraining = false;
    // Keep the provider position on its own stream for later configuration commands.
    return true;
  }
  if (type === 'provider.managed_calls_drain_set') {
    const data = providerDrainSchema.parse(event.data);
    state.managedCallsDraining = data.draining;
  }
  state.position = position;
  return true;
}
/** Build the model choice that replaces one from a retired provider. */
export function retirementBinding(retirement: z.infer<typeof providerRetiredSchema>,
  choice: z.infer<typeof providerRetiredSchema>['choices'][number], position: number) {
  const next = choice.next;
  const providerId = next.state === 'active' ? next.providerId : choice.old.providerId;
  const revision = next.state === 'active' ? next.revision : retirement.revision;
  const reason = next.state === 'paused'
    ? { reason: 'Paused by an administrator' as const } : {};
  return { providerId, revision, changedBy: retirement.changedBy,
    kind: choice.kind, dependantId: choice.dependantId, task: choice.task,
    expectedProviderSequence: retirement.expectedProviderSequence,
    previousBindingSequence: choice.old.bindingSequence, state: next.state,
    model: next.model, position, ...reason };
}
