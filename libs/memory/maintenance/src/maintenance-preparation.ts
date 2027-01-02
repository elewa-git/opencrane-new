/** @file Prepare one night or recover the result without starting any work. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { serverEvent, type ServerEventFields } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  MaintenanceAction,
  MaintenanceEventType,
  MaintenanceReason,
  memoryCorrectedEventSchema,
  memoryForgottenEventSchema,
  memoryMaintenanceBoundDataSchema,
  memoryMaintenanceRecordedDataSchema,
  memoryWrittenEventSchema,
  needsNightlyPreparation,
  nightlySource,
} from '@opencrane/events-memory-records';
import { parseEventByType } from '@opencrane/events/parse';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { data as eventFields } from '@opencrane/events-envelope/fields';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { ProviderBindingState } from '@opencrane/events-models-providers/choices';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { PreparationOutcome } from '@opencrane/memory-preparation/request';
import { providerTurnAdmission } from '@opencrane/models-providers-turns';
import { maintenanceDispatch } from '@opencrane/protocol-memory-receipts/values';

import { admitMaintenanceRoot } from './maintenance-root.ts';
import { MaintenanceRootRefused } from './maintenance-refusal.logic.ts';
import type { MaintenanceAdmission } from './maintenance-root.types.ts';

const written = memoryWrittenEventSchema.shape.type.value;
const corrected = memoryCorrectedEventSchema.shape.type.value;
const forgotten = memoryForgottenEventSchema.shape.type.value;
const factChanges: readonly string[] = [written, corrected, forgotten];
const nightlyPrincipal = 'nightly-memory';
const preparationWindowMs = 15 * 60_000;
const providerTimeoutMs = 10_000;

type Run = ReturnType<typeof memoryMaintenanceRecordedDataSchema.parse>;
type Binding = ReturnType<typeof memoryMaintenanceBoundDataSchema.parse>;
type Reason = typeof MaintenanceReason.BindingChanged | typeof MaintenanceReason.InputChanged |
  typeof MaintenanceReason.ScopeOccupied | typeof MaintenanceReason.WindowMissed |
  MaintenanceRootRefused['reason'];

/** Keep the original night available for redelivery while its result is uncertain. */
function unconfirmed(nightId: string)
{
  return { outcome: PreparationOutcome.Unconfirmed, nightId, dispatch: maintenanceDispatch } as const;
}

/** Return the original decision without starting work or counting the allowance as spending. */
function savedReceipt(run: Run)
{
  if (run.action === MaintenanceAction.Prepared) {
    return {
      outcome: PreparationOutcome.Prepared,
      nightId: run.nightId,
      rootId: run.rootId,
      model: run.model,
      providerId: run.providerId,
      allowanceCents: run.acceptedCapCents,
      dispatch: maintenanceDispatch,
    } as const;
  }
  return {
    outcome: PreparationOutcome.Refused,
    nightId: run.nightId,
    reason: run.reason,
    dispatch: maintenanceDispatch,
  } as const;
}

/** Trust a night only if the scheduler recorded it and Server supplied its result. */
function inspectRun(row: StoredEvent, nightId: string, intent: Run | undefined)
{
  const run = memoryMaintenanceRecordedDataSchema.parse(row.event.data);
  if (run.nightId === nightId && !intent) {
    if (row.event.source !== nightlySource ||
        row.event.principal?.kind !== PrincipalKind.System ||
        row.event.principal.id !== nightlyPrincipal) {
      throw new Error('Maintenance intent unavailable');
    }
    return { intent: run, result: undefined, run };
  }
  const result = run.nightId === nightId && row.event.source === EventSource.Server
    ? run : undefined;
  return { intent, result, run };
}

/** Recover the original settings and detect competing work or later changes. */
function originalNight(rows: StoredEvent[], nightId: string)
{
  let intent: Run | undefined;
  let binding: Binding | undefined;
  let result: Run | undefined;
  let changedBinding = false;
  let changedInput = false;
  const unresolvedNights = new Set<string>();
  for (const row of rows) {
    if (row.event.type === MaintenanceEventType.Bound) {
      binding = memoryMaintenanceBoundDataSchema.parse(row.event.data);
      if (intent)
        changedBinding = true;
      continue;
    }
    if (row.event.type === MaintenanceEventType.Recorded) {
      const next = inspectRun(row, nightId, intent);
      intent = next.intent;
      result = next.result ?? result;
      if (next.run.nightId !== nightId) {
        if (needsNightlyPreparation(next.run) || next.run.action === MaintenanceAction.Prepared) {
          unresolvedNights.add(next.run.nightId);
        } else {
          unresolvedNights.delete(next.run.nightId);
        }
      }
      continue;
    }
    if (intent && factChanges.includes(row.event.type)) {
      changedInput = true;
    }
  }
  return { intent, binding, result, changedBinding, changedInput,
    occupied: unresolvedNights.size > 0 };
}

/** Look for the exact allowance in case a previous response never arrived. */
async function savedRoot(options: MemoryOptions, intent: Run)
{
  // Check the accepted budget event before treating this delivery as a new admission.
  const rows = await history(options.store, `budget-${options.silo}`, options.silo,
    performance.now() + 10_000);
  for (const row of rows) {
    if (row.event.type !== BudgetEventType.RootAllowanceSet)
      continue;
    const root = budgetRootAllowanceSetDataSchema.parse(row.event.data);
    const maintenance = root.maintenance;
    if (!maintenance || maintenance.scopeId !== intent.scopeId ||
        maintenance.nightId !== intent.nightId || maintenance.batchKey !== intent.batchKey ||
        maintenance.inputRevision !== intent.inputRevision ||
        root.requesterId !== intent.memberId ||
        root.allowanceCents !== intent.acceptedCapCents) {
      continue;
    }
    return { rootId: root.rootId, model: maintenance.model,
      providerId: maintenance.providerId };
  }
  return undefined;
}

/** Save the missing receipt only after confirming the budget decision. */
async function recoverSavedRoot(
  options: MemoryOptions,
  rows: StoredEvent[],
  intent: Run,
  clock: () => Date,
)
{
  let root: Awaited<ReturnType<typeof savedRoot>>;
  try {
    root = await savedRoot(options, intent);
  } catch {
    return unconfirmed(intent.nightId);
  }
  if (!root)
    return undefined;
  const result = { action: MaintenanceAction.Prepared, reason: null, ...root } as const;
  return saveResult(options, rows, intent, result, clock);
}

/** Require every selected fact to match its saved revision, position and expiry. */
function matchesOriginalInputs(rows: StoredEvent[], intent: Run): boolean
{
  for (const reference of intent.inputRefs) {
    let matching = false;
    for (const row of rows) {
      if (row.sequence !== reference.position)
        continue;
      if (row.event.type !== written && row.event.type !== corrected) {
        return false;
      }
      const data = eventFields(row.event);
      matching = data['memoryId'] === reference.memoryId &&
        data['revision'] === reference.revision &&
        data['expiresAt'] === reference.expiresAt;
    }
    if (!matching)
      return false;
  }
  return true;
}

/** Check settings and facts before deciding whether this night can still run. */
function preflightReason(
  state: ReturnType<typeof originalNight>,
  rows: StoredEvent[],
  intent: Run,
  now: Date,
): Reason | null
{
  const binding = state.binding;
  if (!binding || !binding.enabled || binding.revision !== intent.bindingRevision ||
      binding.memberId !== intent.memberId || state.changedBinding) {
    return MaintenanceReason.BindingChanged;
  }
  if (state.changedInput || !matchesOriginalInputs(rows, intent))
    return MaintenanceReason.InputChanged;
  if (state.occupied)
    return MaintenanceReason.ScopeOccupied;
  if (now.getTime() >= Date.parse(intent.intendedAt) + preparationWindowMs) {
    return MaintenanceReason.WindowMissed;
  }
  return null;
}

/** Append at the checked position so a concurrent change prevents a stale decision. */
async function saveResult(
  options: MemoryOptions,
  rows: StoredEvent[],
  intent: Run,
  outcome: Partial<Run>,
  clock: () => Date,
)
{
  const selected = clock();
  const time = selected.toISOString();
  const recorded = { ...intent, ...outcome, selectedAt: time };
  const data = memoryMaintenanceRecordedDataSchema.parse(recorded);
  const id = digest([options.silo, intent.scopeId, intent.nightId, 'preflight']);
  const receipt: ServerEventFields = {
    id,
    commandId: id,
    subject: `scope-${intent.scopeId}`,
    silo: options.silo,
    time,
    type: MaintenanceEventType.Recorded,
    principal: { kind: PrincipalKind.System, id: EventSource.Server },
    data,
  };
  const event = serverEvent(receipt);
  if (!parseEventByType(event).success)
    throw new Error('Invalid maintenance result');
  const command = { event, expectedSequence: rows.at(-1)?.sequence ?? 0,
    historyChecked: true as const };
  try {
    const result = await options.store.append(command);
    if (result.status === AppendStatus.Appended)
      return savedReceipt(data);
  } catch {
    // Read the original result on redelivery when the append reply was lost.
  }
  return unconfirmed(intent.nightId);
}

/** Record a missed window separately from other refusals. */
function saveRefusal(
  options: MemoryOptions,
  rows: StoredEvent[],
  intent: Run,
  reason: Reason,
  clock: () => Date,
)
{
  const missed = reason === MaintenanceReason.WindowMissed;
  const action = missed ? MaintenanceAction.Missed : MaintenanceAction.Refused;
  const outcome = { action, reason };
  return saveResult(options, rows, intent, outcome, clock);
}

/** Refuse incomplete settings before looking up the model route. */
function requireAssistant(binding: Binding | undefined)
{
  if (!binding?.assistantId)
    throw new Error('Maintenance binding unavailable');
  return binding;
}

/** Read the time at each check unless a caller supplied a clock. */
function systemTime()
{
  return new Date();
}

/** Recover or prepare one night without starting a turn or making a model call. */
export async function prepareNightlyMaintenance(
  options: MemoryOptions,
  scopeId: string,
  nightId: string,
  clock: () => Date = systemTime,
  admission?: MaintenanceAdmission,
)
{
  // Read the growing scope history before any later short access check is added.
  const rows = await history(options.store, `scope-${scopeId}`, options.silo,
    performance.now() + 10_000);
  const state = originalNight(rows, nightId);
  const intent = state.intent;
  if (!intent || !validIntent(intent, scopeId, nightId)) {
    throw new Error('Maintenance night unavailable');
  }
  if (state.result)
    return savedReceipt(state.result);
  const recovered = await recoverSavedRoot(options, rows, intent, clock);
  if (recovered)
    return recovered;
  const reason = preflightReason(state, rows, intent, clock());
  if (reason)
    return saveRefusal(options, rows, intent, reason, clock);
  const binding = requireAssistant(state.binding);
  try {
    if (!await managedRouteAvailable(options, binding.assistantId)) {
      return saveRefusal(options, rows, intent, MaintenanceReason.ProviderUnavailable, clock);
    }
  } catch {
    return unconfirmed(nightId);
  }
  if (!admission) {
    return {
      outcome: PreparationOutcome.Pending,
      nightId,
      reason: MaintenanceReason.QualificationBlocked,
      dispatch: maintenanceDispatch,
    } as const;
  }
  try {
    const root = await admitMaintenanceRoot(options, intent, binding,
      rows.at(-1)?.sequence ?? 0, admission);
    const outcome = {
      action: MaintenanceAction.Prepared,
      reason: null,
      rootId: root.rootId,
      model: root.model,
      providerId: root.providerId,
    } as const;
    return saveResult(options, rows, intent, outcome, clock);
  } catch (error) {
    if (error instanceof MaintenanceRootRefused) {
      return saveRefusal(options, rows, intent, error.reason, clock);
    }
    return unconfirmed(nightId);
  }
}

/** Accept only the original request for the specified scope and night. */
function validIntent(intent: Run, scopeId: string, nightId: string): boolean
{
  if (intent.scopeId !== scopeId || intent.nightId !== nightId)
    return false;
  return needsNightlyPreparation(intent);
}

/** Skip preparation if the provider is disabled or being taken out of service. */
async function managedRouteAvailable(options: MemoryOptions, assistantId: string)
{
  const admission = await providerTurnAdmission(options.store, options.silo,
    assistantId, performance.now() + providerTimeoutMs);
  return admission.enabled && !admission.draining && !!admission.choice &&
    admission.choice.state === ProviderBindingState.Active;
}
