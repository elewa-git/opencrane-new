import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { StopExecution } from '@opencrane/computers';
import { savePausing, savePaused, saveFailed } from '@opencrane/computers-viewing/pausing';
import { pauseTimeRemaining } from '@opencrane/computers-viewing/pause-time';
import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import type { WebSocket } from 'ws';
import { computerSummary, readComputerControl, type ComputerControl, type tokenIssuer }
  from '@opencrane/auth';
import { readBeforeDeadline, type EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary } from '@opencrane/event-store/stream-summary';
import { createLogger } from '@opencrane/observability';
import { requireTurnMember } from '@opencrane/conversations/turn-authority';

const identifier = recordIdSchema;
const bindingData = z.object({ takeoverId: identifier, generation: z.int().positive(),
  affectedTurnIds: z.array(identifier).max(64) });
const receiptFields = bindingData.extend({ epoch: identifier });
const gatedData = receiptFields.extend({ type: z.literal('bridge_gated') }).strict();
const unavailableData = receiptFields.extend({ type: z.literal('bridge_unavailable') }).strict();
const quietData = receiptFields.extend({ type: z.literal('bridge_quiet'),
  interruptedTurnIds: z.array(identifier).max(64), preparingTurnIds: z.array(identifier).max(0),
  runningTurnIds: z.array(identifier).max(0), loadedThreadIds: z.array(identifier).max(0),
  heldApprovalIds: z.array(identifier).max(0), executorProof: z.literal('unavailable'),
  browserProof: z.literal('unavailable') }).strict();
const receiptData = z.discriminatedUnion('type', [gatedData, unavailableData, quietData]);
const readyData = z.object({ computerId: z.string(), assistantId: z.string(),
  generation: z.int().positive(), podUid: z.string() });
type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;
type Options = { store: EventStore; silo: string; stopExecution?: StopExecution | undefined };
type Computer = { computerId: string; assistantId: string };
const logger = createLogger('bridge');

function computerFacts(summary: ReturnType<typeof computerSummary.empty>) {
  return { lifecycle: summary.lifecycle, grant: summary.grant, claim: summary.claim };
}
async function facts(options: Options, computer: Computer) {
  return readStreamSummary(options.store, options.silo, `computer-${computer.assistantId}`,
    computerSummary, performance.now() + 10_000, computerFacts);
}

// Issue a connection pass without waking a computer that became suspended during polling.
type WakeControl = { signal: AbortSignal; deadline: number };

function requireWakeLive(control?: WakeControl) {
  if (control?.signal.aborted || performance.now() >= (control?.deadline ?? Infinity)) {
    throw new Error('Bridge opening cancelled');
  }
}

async function readyFacts(options: Options, computer: Computer, control?: WakeControl) {
  function readFacts() {
    return facts(options, computer);
  }
  if (!control) return readFacts();
  const saved = await readBeforeDeadline(readFacts, control.deadline, control.signal);
  requireWakeLive(control);
  return saved;
}

function readyPassDetails(saved: Awaited<ReturnType<typeof facts>>,
  computer: Computer, silo: string) {
  if (saved.lifecycle?.event.type !== 'computer.ready') throw new Error('Computer is not ready');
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

async function issueReadyPass(tokens: Tokens,
  details: ReturnType<typeof readyPassDetails>, control?: WakeControl) {
  function issuePass() {
    return tokens.computer(details);
  }
  if (!control) return issuePass();
  const pass = await readBeforeDeadline(issuePass, control.deadline, control.signal);
  requireWakeLive(control);
  return pass;
}

export async function readyBridgePass(options: Options, computer: Computer, tokens: Tokens,
  control?: WakeControl) {
  requireWakeLive(control);
  const saved = await readyFacts(options, computer, control);
  const details = readyPassDetails(saved, computer, options.silo);
  requireWakeLive(control);
  return issueReadyPass(tokens, details, control);
}

function requireReadyControl(control: Exclude<ComputerControl, { phase: 'unverified' }>,
  saved: Awaited<ReturnType<typeof facts>>, computer: Computer) {
  const ready = readyData.parse(saved.lifecycle?.event.data);
  if (saved.lifecycle?.event.type !== 'computer.ready'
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

function matchesReceipt(next: z.infer<typeof receiptData>, sent: z.infer<typeof bindingData>,
  previous: z.infer<typeof receiptData> | undefined) {
  if (next.takeoverId !== sent.takeoverId || next.generation !== sent.generation
    || JSON.stringify(next.affectedTurnIds) !== JSON.stringify(sent.affectedTurnIds)
    || (previous && next.epoch !== previous.epoch)) return false;
  if (next.type === 'bridge_quiet') {
    for (const turnId of next.interruptedTurnIds) {
      if (!sent.affectedTurnIds.includes(turnId)) return false;
    }
  }
  return true;
}

export function bridgeControl(options: Options, computer: Computer, tokens: Tokens | undefined,
  socket: WebSocket, refuse: (reason: string) => void) {
  let sent: z.infer<typeof bindingData> | undefined;
  let sentPodUid: string | undefined;
  let receipt: z.infer<typeof receiptData> | undefined;
  let logged = false;
  let rejected = false;
  let sending: Promise<void> | undefined;
  let pausing: Promise<void> | undefined;

  function unavailable() {
    if (logged) return;
    logged = true;
    logger.warn('Bridge gate unavailable');
  }
  async function sendOnce() {
    if (sent || rejected || socket.readyState !== socket.OPEN) return false;
    try {
      const subject = `computer-${computer.assistantId}`;
      const position = await options.store.head(subject);
      const control = await readComputerControl(options.store, options.silo, computer.assistantId);
      if (!control || control.phase === 'unverified') return false;
      pauseTimeRemaining(options.store, options.silo, control);
      const saved = await facts(options, computer);
      if (!tokens) throw new Error('Bridge issuer unavailable');
      const binding = requireReadyControl(control, saved, computer);
      const fresh = await requireTurnMember(options.store, options.silo, control.requesterId);
      const claims = { silo: options.silo, computer: computer.computerId,
        assistant: computer.assistantId, podUid: control.podUid, ...binding };
      const issued = await tokens.takeoverGate(claims);
      if (await options.store.head(subject, fresh.deadline) !== position) {
        return true;
      }
      await fresh();
      if (sent || rejected || socket.readyState !== socket.OPEN) return false;
      sent = binding;
      sentPodUid = control.podUid;
      const frame = { type: 'bridge_gate', gate: issued.value };
      socket.send(JSON.stringify(frame));
    } catch {
      // Keep signing and validation errors from exposing the gate or saved request.
      unavailable();
    }
    return false;
  }
  function finishedSending() {
    sending = undefined;
  }
  function finishPausing() { pausing = undefined; }
  function reconcile() {
    if (pausing || !receipt || !options.stopExecution || rejected) return;
    const accepted = receipt;
    function stillAccepted() {
      return !rejected && socket.readyState === socket.OPEN
        && (accepted.type !== 'bridge_quiet' || receipt === accepted);
    }
    const progress = advance(options, computer, receipt, sentPodUid, stillAccepted);
    const handled = progress.catch(unavailable);
    pausing = handled.finally(finishPausing);
  }
  function send() {
    reconcile();
    // Share the current attempt so timer and connection checks never sign in parallel.
    if (!sending) sending = sendUntilChecked(sendOnce).finally(finishedSending);
    return sending;
  }
  async function beforeApproval() {
    await send();
    const control = await readComputerControl(options.store, options.silo, computer.assistantId);
    if (control && !sent) throw new Error('Bridge gate unavailable');
  }
  function settled() {
    return Promise.all([sending, pausing]);
  }
  function receive(value: unknown) {
    if (!isGateReceipt(value)) return false;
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
  return { send, receive, settled, beforeApproval, get receipt() { return receipt; } };
}

/** Keep the receipt with its live bridge after checking access, connection and time again. */
async function advance(options: Options, computer: Computer,
  accepted: z.infer<typeof receiptData>, podUid: string | undefined,
  stillAccepted: () => boolean) {
  if (!options.stopExecution) return;
  const position = await options.store.head(`computer-${computer.assistantId}`);
  const control = await readComputerControl(options.store, options.silo, computer.assistantId);
  if (!control || control.phase === 'unverified' || control.podUid !== podUid) return;
  if (control.phase !== 'requested'
    && !(control.phase === 'pausing' && accepted.type === 'bridge_quiet')) return;
  if (pauseTimeRemaining(options.store, options.silo, control) === 0) {
    await saveFailed(options.store, options.silo, control, position);
    return;
  }
  const saved = await facts(options, computer);
  const binding = requireReadyControl(control, saved, computer);
  if (!matchesReceipt(accepted, binding, undefined)) return;
  const input = { computerId: computer.computerId, podUid: control.podUid, ...binding };
  const report = await options.stopExecution(input);
  if (!stillAccepted()) return;
  if (pauseTimeRemaining(options.store, options.silo, control) === 0) {
    await saveFailed(options.store, options.silo, control, position);
    return;
  }
  const evidence = { bridgeEpoch: accepted.epoch, report };
  if (control.phase === 'requested')
    await savePausing(options.store, options.silo, control, position, evidence);
  else
    await savePaused(options.store, options.silo, control, position, evidence);
}

async function sendUntilChecked(sendOnce: () => Promise<boolean>) {
  // Read the request and check membership again if signing raced a computer change.
  // Keep resume waiting until that request is sent or no longer qualifies for a gate.
  while (await sendOnce()) {
    await delay(250);
  }
}

function isGateReceipt(value: unknown) {
  if (typeof value !== 'object' || value === null) return false;
  const type: unknown = Reflect.get(value, 'type');
  return type === 'bridge_gated' || type === 'bridge_quiet' || type === 'bridge_unavailable';
}
