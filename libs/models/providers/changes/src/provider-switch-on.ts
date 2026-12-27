import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { z } from 'zod';
import { providerSwitchOnCommandSchema } from '@opencrane/protocol-models-chat-default';
import { type ProviderSwitchOnCommand } from '@opencrane/protocol-models-chat-default/types';
import type { Binding } from '@opencrane/authz/client';
import {
  budgetCallDispatchAdmittedDataSchema,
  budgetReservedDataSchema,
} from '@opencrane/events-budgets-records/reservations';
import { budgetSettledDataSchema } from '@opencrane/events-budgets/settlements';
import {
  computerTurnStartedDataSchema,
  computerTurnClosedDataSchema,
} from '@opencrane/events-computers-turns';
import {
  providerBindingSchema,
  providerDrainSchema,
  providerRetiredSchema,
} from '@opencrane/events-models-providers';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyProvider, retirementBinding } from '@opencrane/projections-models-providers/state';
import type { ProviderState } from '@opencrane/projections-models-providers/models/provider-state';
import { models } from '@opencrane/models-pricing';
import { appendCheckedState } from '@opencrane/event-store-commands/append-checked-state';
import { ProviderConflict, ProviderRefused, providerAuthority, providerPermission,
  providerReceipt, reconcileProvider } from '@opencrane/models-providers-registry';

type Choice = z.infer<typeof providerBindingSchema> & { automatic: boolean };
type Configuration = {
  providers: Map<string, ProviderState>; creations: Map<string, StoredEvent>; ids: Set<string>;
  choices: Map<string, Choice>; draining: boolean; drainSequence: number;
};
/** Keep separate initial settings for each provider summary. */
function emptyConfiguration(): Configuration {
  return { providers: new Map<string, ProviderState>(), creations: new Map<string, StoredEvent>(), ids: new Set(), choices: new Map<string, Choice>(),
    draining: false, drainSequence: 0 };
}
/** Track the provider choices that switch-on would activate. */
function addConfiguration(summary: Configuration, row: StoredEvent) {
  const event = row.event;
  const changeIdentity = JSON.stringify([event.subject, event.commandId]);
  summary.ids.add(changeIdentity);
  const providerId = event.subject.slice('provider-'.length);
  const state = applyProvider(summary.providers.get(providerId), event, row.sequence);
  summary.providers.set(providerId, state);
  if (event.type === 'provider.created') {
    summary.creations.set(providerId, row);
  }
  if (event.type === 'provider.managed_calls_drain_set') {
    summary.draining = providerDrainSchema.parse(event.data).draining;
    summary.drainSequence = row.sequence;
  }
  if (event.type === 'provider.model_binding_set') {
    const data = providerBindingSchema.parse(event.data);
    const identity = JSON.stringify([data.kind, data.dependantId]);
    const choice = { ...data, automatic: event.commandId === 'system:seed-provider-default' };
    summary.choices.set(identity, choice);
  }
  if (event.type === 'provider.retired') {
    const retirement = providerRetiredSchema.parse(event.data);
    for (const reviewed of retirement.choices) {
      const identity = JSON.stringify([reviewed.kind, reviewed.dependantId]);
      const binding = retirementBinding(retirement, reviewed, row.sequence);
      summary.choices.set(identity, { ...binding, automatic: false });
    }
  }
}
const configuration: SummaryKind<Configuration> = {
  name: 'provider-switch-configuration', keep: 4, empty: emptyConfiguration, add: addConfiguration,
};
type Legacy = Map<string, Map<string, boolean>>;
/** Begin with no known work on the previous route. */
function emptyLegacy(): Legacy {
  return new Map<string, Map<string, boolean>>();
}
/** Track active work without reopening a turn that has already ended. */
function addLegacy(summary: Legacy, row: StoredEvent) {
  const event = row.event;
  let turns = summary.get(event.subject);
  if (!turns) {
    turns = new Map<string, boolean>();
    summary.set(event.subject, turns);
  }
  if (['computer.lost', 'computer.retired', 'computer.claimed'].includes(event.type)) {
    for (const turnId of turns.keys()) {
      turns.set(turnId, false);
    }
  }
  if (event.type === 'computer.turn_closed') {
    turns.set(computerTurnClosedDataSchema.parse(event.data).turnId, false);
  }
  if (event.type === 'computer.turn_started') {
    const data = computerTurnStartedDataSchema.parse(event.data);
    // Keep a close terminal even if an old start arrives after it.
    if (data.task === 'chat_turn' && !data.providerId && !turns.has(data.turnId)) {
      turns.set(data.turnId, true);
    }
  }
}
/** Detect unfinished turns that still rely on the previous route. */
function hasLegacy(summary: Legacy) {
  for (const turns of summary.values()) {
    for (const active of turns.values()) {
      if (active) {
        return true;
      }
    }
  }
  return false;
}
const legacy: SummaryKind<Legacy> = {
  name: 'provider-switch-legacy', keep: 4, empty: emptyLegacy, add: addLegacy,
};
// An unknown result leaves a possible charge against the reservation.
const settlementOutcomes = budgetSettledDataSchema.shape.outcome.unwrap().enum;

type Budget = {
  marker?: StoredEvent; ids: Set<string>; reservations: Set<string>; dispatches: Set<string>;
};
/** Start the spending check without assuming any reservation is settled. */
function emptyBudget(): Budget {
  return { ids: new Set(), reservations: new Set(), dispatches: new Set() };
}
/** Track switch-on, outstanding reservations and dispatches through settlement. */
function addBudget(summary: Budget, row: StoredEvent)
{
  if (row.event.commandId)
    summary.ids.add(row.event.commandId);
  if (row.event.type === 'provider.managed_calls_enabled')
    summary.marker = row;
  const parsed = parseEventByType(row.event);
  if (!parsed.success)
    throw new Error('Invalid spending event');
  const event = parsed.event;
  if (event.type === 'budget.reserved')
  {
    const hold = budgetReservedDataSchema.parse(event.data);
    summary.reservations.add(hold.reservationId);
  }
  if (event.type === 'budget.call_dispatch_admitted')
  {
    const dispatch = budgetCallDispatchAdmittedDataSchema.parse(event.data);
    // Keep free reachability admissions for access and single-use checks, not spending.
    if (dispatch.reservationId === undefined &&
        dispatch.modelCall.model === 'provider-reachability')
      return;
    summary.dispatches.add(dispatch.reservationId ?? dispatch.callId);
  }
  // Keep expired holds and unknown outcomes open even after their computer or turn ends.
  if (event.type === 'budget.settled')
  {
    const { reservationId, outcome } = budgetSettledDataSchema.parse(event.data);
    if (outcome === settlementOutcomes.unknown)
    {
      summary.reservations.add(reservationId);
    }
    else
    {
      summary.reservations.delete(reservationId);
      summary.dispatches.delete(reservationId);
    }
  }
}
const budget: SummaryKind<Budget> = {
  name: 'provider-switch-budget', keep: 4, empty: emptyBudget, add: addBudget,
};
/** Refuse switch-on while a charge could still arrive. */
function requireSettledSpending(openSpending: boolean) {
  if (openSpending) {
    throw new ProviderRefused();
  }
}
/** Select the saved switch-on marker for a status read. */
function takeMarker(summary: Budget) {
  return structuredClone(summary.marker);
}
/** Look up the recorded result of a switch-on request. */
export async function providerSwitchOnChange(store: EventStore, silo: string,
  providerId: string, commandId: string, deadline: number) {
  const marker = await readStreamSummary(store, silo, `budget-${silo}`, budget, deadline, takeMarker);
  if (marker?.event.commandId === commandId && providerReceipt(marker).providerId === providerId) {
    return marker;
  }
  return undefined;
}
/** Copy the configuration facts used to validate the active choices. */
function takeConfiguration(summary: Configuration, sequence: number) {
  return { ...structuredClone(summary), sequence };
}
/** Check that active bindings can still use their selected provider and model. */
function validChoices(current: Configuration, silo: string, providerId: string) {
  const fallback = current.choices.get(JSON.stringify(['silo_default', silo]));
  if (!fallback || fallback.state !== 'active' || fallback.providerId !== providerId ||
    fallback.automatic) {
    return false;
  }
  for (const choice of current.choices.values()) {
    if (choice.state === 'paused') {
      continue;
    }
    const connection = current.providers.get(choice.providerId);
    /** Match a model that the connection still supports. */
    function supported(model: (typeof models)[number]) {
      return model.id === choice.model && !model.retired;
    }
    if (!connection || connection.retired || connection.provider !== 'openai' ||
      !connection.saved ||
      !connection.secretRef || !connection.lastReachable ||
      !connection.enabledModels.includes(choice.model) || !models.some(supported)) {
      return false;
    }
  }
  return true;
}
/** Require the reviewed provider and spending positions. */
function requirePositions(current: Configuration & { sequence: number },
  input: ProviderSwitchOnCommand, providerId: string) {
  if (current.sequence !== input.expectedProviderSequence ||
    current.drainSequence !== input.expectedDrainSequence ||
    current.providers.get(providerId)?.revision !== input.expectedRevision) {
    throw new ProviderConflict();
  }
}

/** Check later events for changes that would make switch-on unsafe. */
async function switchStateUnchanged(store: EventStore, silo: string,
  globalSequence: number, deadline: number) {
  const providerSequence = await store.head('provider-*', deadline);
  const budgetSequence = await store.head(`budget-${silo}`, deadline);
  if (providerSequence > globalSequence || budgetSequence > globalSequence) {
    return false;
  }
  // Ignore readiness and work reports. Only these events can change legacy turn activity.
  const legacyChanges = ['computer.turn_started', 'computer.turn_closed',
    'computer.lost', 'computer.retired', 'computer.claimed'];
  for await (const row of store.readStream('computer-*', globalSequence + 1, deadline)) {
    if (row.event.silo !== silo) {
      throw new Error('Computer silo mismatch');
    }
    if (legacyChanges.includes(row.event.type)) {
      return false;
    }
  }
  return true;
}

/** Enable managed calls only after confirming current access and outstanding work. */
export async function providerSwitchOn(store: EventStore, binding: Binding,
  memberId: string, providerId: string, raw: ProviderSwitchOnCommand)
{
  recordIdSchema.parse(providerId);
  // Keep the public Models operation strict for callers outside the HTTP route.
  const input = providerSwitchOnCommandSchema.parse(raw);
  const deadline = performance.now() + 10_000;
  // Capture the position before history reads so later state changes refuse switch-on.
  const globalSequence = await store.head(undefined, deadline);
  const current = await readStreamSummary(store, binding.silo, 'provider-*',
    configuration, deadline, takeConfiguration);
  /** Capture spending facts and their position in the same read. */
  function takeBudget(summary: Budget, sequence: number) {
    return { marker: structuredClone(summary.marker), sequence,
      duplicate: summary.ids.has(input.commandId),
      openSpending: summary.reservations.size > 0 || summary.dispatches.size > 0 };
  }
  const spending = await readStreamSummary(store, binding.silo, `budget-${binding.silo}`,
    budget, deadline, takeBudget);
  const activeLegacy = await readStreamSummary(store, binding.silo, 'computer-*',
    legacy, deadline, hasLegacy);
  const identity = JSON.stringify([`provider-${providerId}`, input.commandId]);
  const providerCommandExists = current.ids.has(identity);
  const choicesValid = validChoices(current, binding.silo, providerId);
  const fresh = await providerAuthority(store, binding, memberId);
  const created = current.creations.get(providerId);
  await providerPermission(binding, memberId, created ? [created] : []);
  const data = { providerId, revision: input.expectedRevision, changedBy: memberId,
    expectedProviderSequence: input.expectedProviderSequence };
  const event: EventEnvelope = serverEvent({
    commandId: input.commandId, subject: `budget-${binding.silo}`,
    silo: binding.silo, type: 'provider.managed_calls_enabled', data,
    principal: { kind: 'human', id: memberId },
  });
  /** Recheck the reviewed settings before retrying a conflicting append. */
  async function unchanged() {
    const current = await switchStateUnchanged(store, binding.silo, globalSequence, fresh.deadline);
    await fresh();
    return current;
  }
  if (!await unchanged()) {
    throw new ProviderConflict();
  }
  if (spending.duplicate) {
    if (!spending.marker || current.drainSequence !== input.expectedDrainSequence) {
      throw new ProviderConflict();
    }
    reconcileProvider(spending.marker, event);
    // Recheck holds reopened by late evidence, even when the original reply was lost.
    requireSettledSpending(spending.openSpending);
    await fresh();
    return providerReceipt(spending.marker);
  }
  if (providerCommandExists) {
    throw new ProviderConflict();
  }
  if (spending.marker || !current.draining || activeLegacy) {
    throw new ProviderRefused();
  }
  requireSettledSpending(spending.openSpending);
  requirePositions(current, input, providerId);
  if (!choicesValid) {
    throw new ProviderRefused();
  }
  const command = { event, expectedSequence: spending.sequence,
    expectedGlobalSequence: globalSequence, historyChecked: true as const, deadline: fresh.deadline };
  const result = await appendCheckedState(store, command, unchanged);
  if (result.status === 'conflict') {
    throw new ProviderConflict();
  }
  if (result.status !== 'appended') {
    throw new Error('Switch-on append unavailable');
  }
  const saved = await readEventAt(store, event.subject, result.sequence, performance.now() + 10_000);
  if (!saved) {
    throw new Error('Saved switch-on unavailable');
  }
  reconcileProvider(saved, event);
  return providerReceipt(saved);
}
