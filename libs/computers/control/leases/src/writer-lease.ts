import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { TakeoverEvent } from '@opencrane/events-computers-control/control';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { computerSummary, type ComputerControl, type ComputerSummary } from '@opencrane/auth/computer-summary';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import { readStreamSummary } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { takeoverStartedLeaseDataSchema, takeoverRenewedDataSchema,
  takeoverReturnRequestedDataSchema, takeoverEndedWithProofDataSchema,
  takeoverClosureUnknownDataSchema, takeoverEndReasonSchema } from '@opencrane/events-computers-control/control';
import { envelope } from '@opencrane/event-store/model-event';

const id = recordIdSchema;
const readyIdentity = z.object({ assistantId: id, computerId: id,
  generation: z.int().positive(), podUid: id });
const common = z.object({ commandId: id, assistantId: id, computerId: id,
  generation: z.int().positive(), podUid: id, conversationId: id,
  requesterId: id, requesterEventId: id, takeoverId: id, leaseId: id,
  writerSessionId: id });
const grantSchema = common.extend({ proxyInstanceId: id, expiresAt: z.iso.datetime(),
  originalExpiresAt: z.iso.datetime() }).strict();
const renewSchema = grantSchema.strict();
const returnSchema = common.strict();
const endSchema = common.extend({ reason: takeoverEndReasonSchema }).strict();
type Grant = z.infer<typeof grantSchema>;
type Renew = z.infer<typeof renewSchema>;
type Return = z.infer<typeof returnSchema>;
type End = z.infer<typeof endSchema>;
type AccessCheck = () => Promise<void>;
/** Identify a closure recorded by the system when the requester cannot complete the return. */
const closureWriter = 'writer-closure';
/** Bound the read back of a saved writer change independently of the writer session. */
const verificationLimitMs = 10_000;
const MAX_LEASE_MS = 120_000;
const CLOSURE_WAIT_MS = 2_000;
// A new server process cannot reopen a writer lease issued by its predecessor.
export const writerProxyInstanceId = randomUUID();

/** Keep a stable copy of the control state and its event position for this check. */
function take(summary: ComputerSummary, sequence: number) {
  return { control: structuredClone(summary.control), lifecycle: summary.lifecycle, sequence };
}
/** Read the computer summary within a bounded time before acting on its lease. */
async function current(store: EventStore, silo: string, assistantId: string) {
  const deadline = performance.now() + 10_000;
  return readStreamSummary(store, silo, `computer-${assistantId}`,
    computerSummary, deadline, take);
}
/** Refuse control when the saved lease state cannot be verified. */
function checkedControl(control: ComputerControl | undefined):
  Exclude<ComputerControl, { phase: 'unverified' }> {
  if (!control || control.phase === 'unverified') throw new Error('Control conflict');
  return control;
}
/** Bind each command to the same requester, chat, computer and lease. */
function sameOwner(control: Pick<Return, 'assistantId' | 'computerId' | 'generation' |
  'podUid' | 'conversationId' | 'requesterId' | 'requesterEventId' | 'takeoverId' |
  'leaseId'>, input: Return) {
  return control.assistantId === input.assistantId && control.computerId === input.computerId
    && control.generation === input.generation && control.podUid === input.podUid
    && control.conversationId === input.conversationId
    && control.requesterId === input.requesterId
    && control.requesterEventId === input.requesterEventId
    && control.takeoverId === input.takeoverId && control.leaseId === input.leaseId;
}
/** Give a repeated command the same event identity on this computer stream. */
function commandId(eventId: string, subject: string) {
  return sha256HexOfJson([subject, eventId]);
}
/** Bind the saved change to this command, member and original stream position. */
function writerCommand(event: EventEnvelope, input: Return, expectedSequence: number,
  checkAccess: AccessCheck, system = false)
{
  event.id = commandId(input.commandId, event.subject);
  event.commandId = input.commandId;
  event.source = EventSource.Server;
  if (system)
    event.principal = { kind: PrincipalKind.System, id: closureWriter };
  else
    event.principal = { kind: PrincipalKind.Human, id: input.requesterId };
  return { event, expectedSequence, checkAccess };
}

/** Check the entire saved event, preserving the first timestamp on a repeated command. */
async function appendWriter(store: EventStore, command: ReturnType<typeof writerCommand>,
  input: Return)
{
  const { event } = command;
  const { subject, silo } = event;
  const result = await store.append(command);
  if (result.status === AppendStatus.Unavailable)
    throw new Error('Control unavailable');
  if (result.status !== AppendStatus.Appended)
    throw new Error('Control conflict');
  const deadline = performance.now() + verificationLimitMs;
  const saved = await readEventAt(store, subject, result.sequence, deadline);
  if (!saved)
    throw new Error('Control unavailable');
  const expected = { ...event, time: saved.event.time };
  if (!isDeepStrictEqual(saved.event, expected))
    throw new Error('Control conflict');
  return current(store, silo, input.assistantId);
}

/** Recognise a retry only when its session, owner and any expiry details match. */
function repeated(control: ComputerControl | undefined, input: Return | Grant, phase: string) {
  if (!control || control.phase === 'unverified' || control.phase !== phase
    || control.commandId !== input.commandId || !sameOwner(control, input)
    || control.writerSessionId !== input.writerSessionId) return undefined;
  if ('expiresAt' in input && (control.expiresAt !== input.expiresAt
    || control.originalExpiresAt !== input.originalExpiresAt
    || control.proxyInstanceId !== input.proxyInstanceId)) return undefined;
  return control;
}
/** Recover a previous closure result only for the same reason and writer. */
function repeatedEnd(control: ComputerControl, input: End) {
  if (control.phase !== 'ended' && control.phase !== 'closure_unknown') return undefined;
  const retry = repeated(control, input, control.phase);
  const savedReason = control.phase === 'ended' ? control.reason : control.requestedEndReason;
  if (retry && savedReason === input.reason) return retry;
  return undefined;
}
/** Require the same ready computer generation and Pod that the requester saw. */
function validReady(facts: Awaited<ReturnType<typeof current>>, input: Return) {
  const ready = facts.lifecycle;
  if (ready?.event.type !== 'computer.ready') throw new Error('Computer unavailable');
  const data = readyIdentity.parse(ready.event.data);
  if (data.assistantId !== input.assistantId || data.computerId !== input.computerId
    || data.generation !== input.generation || data.podUid !== input.podUid) {
    throw new Error('Computer conflict');
  }
}
/** Grant one short lease after the computer has confirmed that work is paused. */
export async function grantWriter(store: EventStore, silo: string, raw: unknown,
  checkAccess: AccessCheck) {
  const input: Grant = grantSchema.parse(raw);
  if (input.proxyInstanceId !== writerProxyInstanceId) throw new Error('Control conflict');
  const facts = await current(store, silo, input.assistantId);
  const control = checkedControl(facts.control);
  const retry = repeated(control, input, 'started');
  if (retry) return retry;
  validReady(facts, input);
  if (control.phase !== 'paused' || !sameOwner(control, input)
    || !control.quietReceiptId) throw new Error('Control conflict');
  const now = Date.now();
  const expires = Date.parse(input.expiresAt);
  const original = Date.parse(input.originalExpiresAt);
  if (expires <= now || expires > now + MAX_LEASE_MS || original < expires
    || original > now + MAX_LEASE_MS) throw new Error('Control conflict');
  const data = takeoverStartedLeaseDataSchema.parse({
    assistantId: input.assistantId, computerId: input.computerId,
    generation: input.generation, podUid: input.podUid,
    conversationId: input.conversationId, requesterId: input.requesterId,
    requesterEventId: input.requesterEventId, takeoverId: input.takeoverId,
    leaseId: input.leaseId, affectedTurnIds: control.affectedTurnIds,
    writerSessionId: input.writerSessionId, proxyInstanceId: input.proxyInstanceId,
    expiresAt: input.expiresAt, originalExpiresAt: input.originalExpiresAt,
    quietReceiptId: control.quietReceiptId,
  });
  const subject = `computer-${input.assistantId}`;
  const event = envelope(silo, subject, TakeoverEvent.Started, data);
  const command = writerCommand(event, input, facts.sequence, checkAccess);
  const saved = await appendWriter(store, command, input);
  return checkedControl(saved.control);
}
/** Renew a live writer session without extending the original deadline. */
export async function renewWriter(store: EventStore, silo: string, raw: unknown,
  checkAccess: AccessCheck) {
  const input: Renew = renewSchema.parse(raw);
  if (input.proxyInstanceId !== writerProxyInstanceId) throw new Error('Control conflict');
  const facts = await current(store, silo, input.assistantId);
  const control = checkedControl(facts.control);
  const retry = repeated(control, input, 'renewed');
  if (retry) return retry;
  validReady(facts, input);
  if (!sameOwner(control, input) || !['started', 'renewed'].includes(control.phase)
    || control.writerSessionId !== input.writerSessionId
    || control.proxyInstanceId !== input.proxyInstanceId
    || control.originalExpiresAt !== input.originalExpiresAt
    || !WriterSlot.hasCurrent(silo, input.assistantId, input.writerSessionId)) {
    throw new Error('Control conflict');
  }
  const now = Date.now();
  const expires = Date.parse(input.expiresAt);
  if (!control.expiresAt || !control.originalExpiresAt
    || Date.parse(control.expiresAt) <= now
    || expires <= now || expires > now + MAX_LEASE_MS
    || expires > Date.parse(control.originalExpiresAt)) throw new Error('Control conflict');
  const { commandId: _commandId, ...renewedData } = input;
  const data = takeoverRenewedDataSchema.parse(renewedData);
  const subject = `computer-${input.assistantId}`;
  const event = envelope(silo, subject, TakeoverEvent.Renewed, data);
  const command = writerCommand(event, input, facts.sequence, checkAccess);
  const saved = await appendWriter(store, command, input);
  return checkedControl(saved.control);
}
/** Stop local input even if saving the request to return control fails. */
export async function returnWriter(store: EventStore, silo: string, raw: unknown,
  checkAccess: AccessCheck) {
  const input: Return = returnSchema.parse(raw);
  // Close immediately. A slow computer read must not keep the old input slot open.
  WriterSlot.closeCurrent(store, silo, input);
  const facts = await current(store, silo, input.assistantId);
  const control = checkedControl(facts.control);
  const retry = repeated(control, input, 'returning');
  if (retry) return retry;
  if (!sameOwner(control, input) || !['started', 'renewed'].includes(control.phase)
    || control.writerSessionId !== input.writerSessionId) throw new Error('Control conflict');
  const { commandId: _commandId, ...returnedData } = input;
  const data = takeoverReturnRequestedDataSchema.parse(returnedData);
  const subject = `computer-${input.assistantId}`;
  const event = envelope(silo, subject, TakeoverEvent.ReturnRequested, data);
  const command = writerCommand(event, input, facts.sequence, checkAccess);
  const saved = await appendWriter(store, command, input);
  return checkedControl(saved.control);
}

/** Record whether input drained and keep work paused when proof is missing. */
export async function endWriter(store: EventStore, silo: string, raw: unknown,
  proveInputDrained: () => Promise<string | undefined>, checkAccess: AccessCheck) {
  const input: End = endSchema.parse(raw);
  const slot = WriterSlot.closeCurrent(store, silo, input);
  const facts = await current(store, silo, input.assistantId);
  const control = checkedControl(facts.control);
  const retry = repeatedEnd(control, input);
  if (retry) return retry;
  if (!sameOwner(control, input) || !['started', 'renewed', 'returning'].includes(control.phase)
    || control.writerSessionId !== input.writerSessionId
    || (input.reason === 'returned' && control.phase !== 'returning')) {
    throw new Error('Control conflict');
  }
  const locallyDrained = slot
    ? await Promise.race([slot.drain(), delay(CLOSURE_WAIT_MS, false, { ref: false })]) : false;
  let closureReceiptId: string | undefined;
  if (locallyDrained) {
    try {
      closureReceiptId = await Promise.race([
        proveInputDrained(), delay(CLOSURE_WAIT_MS, undefined, { ref: false }),
      ]);
    } catch {
      // A missing Pod receipt cannot turn socket closure into proof of delivery.
    }
  }
  const { commandId: _commandId, reason: _reason, ...binding } = input;
  const subject = `computer-${input.assistantId}`;
  const system = input.reason !== 'returned';
  const closureAccess = system ? accessNotRequired : checkAccess;
  if (!closureReceiptId) {
    const data = takeoverClosureUnknownDataSchema.parse({ ...binding,
      requestedEndReason: input.reason });
    const event = envelope(silo, subject, TakeoverEvent.ClosureUnknown, data);
    const command = writerCommand(event, input, facts.sequence, closureAccess, system);
    const saved = await appendWriter(store, command, input);
    return checkedControl(saved.control);
  }
  const data = takeoverEndedWithProofDataSchema.parse({ ...binding, reason: input.reason,
    closureReceiptId, startedAt: control.startedAt, endedAt: new Date().toISOString(),
    canStartNewWork: input.reason === 'returned' });
  const event = envelope(silo, subject, TakeoverEvent.Ended, data);
  const command = writerCommand(event, input, facts.sequence, closureAccess, system);
  const saved = await appendWriter(store, command, input);
  return checkedControl(saved.control);
}
/** Allow the system to close a writer even when the requester has lost access. */
function accessNotRequired() { return Promise.resolve(); }

export class WriterSlot {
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
  constructor(store: EventStore, silo: string, raw: unknown, checkAccess: AccessCheck) {
    this.input = grantSchema.parse(raw);
    this.store = store;
    this.silo = silo;
    this.checkAccess = checkAccess;
    this.key = JSON.stringify([silo, this.input.assistantId]);
  }

  /** Recheck access after reading the computer and reject changes during verification. */
  private async verify() {
    const first = await current(this.store, this.silo, this.input.assistantId);
    await this.checkAccess();
    const second = await current(this.store, this.silo, this.input.assistantId);
    if (first.sequence !== second.sequence) throw new Error('Control changed');
    // Check access again after the computer read. That read can take ten seconds.
    const permissionUntil = performance.now() + 1500;
    await this.checkAccess();
    if (performance.now() >= permissionUntil) throw new Error('Control unavailable');
    const savedExpiry = this.savedControl(second);
    this.updateDeadlines(savedExpiry.expiresAt, savedExpiry.originalExpiresAt);
    this.permissionUntil = permissionUntil;
    this.scheduleDeadline();
  }

  /** Require a live lease belonging to this session, server process and computer. */
  private savedControl(facts: Awaited<ReturnType<typeof current>>) {
    validReady(facts, this.input);
    const control = checkedControl(facts.control);
    if (!['started', 'renewed'].includes(control.phase)
      || !sameOwner(control, this.input)
      || control.writerSessionId !== this.input.writerSessionId
      || control.proxyInstanceId !== this.input.proxyInstanceId
      || !control.expiresAt || !control.originalExpiresAt
      || control.originalExpiresAt !== this.input.originalExpiresAt
      || Date.parse(control.expiresAt) <= Date.now()) {
      throw new Error('Control unavailable');
    }
    return { expiresAt: control.expiresAt, originalExpiresAt: control.originalExpiresAt };
  }

  /** Prevent clock changes and late renewals from reviving an expired writer. */
  private updateDeadlines(expiresAt: string, originalExpiresAt: string) {
    const monotonicNow = performance.now();
    if (this.leaseUntil && monotonicNow >= this.leaseUntil) {
      throw new Error('Control unavailable');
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
      throw new Error('Control unavailable');
    }
  }

  /** Abort queued input at the first deadline even if an access check is delayed. */
  private scheduleDeadline() {
    if (this.closed) return;
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
    // Close queued input at the earliest deadline even while a refresh read is blocked.
    const deadline = Math.min(this.permissionUntil, this.leaseUntil, this.originalUntil);
    const remaining = Math.max(0, Math.ceil(deadline - performance.now()));
    this.deadlineTimer = setTimeout(this.close.bind(this), remaining);
    this.deadlineTimer.unref();
  }

  /** Reserve one slot and consume the lease only after verifying access. */
  async claim() {
    if (this.input.proxyInstanceId !== writerProxyInstanceId) return false;
    if (this.closed || this.owner || this.checking || WriterSlot.active.has(this.key)) return false;
    let consumed = WriterSlot.consumed.get(this.store);
    if (!consumed) {
      consumed = new Set();
      WriterSlot.consumed.set(this.store, consumed);
    }
    const leaseKey = JSON.stringify([this.key, this.input.leaseId]);
    if (consumed.has(leaseKey)) return false;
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
    if (this.closed) return false;
    // Consume once permission is proved and before any input is admitted.
    consumed.add(leaseKey);
    this.owner = true;
    this.claimed = true;
    this.refreshTimer = setInterval(this.scheduleRefresh.bind(this), 250);
    this.refreshTimer.unref();
    return true;
  }
  /** Close the slot if a fresh access or lease check fails. */
  private async refresh() {
    if (this.closed || this.checking) return;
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
  private scheduleRefresh() {
    void this.refresh();
  }
  /** Admit only the current session while its permission and lease remain valid. */
  allows(leaseId: string, writerSessionId: string) {
    const now = performance.now();
    return !this.closed && this.owner && now < this.permissionUntil
      && now < this.leaseUntil && leaseId === this.input.leaseId
      && writerSessionId === this.input.writerSessionId;
  }
  /** Track pending input and close the slot if forwarding fails. */
  send(bytes: Buffer, forward: (bytes: Buffer, signal: AbortSignal) => void | Promise<void>) {
    if (!this.allows(this.input.leaseId, this.input.writerSessionId)) return false;
    try {
      const delivery = Promise.resolve(forward(bytes, this.inputAbort.signal));
      this.pendingSends.add(delivery);
      /** Remove a settled delivery from the list that closure must wait for. */
      const complete = () => { this.pendingSends.delete(delivery); };
      /** Retain the failure so closure cannot report a clean delivery. */
      const failed = () => { this.inputFailed = true; this.close(); complete(); };
      void delivery.then(complete, failed);
      return true;
    } catch {
      this.inputFailed = true;
      this.close();
      return false;
    }
  }
  /** Check whether every accepted input finished without a delivery failure. */
  async drain() {
    const pending = [...this.pendingSends];
    await Promise.allSettled(pending);
    return !this.inputFailed && this.pendingSends.size === 0;
  }
  /** Stop new and pending input and retain the claimed slot for closure checks. */
  close() {
    this.closed = true;
    this.owner = false;
    this.inputAbort.abort();
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
    if (WriterSlot.active.get(this.key) === this) WriterSlot.active.delete(this.key);
    if (!this.claimed) return;
    let closed = WriterSlot.closed.get(this.store);
    if (!closed) {
      closed = new Map();
      WriterSlot.closed.set(this.store, closed);
    }
    closed.set(this.key, this);
  }
  /** Close only the matching session or recover its closed slot for a repeated request. */
  static closeCurrent(store: EventStore, silo: string, input: Return) {
    const key = JSON.stringify([silo, input.assistantId]);
    const active = WriterSlot.active.get(key);
    if (active?.store === store && active.input.writerSessionId === input.writerSessionId
      && sameOwner(active.input, input)) {
      active.close();
      return active;
    }
    const closed = WriterSlot.closed.get(store)?.get(key);
    if (closed?.input.writerSessionId === input.writerSessionId
      && sameOwner(closed.input, input)) return closed;
    return undefined;
  }
  /** Allow renewal only while this process still has a live writer for the session. */
  static hasCurrent(silo: string, assistantId: string, writerSessionId: string) {
    const key = JSON.stringify([silo, assistantId]);
    const active = WriterSlot.active.get(key);
    return active?.input.writerSessionId === writerSessionId &&
      active.allows(active.input.leaseId, writerSessionId);
  }
}
