/**
 * @file Keep checking that remote tool servers still offer the tools an administrator reviewed.
 * Agent Gateway asks this watch before every remote call. Calls stay closed when a check fails, the
 * list expires or a server changes its tools. The failure is saved, so old approvals end too.
 */
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { ToolDiscoveryEventType, ToolInspectionOutcome } from '@opencrane/events-tools-catalogue';
import { envelope } from '@opencrane/event-store/model-event';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import type { Options, WatchEvent } from './models/catalogue-watch.model.ts';
import {
  newWatch, holdWatch, refreshAt, expiryNeedsFailure, refreshWatchState,
} from './watch-state.logic.ts';
import { checkedCapture, catalogueChanged, requireCaptureCurrent } from './captured-catalogue.logic.ts';

/** Leave private network and failure details out of a saved inspection. */
const catalogueUnavailable = 'catalogue_watch_unavailable';

/** Hold tool calls until the remote catalogue has been checked. */
export function mcpCatalogueWatch(store: EventStore, silo: string, options: Options) {
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new Error('Catalogue watch timeout must be a positive timer-safe integer');
  }
  const servers = new Map<string, ReturnType<typeof newWatch>>();
  if (options.serverIds.length > 32) throw new Error('Catalogue watch limit');
  for (const serverId of options.serverIds) {
    if (servers.has(serverId)) throw new Error('Duplicate catalogue watch');
    servers.set(serverId, newWatch());
  }
  let stopped = false;

  /** Keep the active watches in step with the configured servers. */
  async function reconcile(serverIds: string[]) {
    const wanted = new Set(serverIds.slice(0, 32));
    for (const [serverId, state] of servers) {
      if (wanted.has(serverId)) {
        continue;
      }
      state.monitored = false;
      holdWatch(state);
      state.controller?.abort();
      state.nextCheck = 0;
    }
    // Close every missing watch before saving failures, so no other server can keep sending.
    for (const [serverId, state] of servers) {
      if (!state.monitored) {
        await removeWatch(serverId, state);
      }
    }
    for (const serverId of wanted) {
      const state = servers.get(serverId);
      if (state) {
        state.monitored = true;
      } else if (servers.size < 32) {
        servers.set(serverId, newWatch());
      }
    }
  }

  /** Close a removed watch before recording the loss of its catalogue. */
  async function removeWatch(serverId: string, state: ReturnType<typeof newWatch>) {
    // Keep unfinished captures and unsaved drift holds within the same bounded set.
    if (state.active || state.driftHeld) {
      return;
    }
    if (state.checkedAt > 0) {
      // Save the interruption before forgetting a successful capture. Recovery must end old approvals.
      const signal = AbortSignal.timeout(2000);
      await untilAborted(saveFailure(serverId, signal), signal);
    }
    servers.delete(serverId);
  }

  /** Choose the watches that need another check without overlapping attempts. */
  function checkDue(serverId: string) {
    const state = servers.get(serverId);
    if (!state || !state.monitored) {
      return Promise.resolve();
    }
    if (state.active) {
      return state.active;
    }
    if (state.failures >= 3 || Date.now() < state.nextCheck) {
      return Promise.resolve();
    }
    return check(serverId);
  }

  /** Schedule the next check before the current catalogue expires. */
  function nextCheckAt() {
    let next = Infinity;
    for (const state of servers.values()) {
      if (state.monitored && !state.active && state.failures < 3) {
        next = Math.min(next, state.nextCheck);
      }
    }
    return next;
  }

  /** Reject work from a replaced or cancelled watch. */
  function requireCurrent(serverId: string) {
    const state = servers.get(serverId);
    if (state && state.expiresAt <= Date.now()) {
      holdWatch(state);
    }
    if (stopped || !state || !state.monitored || state.held || state.driftHeld ||
        state.expiresAt <= Date.now()) {
      throw new Error('MCP catalogue watch unavailable');
    }
  }

  /** Start one bounded capture for this server. */
  function check(serverId: string): Promise<void> {
    const found = servers.get(serverId);
    if (stopped || !found || !found.monitored) {
      return Promise.reject(new Error('Catalogue watch stopped'));
    }
    const state = found;
    if (state.active) return state.active;
    const controller = new AbortController();
    state.controller = controller;
    /** Cancel a check that has used its time limit. */
    function expire() {
      holdWatch(state);
      controller.abort(new Error('Catalogue watch timeout'));
    }
    const timer = setTimeout(expire, timeoutMs);
    /** Keep the watch closed when the capture or its saved result fails. */
    async function run() {
      try {
        const refreshing = refresh(serverId, state, controller.signal);
        await untilAborted(refreshing, controller.signal);
        state.failures = 0;
        state.nextCheck = refreshAt(state);
      } catch (error) {
        holdWatch(state);
        state.failures += 1;
        state.nextCheck = Date.now() + 5000;
        // Save a failed check before any later recovery can make old approvals usable.
        if (!stopped) {
          const failureSignal = AbortSignal.timeout(2000);
          await untilAborted(saveFailure(serverId, failureSignal), failureSignal);
        }
        throw error;
      } finally {
        clearTimeout(timer);
        controller.abort();
        state.active = undefined;
      }
    }
    state.active = run();
    return state.active;
  }

  /** Compare the new list with the reviewed tools before permitting dispatch. */
  async function refresh(serverId: string, state: ReturnType<typeof newWatch>,
    signal: AbortSignal) {
    const deadline = performance.now() + timeoutMs;
    await options.requireLeader();
    let policy = await readToolPolicy(store, silo, serverId, deadline);
    // Keep startup closed until a real capture succeeds, without inventing a failed check.
    let invalidated = state.held && state.checkedAt > 0;
    if (state.checkedAt === 0) {
      state.expiresAt = Date.parse(policy.expiresAt ?? '1970-01-01T00:00:00.000Z');
    }
    if (invalidated) {
      signal.throwIfAborted();
      await saveFailure(serverId, signal);
      policy = await readToolPolicy(store, silo, serverId, deadline);
    }
    if (!policy.catalogue) throw new Error('Saved catalogue unavailable');
    signal.throwIfAborted();
    const captured = await options.capture(serverId, signal);
    signal.throwIfAborted();
    const catalogue = checkedCapture(captured, serverId, policy);
    // End approvals from expired startup evidence before saving a successful renewal.
    // Wait for the real capture first, so startup itself is never recorded as a failure.
    if (state.checkedAt === 0 && state.expiresAt <= Date.now()) {
      await saveFailure(serverId, signal);
      policy = await readToolPolicy(store, silo, serverId, deadline);
      if (!policy.catalogue) {
        throw new Error('Saved catalogue unavailable');
      }
      invalidated = true;
    }
    const changed = catalogueChanged(catalogue, policy.catalogue);
    let type: WatchEvent = ToolDiscoveryEventType.Checked;
    let data: EventPayload = {
      serverId,
      outcome: ToolInspectionOutcome.Unchanged,
      schemaDigest: catalogue.schemaDigest,
      checkedAt: catalogue.checkedAt,
      expiresAt: catalogue.expiresAt,
    };
    if (changed) {
      // Close dispatch before trying the append. An unavailable event store must not reopen it.
      holdWatch(state);
      state.driftHeld = true;
      // Require a confirmed drift append before a later receipt can release this hold.
      state.driftSequence = Infinity;
      type = ToolDiscoveryEventType.ToolsChanged;
      data = { serverId, previousSchemaDigest: policy.catalogue.schemaDigest,
        newSchemaDigest: catalogue.schemaDigest, catalogue };
    }
    await options.requireLeader();
    signal.throwIfAborted();
    const event = envelope(silo, `mcp-${serverId}`, type, data);
    const command = { event, expectedSequence: policy.sequence, deadline, signal,
      historyChecked: true as const };
    let captureSaved = await saveCatalogueCapture(store, command, state, changed);
    // Check after the append too: evidence can expire while the event store replies.
    // Keep dispatch closed until the saved revision has invalidated old approvals.
    if (expiryNeedsFailure(state, invalidated, changed)) {
      holdWatch(state);
      await saveFailure(serverId, signal);
      policy = await readToolPolicy(store, silo, serverId, deadline);
      await options.requireLeader();
      // Give renewal its own event id so deduplication cannot discard it after expiry.
      const renewedEvent = envelope(silo, `mcp-${serverId}`, type, data);
      const renewal = { ...command, event: renewedEvent, expectedSequence: policy.sequence };
      captureSaved = await saveCatalogueCapture(store, renewal, state, changed);
      invalidated = true;
    }
    const holdCount = state.holdCount;
    policy = await readToolPolicy(store, silo, serverId, deadline);
    signal.throwIfAborted();
    if (!captureSaved) {
      requireCaptureCurrent(catalogue, serverId, policy);
    }
    const expired = expiryNeedsFailure(state, invalidated, changed);
    // Keep any hold raised during the read, even when recovery began held.
    // Let the failure path save approval invalidation before a later check can reopen calls.
    if (expired || state.holdCount !== holdCount) {
      throw new Error('Catalogue watch changed during policy read');
    }
    refreshWatchState(state, policy, catalogue);
  }

  /** Record a failed check without allowing late results to reopen the watch. */
  async function saveFailure(serverId: string, signal?: AbortSignal) {
    const deadline = performance.now() + 2000;
    const policy = await readToolPolicy(store, silo, serverId, deadline);
    if (!policy.catalogue) throw new Error('Saved catalogue unavailable');
    await options.requireLeader();
    if (stopped) throw new Error('Catalogue watch stopped');
    signal?.throwIfAborted();
    const data = {
      serverId,
      outcome: ToolInspectionOutcome.Failed,
      checkedAt: new Date().toISOString(),
      reason: catalogueUnavailable,
    };
    const event = envelope(silo, `mcp-${serverId}`, ToolDiscoveryEventType.Checked, data);
    // Use the policy already checked above; this new event id cannot be a replay.
    const command = { event, expectedSequence: policy.sequence, deadline,
      historyChecked: true as const, ...(signal ? { signal } : {}) };
    const result = await store.append(command);
    if (result.status !== 'appended') throw new Error('Catalogue failure append unconfirmed');
  }

  /** Prevent further checks and cancel pending captures. */
  function close() {
    stopped = true;
    for (const state of servers.values()) {
      holdWatch(state);
      state.controller?.abort();
    }
  }
  return { check, checkDue, nextCheckAt, reconcile, requireCurrent, close };
}

/** Condition the saved catalogue on the policy that was checked. */
async function saveCatalogueCapture(store: EventStore, command: AppendCommand,
  state: ReturnType<typeof newWatch>, changed: boolean): Promise<boolean> {
  command.signal?.throwIfAborted();
  const result = await store.append(command);
  // A concurrent publication can win without interrupting a successful unchanged capture.
  // Keep using only saved freshness; never retry the append or invent a failed check.
  if (result.status === 'conflict' && !changed && state.expiresAt > Date.now()) {
    return false;
  }
  if (result.status !== 'appended') throw new Error('Catalogue append unconfirmed');
  if (changed) {
    state.driftSequence = result.sequence;
  }
  command.signal?.throwIfAborted();
  return true;
}

/** Stop waiting for a capture when the caller withdraws permission. */
async function untilAborted<T>(work: Promise<T>, signal: AbortSignal) {
  const aborted = Promise.withResolvers<never>();
  /** Reject the wait as soon as the capture is cancelled. */
  function refuse() {
    aborted.reject(new Error('Catalogue watch stopped or timed out'));
  }
  signal.addEventListener('abort', refuse, { once: true });
  try {
    if (signal.aborted) refuse();
    return await Promise.race([work, aborted.promise]);
  } finally {
    signal.removeEventListener('abort', refuse);
  }
}
