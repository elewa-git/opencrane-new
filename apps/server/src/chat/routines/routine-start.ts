/** @file Keep a routine start tied to the connection that was asked to run it. */
import type { WebSocket } from 'ws';
import type { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { acknowledgementFrame } from '@opencrane/conversations-frames';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';
import type { TurnCredentials } from '../credentials/turn-credentials.types.ts';
import { sendAcknowledgement } from '../credentials/turn-credentials.ts';

const startTimeoutMs = 10_000;
const startUnavailable = 'Routine start unavailable';

type Check = NonNullable<Parameters<typeof turnCommand>[1]['routineStart']>;
type Pending = { check: Check | undefined; cancel: () => void;
  send: (deliver: () => void) => Promise<boolean> };
type OwnershipCheck = (deadline: number) => Promise<boolean>;

// Keep completion on the original connection. Saved admission cannot recreate this wait.
/** Track the starts that are waiting for their first report. */
export function pendingRoutineStarts(socket: WebSocket)
{
  const starts = new Map<string, Pending>();
  /** Allow one sender for each turn and give it ten seconds to finish. */
  function bind(turnId: string, check: Check, checkCurrent: OwnershipCheck, signal?: AbortSignal)
  {
    if (starts.has(turnId)) {
      throw new ReportRejected('Routine sender already bound');
    }
    const result = Promise.withResolvers<boolean>();
    const deadline = performance.now() + startTimeoutMs;
    const timer = setTimeout(cancel, startTimeoutMs);
    let settled = false;
    const pending: Pending = { check, cancel, send };
    starts.set(turnId, pending);
    /** Confirm that this attempt, its time limit and its socket are still valid. */
    function current()
    {
      return !settled && starts.get(turnId) === pending && performance.now() < deadline
        && !signal?.aborted && socket.readyState === socket.OPEN;
    }
    /** Settle the attempt once and release its timer and listener. */
    function consume()
    {
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (starts.get(turnId) === pending) {
        starts.delete(turnId);
      }
    }
    /** Report that the start was not delivered, unless it is already settled. */
    function cancel()
    {
      if (settled) {
        return;
      }
      consume();
      result.resolve(false);
    }
    /** Check the lease again and send the acknowledgement only once. */
    async function send(deliver: () => void)
    {
      try {
        if (!current() || !await checkCurrent(deadline) || !current()) {
          cancel();
          return false;
        }
        // Consume before sending, without yielding. Cancellation can no longer win.
        consume();
        deliver();
        result.resolve(true);
        return true;
      } catch (error) {
        consume();
        result.resolve(false);
        throw error;
      }
    }
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted || socket.readyState !== socket.OPEN) {
      cancel();
    }
    return { pending: result.promise, cancel };
  }
  const { check, delivery } = startReports(starts, socket);
  /** Cancel the start waiting for this turn, if there is one. */
  function cancelTurn(turnId: string)
  {
    const pending = starts.get(turnId);
    pending?.cancel();
  }
  /** Cancel every waiting start when the Computer disconnects. */
  function close()
  {
    for (const pending of starts.values()) {
      pending.cancel();
    }
  }
  socket.once('close', close);
  return { bind, check, delivery, cancelTurn };
}

/** Match a report and its acknowledgement to the same waiting start. */
function startReports(starts: Map<string, Pending>, socket: WebSocket)
{
  /** Use the saved check a single time for the matching report. */
  async function check(report: Parameters<Check>[0])
  {
    const pending = starts.get(report.turnId);
    const check = pending?.check;
    if (!pending || !check) {
      throw new ReportRejected(startUnavailable);
    }
    pending.check = undefined;
    return check(report);
  }
  /** Tie the acknowledgement to the attempt that is waiting now. */
  function delivery(turnId: string)
  {
    // Capture this attempt before report handling waits; a later binding cannot replace it.
    const pending = starts.get(turnId);
    return acknowledgeRoutineStart.bind(undefined, socket, pending);
  }
  return { check, delivery };
}

/** Send the pass only for a new, accepted start and otherwise refuse it. */
async function acknowledgeRoutineStart(socket: WebSocket, pending: Pending | undefined,
  acknowledgement: Pick<TurnCredentials, 'token' | 'refused'>, duplicate: boolean,
  sequences: number[])
{
  const accepted = acknowledgement.token !== undefined && acknowledgement.refused === undefined
    && !duplicate && pending?.check === undefined;
  let sent = false;
  if (pending && accepted) {
    /** Send the pass that this start was waiting for. */
    function deliver()
    {
      sendAcknowledgement(socket, sequences, acknowledgement);
    }
    sent = await pending.send(deliver);
  } else {
    pending?.cancel();
  }
  if (!sent) {
    const refusal = { type: acknowledgementFrame, refused: startUnavailable };
    sendAcknowledgement(socket, sequences, refusal);
  }
}
