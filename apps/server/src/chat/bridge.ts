/** @file Connect Server to assistant computers and resume delivery after a disconnection. */

import { pendingRoutineStarts } from './routines/routine-start.ts';
import { createRoutineWake } from './routines/routine-wake.ts';
import { openBridge, openBridgeSocket, requireWakeLive,
  type BridgeInput, type WakeControl } from './bridge/bridge-opening.ts';
import { recallBridge } from './recall-bridge.ts';
import { privateOutput } from './live/private-output.ts';
import { pullArtifact } from '../files/artifacts.ts';
import type { ArtifactPublication } from '@opencrane/files-submission/assistant-file';
import { routineBridge } from '../routine-bridge.ts';
import { memoryBridge } from '../memory/turns/bridge.ts';
import type { ReportAcknowledgement } from './credentials/turn-credentials.types.ts';
import { releaseTurnCredentials, sendAcknowledgement } from './credentials/turn-credentials.ts';
import { prepareRoutineThread } from './routines/routine-thread.ts';
import { admitBridgeTurn, checkedReportStage } from './turns/bridge-turn-admission.ts';
import { sha256Hex } from '@opencrane/events/digest';
import { FileFrame } from '@opencrane/events/file-delivery';
import { fileDeliveredDataSchema, fileUploadedDataSchema } from '@opencrane/events/file-events';
import { sendFile } from '../files/delivery.ts';
import { ownConversation, fileCommand } from '@opencrane/files-submission/commands';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket, type RawData } from 'ws';
import type { tokenIssuer } from '@opencrane/auth/tokens';
import { readComputerControl } from '@opencrane/auth/computer-summary';
import { readBeforeDeadline } from '@opencrane/event-store/jetstream';
import type { WatchOptions } from './turns/bridge-conversation.ts';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import type { TurnDelivery } from '@opencrane/conversations/tool-delivery';
import { assistantProcessor, groupSessions } from './turns/bridge-poll.ts';
import { listOpenConversations } from '@opencrane/projections';
import { createLogger, type Logger } from '@opencrane/observability';
import { logCauseSchema } from '@opencrane/observability/sanitize';
import { z } from 'zod';
import { SandboxClient } from '@opencrane/isolation';
import { bridgeControl } from './bridge/bridge-control.ts';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { chatHistory } from '@opencrane/conversations/commands';
import { recordBridgeReports, canCombineReports, turnStatus } from './reports.ts';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';
import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import { bridgeApprovals } from './approvals/bridge-approvals.ts';
import { bridgeRetainedCalls } from './approvals/bridge-retained-call.ts';
import { isRoutineStartReport, needsPrivateExit } from '@opencrane/conversations/bridge-report-kind';
import { resumeBridgeReports } from './bridge/bridge-resume.ts';
import type { ChatOptions } from './options.ts';

type BridgeOptions = ArtifactPublication & Pick<ChatOptions, 'silo' | 'store'> &
  Partial<Pick<ChatOptions, 'binding' | 'db' | 'feed' | 'memoryDb'>> & { keyDirectory?: string } &
  { childStartUrl?: string } &
  Pick<Parameters<typeof bridgeControl>[0], 'stopExecution'>;
type RoutineStart = NonNullable<Parameters<typeof turnCommand>[1]['routineStart']>;
type ReportOptions = BridgeOptions & { routineStart: RoutineStart;
  starts: ReturnType<typeof pendingRoutineStarts>;
  recall: ReturnType<typeof recallBridge>;
  output: ReturnType<typeof privateOutput>; memory: ReturnType<typeof memoryBridge>;
  routines: ReturnType<typeof routineBridge>;
  retained: ReturnType<typeof bridgeRetainedCalls> };
type ReportBatch = { values: ComputerFrame[]; sequences: number[]; textLength: number;
  bytes: number; started: boolean };
type ReportQueue = { pending: Promise<void>; count: number; bytes: number;
  last?: ReportBatch };
const receiptData = z.object({ type: z.enum(['artifact_chunk', FileFrame.Received, 'routine_prepared',
  'routine_prepare_refused']) });
const reportDetails = z.object({
  sequence: z.int(), previousSequence: z.int().optional(), conversationId: z.string(),
  turnId: z.string(), type: z.string(), messageId: z.string().optional(),
  rootId: z.string().optional(), senderAttemptId: z.string().optional(),
  text: z.string().optional(),
  nativeTermination: z.literal('turn_completed').optional(),
  executionMode: z.enum(['restricted', 'memory_free']).optional(), threadId: z.string().optional(),
});

type Conversation = Awaited<ReturnType<typeof listOpenConversations>>[number];
type ChatRows = Awaited<ReturnType<typeof chatHistory>>;
type Upload = z.infer<typeof fileUploadedDataSchema>;

type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;

/** Combine compatible reports only while their batch is waiting to be saved. */
function combineQueuedReport(batch: ReportBatch | undefined, value: ComputerFrame,
  report: z.infer<typeof reportDetails>, bytes: number) {
  if (!batch || batch.started) return false;
  if (!canCombineReports(batch.values.at(-1), value, batch.textLength)) return false;
  batch.values.push(value);
  batch.sequences.push(report.sequence);
  batch.textLength += report.text?.length ?? 0;
  batch.bytes += bytes;
  return true;
}

/** Save the computer's report before releasing private output or acknowledging the batch. */
async function acknowledgeReport(options: ReportOptions, input: BridgeInput,
  tokens: Tokens | undefined, socket: WebSocket,
  report: z.infer<typeof reportDetails>, batch: ReportBatch) {
  const routineDelivery = options.starts.delivery(report.turnId);
  // Save reports already accepted into the bounded queue after a disconnect.
  // Otherwise a replay can fill the queue again before its saved position advances.
  const context = { ...input, ...options,
    readArtifact: pullArtifact.bind(undefined, socket), routineStart: options.routineStart };
  const childStage = await checkedReportStage(options, report);
  const result = await recordBridgeReports(options.store, context, batch.values);
  await options.output.release(report.sequence, result === 'recorded');
  // Keep computer suspend protection until the private process is confirmed gone.
  const waitForPrivateExit = await needsPrivateExit(options.store, options.silo, report);
  const acknowledgement: ReportAcknowledgement = { type: 'ack', sequence: report.sequence };
  let initialReleased = false;
  /** Acknowledge the batch once the computer may start with its initial credentials. */
  function releaseInitial(reply: object) {
    initialReleased = true;
    sendAcknowledgement(socket, batch.sequences, reply);
  }
  if (report.type.startsWith('agent.turn_') && !waitForPrivateExit) {
    const status = turnStatus(report.type);
    const binding = await admitBridgeTurn(options, input, context, report, status,
      result === 'duplicate', childStage, tokens, acknowledgement);
    if (status === 'started' && binding) {
      if (result !== 'duplicate') {
        await options.routines.accept(binding);
        await options.memory.accept(report, binding);
      }
      const delivery = { ...report, replay: result === 'duplicate' };
      await releaseTurnCredentials(options, context, tokens, delivery, binding, acknowledgement,
        releaseInitial);
    } else if (status !== 'started') {
      options.routines.ended(report.turnId);
    }
  }
  if (waitForPrivateExit) options.routines.ended(report.turnId);
  if (isRoutineStartReport(report)) {
    await routineDelivery(acknowledgement, result === 'duplicate', batch.sequences);
  } else if (!initialReleased) {
    sendAcknowledgement(socket, batch.sequences, acknowledgement);
  }
}

/** Check the file, its owner and current control before sending and recording delivery. */
async function deliverFile(options: BridgeOptions, input: BridgeInput, socket: WebSocket,
  delivered: Set<string>, file: Upload, bytes: Buffer, checkControl?: () => Promise<boolean>) {
  if (delivered.has(file.fileId)) return;
  const rows = await chatHistory(options.store, options.silo, file.conversationId);
  /** Skip a file already delivered to this computer, including after a restart. */
  function wasDelivered(row: ChatRows[number]) {
    if (row.event.type !== 'file.delivered') return false;
    const delivery = fileDeliveredDataSchema.parse(row.event.data);
    return delivery.fileId === file.fileId && delivery.computerId === input.computerId;
  }
  if (rows.some(wasDelivered)) {
    delivered.add(file.fileId);
    return;
  }
  const digest = sha256Hex(bytes);
  if (bytes.length !== file.size || digest !== file.sha256) {
    throw new Error('Stored file digest mismatch');
  }
  await ownConversation(options.store, options.silo, file.conversationId, file.uploadedBy, true);
  // Check after waiting for earlier transfers and reading delivery history.
  let control: boolean;
  if (checkControl) {
    control = await checkControl();
  } else {
    const savedControl = await readComputerControl(options.store, options.silo, input.assistantId);
    control = savedControl !== undefined;
  }
  if (control) return;
  const outcome = await sendFile(socket, file, bytes);
  const data = { conversationId: file.conversationId, fileId: file.fileId,
    computerId: input.computerId, sha256: file.sha256, outcome };
  const id = `file-delivered-${file.fileId}-${input.computerId}`;
  const command = { silo: options.silo, memberId: file.uploadedBy, eventId: id,
    type: 'file.delivered' as const, value: data };
  const result = await fileCommand(options.store, command);
  if (result.status !== 'appended') throw new Error('File acknowledgement unavailable');
  delivered.add(file.fileId);
}

/** Deliver receipts immediately and save reports in order for each conversation. */
function reportReceiver(options: ReportOptions, input: BridgeInput,
  tokens: Tokens | undefined, socket: WebSocket, refuse: (reason: string) => void,
  approvals: ReturnType<typeof bridgeApprovals>, control: ReturnType<typeof bridgeControl>) {
  let legacyPending = Promise.resolve();
  const queues = new Map<string, ReportQueue>();
  /** Let each operation check the complete message before accepting its receipt. */
  function receiveReceipt(value: ComputerFrame) {
    if (options.retained.receive(value)) return true;
    if (options.recall.receive(value)) {
      return true;
    }
    if (control.receive(value)) return true;
    const memoryReceipt = options.memory.receive(value);
    const routineReceipt = options.routines.receive(value);
    if (memoryReceipt || routineReceipt) return true;
    if (receiptData.safeParse(value).success) return true;
    return approvals.receive(value);
  }
  /** Close the connection on storage failure so the computer can replay unacknowledged reports. */
  async function handleReport(persisting: Promise<void>)
  {
    try {
      await persisting;
    } catch (error) {
      if (error instanceof ReportRejected)
        refuse(error.message);
      else if (error instanceof z.ZodError)
        refuse('Invalid report');
      else
        socket.close(1011, 'Report persistence unavailable');
    }
  }

  /** Keep the original byte count even when a private message becomes a loss report. */
  function receiveReport(raw: RawData) {
    try {
      const { value, bytes } = options.output.capture(raw);
      if (receiveReceipt(value)) return;
      const report = reportDetails.parse(value);
      options.memory.observe(report);
      const queue: ReportQueue = queues.get(report.conversationId) ??
        { pending: Promise.resolve(), count: 0, bytes: 0 };
      const newQueueOverLimit = !queues.has(report.conversationId) && queues.size >= 64;
      if (queue.count >= 64 || queue.bytes + bytes.length > 1_048_576 || newQueueOverLimit) {
        socket.close(1013, 'Report queue limit');
        return;
      }
      queues.set(report.conversationId, queue);
      queue.count++;
      queue.bytes += bytes.length;
      if (combineQueuedReport(queue.last, value, report, bytes.length)) return;
      const batch: ReportBatch = { values: [value], sequences: [report.sequence],
        textLength: report.text?.length ?? 0, bytes: bytes.length, started: false };
      queue.last = batch;
      const previous = report.previousSequence === undefined ? legacyPending : Promise.resolve();
      /** Save this batch after the preceding reports for the same conversation. */
      async function persistReport() {
        batch.started = true;
        await acknowledgeReport(options, input, tokens, socket, report, batch);
      }
      /** Release the bytes and queue slots held by this batch even on failure. */
      function finishReport() {
        queue.count -= batch.values.length;
        queue.bytes -= batch.bytes;
        if (!queue.count) queues.delete(report.conversationId);
      }
      const waiting = Promise.all([queue.pending, previous]);
      const persisting = waiting.then(persistReport);
      const handled = handleReport(persisting);
      queue.pending = handled.finally(finishReport);
      if (report.previousSequence === undefined) legacyPending = queue.pending;
    } catch {
      refuse('Invalid report');
    }
  }
  /** Return the last pending write for this conversation. */
  function pendingReport(queue: ReportQueue) {
    return queue.pending;
  }
  /** Wait for all accepted reports, including those queued before disconnection. */
  function settled() {
    const active = [...queues.values()];
    const pending = active.map(pendingReport);
    return Promise.all(pending);
  }
  return { receiveReport, settled };
}

/**
 * Connect Server to one computer and resume saved reports before sending new work.
 * Terminate the socket if resuming fails. Call settled after closing it to drain pending work.
 */
export async function connectBridge(options: BridgeOptions, input: BridgeInput, tokens?: Tokens,
  wakeControl?: WakeControl) {
  requireWakeLive(wakeControl);
  const opening = await openBridgeSocket(input, wakeControl);
  const socket = opening.socket;
  /** End a failed transfer so the computer can reconnect and check delivery. */
  function terminateSocket() {
    socket.terminate();
  }
  let rejection: string | undefined;
  /** Keep the refusal reason for the caller before closing the connection. */
  function refuse(reason: string) {
    rejection = reason;
    socket.close(1008, reason);
  }
  const sentStops = new Map<string, number>();
  const control = bridgeControl(options, input, tokens, socket, refuse);
  const approvals = bridgeApprovals(options, input.assistantId, socket,
    sentStops, control.beforeApproval);
  /** Distinguish a refused connection from a close after the control receipt. */
  function closed(code: number) {
    if (code === 1008 && !control.receipt) rejection ??= 'Bridge gate refused';
  }
  socket.once('close', closed);
  const starts = pendingRoutineStarts(socket);
  const retained = bridgeRetainedCalls(socket, input.computerId, input.generation);
  const routineStart = starts.check;
  const output = privateOutput(options, input, socket);
  const memory = memoryBridge(options, input, socket, output.clearBinding);
  const routineOptions = { ...options, cancelRoutineStart: starts.cancelTurn };
  const routines = routineBridge(routineOptions, input, socket);
  // Keep offered identities on this connection; a reconnect cannot reuse a pending load.
  const sentTurns = new Map<string, TurnDelivery>();
  const recall = recallBridge(options, input, socket, sentTurns);
  const reportOptions = { ...options, routineStart, starts, retained,
    memory, routines, output, recall };
  const reports = reportReceiver(reportOptions, input, tokens, socket, refuse, approvals, control);
  socket.on('message', reports.receiveReport);
  try {
    requireWakeLive(wakeControl);
    /** Resume missed reports under the same deadline as the request to wake this computer. */
    function resumeReports() {
      return resumeBridgeReports(options, input, socket, control, routines.recover, wakeControl);
    }
    if (wakeControl) {
      await readBeforeDeadline(resumeReports, wakeControl.deadline, wakeControl.signal);
    }
    else await resumeReports();
    requireWakeLive(wakeControl);
  } catch (error) {
    socket.terminate();
    opening.stopWatching();
    throw error;
  }
  opening.stopWatching();
  const delivered = new Set<string>();
  let transfers = Promise.resolve();
  /** Queue one file after earlier transfers and return its own delivery result. */
  function deliver(file: Upload, bytes: Buffer, checkControl?: () => Promise<boolean>) {
    /** Recheck access and delivery when this file reaches the front of the queue. */
    async function transferFile() {
      await deliverFile(options, input, socket, delivered, file, bytes, checkControl);
    }
    const work = transfers.then(transferFile);
    transfers = work.catch(terminateSocket);
    return work;
  }
  /** Wait for pending reports, approval checks and control changes before shutdown. */
  async function settled() {
    const reportsDone = reports.settled();
    await approvals.settled();
    await control.settled();
    return reportsDone;
  }
  return {
    socket, deliver, delivered, sentTurns, sentStops, approvals,
    approvalWaiting: opening.approvalWaiting, control, memory,
    routines, retainedCall: retained.read,
    bindRoutineStart: starts.bind, computerId: input.computerId, assistantId: input.assistantId,
    generation: input.generation,
    prepareRoutineThread: prepareRoutineThread.bind(undefined, socket),
    /** Tell the watcher why the connection closed after a refusal. */
    get rejection() { return rejection; },
    settled,
  };
}

/** Keep one socket per computer and resume saved messages after a server restart. */
export async function watchBridges(options: WatchOptions, tokens: Tokens,
  kube: SandboxClient, proxyUrl: string, signal: AbortSignal,
  logger: Logger = createLogger('bridge')) {
  let previousHead: number | undefined;
  let pending = true;
  let processing: Promise<void> | undefined;
  let listedHead: number | undefined;
  let tableBehind = true;
  let groups: AgentSession[][] = [];
  const refused = new Set<string>();
  type Link = Awaited<ReturnType<typeof connectBridge>> & { connectionId: number };
  const links = new Map<string, Link>();
  /** Read a retained call only through the matching assistant and connected computer. */
  async function readRetainedCall(approvalId: string, assistantId: string,
    computerId: string) {
    const link = links.get(computerId);
    if (!link || link.assistantId !== assistantId ||
        link.socket.readyState !== WebSocket.OPEN) return undefined;
    return link.retainedCall(approvalId);
  }
  options.installRetainedCall?.(readRetainedCall);
  /** Disconnect computers so they can cancel private work before the watcher stops. */
  function closeConnections() {
    // Let computers cancel private work before shutdown waits for unfinished reads.
    for (const link of links.values()) link.socket.terminate();
  }
  signal.addEventListener('abort', closeConnections, { once: true });
  const settlingReports = new Set<Promise<void[]>>();
  const connectionIds = new Map<string, number>();
  let lastConnectionId = 0;
  const opening = new Map<string, Promise<Awaited<ReturnType<typeof connectBridge>>>>();
  /** Share an open connection or a pending attempt for the same computer. */
  async function connection(computerId: string, assistantId: string,
    wakeSignal?: AbortSignal, wakeDeadline = Infinity) {
    if (signal.aborted) throw new Error('Bridge watcher stopped');
    const wakeControl = wakeSignal ? { signal: wakeSignal, deadline: wakeDeadline } : undefined;
    requireWakeLive(wakeControl);
    let link = links.get(computerId);
    if (!link || link.socket.readyState !== link.socket.OPEN) {
      let connecting = opening.get(computerId);
      if (!connecting) {
        const computer = { computerId, assistantId };
        /** Let a later request try again once this connection attempt has finished. */
        function finishOpening() {
          opening.delete(computerId);
        }
        const opened = openBridge(options, tokens, kube, proxyUrl, computer, refused, logger,
          connectBridge, wakeControl);
        connecting = opened.finally(finishOpening);
        opening.set(computerId, connecting);
      }
      const openingConnection = connecting;
      /** Reuse the pending connection while observing the deadline of this wake request. */
      function waitForConnection() {
        return openingConnection;
      }
      const connected = wakeControl
        ? await readBeforeDeadline(waitForConnection, wakeDeadline, wakeSignal)
        : await openingConnection;
      requireWakeLive(wakeControl);
      if (signal.aborted) {
        connected.socket.terminate();
        await connected.settled();
        throw new Error('Bridge watcher stopped');
      }
      const existing = links.get(computerId);
      if (existing?.socket === connected.socket) return existing;
      lastConnectionId++;
      const identity = { connectionId: lastConnectionId };
      const remembered = Object.assign(connected, identity);
      link = remembered;
      links.set(computerId, remembered);
      connectionIds.set(assistantId, remembered.connectionId);
      /** Drain reports from the closed socket and leave any newer connection in place. */
      function forgetConnection() {
        const reports = remembered.settled();
        settlingReports.add(reports);
        /** Remove a completed batch from the work still due at shutdown. */
        function forgetSettledReports() {
          settlingReports.delete(reports);
        }
        void reports.then(forgetSettledReports, forgetSettledReports);
        if (links.get(computerId) !== remembered) return;
        links.delete(computerId);
        if (connectionIds.get(assistantId) === remembered.connectionId) {
          connectionIds.delete(assistantId);
        }
      }
      remembered.socket.once('close', forgetConnection);
      if (remembered.socket.readyState === remembered.socket.CLOSED) forgetConnection();
    }
    return link;
  }
  /** Identify the current connection so a late result cannot replace a newer one. */
  function connectionId(assistantId: string) {
    return connectionIds.get(assistantId);
  }
  /** Look up an open link without waking an assistant or starting work during shutdown. */
  function connected(assistantId: string) {
    if (signal.aborted) return undefined;
    for (const link of links.values()) {
      if (link.assistantId === assistantId && link.socket.readyState === WebSocket.OPEN) return link;
    }
    return undefined;
  }
  const routineWake = createRoutineWake(options.store, options.silo, tokens,
    signal, connection);
  options.installRoutineWake?.(routineWake);
  const processor = assistantProcessor(options, tokens, refused, connection, connectionId,
    logger, connected);
  const controls = processor.watchControls(signal);
  /** Refresh the list of active chats as new events reach the conversation table. */
  async function refreshConversations(head: number) {
    // Reuse the chat list during delivery until events or projection catch-up change it.
    if (processing && head === listedHead && !tableBehind) return;
    tableBehind = await conversationTableBehind(options.db, head);
    const conversations = await listOpenConversations(options.db, options.silo);
    const sessions = conversations.filter(isAgentSession);
    processor.forgetMissing(sessions);
    forgetMissingTurns(links, sessions);
    groups = groupSessions(sessions);
    listedHead = head;
  }
  try {
    while (!signal.aborted) {
      try {
        const head = await options.store.head();
        for (const link of links.values()) link.approvals.poll(head);
        groups.forEach(processor.pollMemory);
        groups.forEach(processor.pollRoutines);
        if (head === previousHead && !pending && !processing) {
          await delay(250, undefined, { signal });
          continue;
        }
        await refreshConversations(head);
        if (processing) {
          // Keep Stops and approval checks moving while a file waits for its receipt.
          groups.forEach(processor.pollStops);
        } else {
          /** Run the assistants in parallel and request another pass when work remains. */
          async function processConversations() {
            try {
              const passes = groups.map(processor.processAssistant);
              const results = await Promise.all(passes);
              pending = tableBehind || results.includes(true);
              // Keep the earlier position so events saved during delivery get another pass.
              previousHead = head;
            } catch {
              pending = true;
            } finally {
              processing = undefined;
            }
          }
          processing = processConversations();
        }
      } catch (error) {
        if (signal.aborted) break;
        const details = { err: logCauseSchema.parse(error) };
        logger.error(details, 'Bridge poll failed; retrying next poll');
        pending = true;
        await delay(250, undefined, { signal });
        continue;
      }
      await delay(250, undefined, { signal });
    }
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    const active = [...links.values()];
    closeConnections();
    signal.removeEventListener('abort', closeConnections);
    await controls;
    await processing;
    await processor.settledStops();
    const pending = active.map(settledBridge);
    pending.push(...settlingReports);
    await Promise.all(pending);
  }
}

/** Keep chats served by an assistant and exclude conversations between people. */
function isAgentSession(conversation: Conversation): conversation is AgentSession {
  return conversation.mode === 'agent_session';
}

/** Wait for one computer to finish handling its accepted messages. */
function settledBridge(link: Awaited<ReturnType<typeof connectBridge>>) {
  return link.settled();
}

/** Discard delivery records for conversations that are no longer open. */
function forgetMissingTurns(links: Map<string, Awaited<ReturnType<typeof connectBridge>>>,
  sessions: AgentSession[]) {
  const conversationIds = new Set<string>();
  for (const session of sessions) conversationIds.add(session.conversationId);
  for (const link of links.values()) {
    for (const conversationId of link.sentTurns.keys()) {
      if (!conversationIds.has(conversationId)) link.sentTurns.delete(conversationId);
    }
  }
}

/** Check whether the conversation table has reached the last observed event position. */
async function conversationTableBehind(db: ChatOptions['db'], head: number) {
  // Keep polling until the table includes conversations created before this pass.
  const checkpoint = await db.query<{ sequence: string }>(
    'SELECT sequence FROM projection_checkpoints WHERE name = $1', ['conversations']);
  const position = Number(checkpoint.rows[0]?.sequence ?? 0);
  return position < head;
}
