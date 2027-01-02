/** @file Follow saved Computer changes and keep checking that Kubernetes matches them. */
import { setTimeout as delay } from 'node:timers/promises';

import { RecoveryOperation } from '@opencrane/handlers-recovery/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import {
  computerStream,
  isComputerLifecycle, computerReady, computerClaimed, computerLost, computerRetired,
  computerSuspended,
} from '@opencrane/events-computers/lifecycle';
import { recoverJetStreamOperation } from '@opencrane/handlers-recovery';
import { isEventInputUnavailable } from '@opencrane/handlers-recovery/event-input';
import type { SandboxClient } from '@opencrane/isolation-workloads-kubernetes';
import { createLogger } from '@opencrane/observability';
import type { Logger } from '@opencrane/observability/service-logger.types';
import { readEvents } from '@opencrane/projections/event-range';

import { computerActivity } from './computer-activity.ts';
import { field, reconcileComputer } from './lifecycle.ts';
import type { CredentialSink, Tokens } from './models/computer-credentials.model.ts';
import type { ComputerState, ComputerWatchState } from './models/computer-state.model.ts';
import type { ComputerWatchOptions } from './models/computer-watch-options.model.ts';

/** Wait this long before checking an unchanged ready computer again. */
const IDLE_CHECK_INTERVAL_MS = 30_000;

/** Wait this long before confirming again that a paused computer is still stopped. */
const SUSPENDED_CHECK_INTERVAL_MS = 60_000;

/** Process new events in order and retain completed work across read failures. */
async function updateComputers(store: EventStore, kube: SandboxClient,
  silo: string, snapshot: ComputerWatchState, signal: AbortSignal)
{
  const head = await store.head();
  for await (const row of readEvents(store, snapshot.position + 1, head, signal)) {
    const { event, sequence } = row;
    if (event.silo === silo) {
      snapshot.activity.record(event);
      if (event.subject.startsWith(`${computerStream}-`)) {
        const events = snapshot.histories.get(event.subject) ?? [];
        events.push(row);
        snapshot.histories.set(event.subject, events);
      }
      if (isComputerLifecycle(event.type)) {
        const assistantId = field(event.data, 'assistantId');
        const computerId = field(event.data, 'computerId');
        if (event.type === computerLost || event.type === computerClaimed) {
          kube.forgetMode(computerId);
        }
        const previous = snapshot.computers.get(assistantId);
        const current: ComputerState = { ...previous, assistantId, computerId, latest: event };
        if (event.type === computerReady)
          current.ready = event;
        snapshot.computers.set(assistantId, current);
      }
    }
    // Advance only after processing each event so a failed read can retry the rest.
    snapshot.position = sequence;
  }
}

/** Limit repeated checks of unchanged computers according to their state. */
function skipComputerCheck(state: ComputerState, stable: boolean, eventsMoved: boolean,
  lastCheckAt: number, checkedAt: number): boolean
{
  if (!stable) return false;
  if (state.latest.type === computerLost || state.latest.type === computerRetired)
    return true;
  const elapsedMs = checkedAt - lastCheckAt;
  if (state.latest.type === computerSuspended) {
    return elapsedMs < SUSPENDED_CHECK_INTERVAL_MS;
  }
  return state.latest.type === computerReady && !eventsMoved &&
    elapsedMs < IDLE_CHECK_INTERVAL_MS;
}

/** Share a single refresh while the watcher reads new events and retries brief interruptions. */
function computerEventUpdates(store: EventStore, kube: SandboxClient,
  snapshot: ComputerWatchState, options: ComputerWatchOptions, logger: Logger)
{
  const { silo, signal, reportRecovery } = options;
  const recovery = { operation: RecoveryOperation.ComputerWatcher, signal, logger,
    isUnavailable: isEventInputUnavailable, report: reportRecovery };
  let refresh: Promise<void> | undefined;
  /** Resume the read after the last event that was applied successfully. */
  function readNewEvents() {
    return updateComputers(store, kube, silo, snapshot, signal);
  }
  /** Wait for a shared read and let the next caller start a new one when it ends. */
  return async function refreshComputers() {
    if (!refresh) {
      refresh = recoverJetStreamOperation(readNewEvents, recovery);
    }
    const currentRefresh = refresh;
    try {
      await currentRefresh;
    } finally {
      if (refresh === currentRefresh) {
        refresh = undefined;
      }
    }
  };
}

/** Follow saved changes and keep each assistant’s computer in the requested state. */
export function watchComputers(store: EventStore, kube: SandboxClient,
  tokens: Tokens, sink: CredentialSink, options: ComputerWatchOptions)
{
  const { idleMs, signal } = options;
  const logger = createLogger('computer-lifecycle');
  const snapshot: ComputerWatchState = {
    position: 0, computers: new Map(), activity: computerActivity(), histories: new Map(),
  };
  const applied = new Map<string, string>();
  const idleChecks = new Map<string, number>();
  const podChecks = new Map<string, number>();
  const retries = new Map<string, { eventId: string; delayMs: number; nextAttemptAt: number }>();
  const inFlight = new Map<string, Promise<void>>();
  const refreshComputers = computerEventUpdates(store, kube, snapshot, options, logger);
  /** Track failures separately so one slow computer cannot delay another. */
  async function checkComputer(state: ComputerState, stable: boolean, checkedAt: number)
  {
    const retry = retries.get(state.computerId);
    /** Check for new messages before treating a ready computer as idle. */
    async function checkIdleness() {
      const checkedAt = Date.now();
      const lastCheckAt = idleChecks.get(state.computerId) ?? -Infinity;
      if (checkedAt - lastCheckAt < IDLE_CHECK_INTERVAL_MS) return false;
      idleChecks.set(state.computerId, checkedAt);
      // Read messages that arrived during the Kubernetes call before deciding to suspend.
      await refreshComputers();
      const readyAt = state.ready?.time;
      return Boolean(readyAt && snapshot.activity.isIdle(state.assistantId, readyAt,
        checkedAt, idleMs));
    }
    try {
      const storedEvents = snapshot.histories.get(`${computerStream}-${state.assistantId}`) ?? [];
      const events = [...storedEvents];
      const checkSuspended = stable && state.latest.type === computerSuspended;
      const settled = await reconcileComputer(store, kube, state, events, tokens, sink,
        checkIdleness, checkSuspended);
      retries.delete(state.computerId);
      if (settled === false) applied.delete(state.computerId);
      else applied.set(state.computerId, state.latest.id);
      podChecks.set(state.computerId, checkedAt);
    } catch (error) {
      applied.delete(state.computerId);
      const retryState = computerRetry(state.latest.id, retry?.delayMs);
      retries.set(state.computerId, retryState);
      const logFields = { err: error, computerId: state.computerId, retryInMs: retryState.delayMs };
      logger.error(logFields, 'Computer reconciliation failed; waiting before retry');
    } finally {
      inFlight.delete(state.computerId);
    }
  }
  /** Poll changes, schedule each computer once and finish pending checks on shutdown. */
  async function pollComputers() {
    try {
      while (!signal.aborted) {
        const previousPosition = snapshot.position;
        await refreshComputers();
        const eventsMoved = snapshot.position !== previousPosition;
        for (const state of snapshot.computers.values()) {
          if (inFlight.has(state.computerId)) continue;
          const previous = applied.get(state.computerId);
          const stable = previous === state.latest.id;
          const checkedAt = Date.now();
          const retry = retries.get(state.computerId);
          if (retry?.eventId === state.latest.id && checkedAt < retry.nextAttemptAt) continue;
          if (retry && retry.eventId !== state.latest.id) retries.delete(state.computerId);
          const lastPodCheck = podChecks.get(state.computerId) ?? -Infinity;
          if (skipComputerCheck(state, stable, eventsMoved, lastPodCheck, checkedAt)) continue;
          // Run each computer independently. A slow upgrade must not hold up another resume.
          const work = checkComputer(state, stable, checkedAt);
          inFlight.set(state.computerId, work);
        }
        const delayOptions = { signal };
        await delay(250, undefined, delayOptions);
      }
    } catch (error) {
      if (!signal.aborted || !(error instanceof Error) || error.name !== 'AbortError') {
        throw error;
      }
    } finally {
      await Promise.all(inFlight.values());
    }
  }
  return pollComputers();
}

/** Double the delay after each failed check for up to one minute. */
function computerRetry(eventId: string, previousDelayMs = 500) {
  const delayMs = Math.min(previousDelayMs * 2, 60_000);
  const nextAttemptAt = Date.now() + delayMs;
  return { eventId, delayMs, nextAttemptAt };
}
