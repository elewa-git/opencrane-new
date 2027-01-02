/**
 * @file Pause new work before an administrator turns on managed calls.
 *
 * Turns that are already running may finish. The administrator can cancel the pause until managed
 * calls have been turned on.
 */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { z } from 'zod';
import { providerDrainSchema } from '@opencrane/events-models-providers';
import { recordIdSchema as providerIdSchema } from '@opencrane/events-fields/ids';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Binding } from '@opencrane/authz/client';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyProvider } from '@opencrane/projections-models-providers/state';
import type { ProviderState } from '@opencrane/projections-models-providers/models/provider-state';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { appendCheckedState } from '@opencrane/event-store-commands/append-checked-state';
import { managedProviderCallsEnabled } from './provider-turns.ts';
import {
  ProviderChoiceRefused, ProviderConflict, ProviderRefused, providerAuthority, providerPermission,
  providerReceipt, providerStatus, reconcileProvider,
} from '@opencrane/models-providers-registry';

const commandSchema = z.object({
  commandId: providerIdSchema, action: z.enum(['start', 'cancel']),
  expectedRevision: z.int().positive(), expectedProviderSequence: z.int().nonnegative(),
  expectedDrainSequence: z.int().nonnegative(),
}).strict();

/** Collect the saved checks needed to pause new work on this connection. */
async function readDrain(store: EventStore, silo: string, providerId: string) {
  providerIdSchema.parse(providerId);
  const deadline = performance.now() + 10_000;
  const globalSequence = await store.head(undefined, deadline);
  const enabled = await managedProviderCallsEnabled(store, silo, deadline);
  const rows = await history(store, 'provider-*', silo, deadline);
  const connection: StoredEvent[] = [];
  let state: ProviderState | undefined;
  let draining = false;
  let sequence = 0;
  for (const row of rows) {
    const parsed = parseEventByType(row.event);
    if (!parsed.success) {
      throw new Error('Invalid provider history');
    }
    const event = parsed.event;
    if (event.type === 'provider.managed_calls_drain_set') {
      const data = providerDrainSchema.parse(event.data);
      draining = data.draining;
      sequence = row.sequence;
    }
    if (event.subject === `provider-${providerId}`) {
      state = applyProvider(state, event, row.sequence);
      connection.push(row);
    }
  }
  const currentDraining = draining && !enabled;
  return { connection, state, draining: currentDraining, enabled, sequence,
    position: rows.at(-1)?.sequence ?? 0, globalSequence };
}

/** Check permission before returning the current pause status. */
export async function providerDrainStatus(store: EventStore, binding: Binding,
  memberId: string, providerId: string) {
  const current = await readDrain(store, binding.silo, providerId);
  await readActiveMember(store, binding, memberId, 'admin');
  await providerPermission(binding, memberId, current.connection);
  return { draining: current.draining, enabled: current.enabled, sequence: current.sequence,
    expectedProviderSequence: current.position, revision: current.state?.revision };
}

/** Determine whether this connection is ready to stop taking new work. */
function canStartDrain(state: ProviderState): boolean {
  return providerStatus(state) === 'ready' && state.enabledModels.length > 0;
}

/** Check a pause or cancellation against the saved connection settings. */
export async function providerDrainCommand(store: EventStore, binding: Binding,
  memberId: string, providerId: string, raw: unknown) {
  const input = commandSchema.parse(raw);
  // Read configuration before starting the short access check.
  const current = await readDrain(store, binding.silo, providerId);
  const fresh = await providerAuthority(store, binding, memberId);
  await providerPermission(binding, memberId, current.connection);
  /** Find an earlier attempt with the same command ID. */
  function matchesCommand(row: StoredEvent) {
    return row.event.commandId === input.commandId;
  }
  const original = current.connection.find(matchesCommand);
  const data = {
    providerId, revision: input.expectedRevision, changedBy: memberId,
    expectedProviderSequence: input.expectedProviderSequence,
    expectedDrainSequence: input.expectedDrainSequence, draining: input.action === 'start',
  };
  const event: EventEnvelope = serverEvent({
    commandId: input.commandId, subject: `provider-${providerId}`,
    silo: binding.silo, type: 'provider.managed_calls_drain_set', data,
    principal: { kind: 'human', id: memberId },
  });
  if (original) {
    reconcileProvider(original, event);
    await fresh();
    return providerReceipt(original);
  }
  if (current.state?.retired) {
    throw new ProviderRefused();
  }
  // Keep cancellation from ever undoing switch-on or selecting a fallback key.
  if (current.enabled) {
    throw new ProviderRefused('Managed calls have already been switched on');
  }
  if (current.position !== input.expectedProviderSequence ||
    current.state?.revision !== input.expectedRevision ||
    current.sequence !== input.expectedDrainSequence || current.draining === data.draining) {
    throw new ProviderConflict();
  }
  // Use saved check results because the page could still show an older result.
  if (data.draining && !canStartDrain(current.state)) {
    throw new ProviderChoiceRefused('connection_not_ready');
  }
  const command = {
    event, expectedSequence: current.position, expectedSubject: 'provider-*',
    // Refuse switch-on saved on the budget stream before this drain append.
    expectedGlobalSequence: current.globalSequence,
    historyChecked: true as const, deadline: fresh.deadline,
  };
  /** Refuse a stale change if switch-on or access changed before the append. */
  async function unchanged() {
    const position = await store.head('provider-*', fresh.deadline);
    const enabled = await managedProviderCallsEnabled(store, binding.silo, fresh.deadline);
    await fresh();
    return position === current.position && !enabled;
  }
  const result = await appendCheckedState(store, command, unchanged);
  if (result.status === 'conflict') {
    throw new ProviderConflict();
  }
  if (result.status !== 'appended') {
    throw new Error('Drain append unavailable');
  }
  const saved = await readEventAt(store, event.subject, result.sequence, performance.now() + 10_000);
  if (!saved) {
    throw new Error('Saved drain unavailable');
  }
  reconcileProvider(saved, event);
  return providerReceipt(saved);
}
