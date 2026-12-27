/** @file Record grants, renewals and returns against the current desktop writer lease. */
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

import { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import type { ComputerControl } from '@opencrane/auth-computers/models/computer-control';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  TakeoverEndReason, TakeoverEvent, takeoverClosureUnknownDataSchema, takeoverEndedWithProofDataSchema,
  takeoverRenewedDataSchema, takeoverReturnRequestedDataSchema, takeoverStartedLeaseDataSchema,
} from '@opencrane/events-computers-control/control';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import { endSchema, grantSchema, renewSchema, returnSchema } from './commands.ts';
import {
  ControlFailure, type AccessCheck, type End, type Grant, type Renew, type Return,
} from './lease.types.ts';
import { WriterSlot, writerProxyInstanceId } from './session.ts';
import { hasWriterPhase, checkedControl, current, sameOwner, validReady } from './state.ts';

/** Identify a closure recorded by the system when the requester cannot complete the return. */
const closureWriter = 'writer-closure';
/** Bound the read back of a saved writer change independently of the writer session. */
const verificationLimitMs = 10_000;
const maxLeaseMs = 120_000;
const closureWaitMs = 2_000;

/** Give a repeated command the same event identity on this computer stream. */
function commandId(eventId: string, subject: string)
{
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
    throw new Error(ControlFailure.Unavailable);
  if (result.status !== AppendStatus.Appended)
    throw new Error(ControlFailure.Conflict);
  const deadline = performance.now() + verificationLimitMs;
  const saved = await readEventAt(store, subject, result.sequence, deadline);
  if (!saved)
    throw new Error(ControlFailure.Unavailable);
  const expected = { ...event, time: saved.event.time };
  if (!isDeepStrictEqual(saved.event, expected))
    throw new Error(ControlFailure.Conflict);
  return current(store, silo, input.assistantId);
}

/** Recognise a retry only when its session, owner and any expiry details match. */
function repeated(control: ComputerControl | undefined, input: Return | Grant,
  phase: ComputerControl['phase'])
{
  if (!control || control.phase === ComputerControlPhase.Unverified || control.phase !== phase
    || control.commandId !== input.commandId || !sameOwner(control, input)
    || control.writerSessionId !== input.writerSessionId)
    return undefined;
  if ('expiresAt' in input && (control.expiresAt !== input.expiresAt
    || control.originalExpiresAt !== input.originalExpiresAt
    || control.proxyInstanceId !== input.proxyInstanceId))
    return undefined;
  return control;
}

/** Recover a previous closure result only for the same reason and writer. */
function repeatedEnd(control: ComputerControl, input: End)
{
  if (control.phase !== ComputerControlPhase.Ended && control.phase !== ComputerControlPhase.ClosureUnknown)
    return undefined;
  const retry = repeated(control, input, control.phase);
  const savedReason = control.phase === ComputerControlPhase.Ended
    ? control.reason
    : control.requestedEndReason;
  if (retry && savedReason === input.reason)
    return retry;
  return undefined;
}

/** Grant one short lease after the computer has confirmed that work is paused. */
export async function grantWriter(store: EventStore, silo: string, raw: Grant,
  checkAccess: AccessCheck)
{
  const input: Grant = grantSchema.parse(raw);
  if (input.proxyInstanceId !== writerProxyInstanceId)
    throw new Error(ControlFailure.Conflict);
  const facts = await current(store, silo, input.assistantId);
  const control = checkedControl(facts.control);
  const retry = repeated(control, input, ComputerControlPhase.Started);
  if (retry)
    return retry;
  validReady(facts, input);
  if (control.phase !== ComputerControlPhase.Paused || !sameOwner(control, input)
    || !control.quietReceiptId)
    throw new Error(ControlFailure.Conflict);
  const now = Date.now();
  const expires = Date.parse(input.expiresAt);
  const original = Date.parse(input.originalExpiresAt);
  if (expires <= now || expires > now + maxLeaseMs || original < expires
    || original > now + maxLeaseMs)
    throw new Error(ControlFailure.Conflict);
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
export async function renewWriter(store: EventStore, silo: string, raw: Renew,
  checkAccess: AccessCheck)
{
  const input: Renew = renewSchema.parse(raw);
  if (input.proxyInstanceId !== writerProxyInstanceId)
    throw new Error(ControlFailure.Conflict);
  const facts = await current(store, silo, input.assistantId);
  const control = checkedControl(facts.control);
  const retry = repeated(control, input, ComputerControlPhase.Renewed);
  if (retry)
    return retry;
  validReady(facts, input);
  if (!sameOwner(control, input) || !hasWriterPhase(control.phase)
    || control.writerSessionId !== input.writerSessionId
    || control.proxyInstanceId !== input.proxyInstanceId
    || control.originalExpiresAt !== input.originalExpiresAt
    || !WriterSlot.hasCurrent(silo, input.assistantId, input.writerSessionId)) {
    throw new Error(ControlFailure.Conflict);
  }
  const now = Date.now();
  const expires = Date.parse(input.expiresAt);
  if (!control.expiresAt || !control.originalExpiresAt
    || Date.parse(control.expiresAt) <= now
    || expires <= now || expires > now + maxLeaseMs
    || expires > Date.parse(control.originalExpiresAt))
    throw new Error(ControlFailure.Conflict);
  const { commandId: _commandId, ...renewedData } = input;
  const data = takeoverRenewedDataSchema.parse(renewedData);
  const subject = `computer-${input.assistantId}`;
  const event = envelope(silo, subject, TakeoverEvent.Renewed, data);
  const command = writerCommand(event, input, facts.sequence, checkAccess);
  const saved = await appendWriter(store, command, input);
  return checkedControl(saved.control);
}

/** Stop local input even if saving the request to return control fails. */
export async function returnWriter(store: EventStore, silo: string, raw: Return,
  checkAccess: AccessCheck)
{
  const input: Return = returnSchema.parse(raw);
  // Close immediately. A slow computer read must not keep the old input slot open.
  WriterSlot.closeCurrent(store, silo, input);
  const facts = await current(store, silo, input.assistantId);
  const control = checkedControl(facts.control);
  const retry = repeated(control, input, ComputerControlPhase.Returning);
  if (retry)
    return retry;
  if (!sameOwner(control, input) || !hasWriterPhase(control.phase)
    || control.writerSessionId !== input.writerSessionId)
    throw new Error(ControlFailure.Conflict);
  const { commandId: _commandId, ...returnedData } = input;
  const data = takeoverReturnRequestedDataSchema.parse(returnedData);
  const subject = `computer-${input.assistantId}`;
  const event = envelope(silo, subject, TakeoverEvent.ReturnRequested, data);
  const command = writerCommand(event, input, facts.sequence, checkAccess);
  const saved = await appendWriter(store, command, input);
  return checkedControl(saved.control);
}

/** Record whether input drained and keep work paused when proof is missing. */
export async function endWriter(store: EventStore, silo: string, raw: End,
  proveInputDrained: () => Promise<string | undefined>, checkAccess: AccessCheck)
{
  const input: End = endSchema.parse(raw);
  const slot = WriterSlot.closeCurrent(store, silo, input);
  const facts = await current(store, silo, input.assistantId);
  const control = checkedControl(facts.control);
  const retry = repeatedEnd(control, input);
  if (retry)
    return retry;
  if (!sameOwner(control, input)
    || (!hasWriterPhase(control.phase) && control.phase !== ComputerControlPhase.Returning)
    || control.writerSessionId !== input.writerSessionId
    || (input.reason === TakeoverEndReason.Returned && control.phase !== ComputerControlPhase.Returning)) {
    throw new Error(ControlFailure.Conflict);
  }
  const locallyDrained = slot
    ? await Promise.race([slot.drain(), delay(closureWaitMs, false, { ref: false })]) : false;
  let closureReceiptId: string | undefined;
  if (locallyDrained) {
    try {
      closureReceiptId = await Promise.race([
        proveInputDrained(), delay(closureWaitMs, undefined, { ref: false }),
      ]);
    } catch {
      // A missing Pod receipt cannot turn socket closure into proof of delivery.
    }
  }
  const { commandId: _commandId, reason: _reason, ...binding } = input;
  const subject = `computer-${input.assistantId}`;
  const system = input.reason !== TakeoverEndReason.Returned;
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
    canStartNewWork: input.reason === TakeoverEndReason.Returned });
  const event = envelope(silo, subject, TakeoverEvent.Ended, data);
  const command = writerCommand(event, input, facts.sequence, closureAccess, system);
  const saved = await appendWriter(store, command, input);
  return checkedControl(saved.control);
}

/** Allow the system to close a writer even when the requester has lost access. */
function accessNotRequired()
{
  return Promise.resolve();
}
