/** @file Find the chats that need work and keep slow checks from blocking others. */
import { setTimeout as delay } from 'node:timers/promises';

import { z } from 'zod';

import { readComputerControl } from '@opencrane/auth-computers/summary';
import { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import { history } from '@opencrane/computers-lifecycle';
import { forgetPauseDeadline } from '@opencrane/computers-control-pausing/observation';
import { stopFrame } from '@opencrane/conversations-frames';
import type { AgentSession } from '@opencrane/conversations-bridge/input/types';
import { readChatStopRows } from '@opencrane/conversations-history-summary';
import type { chatHistory } from '@opencrane/conversations-writes';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import { AssistantEventType, sessionAssistantSchema } from '@opencrane/events-agents';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { pendingBudgetStops } from '@opencrane/budgets-stops/pending';
import { logCauseSchema } from '@opencrane/observability-sanitisation';
import type { Logger } from '@opencrane/observability/service-logger.types';

import { watchTakeoverDeadline } from '../bridge/bridge-deadline.ts';
import { sendBudgetStops } from '../budgets/bridge-budget-stops.ts';
import { agentSession } from '../reports/reports.ts';
import { assistantSnapshot, processConversation } from './bridge-conversation.ts';
import type {
  AssistantConnections, ConversationProgress, WatchOptions,
} from './bridge-conversation.types.ts';

type Tokens = Parameters<typeof processConversation>[1];
type Snapshot = ReturnType<typeof assistantSnapshot>;
type ReadSnapshot = ReturnType<typeof assistantSnapshots>['snapshot'];
type Progress = ConversationProgress & {
  head: number;
  computerEventId: string | undefined;
  computerStartHead: number;
  kind: string | undefined;
};
type ManualStop = Exclude<z.infer<typeof agentTurnStopRequestedDataSchema>, { reason: string }>;
const computerData = z.object({ computerId: z.string() });
const assistantKindData = sessionAssistantSchema.pick({ kind: true });
const controlPollIntervalMs = 250;

/** Skip a chat when neither it nor its Computer has changed. */
function canReuseProgress(previous: Progress, head: number, assistant: Snapshot,
  currentConnectionId: number | undefined, computerHistoryUnavailable: boolean)
{
  if (computerHistoryUnavailable || previous.retry)
    return false;
  const linkClosed = previous.connectionId !== undefined &&
    previous.connectionId !== currentConnectionId;
  if (previous.head !== head || previous.computerStartHead !== assistant.computerStartHead ||
      previous.kind !== assistant.kind) {
    return false;
  }
  // Reuse settled chats when a computer changes; a new computer turn start still gets a pass.
  if (!previous.pending)
    return true;
  return previous.computerEventId === assistant.current?.id && !linkClosed;
}

/** Find the stops a member requested for turns that are still open. */
function pendingManualStops(rows: Awaited<ReturnType<typeof chatHistory>>,
  closed: Set<string>)
{
  const requested: ManualStop[] = [];
  for (const row of rows) {
    if (row.event.type !== ConversationEventType.TurnStopRequested)
      continue;
    const stop = agentTurnStopRequestedDataSchema.parse(row.event.data);
    if (!('reason' in stop) && !closed.has(stop.turnId))
      requested.push(stop);
  }
  return requested;
}

/** Log a failure once until the same read succeeds again. */
function recordReadFailure(logger: Logger, failures: Set<string>, assistantId: string,
  error: z.infer<typeof logCauseSchema>, message: string)
{
  if (failures.has(assistantId))
    return;
  failures.add(assistantId);
  const details = { err: error, assistantId };
  logger.error(details, message);
}

/** Share pending reads and reuse the last snapshot until the Computer history changes. */
function assistantSnapshots(options: WatchOptions, logger: Logger)
{
  const readingSnapshots = new Map<string, Promise<Snapshot>>();
  const kinds = new Map<string, string>();
  const snapshots = new Map<string, { head: number; assistant: Snapshot }>();
  const creationReadFailures = new Set<string>();
  const computerHistoryReadFailures = new Set<string>();

  /** Replay the Computer history only when it has moved on. */
  async function readSnapshot(assistantId: string)
  {
    let kind = kinds.get(assistantId);
    if (!kind) {
      try {
        const created = await creationEvent(options.store, options.silo,
          `assistant-${assistantId}`, AssistantEventType.Created);
        const details = assistantKindData.parse(created.data);
        kind = details.kind;
        kinds.set(assistantId, kind);
        creationReadFailures.delete(assistantId);
      } catch (error) {
        const cause = logCauseSchema.parse(error);
        recordReadFailure(logger, creationReadFailures, assistantId, cause,
          'Assistant creation unavailable; waiting for a later check');
      }
    }
    const subject = `computer-${assistantId}`;
    const head = await options.store.head(subject);
    const previous = snapshots.get(assistantId);
    if (previous?.head === head) {
      computerHistoryReadFailures.delete(assistantId);
      if (previous.assistant.kind === kind)
        return previous.assistant;
      const assistant = { ...previous.assistant, kind };
      const cached = { head, assistant };
      snapshots.set(assistantId, cached);
      return assistant;
    }
    const lifecycle = await history(options.store, subject);
    computerHistoryReadFailures.delete(assistantId);
    const assistant = assistantSnapshot(lifecycle, kind, options.silo);
    // Save the earlier position so events arriving during the read get another pass.
    const cached = { head, assistant };
    snapshots.set(assistantId, cached);
    return assistant;
  }

  /** Let checks running at the same time share a single read. */
  function snapshot(assistantId: string)
  {
    const reading = readingSnapshots.get(assistantId);
    if (reading)
      return reading;
    /** Allow the next read after this one ends. */
    function finished()
    {
      readingSnapshots.delete(assistantId);
    }
    // Share computer reads between the independent gate and conversation checks.
    const request = readSnapshot(assistantId);
    const pending = request.finally(finished);
    readingSnapshots.set(assistantId, pending);
    return pending;
  }

  /** Keep checking for waiting messages without sending to an unidentified Computer. */
  function unavailable(assistantId: string, cause: z.infer<typeof logCauseSchema>)
  {
    recordReadFailure(logger, computerHistoryReadFailures, assistantId, cause,
      'Assistant computer history unavailable; waiting for a later check');
    return assistantSnapshot([], kinds.get(assistantId), options.silo);
  }

  /** Drop the cached history after the assistant's last conversation leaves the list. */
  function forget(assistantIds: Set<string>)
  {
    for (const assistantId of snapshots.keys()) {
      if (!assistantIds.has(assistantId))
        snapshots.delete(assistantId);
    }
  }

  return { snapshot, unavailable, forget };
}

/** Retain the position, connection and retry decision from the last delivery of each chat. */
function conversationDelivery(options: WatchOptions, tokens: Tokens,
  connections: AssistantConnections, seen: Map<string, Progress>)
{
  const { refused, connection, connectionId } = connections;

  /** Send waiting work and remember the position it was checked at. */
  async function process(conversation: AgentSession, assistant: Snapshot,
    computerHistoryUnavailable = false, checkControl?: () => Promise<boolean>)
  {
    try {
      const conversationId = conversation.conversationId;
      // Include older closes saved on participation streams in this one position read.
      const head = await options.store.head(`conversation-${conversationId}`, Infinity, true);
      const previous = seen.get(conversationId);
      const computerEventId = assistant.current?.id;
      const currentConnectionId = connectionId(conversation.assistantId);
      if (previous && canReuseProgress(previous, head, assistant, currentConnectionId,
        computerHistoryUnavailable)) {
        return previous.pending;
      }
      const delivery = {
        refused, connection, computerHistoryUnavailable, checkControl,
        closeCursor: previous?.cursor,
      };
      const result = await processConversation(options, tokens, conversation, assistant, delivery);
      const progress = { ...result, head, computerEventId,
        computerStartHead: assistant.computerStartHead, kind: assistant.kind };
      seen.set(conversationId, progress);
      return result.pending;
    } catch {
      // Retry after a failed read even when no new event arrives.
      return true;
    }
  }

  return process;
}

/** Check for saved Stop requests without interrupting the polling of other conversations. */
function stopPolling(options: WatchOptions, connections: AssistantConnections,
  snapshot: ReadSnapshot, seen: Map<string, Progress>)
{
  const { refused, connection } = connections;
  const checkingStops = new Map<string, Promise<void>>();

  /** Send new stops without waiting for ordinary delivery. */
  async function checkStops(conversation: AgentSession)
  {
    try {
      const assistantId = conversation.assistantId;
      const assistant = await snapshot(assistantId);
      if (!assistant.kind || assistant.current?.type !== computerReady)
        return;
      const computer = computerData.parse(assistant.current.data);
      if (refused.has(computer.computerId))
        return;
      const head = await options.store.head(
        `conversation-${conversation.conversationId}`, Infinity, true);
      const previous = seen.get(conversation.conversationId);
      if (previous?.head === head && !previous.retry)
        return;
      const rows = await readChatStopRows(options.store, options.silo, conversation.conversationId);
      agentSession(rows);
      /** Recognise a conversation that a member has closed. */
      function isClosed(row: typeof rows[number])
      {
        return row.event.type === ConversationEventType.Closed;
      }
      if (rows.some(isClosed))
        return;
      const stops = pendingBudgetStops(rows, assistant.closed);
      const requested = pendingManualStops(rows, assistant.closed);
      if (!stops.length && !requested.length)
        return;
      const link = await connection(computer.computerId, assistantId);
      sendBudgetStops(link, stops);
      for (const stop of requested) {
        const frame = { type: stopFrame, turnId: stop.turnId, conversationId: stop.conversationId };
        link.socket.send(JSON.stringify(frame));
      }
    } catch {
      // Retry this chat on a later poll without delaying checks for other chats.
    }
  }

  /** Start a stop check for each chat that is not already being checked. */
  function pollStops(sessions: AgentSession[])
  {
    for (const conversation of sessions) {
      const conversationId = conversation.conversationId;
      if (checkingStops.has(conversationId))
        continue;
      /** Allow the next stop check for this chat. */
      function finished()
      {
        checkingStops.delete(conversationId);
      }
      // Keep one unfinished check per chat, even when another chat's check fails.
      const request = checkStops(conversation);
      const checked = request.finally(finished);
      checkingStops.set(conversationId, checked);
    }
  }

  /** Wait for the running stop checks to finish. */
  async function settledStops()
  {
    await Promise.all(checkingStops.values());
  }

  return { checkingStops, pollStops, settledStops };
}

/** Keep control checks and pause deadlines independent of slower delivery work. */
function controlPolling(options: WatchOptions, connections: AssistantConnections,
  snapshot: ReadSnapshot, logger: Logger)
{
  const { refused, connection } = connections;
  let watchedAssistants = new Set<string>();

  /** Follow the assistants still represented in the current list of sessions. */
  function watch(assistantIds: Set<string>)
  {
    watchedAssistants = assistantIds;
  }

  /** Deliver the current control request and start its deadline. */
  async function processControl(assistantId: string, startDeadline: (id: string) => void)
  {
    const assistant = await snapshot(assistantId);
    if (!assistant.controlPending)
      return;
    const control = await readComputerControl(options.store, options.silo, assistantId);
    if (control?.phase === ComputerControlPhase.Requested ||
        control?.phase === ComputerControlPhase.Pausing) {
      startDeadline(assistantId);
    } else {
      forgetPauseDeadline(options.store, options.silo, assistantId);
    }
    if (assistant.current?.type === computerReady) {
      const computer = computerData.parse(assistant.current.data);
      if (control && control.phase !== ComputerControlPhase.Unverified &&
          !refused.has(computer.computerId)) {
        const link = await connection(computer.computerId, assistantId);
        await link.control.send();
      }
    }
  }

  /** Check control requests on their own timer until the watcher stops. */
  async function watchControls(signal: AbortSignal)
  {
    const checking = new Map<string, Promise<void>>();
    const deadlines = new Map<string, Promise<void>>();
    /** Log that a control check will be tried again. */
    function failed()
    {
      logger.warn('Bridge control check unavailable; retrying next poll');
    }
    /** Watch one pause deadline for each assistant. */
    function startDeadline(assistantId: string)
    {
      if (deadlines.has(assistantId) || signal.aborted)
        return;
      /** Allow a later deadline watcher for this assistant. */
      function finished()
      {
        deadlines.delete(assistantId);
      }
      const deadline = watchTakeoverDeadline(options.store, options.silo,
        assistantId, signal, logger);
      deadlines.set(assistantId, deadline.finally(finished));
    }
    /** Run one control check at a time for each assistant. */
    function start(assistantId: string)
    {
      if (checking.has(assistantId))
        return;
      /** Allow the next control check for this assistant. */
      function finished()
      {
        checking.delete(assistantId);
      }
      const request = processControl(assistantId, startDeadline);
      const checked = request.catch(failed);
      checking.set(assistantId, checked.finally(finished));
    }
    try {
      while (!signal.aborted) {
        for (const assistantId of watchedAssistants)
          start(assistantId);
        const wait = { signal };
        await delay(controlPollIntervalMs, undefined, wait);
      }
    } catch (error) {
      if (!signal.aborted)
        throw error;
    } finally {
      await Promise.all(deadlines.values());
      await Promise.all(checking.values());
    }
  }

  return { watch, watchControls };
}

/** Ask the services on existing links for work without opening a new connection. */
function connectedServices(connected: AssistantConnections['connected'])
{
  /** Check Memory requests for the chats on a connected Computer. */
  function pollMemory(sessions: AgentSession[])
  {
    const pending: Promise<void>[] = [];
    for (const session of sessions) {
      if ('contextKind' in session && session.contextKind === sharedChildContext)
        continue;
      const link = connected?.(session.assistantId);
      if (link)
        pending.push(link.memory.poll(session.conversationId));
    }
    return pending;
  }

  /** Check waiting routine work on a connected Computer. */
  function pollRoutines(sessions: AgentSession[])
  {
    const pending: Promise<void>[] = [];
    for (const session of sessions) {
      const link = connected?.(session.assistantId);
      if (link?.routines) {
        pending.push(link.routines.poll(session.conversationId));
      }
    }
    return pending;
  }

  return { pollMemory, pollRoutines };
}

/** Share one assistant's saved state between its chats. */
export function assistantProcessor(options: WatchOptions, tokens: Tokens,
  connections: AssistantConnections, logger: Logger)
{
  const seen = new Map<string, Progress>();
  const { snapshot, unavailable, forget } = assistantSnapshots(options, logger);
  const process = conversationDelivery(options, tokens, connections, seen);
  const { checkingStops, pollStops, settledStops } =
    stopPolling(options, connections, snapshot, seen);
  const { watch, watchControls } = controlPolling(options, connections, snapshot, logger);
  const { pollMemory, pollRoutines } = connectedServices(connections.connected);

  /** Process all chats for one assistant against the same saved state. */
  async function processAssistant(sessions: AgentSession[])
  {
    const assistantId = sessions[0]!.assistantId;
    let assistant: Snapshot;
    let computerHistoryUnavailable = false;
    try {
      assistant = await snapshot(assistantId);
    } catch (error) {
      computerHistoryUnavailable = true;
      const cause = logCauseSchema.parse(error);
      assistant = unavailable(assistantId, cause);
    }
    /** Read whether a person took control while work was being prepared. */
    async function checkControl()
    {
      // Check the position again after slow reads; reuse history until the computer changes.
      const current = await snapshot(assistantId);
      return current.controlPending;
    }
    /** Wait for an unfinished stop check before delivering to this chat. */
    async function processSession(conversation: AgentSession)
    {
      // Retry this chat next poll so delivery cannot overlap its unfinished Stop read.
      if (checkingStops.has(conversation.conversationId)) {
        return true;
      }
      return process(conversation, assistant, computerHistoryUnavailable, checkControl);
    }
    const processing = sessions.map(processSession);
    const results = await Promise.all(processing);
    return results.includes(true);
  }

  /** Release saved progress for chats that are no longer listed. */
  function forgetMissing(sessions: AgentSession[])
  {
    const conversationIds = new Set<string>();
    const assistantIds = new Set<string>();
    for (const session of sessions) {
      conversationIds.add(session.conversationId);
      assistantIds.add(session.assistantId);
    }
    watch(assistantIds);
    for (const conversationId of seen.keys()) {
      if (!conversationIds.has(conversationId))
        seen.delete(conversationId);
    }
    forget(assistantIds);
  }

  return { processAssistant, pollStops, pollMemory, pollRoutines, settledStops,
    watchControls, forgetMissing };
}

/** Group chats by assistant so they share one Computer. */
export function groupSessions(sessions: AgentSession[])
{
  const groups = new Map<string, AgentSession[]>();
  for (const session of sessions) {
    let group = groups.get(session.assistantId);
    if (!group) {
      group = [];
      groups.set(session.assistantId, group);
    }
    group.push(session);
  }
  return [...groups.values()];
}
