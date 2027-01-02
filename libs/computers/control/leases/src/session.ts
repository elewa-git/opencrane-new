/** @file Grant desktop input to one checked session and stop it when permission lapses. */
import { randomUUID } from 'node:crypto';

import type { EventStore } from '@opencrane/event-store/jetstream';

import { grantSchema } from './commands.ts';
import { ControlFailure, type AccessCheck, type Grant, type Return } from './lease.types.ts';
import { hasWriterPhase, checkedControl, current, sameOwner, validReady } from './state.ts';

const permissionLifetimeMs = 1_500;
const accessRefreshMs = 250;

/** Prevent a new Server process from reopening its predecessor’s lease. */
export const writerProxyInstanceId = randomUUID();

/** Admit input for one checked lease and retain its delivery result during closure. */
export class WriterSlot
{
  private static active = new Map<string, WriterSlot>();
  private static consumed = new WeakMap<EventStore, Set<string>>();
  private static closed = new WeakMap<EventStore, Map<string, WriterSlot>>();
  private readonly key: string;
  private readonly input: Grant;
  private readonly store: EventStore;
  private readonly silo: string;
  private readonly checkAccess: AccessCheck;
  private owner = false;
  private claimed = false;
  private closed = false;
  private checking = false;
  private permissionUntil = 0;
  private leaseUntil = 0;
  private originalUntil = 0;
  private savedExpiresAt: string | undefined;
  private refreshTimer: ReturnType<typeof setInterval> | undefined;
  private deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingSends = new Set<Promise<void>>();
  private inputFailed = false;
  private readonly inputAbort = new AbortController();

  /** Validate the grant and bind this writer to one assistant in one silo. */
  constructor(store: EventStore, silo: string, raw: Grant, checkAccess: AccessCheck)
  {
    this.input = grantSchema.parse(raw);
    this.store = store;
    this.silo = silo;
    this.checkAccess = checkAccess;
    this.key = JSON.stringify([silo, this.input.assistantId]);
  }

  /** Recheck access after reading the computer and reject changes during verification. */
  private async verify()
  {
    const first = await current(this.store, this.silo, this.input.assistantId);
    await this.checkAccess();
    const second = await current(this.store, this.silo, this.input.assistantId);
    if (first.sequence !== second.sequence)
      throw new Error('Control changed');
    // Check access again after the computer read. That read can take ten seconds.
    const permissionUntil = performance.now() + permissionLifetimeMs;
    await this.checkAccess();
    if (performance.now() >= permissionUntil)
      throw new Error(ControlFailure.Unavailable);
    const savedExpiry = this.savedControl(second);
    this.updateDeadlines(savedExpiry.expiresAt, savedExpiry.originalExpiresAt);
    this.permissionUntil = permissionUntil;
    this.scheduleDeadline();
  }

  /** Require a live lease belonging to this session, server process and computer. */
  private savedControl(facts: Awaited<ReturnType<typeof current>>)
  {
    validReady(facts, this.input);
    const control = checkedControl(facts.control);
    if (!hasWriterPhase(control.phase)
      || !sameOwner(control, this.input)
      || control.writerSessionId !== this.input.writerSessionId
      || control.proxyInstanceId !== this.input.proxyInstanceId
      || !control.expiresAt || !control.originalExpiresAt
      || control.originalExpiresAt !== this.input.originalExpiresAt
      || Date.parse(control.expiresAt) <= Date.now()) {
      throw new Error(ControlFailure.Unavailable);
    }
    return { expiresAt: control.expiresAt, originalExpiresAt: control.originalExpiresAt };
  }

  /** Prevent clock changes and late renewals from reviving an expired writer. */
  private updateDeadlines(expiresAt: string, originalExpiresAt: string)
  {
    const monotonicNow = performance.now();
    if (this.leaseUntil && monotonicNow >= this.leaseUntil) {
      throw new Error(ControlFailure.Unavailable);
    }
    if (!this.originalUntil) {
      const originalRemaining = Date.parse(originalExpiresAt) - Date.now();
      this.originalUntil = monotonicNow + originalRemaining;
    }
    if (this.savedExpiresAt !== expiresAt) {
      // Change the monotonic deadline only when a saved renewal changes the expiry.
      const remaining = Date.parse(expiresAt) - Date.now();
      this.leaseUntil = Math.min(this.originalUntil, monotonicNow + remaining);
      this.savedExpiresAt = expiresAt;
    }
    if (monotonicNow >= this.leaseUntil || monotonicNow >= this.originalUntil) {
      throw new Error(ControlFailure.Unavailable);
    }
  }

  /** Abort queued input at the first deadline even if an access check is delayed. */
  private scheduleDeadline()
  {
    if (this.closed)
      return;
    if (this.deadlineTimer)
      clearTimeout(this.deadlineTimer);
    // Close queued input at the earliest deadline even while a refresh read is blocked.
    const deadline = Math.min(this.permissionUntil, this.leaseUntil, this.originalUntil);
    const remaining = Math.max(0, Math.ceil(deadline - performance.now()));
    this.deadlineTimer = setTimeout(this.close.bind(this), remaining);
    this.deadlineTimer.unref();
  }

  /** Reserve one slot and consume the lease only after verifying access. */
  async claim()
  {
    if (this.input.proxyInstanceId !== writerProxyInstanceId)
      return false;
    if (this.closed || this.owner || this.checking || WriterSlot.active.has(this.key))
      return false;
    let consumed = WriterSlot.consumed.get(this.store);
    if (!consumed) {
      consumed = new Set<string>();
      WriterSlot.consumed.set(this.store, consumed);
    }
    const leaseKey = JSON.stringify([this.key, this.input.leaseId]);
    if (consumed.has(leaseKey))
      return false;
    this.checking = true;
    WriterSlot.active.set(this.key, this);
    try {
      await this.verify();
    } catch {
      this.close();
      return false;
    } finally {
      this.checking = false;
    }
    if (this.closed)
      return false;
    // Consume once permission is proved and before any input is admitted.
    consumed.add(leaseKey);
    this.owner = true;
    this.claimed = true;
    this.refreshTimer = setInterval(this.scheduleRefresh.bind(this), accessRefreshMs);
    this.refreshTimer.unref();
    return true;
  }

  /** Close the slot if a fresh access or lease check fails. */
  private async refresh()
  {
    if (this.closed || this.checking)
      return;
    this.checking = true;
    try {
      await this.verify();
    } catch {
      this.close();
    } finally {
      this.checking = false;
    }
  }

  /** Run the periodic check without making the timer wait for the event store. */
  private scheduleRefresh()
  {
    void this.refresh();
  }

  /** Admit only the current session while its permission and lease remain valid. */
  allows(leaseId: string, writerSessionId: string)
  {
    const now = performance.now();
    return !this.closed && this.owner && now < this.permissionUntil
      && now < this.leaseUntil && leaseId === this.input.leaseId
      && writerSessionId === this.input.writerSessionId;
  }

  /** Track pending input and close the slot if forwarding fails. */
  send(bytes: Buffer, forward: (bytes: Buffer, signal: AbortSignal) => void | Promise<void>)
  {
    if (!this.allows(this.input.leaseId, this.input.writerSessionId))
      return false;
    try {
      const delivery = Promise.resolve(forward(bytes, this.inputAbort.signal));
      this.pendingSends.add(delivery);
      /** Remove a settled delivery from the list that closure must wait for. */
      const complete = () =>
      {
        this.pendingSends.delete(delivery);
      };
      /** Retain the failure so closure cannot report a clean delivery. */
      const failed = () =>
      {
        this.inputFailed = true;
        this.close();
        complete();
      };
      void delivery.then(complete, failed);
      return true;
    } catch {
      this.inputFailed = true;
      this.close();
      return false;
    }
  }

  /** Check whether every accepted input finished without a delivery failure. */
  async drain()
  {
    const pending = [...this.pendingSends];
    await Promise.allSettled(pending);
    return !this.inputFailed && this.pendingSends.size === 0;
  }

  /** Stop new and pending input and retain the claimed slot for closure checks. */
  close()
  {
    this.closed = true;
    this.owner = false;
    this.inputAbort.abort();
    if (this.refreshTimer)
      clearInterval(this.refreshTimer);
    if (this.deadlineTimer)
      clearTimeout(this.deadlineTimer);
    if (WriterSlot.active.get(this.key) === this)
      WriterSlot.active.delete(this.key);
    if (!this.claimed)
      return;
    let closed = WriterSlot.closed.get(this.store);
    if (!closed) {
      closed = new Map<string, WriterSlot>();
      WriterSlot.closed.set(this.store, closed);
    }
    closed.set(this.key, this);
  }

  /** Close only the matching session or recover its closed slot for a repeated request. */
  static closeCurrent(store: EventStore, silo: string, input: Return)
  {
    const key = JSON.stringify([silo, input.assistantId]);
    const active = WriterSlot.active.get(key);
    if (active?.store === store && active.input.writerSessionId === input.writerSessionId
      && sameOwner(active.input, input)) {
      active.close();
      return active;
    }
    const byComputer = WriterSlot.closed.get(store);
    const closed = byComputer?.get(key);
    if (closed?.input.writerSessionId === input.writerSessionId
      && sameOwner(closed.input, input))
      return closed;
    return undefined;
  }

  /** Allow renewal only while this process still has a live writer for the session. */
  static hasCurrent(silo: string, assistantId: string, writerSessionId: string)
  {
    const key = JSON.stringify([silo, assistantId]);
    const active = WriterSlot.active.get(key);
    return active?.input.writerSessionId === writerSessionId &&
      active.allows(active.input.leaseId, writerSessionId);
  }
}
