/** @file Rebuild the current Computer, active turns and control requests for access checks. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import {
  computerTurnStartedDataSchema as startDetails, computerTurnClosedDataSchema as closeDetails,
} from '@opencrane/events-computers-turns';
import {
  ComputerTurnEventType, nativeDelegationTask,
} from '@opencrane/events-computers/delegation';
import {
  computerClaimed, computerResumed, isComputerLifecycle,
} from '@opencrane/events-computers/lifecycle';
import {
  TakeoverEndReason, TakeoverEvent, TakeoverPreparation, takeoverRequestedDataSchema,
  takeoverPausingDataSchema, takeoverPausedDataSchema, takeoverFailedDataSchema,
  takeoverStartedLeaseDataSchema, takeoverRenewedDataSchema, takeoverReturnRequestedDataSchema,
  takeoverEndedWithProofDataSchema, takeoverClosureUnknownDataSchema, takeoverEndReasonSchema,
} from '@opencrane/events-computers-control/control';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';

const missingCommandId = '';
const defaultReadMs = 10_000;
const distinctValueLimit = 2;
const summaryLimit = 64;
const summaryBudgetBytes = 48 * 1024 * 1024;
const turnBytes = 256;
const threadBytes = 768;
const startCommandBytes = 2048;
const commandId = z.string();

/** Describe how much of a Computer takeover the saved records have confirmed. */
export const ComputerControlPhase = {
  /** The member asked to take control. The bridge must first stop accepting work. */
  Requested: 'requested',
  /** The supervisor accepted the request. Work may still be active. */
  Pausing: 'pausing',
  /** The supervisor confirmed that the affected turns and desktop are idle. */
  Paused: 'paused',
  /** The pause deadline passed without the required confirmation. */
  Failed: 'failed',
  /** A single writer may send input for the approved lease. */
  Started: 'started',
  /** The same writer received another interval within the original lease. */
  Renewed: 'renewed',
  /** The member requested return of the desktop to the assistant. */
  Returning: 'returning',
  /** The proxy confirmed closure of the writer session. */
  Ended: 'ended',
  /** The proxy has yet to confirm closure. Keep new work paused. */
  ClosureUnknown: 'closure_unknown',
  /** The saved records cannot prove a valid transition. Grant no new access. */
  Unverified: 'unverified',
} as const;

type ControlPhase = typeof ComputerControlPhase[keyof typeof ComputerControlPhase];
type PreparationReason = typeof TakeoverPreparation[keyof typeof TakeoverPreparation];
type ExecutionMode = typeof TurnExecutionMode[keyof typeof TurnExecutionMode];

/** Replay only control transitions consistent with the original request and Computer. */
export type ComputerControl = (Omit<z.infer<typeof takeoverRequestedDataSchema>, 'reason'> & {
  /** Last transition supported by a matching record. */
  phase: Exclude<ControlPhase, typeof ComputerControlPhase.Unverified>;
  /** Explain the request, a failed pause or why the lease ended. */
  reason: PreparationReason | z.infer<typeof takeoverEndReasonSchema>;
  /** Tie the pause receipt to the same supervisor process. */
  supervisorEpoch?: string;
  /** Identify the bridge that accepted the matching stop. */
  bridgeEpoch?: string;
  /** Identify the proof required before a writer session can start. */
  quietReceiptId?: string;
  /** Identify the only writer allowed to control this desktop. */
  writerSessionId?: string;
  /** Tie renewals to the proxy that opened the lease. */
  proxyInstanceId?: string;
  /** Current lease expiry, including accepted renewals. */
  expiresAt?: string;
  /** Latest expiry allowed by the original grant. */
  originalExpiresAt?: string;
  /** Record when the proxy admitted the writer. */
  startedAt?: string;
  /** Record when the proxy confirmed closure. */
  endedAt?: string;
  /** Identify the closure confirmation for this writer. */
  closureReceiptId?: string;
  /** Retain the reason for closing while confirmation is missing. */
  requestedEndReason?: z.infer<typeof takeoverEndReasonSchema>;
  /** Permit more work only after a confirmed return to the assistant. */
  canStartNewWork?: boolean;
  /** Sequence of the most recent transition in the Computer stream. */
  position: number;
  /** Match a retried request with its saved command. */
  commandId: string;
  /** Start the pause deadline at the saved request time. */
  requestedAt: string;
}) | {
  /** Deny access when the saved transition cannot be verified. */
  phase: typeof ComputerControlPhase.Unverified;
  /** Record the position where verification failed. */
  position: number;
};

type VerifiedControl = Exclude<ComputerControl, { phase: typeof ComputerControlPhase.Unverified }>;

const writerPhases = new Set<ControlPhase>([
  ComputerControlPhase.Started, ComputerControlPhase.Renewed, ComputerControlPhase.Returning,
]);

/** Return a copy of the latest control decision within the access deadline. */
export async function readComputerControl(store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string, assistantId: string, deadline = performance.now() + defaultReadMs)
{
  /** Keep callers from holding a mutable reference to the saved summary. */
  function take(summary: ComputerSummary)
  {
    return structuredClone(summary.control);
  }
  return readStreamSummary(store, silo, `computer-${assistantId}`,
    computerSummary, deadline, take);
}

/** Retain enough of a saved turn to check access and prevent duplicate starts or closes. */
export type TurnSummary = {
  /** Remember a start even when its close arrived first. */
  hasStart: boolean;
  /** Use only the first recorded end of a turn, if present. */
  firstClose: {
    /** Position of the first close record. */
    sequence: number;
    /** Final outcome of this turn. */
    status: z.infer<typeof closeDetails>['status'];
    /** Match the budget stop that interrupted this turn, when present. */
    budgetStopId?: string | undefined;
  } | undefined;
  /** Keep the original start while the turn remains active. */
  firstStart?: StoredEvent;
  /** Preserve the most recent private execution restriction. */
  lastStartExecutionMode?: ExecutionMode | undefined;
  /** Recognise repeated starts for the same caller and command. */
  startCommandKeys?: Set<string>;
};

/** Keep up to two distinct values per check so a change of owner or turn is visible. */
export type ThreadSummary = {
  /** Identify the member and conversation that used this thread. */
  owners: Set<string>;
  /** Identify turns that have used the thread. */
  startedTurnIds: Set<string>;
  /** Identify turns that required restricted execution. */
  restrictedTurnIds: Set<string>;
};

/** Rebuild the access facts for a single Computer from its saved events. */
export type ComputerSummary = {
  /** Keep the current takeover if a member has requested control. */
  control?: ComputerControl;
  /** Latest lifecycle change, excluding turn activity. */
  lifecycle: StoredEvent | undefined;
  /** Most recent claim linking the Computer and assistant. */
  claim: StoredEvent | undefined;
  /** Most recent claim or resumption used to check a connection pass. */
  grant: StoredEvent | undefined;
  /** Look up the first start and close of each turn. */
  turns: Map<string, TurnSummary>;
  /** Detect incompatible use of a thread across turns. */
  threads: Map<string, ThreadSummary>;
  /** Count distinct pending starts when estimating memory use. */
  startCommandCount: number;
};

/** Start with separate indexes for turns and threads before replaying the computer's events. */
function emptyComputer(): ComputerSummary
{
  return { lifecycle: undefined, claim: undefined, grant: undefined,
    turns: new Map<string, TurnSummary>(), threads: new Map<string, ThreadSummary>(),
    startCommandCount: 0 };
}
/** Apply one record without treating a native child task as an access grant. */
function addComputer(summary: ComputerSummary, row: StoredEvent)
{
  const type = row.event.type;
  if (type === ComputerTurnEventType.Started) {
    const details = startDetails.parse(row.event.data);
    // Keep native task records from granting permission to make calls.
    if (details.task === nativeDelegationTask)
      return;
    addStart(summary, row, details);
    return;
  }
  if (type === ComputerTurnEventType.Closed) {
    const details = closeDetails.parse(row.event.data);
    if (details.task === nativeDelegationTask)
      return;
    addClose(summary, row, details);
    return;
  }
  addComputerControl(summary, row);
  if (isComputerLifecycle(type))
    summary.lifecycle = row;
  if (type === computerClaimed)
    summary.claim = row;
  if (type === computerClaimed || type === computerResumed)
    summary.grant = row;
}
/** Route each takeover record to the checks for its transition. */
function addComputerControl(summary: ComputerSummary, row: StoredEvent)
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
/** Retain the first close and release the memory reserved for pending commands. */
function addClose(summary: ComputerSummary, row: StoredEvent,
  details: z.infer<typeof closeDetails>)
{
  const previous = summary.turns.get(details.turnId);
  if (previous?.firstClose)
    return;
  summary.startCommandCount -= previous?.startCommandKeys?.size ?? 0;
  const firstClose: NonNullable<TurnSummary['firstClose']> = {
    sequence: row.sequence, status: details.status,
  };
  const closedTurn: TurnSummary = { hasStart: previous?.hasStart ?? false, firstClose };
  if ('budgetStopId' in details && details.budgetStopId) {
    firstClose.budgetStopId = details.budgetStopId;
  }
  summary.turns.set(details.turnId, closedTurn);
}
/** Track each distinct start and remember when the thread required restricted access. */
function addStart(summary: ComputerSummary, row: StoredEvent,
  details: z.infer<typeof startDetails>)
{
  let turn = summary.turns.get(details.turnId);
  if (!turn) {
    turn = { hasStart: true, firstClose: undefined, firstStart: row,
      startCommandKeys: new Set<string>() };
    summary.turns.set(details.turnId, turn);
  }
  turn.hasStart = true;
  if (!turn.firstClose) {
    turn.lastStartExecutionMode = details.executionMode;
    const principal = row.event.principal;
    const commandKey = JSON.stringify([
      principal?.kind, principal?.id, row.event.commandId,
    ]);
    if (turn.startCommandKeys && !turn.startCommandKeys.has(commandKey)) {
      turn.startCommandKeys.add(commandKey);
      summary.startCommandCount++;
    }
  }
  let thread = summary.threads.get(details.threadId);
  if (!thread) {
    thread = {
      owners: new Set<string>(),
      startedTurnIds: new Set<string>(),
      restrictedTurnIds: new Set<string>(),
    };
    summary.threads.set(details.threadId, thread);
  }
  addDistinct(thread.owners, JSON.stringify([details.requesterId, details.conversationId]));
  addDistinct(thread.startedTurnIds, details.turnId);
  if (details.executionMode === TurnExecutionMode.Restricted)
    addDistinct(thread.restrictedTurnIds, details.turnId);
}
/** Keep only enough distinct values to detect conflicting identities. */
function addDistinct(values: Set<string>, value: string)
{
  // Keep two values: they answer whether any value differs from the one being checked.
  if (values.size < distinctValueLimit)
    values.add(value);
}
/** Rebuild access checks on demand within the memory budget for Computer summaries. */
export const computerSummary: SummaryKind<ComputerSummary> = {
  name: 'computer', keep: summaryLimit, empty: emptyComputer, add: addComputer,
  budget: { limit: summaryBudgetBytes, size: computerSize },
};
/** Estimate retained memory without scanning all previous turns on every read. */
function computerSize(summary: ComputerSummary)
{
  // Allow room above measured UUID costs without scanning old turns on every use.
  return summary.turns.size * turnBytes + summary.threads.size * threadBytes +
    summary.startCommandCount * startCommandBytes;
}
