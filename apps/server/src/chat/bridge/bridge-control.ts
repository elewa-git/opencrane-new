/** @file Check permission before connecting a Computer and confirm a signed transfer of control. */

import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import type { tokenIssuer } from '@opencrane/auth-tokens';
import { computerSummary, readComputerControl } from '@opencrane/auth-computers/summary';
import { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import type { ComputerControl } from '@opencrane/auth-computers/models/computer-control';
import type { StopExecution } from '@opencrane/computers-control-pausing/options';
import { pauseTimeRemaining } from '@opencrane/computers-control-pausing/observation';
import { savePausing, savePaused, saveFailed } from '@opencrane/computers-control-pausing/writer';
import { requireTurnMember } from '@opencrane/conversations-admission-authority';
import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import { readBeforeDeadline, type EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import {
  BridgeStopFrame, maxBridgeTurns, QuietProof,
} from '@opencrane/events-computers-control/stop-proof';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { createLogger } from '@opencrane/observability';

const identityReadMs = 10_000;
const recheckDelayMs = 250;
const identifier = recordIdSchema;
const identifiers = z.array(identifier);
const affectedTurns = identifiers.max(maxBridgeTurns);
const emptyInventory = identifiers.max(0);
const integer = z.int();
const generation = integer.positive();
const bindingData = z.object({
  takeoverId: identifier,
  generation,
  affectedTurnIds: affectedTurns,
});
const receiptFields = bindingData.extend({ epoch: identifier });
const acceptedFields = receiptFields.extend({ type: z.literal(BridgeStopFrame.Accepted) });
const gatedData = acceptedFields.strict();
const unavailableFields = receiptFields.extend({ type: z.literal(BridgeStopFrame.Unavailable) });
const unavailableData = unavailableFields.strict();
const quietFields = receiptFields.extend({
  type: z.literal(BridgeStopFrame.Quiet),
  interruptedTurnIds: affectedTurns,
  preparingTurnIds: emptyInventory,
  runningTurnIds: emptyInventory,
  loadedThreadIds: emptyInventory,
  heldApprovalIds: emptyInventory,
  executorProof: z.literal(QuietProof.Unavailable),
  browserProof: z.literal(QuietProof.Unavailable),
});
const quietData = quietFields.strict();
const receiptData = z.discriminatedUnion('type', [gatedData, unavailableData, quietData]);
const readyData = z.object({
  computerId: z.string(),
  assistantId: z.string(),
  generation,
  podUid: z.string(),
});
type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;
type Options = { store: EventStore; silo: string; stopExecution?: StopExecution | undefined };
type Computer = { computerId: string; assistantId: string };
const logger = createLogger('bridge');

/** Keep only the lifecycle and access records needed to issue a connection pass. */
function computerFacts(summary: ReturnType<typeof computerSummary.empty>)
{
  return { lifecycle: summary.lifecycle, grant: summary.grant, claim: summary.claim };
}
/** Read the latest saved computer identity and grants before allowing a connection. */
async function facts(options: Options, computer: Computer)
{
  return readStreamSummary(options.store, options.silo, `computer-${computer.assistantId}`,
    computerSummary, performance.now() + identityReadMs, computerFacts);
}

// Issue a connection pass without waking a computer that became suspended during polling.
type WakeControl = { signal: AbortSignal; deadline: number };

/** Stop work when the wake request is cancelled or its deadline expires. */
function requireWakeLive(control?: WakeControl)
{
  if (control?.signal.aborted || performance.now() >= (control?.deadline ?? Infinity)) {
    throw new Error('Bridge opening cancelled');
  }
}

/** Limit the identity read to the time left to open this connection. */
async function readyFacts(options: Options, computer: Computer, control?: WakeControl)
{
  /** Read the saved identity under the current wake deadline. */
  function readFacts()
  {
    return facts(options, computer);
  }
  if (!control)
    return readFacts();
  const saved = await readBeforeDeadline(readFacts, control.deadline, control.signal);
  requireWakeLive(control);
  return saved;
}

/** Check that the claim, grant and current Computer agree before issuing a pass. */
function readyPassDetails(saved: Awaited<ReturnType<typeof facts>>,
  computer: Computer, silo: string)
{
  if (saved.lifecycle?.event.type !== computerReady)
    throw new Error('Computer is not ready');
  const identity = readyData.omit({ podUid: true });
  // Keep older ready records usable for reports; gate delivery requires the full identity.
  const connectionData = identity.partial({ generation: true });
  const ready = connectionData.parse(saved.lifecycle.event.data);
  const claim = identity.parse(saved.claim?.event.data);
  const grantData = connectionData.extend({ tokenId: z.string() });
  const grant = grantData.parse(saved.grant?.event.data);
  if (ready.computerId !== computer.computerId || ready.assistantId !== computer.assistantId) {
    throw new Error('Computer identity changed');
  }
  const generation = ready.generation ?? claim.generation;
  for (const current of [claim, grant]) {
    if (current.computerId !== ready.computerId || current.assistantId !== ready.assistantId
      || (current.generation ?? claim.generation) !== generation) {
      throw new Error('Computer identity changed');
    }
  }
  return { ...computer, silo,
    generation: claim.generation, tokenId: grant.tokenId };
}

/** Avoid issuing a usable pass after the request to connect has expired. */
async function issueReadyPass(tokens: Tokens,
  details: ReturnType<typeof readyPassDetails>, control?: WakeControl)
{
  /** Ask the current token issuer to sign the checked identity. */
  function issuePass()
  {
    return tokens.computer(details);
  }
  if (!control)
    return issuePass();
  const pass = await readBeforeDeadline(issuePass, control.deadline, control.signal);
  requireWakeLive(control);
  return pass;
}

/** Issue a bridge pass for the ready Computer while the wake request remains live. */
export async function readyBridgePass(options: Options, computer: Computer, tokens: Tokens,
  control?: WakeControl)
{
  requireWakeLive(control);
  const saved = await readyFacts(options, computer, control);
  const details = readyPassDetails(saved, computer, options.silo);
  requireWakeLive(control);
  return issueReadyPass(tokens, details, control);
}

/** Bind the takeover and its unique turn ids to the ready Computer and Pod. */
function requireReadyControl(
  control: Exclude<ComputerControl, { phase: typeof ComputerControlPhase.Unverified }>,
  saved: Awaited<ReturnType<typeof facts>>,
  computer: Computer,
)
{
  const ready = readyData.parse(saved.lifecycle?.event.data);
  if (saved.lifecycle?.event.type !== computerReady
    || ready.computerId !== computer.computerId || control.computerId !== computer.computerId
    || ready.assistantId !== computer.assistantId || control.assistantId !== computer.assistantId
    || ready.generation !== control.generation || ready.podUid !== control.podUid) {
    throw new Error('Computer identity changed');
  }
  const affectedTurnIds = [...control.affectedTurnIds];
  affectedTurnIds.sort();
  const details = { takeoverId: control.takeoverId, generation: control.generation, affectedTurnIds };
  const binding = bindingData.parse(details);
  if (new Set(affectedTurnIds).size !== affectedTurnIds.length) {
    throw new Error('Invalid affected turns');
  }
  return binding;
}

/** Check the request, epoch and interrupted turns before trusting this reply. */
function matchesReceipt(next: z.infer<typeof receiptData>, sent: z.infer<typeof bindingData>,
  previous: z.infer<typeof receiptData> | undefined)
{
  if (next.takeoverId !== sent.takeoverId || next.generation !== sent.generation
    || !isDeepStrictEqual(next.affectedTurnIds, sent.affectedTurnIds)
    || (previous && next.epoch !== previous.epoch))
    return false;
  if (next.type === BridgeStopFrame.Quiet) {
    for (const turnId of next.interruptedTurnIds) {
      if (!sent.affectedTurnIds.includes(turnId))
        return false;
    }
  }
  return true;
}

/** Coordinate approval, stopping and transfer on one authenticated Computer link. */
export function bridgeControl(options: Options, computer: Computer, tokens: Tokens | undefined,
  socket: WebSocket, refuse: (reason: string) => void)
{
  let sent: z.infer<typeof bindingData> | undefined;
  let sentPodUid: string | undefined;
  let receipt: z.infer<typeof receiptData> | undefined;
  let logged = false;
  let rejected = false;
  let sending: Promise<void> | undefined;
  let pausing: Promise<void> | undefined;

  /** Report the first failure without logging signed commands or saved credentials. */
  function unavailable()
  {
    if (logged)
      return;
    logged = true;
    logger.warn('Bridge gate unavailable');
  }
  /** Send a signed request only while the saved identity and membership remain current. */
  async function sendOnce()
  {
    if (sent || rejected || socket.readyState !== socket.OPEN)
      return false;
    try {
      const subject = `computer-${computer.assistantId}`;
      const position = await options.store.head(subject);
      const control = await readComputerControl(options.store, options.silo, computer.assistantId);
      if (!control || control.phase === ComputerControlPhase.Unverified)
        return false;
      pauseTimeRemaining(options.store, options.silo, control);
      const saved = await facts(options, computer);
      if (!tokens)
        throw new Error('Bridge issuer unavailable');
      const binding = requireReadyControl(control, saved, computer);
      const fresh = await requireTurnMember(options.store, options.silo, control.requesterId);
      const claims = { silo: options.silo, computer: computer.computerId,
        assistant: computer.assistantId, podUid: control.podUid, ...binding };
      const issued = await tokens.takeoverGate(claims);
      if (await options.store.head(subject, fresh.deadline) !== position) {
        return true;
      }
      await fresh();
      if (sent || rejected || socket.readyState !== socket.OPEN)
        return false;
      sent = binding;
      sentPodUid = control.podUid;
      const frame = { type: BridgeStopFrame.Request, gate: issued.value };
      socket.send(JSON.stringify(frame));
    } catch {
      // Keep signing and validation errors from exposing the gate or saved request.
      unavailable();
    }
    return false;
  }
  /** Let the next check issue a new request once the active attempt has finished. */
  function finishedSending()
  {
    sending = undefined;
  }
  /** Release the pending pause once the stop operation finishes. */
  function finishPausing()
  {
    pausing = undefined;
  }
  /** Start a pause only with the current receipt and a live connection. */
  function reconcile()
  {
    if (pausing || !receipt || !options.stopExecution || rejected)
      return;
    const accepted = receipt;
    /** Recheck acceptance after the supervisor responds. */
    function stillAccepted()
    {
      return !rejected && socket.readyState === socket.OPEN
        && (accepted.type !== BridgeStopFrame.Quiet || receipt === accepted);
    }
    const progress = advance(options, computer, receipt, sentPodUid, stillAccepted);
    const handled = progress.catch(unavailable);
    pausing = handled.finally(finishPausing);
  }
  /** Reuse an ongoing signing attempt across approval and timer checks. */
  function send()
  {
    reconcile();
    // Share the current attempt so timer and connection checks never sign in parallel.
    if (!sending) {
      const pending = sendUntilChecked(sendOnce);
      sending = pending.finally(finishedSending);
    }
    return sending;
  }
  /** Refuse an approval when the required stop request has yet to reach the Computer. */
  async function beforeApproval()
  {
    await send();
    const control = await readComputerControl(options.store, options.silo, computer.assistantId);
    if (control && !sent)
      throw new Error('Bridge gate unavailable');
  }
  /** Allow callers to wait for both the signed request and the pause. */
  function settled()
  {
    return Promise.all([sending, pausing]);
  }
  /** Reject invalid, stale or unsolicited replies before acting on a change of control. */
  function receive(value: ComputerFrame)
  {
    if (!isGateReceipt(value))
      return false;
    const parsed = receiptData.safeParse(value);
    if (!parsed.success || !sent || rejected || socket.readyState !== socket.OPEN
      || !matchesReceipt(parsed.data, sent, receipt)) {
      receipt = undefined;
      rejected = true;
      refuse('Invalid bridge receipt');
    } else {
      receipt = parsed.data;
      reconcile();
    }
    return true;
  }
  return {
    send, receive, settled, beforeApproval,
    /** Read the last accepted reply on this connection. */
    get receipt()
    {
      return receipt;
    },
  };
}

/** Keep the receipt with its live bridge after checking access, connection and time again. */
async function advance(options: Options, computer: Computer,
  accepted: z.infer<typeof receiptData>, podUid: string | undefined,
  stillAccepted: () => boolean)
{
  if (!options.stopExecution)
    return;
  const position = await options.store.head(`computer-${computer.assistantId}`);
  const control = await readComputerControl(options.store, options.silo, computer.assistantId);
  if (!control || control.phase === ComputerControlPhase.Unverified || control.podUid !== podUid)
    return;
  if (control.phase !== ComputerControlPhase.Requested
    && !(control.phase === ComputerControlPhase.Pausing && accepted.type === BridgeStopFrame.Quiet))
    return;
  if (pauseTimeRemaining(options.store, options.silo, control) === 0) {
    await saveFailed(options.store, options.silo, control, position);
    return;
  }
  const saved = await facts(options, computer);
  const binding = requireReadyControl(control, saved, computer);
  if (!matchesReceipt(accepted, binding, undefined))
    return;
  const input = { computerId: computer.computerId, podUid: control.podUid, ...binding };
  const report = await options.stopExecution(input);
  if (!stillAccepted())
    return;
  if (pauseTimeRemaining(options.store, options.silo, control) === 0) {
    await saveFailed(options.store, options.silo, control, position);
    return;
  }
  const evidence = { bridgeEpoch: accepted.epoch, report };
  if (control.phase === ComputerControlPhase.Requested)
    await savePausing(options.store, options.silo, control, position, evidence);
  else
    await savePaused(options.store, options.silo, control, position, evidence);
}

/** Repeat only when a saved change invalidates the checks during signing. */
async function sendUntilChecked(sendOnce: () => Promise<boolean>)
{
  // Read the request and check membership again if signing raced a computer change.
  // Keep resume waiting until that request is sent or no longer qualifies for a gate.
  while (await sendOnce()) {
    await delay(recheckDelayMs);
  }
}

/** Route malformed receipt bodies to the strict check before any pause is accepted. */
function isGateReceipt(value: ComputerFrame)
{
  if (typeof value !== 'object' || value === null)
    return false;
  const type = value.type;
  return type === BridgeStopFrame.Accepted || type === BridgeStopFrame.Quiet
    || type === BridgeStopFrame.Unavailable;
}
