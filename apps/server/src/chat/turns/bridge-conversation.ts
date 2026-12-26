/** @file Deliver a chat's files, turns and stops to its Computer. */
import type { OAuthConfigurationLoader } from '@opencrane/models/oauth-selection';
import type { PreparePersonalOAuth } from '@opencrane/models/personal-mcp-dispatch.types';
import { prepareOAuthToolServers } from '@opencrane/tools-accounts/prepare-oauth-tool-servers';
import { turnIdData, pendingMessage, pendingUploads, turnMessage, conversationUploads }
  from '@opencrane/conversations/bridge-input';
import {
  assistantTurnIdentity,
} from '@opencrane/agents-personal-onboarding/persona/approved-persona';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';
import type { ArtifactPublication } from '@opencrane/files-submission/assistant-file';
import type { createRoutineWake } from '../routines/routine-wake.ts';
import { childRequestHeld } from '@opencrane/conversations/children/hold';
import { pendingBudgetStops } from '@opencrane/models/pending-budget-stops';
import { sendBudgetStops } from '../budgets/bridge-budget-stops.ts';
import { chatMembership } from '@opencrane/conversations/participation';
import { readComputerControl } from '@opencrane/auth/computer-summary';
import { isComputerLifecycle } from '@opencrane/events-computers/lifecycle';
import type { Client } from 'minio/dist/esm/minio.mjs';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { fileUploadedDataSchema } from '@opencrane/events-files';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events/session-configuration';
import type { WebSocket } from 'ws';
import type { connectMcpCatalogue } from '@opencrane/projections/postgres';
import { createLogger } from '@opencrane/observability';
import { z } from 'zod';
import { resumeComputer } from '@opencrane/computers-lifecycle';
import { TurnAdmissionRejected } from '@opencrane/conversations/turn-authority';
import { requiredExecutionMode } from '@opencrane/conversations/admission';
import type { ExecutionMode } from '@opencrane/conversations/admission/types';
import { chatHistory } from '@opencrane/conversations/commands';
import { agentSession } from '../reports/reports.ts';
import type { ChatOptions } from '../options.ts';
import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';
import { toolsForMessage, type TurnDelivery } from '@opencrane/conversations/tool-delivery';
import { cleanClosedConversation, recoverTerminalTurns } from '../commands/close-cleanup.ts';
import type { CloseCleanupCursor, TurnRecovery } from '../commands/close-cleanup.types.ts';

import type { AgentSession, ChatRows, Upload } from '@opencrane/conversations/bridge-input/types';

type Tokens = Parameters<typeof resumeComputer>[1];
/** List the services available to the watcher and its optional features. */
export type WatchOptions = ArtifactPublication & Pick<ChatOptions, 'silo' | 'store' | 'db'> &
  Partial<Pick<ChatOptions, 'binding' | 'feed' | 'memoryDb' | 'readApprovedPersona'>> & {
    /** Read Memory keys here when Memory is enabled. */
    keyDirectory?: string;
    /** Ask this private address to start the first turn of a side conversation. */
    gatewayCommandUrl?: string;
    /** Read the files attached to a message. */
    objects?: Client;
    /** List the tool servers published in this silo. */
    catalogue?: Pick<ReturnType<typeof connectMcpCatalogue>, 'rows'>;
    /** Renew a member's sign-in before offering their tools. */
    preparePersonalOAuth?: PreparePersonalOAuth;
    /** Read the current sign-in settings for a tool service. */
    loadOAuthConfiguration?: OAuthConfigurationLoader;
    /** Give approval routes a way to ask about a waiting call. */
    installRetainedCall?: (read: NonNullable<ChatOptions['retainedCall']>) => void;
    /** Give due routines a way to wake their Computer. */
    installRoutineWake?: (wake: ReturnType<typeof createRoutineWake>) => void;
  };
type BridgeLink = {
  connectionId: number;
  approvalWaiting?: boolean;
  socket: WebSocket;
  delivered: Set<string>;
  sentTurns: Map<string, TurnDelivery>;
  sentStops: Map<string, number>;
  deliver: (file: Upload, bytes: Buffer, controlPending?: ControlCheck) => Promise<void>;
};
type ControlCheck = () => Promise<boolean>;
type Connection = (computerId: string, assistantId: string) => Promise<BridgeLink>;
/** Say whether a chat still has work and when to look at it again. */
export type ConversationProgress = {
  /** Keep the chat active while a turn, file or stop is unfinished. */
  pending: boolean;
  // Recheck an unchanged chat while delivery or recovery still needs work.
  /** Ask for another check even when no new event arrives. */
  retry: boolean;
  /** Notice when the Computer has reconnected since this delivery. */
  connectionId?: number;
  /** Continue closing a long conversation from the last checked turn. */
  cursor?: CloseCleanupCursor;
};
const computerData = z.object({ computerId: z.string() });
const logger = createLogger('bridge');
const toolBuildLimitMs = 1000;

/** Send each file once and stop when a person takes control. */
async function deliverUploads(options: WatchOptions, link: BridgeLink, uploads: Upload[],
  controlPending: ControlCheck) {
  const objects = options.objects;
  if (!objects) return;
  for (const file of uploads) {
    if (link.delivered.has(file.fileId)) continue;
    const controlBeforeRead = await controlPending();
    if (controlBeforeRead) return;
    const bytes = await promotedBytes(objects, file);
    // Refuse delivery if control was requested while the object store prepared the file.
    const controlBeforeDelivery = await controlPending();
    if (controlBeforeDelivery) return;
    await link.deliver(file, bytes, controlPending);
  }
}

/** Rebuild the assistant's current Computer and the state of its turns. */
export function assistantSnapshot(lifecycle: ChatRows, kind: string | undefined, silo: string) {
  let current: ChatRows[number]['event'] | undefined;
  const closed = new Set<string>();
  const started = new Set<string>();
  const privateStarted = new Set<string>();
  const lostTurns = new Set<string>();
  const turnComputers = new Map<string, string>();
  const closedStatuses = new Map<string, 'completed' | 'failed'>();
  const running = new Set<string>();
  const privateAwaitingExit = new Set<string>();
  let computerStartHead = 0;
  let controlPending = false;
  for (const row of lifecycle) {
    if (row.event.silo !== silo) throw new Error('Computer silo mismatch');
    if (isComputerLifecycle(row.event.type)) current = row.event;
    // Keep both saved intent and old unverified control records paused.
    const controlTypes = ['takeover.requested', 'takeover.pausing', 'takeover.paused',
      'takeover.failed', 'takeover.started', 'takeover.renewed',
      'takeover.return_requested', 'takeover.closure_unknown', 'takeover.ended'];
    if (controlTypes.includes(row.event.type)) {
      controlPending = true;
    }
    if (row.event.type === 'computer.turn_closed') {
      const turnId = turnIdData.parse(row.event.data).turnId;
      closed.add(turnId);
      const status = z.object({ status: z.enum(['completed', 'failed', 'cancelled']) })
        .parse(row.event.data).status;
      if (status !== 'cancelled') closedStatuses.set(turnId, status);
      running.delete(turnId);
    }
    if (row.event.type === 'computer.turn_started') {
      const turnId = turnIdData.parse(row.event.data).turnId;
      computerStartHead = row.sequence;
      started.add(turnId);
      const mode = z.object({ executionMode: z.string().optional() }).parse(row.event.data);
      if (mode.executionMode === 'restricted') {
        privateStarted.add(turnId);
        privateAwaitingExit.add(turnId);
      }
      running.add(turnId);
      turnComputers.set(turnId, computerData.parse(row.event.data).computerId);
    }
    if (row.event.type === 'computer.lost' || row.event.type === 'computer.claimed') {
      for (const turnId of running) lostTurns.add(turnId);
      // Keep tracking private exit when a computer ending arrives first.
      for (const turnId of privateAwaitingExit) lostTurns.add(turnId);
      running.clear();
      privateAwaitingExit.clear();
    }
  }
  return { current, kind, closed, started, privateStarted, lostTurns,
    turnComputers, closedStatuses,
    computerStartHead, controlPending };
}

/** Recognise a session that only prepares a routine. */
function isRoutinePreparation(created: ReturnType<typeof agentSession>) {
  const configuration = sessionConfiguration({ conversation: created, memoryEnabled: false });
  return configuration.kind === 'routine';
}

/** Hold work for a Computer that is not ready or was rejected. */
function computerUnavailable(type: string, computerId: string, refused: Set<string>) {
  return type !== 'computer.ready' || refused.has(computerId);
}

/** Keep each saved ending bound to the Computer that accepted the turn. */
function turnRecovery(conversation: AgentSession, computerId: string,
  rows: ChatRows, assistant: ReturnType<typeof assistantSnapshot>): TurnRecovery
{
  return {
    computerId, assistantId: conversation.assistantId,
    conversationId: conversation.conversationId, rows, closed: assistant.closed,
    started: assistant.started, turnComputers: assistant.turnComputers,
    lostTurns: assistant.lostTurns, privateStarted: assistant.privateStarted,
  };
}

/** Bring one chat up to date and report whether to check it again. */
export async function processConversation(options: WatchOptions, tokens: Tokens,
  conversation: AgentSession, assistant: ReturnType<typeof assistantSnapshot>,
  refused: Set<string>, connection: Connection,
  computerHistoryUnavailable = false, checkControl?: ControlCheck,
  closeCursor?: CloseCleanupCursor): Promise<ConversationProgress> {
  const rows = await chatHistory(options.store, options.silo, conversation.conversationId);
  /** Read new messages and pass on any spending stop first. */
  async function refreshStops(beforeTurn = false) {
    await readNewConversationRows(options, conversation.conversationId, rows, beforeTurn);
    sendBudgetStops(link, pendingBudgetStops(rows, assistant.closed));
  }
  /** Check for control, then catch stops saved during that check. */
  async function controlPending() {
    let control: boolean;
    if (checkControl) {
      control = await checkControl();
    } else {
      const savedControl = await readComputerControl(options.store, options.silo,
        conversation.assistantId);
      control = savedControl !== undefined;
    }
    // Read new Stops after the wait, before releasing a file or turn frame.
    await refreshStops();
    return control;
  }
  const created = agentSession(rows);
  // Keep prepared routine sessions inert until root admission, Stop and Ask are connected.
  if (isRoutinePreparation(created)) {
    return { pending: false, retry: false };
  }
  /** Recognise the record that closes a conversation. */
  function isConversationClosed(row: ChatRows[number]) {
    return row.event.type === 'conversation.closed';
  }
  if (rows.some(isConversationClosed)) {
    const closedChat = { conversationId: conversation.conversationId,
      assistantId: conversation.assistantId, rows, assistant };
    return cleanClosedConversation(options, closedChat, refused, connection, closeCursor);
  }
  if (await childRequestHeld(options, created)) {
    return { pending: true, retry: true };
  }
  const { message, stops, waitingWork } = pendingConversationWork(rows, assistant.closed);
  const current = assistant.current;
  if (!current) {
    const pending = computerHistoryUnavailable && waitingWork;
    return { pending, retry: pending };
  }
  if (!assistant.kind) return { pending: waitingWork, retry: waitingWork };
  const computer = computerData.parse(current.data);
  const recovery = turnRecovery(conversation, computer.computerId, rows, assistant);
  await recoverTerminalTurns(options, recovery);
  const configuration = sessionConfiguration({ conversation: created, assistantKind: assistant.kind,
    memoryEnabled: false });
  const allUploads = conversationUploads(rows, configuration.uploads);
  const uploads = pendingUploads(rows, allUploads, computer.computerId);
  const pendingDeliveries = uploads.length + stops.length;
  if (!message && pendingDeliveries === 0) return { pending: false, retry: false };
  if (current.type === 'computer.suspended') {
    if (assistant.controlPending) return { pending: true, retry: true };
    await resumeComputer(options.store, tokens, options.silo, conversation.assistantId);
    return { pending: true, retry: true };
  }
  if (computerUnavailable(current.type, computer.computerId, refused)) {
    return { pending: true, retry: true };
  }
  const link = await connection(computer.computerId, conversation.assistantId);
  await refreshStops();
  const control = await controlPending();
  if (control) {
    // Keep explicit stops available while control holds new turns and uploads.
    sendStop(link.socket, rows, message, conversation.conversationId);
    return { pending: true, retry: true, connectionId: link.connectionId };
  }
  await deliverUploads(options, link, uploads, controlPending);
  if (message) {
    await sendWaitingTurn(options, link, conversation, rows, allUploads, message,
      assistant.kind, assistant.started, controlPending, refreshStops);
    sendStop(link.socket, rows, message, conversation.conversationId);
  }
  const remainingStops = pendingBudgetStops(rows, assistant.closed);
  const retry = needsDeliveryRetry(message, assistant.started, uploads.length + remainingStops.length);
  return { pending: true, retry, connectionId: link.connectionId };
}

/** Find the next message and the spending stops still to send. */
function pendingConversationWork(rows: ChatRows, closedTurns: Set<string>) {
  const message = pendingMessage(rows);
  const stops = pendingBudgetStops(rows, closedTurns);
  const waitingWork = message !== undefined || stops.length > 0;
  return { message, stops, waitingWork };
}

/** Add only the rows saved since the last read. */
async function readNewConversationRows(options: WatchOptions, conversationId: string,
  rows: ChatRows, beforeTurn = false) {
  const subject = `conversation-${conversationId}`;
  let position = 0;
  for (const row of rows) {
    if (row.event.subject === subject) position = Math.max(position, row.sequence);
  }
  const deadline = performance.now() + 10_000;
  if (!beforeTurn) {
    const latest = await options.store.head(subject, deadline);
    if (latest <= position) return;
  }
  for await (const row of options.store.readStream(subject, position + 1, deadline)) {
    if (row.event.silo !== options.silo) throw new Error('Conversation silo mismatch');
    rows.push(row);
  }
}

/** Keep checking while a delivery or an accepted turn is outstanding. */
function needsDeliveryRetry(message: ChatRows[number] | undefined,
  started: Set<string>, pendingDeliveries: number) {
  const unacceptedMessage = message !== undefined && !started.has(message.event.id);
  return pendingDeliveries > 0 || unacceptedMessage;
}

/** Offer the next turn after checking membership, control and stops. */
async function sendWaitingTurn(options: WatchOptions, link: BridgeLink,
  conversation: AgentSession, rows: ChatRows, uploads: Upload[],
  message: ChatRows[number], kind: string, started: Set<string>, controlPending: ControlCheck,
  refreshStops: (beforeTurn: boolean) => Promise<void>) {
  const requested = z.object({ executionMode: z.literal('memory_free').optional() })
    .parse(message.event.data);
  const mode = await requiredExecutionMode(kind, requested.executionMode, options.silo);
  const previousDelivery = link.sentTurns.get(conversation.conversationId);
  // Keep the original expiry while a private thread starts; never resend its offer.
  if (previousDelivery?.turnId === message.event.id && previousDelivery.recall) {
    return;
  }
  const accepted = started.has(message.event.id);
  // Retry busy computers until they accept the turn, without flooding the connection.
  const resendDue = !accepted && performance.now() - (previousDelivery?.sentAt ?? 0) >= 1000;
  if (previousDelivery?.turnId === message.event.id && !resendDue) return;
  // Use the saved assistant kind because open conversation rows omit it.
  const assistantKind = sessionAssistantSchema.shape.kind.parse(kind);
  const checkedConversation = { ...conversation, assistantKind };
  const turn = turnMessage(checkedConversation, rows, uploads, message, mode) as
    ReturnType<typeof turnMessage> & { tools?: Awaited<ReturnType<typeof buildTurnTools>> };
  const identity = await assistantTurnIdentity(options.readApprovedPersona, turn, kind);
  Object.assign(turn, identity);
  const baseMessageBytes = Buffer.byteLength(JSON.stringify(turn));
  /** Leave out tools when the member asked for a turn without them. */
  async function buildTools() {
    if (requested.executionMode === 'memory_free') return [];
    return toolsForTurn(options, turn, kind, mode, link.approvalWaiting === true);
  }
  const tools = await toolsForMessageOrEmpty(link.sentTurns, conversation.conversationId,
    message.event.id, buildTools);
  if (tools.length) turn.tools = tools;
  rememberTurnDelivery(link.sentTurns, conversation.conversationId, turn, baseMessageBytes);
  const active = await chatMembership(options.store, options.silo, turn.requesterId);
  if (!active) throw new TurnAdmissionRejected('Active silo membership required');
  const control = await controlPending();
  // Read from the last stored row even if a position reply said nothing had changed.
  // Catch Stops saved while that reply was waiting, then send without another wait.
  await refreshStops(true);
  if (control || pendingMessage(rows)?.event.id !== message.event.id) return;
  link.socket.send(JSON.stringify(turn));
}

/** Keep the time and limits of the offer for a later retry. */
function rememberTurnDelivery(sentTurns: Map<string, TurnDelivery>, conversationId: string,
  turn: ReturnType<typeof turnMessage> & { assistantKind?: string }, baseMessageBytes: number) {
  const delivery = sentTurns.get(conversationId);
  if (!delivery) {
    return;
  }
  /** Recognise the built-in Memory tools. */
  function isMemoryTool(tool: TurnDelivery['tools'][number]) {
    return tool.serverId === 'memory';
  }
  if (turn.executionMode === 'restricted' && turn.assistantKind !== 'personal'
    && delivery.tools.some(isMemoryTool)) {
    delivery.recall = { requesterId: turn.requesterId, expiresAt: turn.expiresAt, baseMessageBytes };
  }
  const updated = { ...delivery, sentAt: performance.now() };
  sentTurns.set(conversationId, updated);
}

/** Send the turn without tools when their list cannot be built. */
async function toolsForMessageOrEmpty(sentTurns: Map<string, TurnDelivery>,
  conversationId: string, turnId: string,
  build: () => Promise<Awaited<ReturnType<typeof buildTurnTools>>>) {
  try {
    return await toolsForMessage(sentTurns, conversationId, turnId, build);
  } catch (error) {
    logger.error({ err: error, operation: 'chat.turn_tools', reason: 'build_failed' },
      'Tool list unavailable; sending turn without tools');
    return toolsForMessage(sentTurns, conversationId, turnId, emptyTools);
  }
}

/** Stop waiting for a tool list after a fixed time. */
async function withToolBuildLimit<T>(build: () => Promise<T>, limitMs = toolBuildLimitMs) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(toolBuildDeadline(reject), limitMs);
  });
  try {
    return await Promise.race([build(), deadline]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

/** Create the timer callback that ends the wait. */
function toolBuildDeadline(reject: (reason: Error) => void) {
  /** End the wait with a fixed error. */
  function rejectToolBuildDeadline() {
    reject(new Error('Tool list build deadline exceeded'));
  }
  return rejectToolBuildDeadline;
}

/** Offer no tools for this turn. */
function emptyTools() {
  return Promise.resolve([]);
}

/** Offer only the reviewed tools that this requester may use. */
async function toolsForTurn(options: WatchOptions, turn: ReturnType<typeof turnMessage>, kind: string, mode: ExecutionMode,
  approvalWaiting: boolean) {
  const contextKind = 'sharingClass' in turn ? 'shared_child' as const : undefined;
  const conversation = { contextKind };
  const configuration = sessionConfiguration({ conversation, assistantKind: kind,
    requestedMode: mode, memoryEnabled: mode === 'restricted' });
  if (!options.binding || typeof turn.requesterId !== 'string') {
    return [];
  }
  const catalogue = options.catalogue;
  if (configuration.tools !== 'reviewed_mcp' || !catalogue) {
    return [];
  }

  /** Read the silo's published tool catalogue. */
  const readCatalogue = async function readCatalogue() {
    return catalogue.rows(options.silo);
  };
  const readStarted = performance.now();
  const catalogueRows = await withToolBuildLimit(readCatalogue);
  const remainingReadMs = toolBuildLimitMs - (performance.now() - readStarted);
  const { preparePersonalOAuth, ...readOptions } = options;
  const readers = turnToolReaders({ ...readOptions, binding: options.binding });
  const serializedMessageBytes = Buffer.byteLength(JSON.stringify(turn), 'utf8');
  /** Keep only the server id for the account checks. */
  function serverReference(row: (typeof catalogueRows)[number]) {
    return { serverId: row.serverId };
  }
  const readyRows = catalogueRows.filter(isPublishedServer);
  const serverRows = readyRows.map(serverReference);
  // Finish provider writes before the short read limit; check access again before sending.
  const availableServers = await prepareOAuthToolServers(serverRows, turn.requesterId,
    preparePersonalOAuth);
  const toolInput = {
    rows: availableServers,
    requesterId: turn.requesterId,
    assistantId: turn.assistantId,
    baseMessageBytes: serializedMessageBytes,
    approvalWaiting,
    ...readers,
  };
  /** Build the offer from the servers that are ready for this member. */
  function build() {
    return buildTurnTools(toolInput, configuration.memory === 'personal');
  }
  return withToolBuildLimit(build, remainingReadMs);
}

/** Recognise a server that has finished its review. */
function isPublishedServer(
  row: Awaited<ReturnType<NonNullable<WatchOptions['catalogue']>['rows']>>[number],
) {
  return row.status.kind === 'ready';
}

/** Pass on a member's request to stop the current turn. */
function sendStop(socket: WebSocket, rows: ChatRows,
  message: ChatRows[number] | undefined, conversationId: string) {
  if (!message) return;
  const turnId = message.event.id;
  /** Match a manual stop for this turn, not a spending stop. */
  function isStopRequest(row: ChatRows[number]) {
    if (row.event.type !== 'agent.turn_stop_requested') return false;
    const stop = agentTurnStopRequestedDataSchema.parse(row.event.data);
    return !('reason' in stop) && stop.turnId === turnId;
  }
  if (rows.some(isStopRequest)) {
    socket.send(JSON.stringify({ type: 'stop', turnId, conversationId }));
  }
}

/** Read a checked file and refuse more bytes than were recorded. */
async function promotedBytes(objects: Client, file: z.infer<typeof fileUploadedDataSchema>) {
  const stream = await objects.getObject('files', file.objectKey);
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of stream) {
    const bytes = z.instanceof(Buffer).parse(part);
    size += bytes.length;
    if (size > file.size) {
      stream.destroy();
      throw new Error('Stored file size mismatch');
    }
    parts.push(bytes);
  }
  return Buffer.concat(parts);
}
