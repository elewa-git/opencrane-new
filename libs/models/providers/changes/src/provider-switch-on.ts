/**
 * @file
 * Turn on calls through the providers that an administrator set up.
 *
 * This moves the installation off its earlier shared key. It is refused while old work or an
 * unknown charge is still open, because that spending could no longer be matched to its call.
 */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { providerSwitchOnCommandSchema } from '@opencrane/protocol-models-chat-default';
import { type ProviderSwitchOnCommand } from '@opencrane/protocol-models-chat-default/types';
import type { Binding } from '@opencrane/authz/client';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { appendCheckedState } from '@opencrane/event-store-commands/append-checked-state';
import { ProviderConflict, ProviderRefused, providerAuthority, providerPermission,
  providerReceipt, reconcileProvider } from '@opencrane/models-providers-registry';
import { budget, requireSettledSpending, takeMarker } from './switch-on-spending.logic.ts';
import {
  configuration,
  requirePositions,
  takeConfiguration,
  validChoices,
} from './switch-on-configuration.logic.ts';
import type { Budget } from './models/switch-on.model.ts';
import { hasLegacy, legacy } from './switch-on-legacy-turns.logic.ts';

/** Look up the recorded result of a switch-on request. */
export async function providerSwitchOnChange(store: EventStore, silo: string,
  providerId: string, commandId: string, deadline: number) {
  const marker = await readStreamSummary(store, silo, `budget-${silo}`, budget, deadline, takeMarker);
  if (marker?.event.commandId === commandId && providerReceipt(marker).providerId === providerId) {
    return marker;
  }
  return undefined;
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
