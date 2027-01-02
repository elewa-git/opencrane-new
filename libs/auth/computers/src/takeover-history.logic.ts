/** @file Accept each takeover record only when it follows the request and Computer already saved. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  TakeoverEndReason, TakeoverEvent, takeoverRequestedDataSchema, takeoverPausingDataSchema,
  takeoverPausedDataSchema, takeoverFailedDataSchema, takeoverStartedLeaseDataSchema,
  takeoverRenewedDataSchema, takeoverReturnRequestedDataSchema, takeoverEndedWithProofDataSchema,
  takeoverClosureUnknownDataSchema,
} from '@opencrane/events-computers-control/control';

import { ComputerControlPhase, type ControlPhase } from './models/control-phase.model.ts';
import type { VerifiedControl } from './models/computer-control.model.ts';
import type { ComputerSummary } from './models/computer-summary.model.ts';

const missingCommandId = '';

const commandId = z.string();

const writerPhases = new Set<ControlPhase>([
  ComputerControlPhase.Started, ComputerControlPhase.Renewed, ComputerControlPhase.Returning,
]);

/** Route each takeover record to the checks for its transition. */
export function addComputerControl(summary: ComputerSummary, row: StoredEvent)
{
  const type = row.event.type;
  if (type === TakeoverEvent.Requested) {
    const details = takeoverRequestedDataSchema.parse(row.event.data);
    summary.control = { ...details, phase: ComputerControlPhase.Requested, position: row.sequence,
      commandId: commandId.parse(row.event.commandId), requestedAt: row.event.time };
  }
  if (type === TakeoverEvent.Pausing || type === TakeoverEvent.Paused
    || type === TakeoverEvent.Failed) {
    addControl(summary, row);
  }
  if (type === TakeoverEvent.Started || type === TakeoverEvent.Renewed
    || type === TakeoverEvent.ReturnRequested) {
    addWriterControl(summary, row);
  }
  if (type === TakeoverEvent.ClosureUnknown) {
    addUnknownClosure(summary, row);
  }
  if (type === TakeoverEvent.Ended) {
    addEndedWriter(summary, row);
  }
}
const controlSchemas = {
  [ComputerControlPhase.Pausing]: takeoverPausingDataSchema,
  [ComputerControlPhase.Paused]: takeoverPausedDataSchema,
  [ComputerControlPhase.Failed]: takeoverFailedDataSchema,
};
type PausePhase = keyof typeof controlSchemas;
/** Accept a pause or failure only for the current request and Computer. */
function addControl(summary: ComputerSummary, row: StoredEvent)
{
  let phase: PausePhase = ComputerControlPhase.Pausing;
  if (row.event.type === TakeoverEvent.Paused)
    phase = ComputerControlPhase.Paused;
  if (row.event.type === TakeoverEvent.Failed)
    phase = ComputerControlPhase.Failed;
  const parsed = controlSchemas[phase].safeParse(row.event.data);
  const details = parsed.data;
  const control = summary.control;
  if (!details || !control || control.phase === ComputerControlPhase.Unverified
    || !matchingPause(details, control, phase)) {
    summary.control = { phase: ComputerControlPhase.Unverified, position: row.sequence };
  } else {
    summary.control = { ...control, phase, position: row.sequence };
    if ('reason' in details) {
      summary.control.reason = details.reason;
    }
    if ('supervisorEpoch' in details) {
      summary.control.supervisorEpoch = details.supervisorEpoch;
      summary.control.bridgeEpoch = details.bridgeEpoch;
    }
    if (phase === ComputerControlPhase.Paused)
      summary.control.quietReceiptId = row.event.id;
  }
}
/** Require the same takeover, Computer generation, Pod and affected turns. */
function matchingPause(details: { assistantId: string; computerId: string;
  generation: number; podUid: string; takeoverId: string; affectedTurnIds: string[];
  supervisorEpoch?: string },
  control: VerifiedControl,
  phase: PausePhase)
{
  return validControlPhase(control, phase, details)
    && details.takeoverId === control.takeoverId
    && details.computerId === control.computerId
    && details.assistantId === control.assistantId
    && details.generation === control.generation && details.podUid === control.podUid
    && sameAffectedTurns(details.affectedTurnIds, control.affectedTurnIds);
}
/** Tie each writer transition to the original requester and desktop lease. */
function sameWriterBinding(details: { assistantId: string; computerId: string;
  generation: number; podUid: string; conversationId: string; requesterId: string;
  requesterEventId: string; takeoverId: string; leaseId: string },
  control: VerifiedControl)
{
  return details.assistantId === control.assistantId && details.computerId === control.computerId
    && details.generation === control.generation && details.podUid === control.podUid
    && details.conversationId === control.conversationId
    && details.requesterId === control.requesterId
    && details.requesterEventId === control.requesterEventId
    && details.takeoverId === control.takeoverId && details.leaseId === control.leaseId;
}
/** Leave control unverified if no writer transition matches the current lease. */
function addWriterControl(summary: ComputerSummary, row: StoredEvent)
{
  const type = row.event.type;
  const control = summary.control;
  if (control && control.phase !== ComputerControlPhase.Unverified) {
    if (type === TakeoverEvent.Started && addStartedWriter(summary, row, control))
      return;
    if (type === TakeoverEvent.Renewed && addRenewedWriter(summary, row, control))
      return;
    if (type === TakeoverEvent.ReturnRequested
      && addReturnedWriter(summary, row, control))
      return;
  }
  summary.control = { phase: ComputerControlPhase.Unverified, position: row.sequence };
}
/** Open a writer session only after the same request has a quiet receipt. */
function addStartedWriter(summary: ComputerSummary, row: StoredEvent,
  control: VerifiedControl)
{
  const parsed = takeoverStartedLeaseDataSchema.safeParse(row.event.data);
  const details = parsed.data;
  if (!details || control.phase !== ComputerControlPhase.Paused || !sameWriterBinding(details, control)
    || details.quietReceiptId !== control.quietReceiptId
    || !sameAffectedTurns(details.affectedTurnIds, control.affectedTurnIds))
    return false;
  summary.control = { ...control, ...details, phase: ComputerControlPhase.Started,
    position: row.sequence,
    commandId: row.event.commandId ?? missingCommandId, startedAt: row.event.time };
  return true;
}
/** Accept a renewal only for the active writer, proxy and original expiry. */
function addRenewedWriter(summary: ComputerSummary, row: StoredEvent,
  control: VerifiedControl)
{
  const parsed = takeoverRenewedDataSchema.safeParse(row.event.data);
  const details = parsed.data;
  if (!details || (control.phase !== ComputerControlPhase.Started
      && control.phase !== ComputerControlPhase.Renewed)
    || !sameWriterBinding(details, control)
    || details.writerSessionId !== control.writerSessionId
    || details.originalExpiresAt !== control.originalExpiresAt
    || details.proxyInstanceId !== control.proxyInstanceId)
    return false;
  summary.control = { ...control, expiresAt: details.expiresAt,
    phase: ComputerControlPhase.Renewed, position: row.sequence,
    commandId: row.event.commandId ?? missingCommandId };
  return true;
}
/** Require the active writer to match the request to return control. */
function addReturnedWriter(summary: ComputerSummary, row: StoredEvent,
  control: VerifiedControl)
{
  const parsed = takeoverReturnRequestedDataSchema.safeParse(row.event.data);
  const details = parsed.data;
  if (!details || (control.phase !== ComputerControlPhase.Started
      && control.phase !== ComputerControlPhase.Renewed)
    || !sameWriterBinding(details, control)
    || details.writerSessionId !== control.writerSessionId)
    return false;
  summary.control = { ...control, phase: ComputerControlPhase.Returning, position: row.sequence,
    commandId: row.event.commandId ?? missingCommandId };
  return true;
}
/** Keep input paused when the proxy cannot prove that a session ended. */
function addUnknownClosure(summary: ComputerSummary, row: StoredEvent)
{
  const control = summary.control;
  const parsed = takeoverClosureUnknownDataSchema.safeParse(row.event.data);
  const details = parsed.data;
  if (!control || control.phase === ComputerControlPhase.Unverified || !details
    || !writerPhases.has(control.phase)
    || !sameWriterBinding(details, control)
    || details.writerSessionId !== control.writerSessionId
    || (details.requestedEndReason === TakeoverEndReason.Returned
      && control.phase !== ComputerControlPhase.Returning)) {
    summary.control = { phase: ComputerControlPhase.Unverified, position: row.sequence };
    return;
  }
  summary.control = { ...control, requestedEndReason: details.requestedEndReason,
    phase: ComputerControlPhase.ClosureUnknown, position: row.sequence,
    commandId: row.event.commandId ?? missingCommandId };
}
/** Release the pause only for a confirmed return by the matching writer. */
function addEndedWriter(summary: ComputerSummary, row: StoredEvent)
{
  const control = summary.control;
  const parsed = takeoverEndedWithProofDataSchema.safeParse(row.event.data);
  const details = parsed.data;
  if (!control || control.phase === ComputerControlPhase.Unverified || !details
    || !writerPhases.has(control.phase)
    || !sameWriterBinding(details, control)
    || details.writerSessionId !== control.writerSessionId
    || details.startedAt !== control.startedAt
    || details.canStartNewWork !== (details.reason === TakeoverEndReason.Returned)) {
    // Older end records do not contain proof and cannot release the pause.
    summary.control = { phase: ComputerControlPhase.Unverified, position: row.sequence };
    return;
  }
  summary.control = { ...control, ...details, phase: ComputerControlPhase.Ended, position: row.sequence,
    commandId: row.event.commandId ?? missingCommandId };
}
/** Check the prior phase and the supervisor identity before changing a pause. */
function validControlPhase(control: VerifiedControl,
  phase: PausePhase, details: { generation: number; supervisorEpoch?: string })
{
  if (phase === ComputerControlPhase.Paused) {
    return control.phase === ComputerControlPhase.Pausing
      && details.supervisorEpoch === control.supervisorEpoch;
  }
  if (phase === ComputerControlPhase.Pausing)
    return control.phase === ComputerControlPhase.Requested;
  return control.phase === ComputerControlPhase.Requested
    || control.phase === ComputerControlPhase.Pausing;
}
/** Compare the affected turns without depending on their recorded order. */
function sameAffectedTurns(first: string[], second: string[])
{
  const sortedFirst = [...first];
  const sortedSecond = [...second];
  sortedFirst.sort();
  sortedSecond.sort();
  return isDeepStrictEqual(sortedFirst, sortedSecond);
}
