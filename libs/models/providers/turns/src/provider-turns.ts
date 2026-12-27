/**
 * @file Work out which provider, model and payer apply to a turn.
 *
 * Server asks this before it starts work, and the permission checks use the same answers. Queued
 * work keeps the payer that applied when the member sent it.
 */
import { applyBudget } from '@opencrane/budgets-replay';
import { budgetStopId, exceededReasons, scopeStopId } from '@opencrane/budgets-replay/active-stops';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { providerBindingSchema, providerDrainSchema, providerRetiredSchema } from '@opencrane/events-models-providers';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';

type Choice = { providerId: string; bindingSequence: number; model: string; state: 'active' | 'paused' };
type Routing = { draining: boolean; choices: Map<string, Choice> };
type PersonalPayer = { position: number; payingGroupId: string };
type Mode = { enabled: boolean; budget: BudgetState; personalPayers: PersonalPayer[] };
type QueuedWork = { conversationId: string; turnId: string; position: number;
  payingGroupId?: string | undefined };

/** Identify the task and dependant whose provider choice applies. */
function choiceKey(kind: string, dependantId: string) {
  return JSON.stringify([kind, dependantId, 'chat_turn']);
}

/** Start the routing summary without assuming any configured connection. */
function emptyRouting(): Routing {
  return { draining: false, choices: new Map<string, Choice>() };
}

/** Track active provider choices and pauses in saved order. */
function addRouting(summary: Routing, row: StoredEvent) {
  if (row.event.type === 'provider.managed_calls_drain_set') {
    const data = providerDrainSchema.parse(row.event.data);
    summary.draining = data.draining;
  }
  if (row.event.type === 'provider.retired') {
    const data = providerRetiredSchema.parse(row.event.data);
    for (const reviewed of data.choices) {
      const key = choiceKey(reviewed.kind, reviewed.dependantId);
      const providerId = reviewed.next.state === 'active'
        ? reviewed.next.providerId : reviewed.old.providerId;
      summary.choices.set(key, { providerId, bindingSequence: row.sequence,
        model: reviewed.next.model, state: reviewed.next.state });
    }
    return;
  }
  if (row.event.type !== 'provider.model_binding_set') {
    return;
  }
  const data = providerBindingSchema.parse(row.event.data);
  const key = choiceKey(data.kind, data.dependantId);
  const choice = {
    providerId: data.providerId, bindingSequence: row.sequence, model: data.model, state: data.state,
  };
  summary.choices.set(key, choice);
}

const providerRouting: SummaryKind<Routing> = {
  name: 'provider-turn-routing', keep: 4, empty: emptyRouting, add: addRouting,
};

/** Keep the payer history and switch-on state for one installation. */
function emptyMode(): Mode {
  return { enabled: false, budget: emptyBudget(), personalPayers: [] };
}

/** Assume managed calls are disabled until switch-on is recorded. */
function emptyEnabled() {
  return { enabled: false };
}
/** Remember the event that enables managed calls. */
function addEnabled(summary: { enabled: boolean }, row: StoredEvent) {
  if (row.event.type === 'provider.managed_calls_enabled') {
    summary.enabled = true;
  }
}
/** Follow the default payer and enabled state through budget changes. */
function addMode(summary: Mode, row: StoredEvent) {
  addEnabled(summary, row);
  const previousPayer = summary.budget.defaultPayingGroupId;
  applyBudget(summary.budget, row.event, row.sequence);
  const payingGroupId = summary.budget.defaultPayingGroupId;
  if (payingGroupId !== undefined && payingGroupId !== previousPayer) {
    summary.personalPayers.push({ position: row.sequence, payingGroupId });
  }
}
// Keep status readable when older holds lack call details.
const providerEnabled: SummaryKind<{ enabled: boolean }> = {
  name: 'provider-enabled', keep: 4, empty: emptyEnabled, add: addEnabled,
};

const providerMode: SummaryKind<Mode> = {
  name: 'provider-call-mode', keep: 4, empty: emptyMode, add: addMode,
};

/** Return whether managed calls have been enabled. */
function takeEnabled(summary: { enabled: boolean }) {
  return summary.enabled;
}

/** Check switch-on without loading all provider connections. */
export function managedProviderCallsEnabled(store: EventStore, silo: string, deadline: number) {
  // Read the silo's spending stream so legacy calls never scan provider connections.
  return readStreamSummary(store, silo, `budget-${silo}`, providerEnabled, deadline, takeEnabled);
}

/** Find the payer that applied when the work was queued. */
function personalPayerBefore(summary: Mode, position: number) {
  /** Compare the payer change with the saved work position. */
  function precedesWork(payer: PersonalPayer) {
    return payer.position < position;
  }
  const payer = summary.personalPayers.findLast(precedesWork);
  // Bind work queued before installation setup to the first configured payer.
  // Later changes must not move that work to another payer.
  return payer?.payingGroupId ?? summary.personalPayers[0]?.payingGroupId;
}

/** Keep queued work with its original payer across later changes. */
export function queuedPersonalPayer(store: EventStore, silo: string,
  position: number, deadline: number) {
  /** Select the payer for this message from the spending summary. */
  function takePayer(summary: Mode) {
    return personalPayerBefore(summary, position);
  }
  // Keep the message's payer through later default changes, including delayed stop delivery.
  return readStreamSummary(store, silo, `budget-${silo}`, providerMode, deadline, takePayer);
}

/** Distinguish a spending limit on paid calls from a stop that applies to both payers. */
export function personalBudgetStatus(store: EventStore, silo: string,
  assistantId: string, deadline: number) {
  /** Check new work at the current budget position, then check the organisation's remaining funds. */
  function status(summary: Mode): 'stopped' | 'limit_reached' | 'available' {
    const { budget } = summary;
    const payingGroupId = budget.defaultPayingGroupId;
    if (!payingGroupId) return 'stopped';
    const scope = { assistantId, payingGroupId };
    const now = new Date();
    if (scopeStopId(budget, scope, now, budget.sequence)) return 'stopped';
    if (scopeStopId(budget, scope, now) || exceededReasons(budget, scope, now).length > 0) {
      return 'limit_reached';
    }
    return 'available';
  }
  return readStreamSummary(store, silo, `budget-${silo}`, providerMode, deadline, status);
}

/** An assistant's own pause or model choice takes precedence over the installation default. */
export function chatRouting(store: EventStore, silo: string, assistantId: string, deadline: number) {
  /** Take only the routing facts for this assistant from the saved choices. */
  function takeAdmission(summary: Routing) {
    const own = summary.choices.get(choiceKey('assistant', assistantId));
    const fallback = summary.choices.get(choiceKey('silo_default', silo));
    const choice = own ?? fallback;
    return { choice, draining: summary.draining };
  }
  return readStreamSummary(store, silo, 'provider-*', providerRouting, deadline, takeAdmission);
}

/** Read provider routing and the paying group in force when the message was queued. */
export async function providerTurnAdmission(store: EventStore, silo: string,
  assistantId: string, deadline: number, queued?: QueuedWork) {
  /** Read the payer, spending stop and switch-on state together for this turn. */
  function takeBudgetAdmission(summary: Mode) {
    const defaultPayingGroupId = queued
      ? personalPayerBefore(summary, queued.position) : summary.budget.defaultPayingGroupId;
    let stopId: string | undefined;
    if (queued) {
      const work = { ...queued, assistantId,
        payingGroupId: queued.payingGroupId ?? defaultPayingGroupId };
      stopId = budgetStopId(summary.budget, work, new Date(), queued.position);
    }
    return { enabled: summary.enabled, defaultPayingGroupId, stopId };
  }
  // Fold payer and switch-on together so each new spending row is read only once.
  const budget = await readStreamSummary(
    store, silo, `budget-${silo}`, providerMode, deadline, takeBudgetAdmission);
  const admission = await chatRouting(store, silo, assistantId, deadline);
  const draining = admission.draining && !budget.enabled;
  return { enabled: budget.enabled, defaultPayingGroupId: budget.defaultPayingGroupId,
    choice: admission.choice, draining, stopId: budget.stopId };
}
