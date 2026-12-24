/** @file Coordinate admitted assistant turns, access grants, interruption and final reports. */

import type { BridgeFailureReason } from '@opencrane/events/bridge-failure-reason';
import { nativeTurnFailure, nativeTurnTermination, logTurnFailure } from './turn-outcome.ts';
/* eslint max-lines: ["error", { max: 1001, skipBlankLines: true, skipComments: true }] */
import { computerSessionConfiguration } from '../codex/codex-config.ts';
import { privateRecall } from '../private/private-recall.ts';
import { BridgeGate } from '../bridge/bridge-gate.ts';
import type { approvalHolds } from './approval-holds.ts';
import { modelForTask } from '@opencrane/models/routing';
import { record } from '../codex/http.ts';
import { reportJournal, type BridgeReport } from '../reports/report-journal.ts';
import { requiredString, type Turn } from './input/turn-frame.ts';
export { parseTurn } from './input/turn-frame.ts';
export type { Turn } from './input/turn-frame.ts';
import { itemReport } from '../reports/item-reports.ts';
import { redactCommand } from '../reports/command-redaction.ts';
import { grantedTurnInput } from './input/turn-input.ts';
import { threadLoads, unload, ThreadLoadFailed } from './threads/thread-loads.ts';
import { revokeTurnAccess } from './turn-stop.ts';
import { routineThreads, startPrivateThread, type PrivateSession } from './threads/routine-threads.ts';
export type { PrivateSession } from './threads/routine-threads.ts';

import { notifyTerminal, type TurnDriver } from './turn-driver.ts';
export type { TurnDriver } from './turn-driver.ts';

const MAX_PRIVATE_TURNS = 2;
const PRIVATE_ITEM_TYPES = new Set(['userMessage', 'agentMessage', 'reasoning', 'contextCompaction']);
type Grant = { token: string; expiresAt: number; model?: string | undefined; context?: unknown; initialInput?: unknown };


interface TurnRunnerState {
  preparing: Map<string, Turn>;
  running: Map<string, Turn>;
  cancelled: Set<string>;
  codexTurns: Map<string, string>;
  waiting: Map<number, (grant: Grant | Error) => void>;
  sessions: Map<string, PrivateSession>;
  refusedTools: Set<string>;
}

/** Check whether this turn carries a Memory tool server. */
function carriesMemoryTools(input: Turn) {
  for (const server of input.tools ?? []) {
    if (server.serverId === 'memory') return true;
  }
  return false;
}

/** Look for a turn in the supplied active work. */
function containsTurn(turns: Iterable<Turn>, turnId: string) {
  for (const turn of turns) {
    if (turn.id === turnId) {
      return true;
    }
  }
  return false;
}

/** Find the matching turn without crossing conversation boundaries. */
function findTurn(state: TurnRunnerState, turnId: string, conversationId: string) {
  const preparingTurn = state.preparing.get(conversationId);
  if (preparingTurn?.id === turnId) {
    return preparingTurn;
  }
  const runningTurns = state.running.values();
  for (const runningTurn of runningTurns) {
    if (runningTurn.id === turnId && runningTurn.conversationId === conversationId) {
      return runningTurn;
    }
  }
  return undefined;
}

/** Remove the turn from the runner's active work. */
function deleteTurn(state: TurnRunnerState, turnId: string) {
  for (const [conversationId, turn] of state.preparing) {
    if (turn.id === turnId) {
      state.preparing.delete(conversationId);
    }
  }
  for (const [threadId, turn] of state.running) {
    if (turn.id === turnId) {
      state.running.delete(threadId);
    }
  }
}

/** Read the grant associated with a Server acknowledgement. */
function readAcknowledgedGrant(value: Record<string, unknown>,
  token: string, expiresAt: number): Grant | Error {
  const model = value['model'];
  if (model !== undefined && (typeof model !== 'string'
    || !/^[\w.-]{1,200}$/u.test(model))) {
    return new Error('Invalid turn model');
  }
  return { token, expiresAt, context: value['context'], model, initialInput: value['initialInput'] };
}

class TurnRunner {
  readonly gate = new BridgeGate();
  private readonly recalls = new Map<string, ReturnType<typeof privateRecall>>();
  private readonly artifactStarts = new Map<string, Record<string, string>>();
  private readonly finishing = new Set<string>();
  private readonly pendingCommandReports = new Map<string, Promise<void>>();
  private preparingCount = 0;
  private readonly stoppedTurns = new Set<string>();
  private readonly routineStopTimers = new Map<string, NodeJS.Timeout>();
  private readonly turnModels = new Map<string, string>();
  private readonly renewals = new Map<string, Promise<void>>();
  private readonly stopRemovals = new WeakMap<Turn, Promise<void>>();
  private readonly stoppedAccessRemoved = new WeakSet<Turn>();
  private readonly interrupts = new WeakMap<Turn, Promise<void>>();
  private readonly grantInstalls = new Map<string, { pending: number; terminal: boolean }>();
  private readonly driver: TurnDriver;
  private readonly approvals: Pick<ReturnType<typeof approvalHolds>, 'endThread'>
    & Partial<Pick<ReturnType<typeof approvalHolds>, 'stop' | 'size'>> | undefined;
  private readonly loads: ReturnType<typeof threadLoads>;
  private readonly routines: ReturnType<typeof routineThreads>;
  private readonly journal: ReturnType<typeof reportJournal>;
  private readonly send: (report: BridgeReport) => void;
  private readonly closeCurrentSocket: (code: number, reason: string) => void;
  private readonly signal: (value: Record<string, unknown>) => void;
  private readonly state: TurnRunnerState = {
    preparing: new Map(),
    running: new Map(),
    cancelled: new Set(),
    codexTurns: new Map(),
    waiting: new Map(),
    sessions: new Map(),
    refusedTools: new Set(),
  };

  /** Connect the runner to its driver, report journal and signalling channel. */
  constructor(
    driver: TurnDriver,
    journal: ReturnType<typeof reportJournal>,
    send: (report: BridgeReport) => void,
    closeCurrentSocket: (code: number, reason: string) => void,
    signal: (value: Record<string, unknown>) => void,
    approvals: Pick<ReturnType<typeof approvalHolds>, 'endThread'>
    & Partial<Pick<ReturnType<typeof approvalHolds>, 'stop' | 'size'>> | undefined,
  ) {
    this.driver = driver;
    this.approvals = approvals;
    this.signal = signal;
    this.loads = threadLoads(driver, this.state.cancelled);
    this.routines = routineThreads(driver.privateSession?.bind(driver), this.gate.track.bind(this.gate));
    this.journal = journal;
    this.send = send;
    this.closeCurrentSocket = closeCurrentSocket;
    this.recover();
  }


  /** Tell Server which live turn is waiting for a tool decision. */
  approvalWaiting(thread: string, approvalId: string) {
    const turn = this.state.running.get(thread);
    if (!turn || this.state.cancelled.has(turn.id)) return false;
    const value = { type: 'approval_waiting', approvalId,
      conversationId: turn.conversationId, turnId: turn.id };
    this.signal(value);
    return true;
  }

  /** Share a pending grant renewal for the same thread. */
  renew(thread: string) {
    const existing = this.renewals.get(thread);
    if (existing) return existing;
    const pending = this.renewGrant(thread);
    const clear = this.renewals.delete.bind(this.renewals, thread);
    const renewal = pending.finally(clear);
    this.renewals.set(thread, renewal);
    return renewal;
  }

  /** Ask Server to renew access for a running turn. */
  private async renewGrant(thread: string) {
    const turn = this.state.running.get(thread);
    const started = turn && this.lastStartedReport(turn.id);
    if (!turn || !started || this.state.cancelled.has(turn.id)) throw new Error('Turn ended');
    const pending = this.waitForGrant(started.sequence, started);
    const expire = this.expireRenewal.bind(this, started.sequence);
    const timer = setTimeout(expire, 10_000);
    try {
      const grant = await pending;
      if (this.state.running.get(thread) !== turn || this.state.cancelled.has(turn.id)) {
        throw new Error('Turn ended');
      }
      const model = grant.model ?? modelForTask(turn.taskKind);
      if (model !== this.turnModels.get(turn.id)) {
        throw new Error('Turn model changed');
      }
      await this.installGrant(thread, turn, grant);
    } finally { clearTimeout(timer); }
  }

  /** Expire a renewal that received no answer. */
  private expireRenewal(sequence: number) {
    const settle = this.state.waiting.get(sequence);
    this.state.waiting.delete(sequence);
    settle?.(new Error('No new turn pass'));
  }

  /** Check whether a grant reply still has a waiting caller. */
  get waiting() {
    return this.state.waiting;
  }

  /** Record a report and arrange for delivery to Server. */
  private appendReport(input: Turn | BridgeReport, type: string,
    extra: Partial<BridgeReport> = {}) {
    const report = this.journal.append(input, type, extra);
    this.send(report);
    if (type === 'agent.turn_completed' || type === 'agent.turn_failed') {
      this.driver.terminalEnd?.(report.turnId);
    }
    return report;
  }

  /** Check whether this turn already has a terminal report. */
  private isFinished(turnId: string) {
    /** Match a report that ends the selected turn. */
    function reportFinishesTurn(report: BridgeReport) {
      return report.turnId === turnId
        && (report.type === 'agent.turn_completed' || report.type === 'agent.turn_failed');
    }
    return this.journal.reports.some(reportFinishesTurn);
  }

  /** Check for evidence that prevents repeating an earlier execution. */
  private mayHaveExecuted(report: BridgeReport) {
    // A prepared turn has no execution marker and can safely wait for a fresh delivery.
    // Older journals lack that marker, so their started turns are uncertain and must fail.
    return this.journal.executions.has(report.turnId) || report.previousSequence === undefined;
  }

  /** Check whether this turn already reported its start. */
  private isStarted(report: BridgeReport) {
    return report.type === 'agent.turn_started';
  }

  /** Find the most recent report that names a thread. */
  private lastThreadReport(input: Turn) {
    /** Select a report that identifies the requested thread. */
    function reportHasThread(report: BridgeReport) {
      return report.conversationId === input.conversationId
        && report.requesterId === input.requesterId && Boolean(report.threadId)
        && computerSessionConfiguration(report).process !== 'fresh_isolated';
    }
    return this.journal.findLast(reportHasThread);
  }

  /** Locate the start report for this turn. */
  private lastStartedReport(turnId: string) {
    /** Match the event that recorded this turn's start. */
    function reportStartedTurn(report: BridgeReport) {
      return report.turnId === turnId && report.type === 'agent.turn_started';
    }
    return this.journal.findLast(reportStartedTurn);
  }

  /** Recover recorded work without running an attempted turn twice. */
  private recover() {
    for (const report of [...this.journal.reports]) {
      const configuration = computerSessionConfiguration(report);
      // Fail unfinished work because its old process died with the bridge.
      // Re-running it would start new work without the member asking.
      // Keep a saved but undelivered Stop from disguising a restart as a stopped reply.
      if (this.isStarted(report)
        && (configuration.process === 'fresh_isolated' || this.mayHaveExecuted(report))
        && !this.isFinished(report.turnId)) {
        this.journal.append(report, 'agent.turn_failed', { reason: 'bridge_restarted' });
      }
    }
  }

  /** Check whether the conversation already has work in progress. */
  private hasActiveConversation(conversationId: string) {
    if (this.state.preparing.has(conversationId)) {
      return true;
    }
    for (const turn of this.state.running.values()) {
      if (turn.conversationId === conversationId) {
        return true;
      }
    }
    return false;
  }

  /** Check whether the runner still owns this turn. */
  private isActiveTurn(turnId: string) {
    return containsTurn(this.state.preparing.values(), turnId)
      || containsTurn(this.state.running.values(), turnId);
  }

  /** Wait for the grant that authorises execution. */
  private waitForGrant(sequence: number, previousStart?: BridgeReport) {
    const registerWaiter = this.registerWaiter.bind(this, sequence, previousStart);
    return new Promise<Grant>(registerWaiter);
  }

  /** Associate a waiting caller with the report awaiting acknowledgement. */
  private registerWaiter(
    sequence: number,
    previousStart: BridgeReport | undefined,
    resolve: (grant: Grant) => void,
    reject: (reason?: unknown) => void,
  ) {
    /** Complete the grant wait with either permission or an error. */
    function settle(grant: Grant | Error) {
      if (grant instanceof Error) {
        reject(grant);
      } else {
        resolve(grant);
      }
    }
    this.state.waiting.set(sequence, settle);
    if (previousStart) {
      this.send(previousStart);
    }
  }

  /** Admit one turn for preparation and execution. */
  async start(input: Turn) {
    if (this.gate.closed) return;
    if (this.isFinished(input.id) || this.isActiveTurn(input.id)) {
      return;
    }
    if (this.hasActiveConversation(input.conversationId)) {
      return;
    }

    if (computerSessionConfiguration(input).process === 'fresh_isolated' && !input.senderAttemptId
      && this.privateTurnCount() + this.routines.size >= MAX_PRIVATE_TURNS) {
      return;
    }
    const previousStart = this.lastStartedReport(input.id);
    if (previousStart && (previousStart.executionMode ?? 'memory_free') !== input.executionMode) {
      this.appendReport(input, 'agent.turn_failed', { reason: 'model_error' });
      return;
    }
    // Reserve the conversation before thread/start so concurrent delivery cannot start it twice.
    this.state.preparing.set(input.conversationId, input);
    this.preparingCount++;
    try {
      await this.prepareAndRun(input);
    } catch (error) {
      if (error instanceof ThreadLoadFailed && !this.gate.closed
        && !this.state.cancelled.has(input.id)) {
        const text = 'The tools for this conversation could not be reloaded. '
          + 'Send your message again.';
        this.appendReport(input, 'agent.message_completed', { messageId: input.id, text });
      }
      this.failTurn(input);
    } finally {
      this.preparingCount--;
    }
  }

  /** Stop admitting work after accepting a verified transfer of control. */
  stopBridge(value: Record<string, unknown>, accept: (value: Record<string, unknown>) => void) {
    const credential = this.driver.credential();
    const identity = credential.expiresAt > Date.now() ? credential.gateIdentity : undefined;
    const accepted = this.gate.close(value, identity);
    accept(accepted);
    this.routines.stop();
    this.approvals?.stop?.();
    void this.gate.track(this.loads.stop());
    for (const input of this.state.preparing.values()) this.state.cancelled.add(input.id);
    for (const [threadId, input] of this.state.running) {
      this.state.cancelled.add(input.id);
      if (this.journal.executions.has(input.id)) {
        this.gate.interrupted.add(input.id);
        this.gate.awaitingTerminal.add(input.id);
      }
      void this.gate.track(this.dropAccess(threadId, input));
      const stop = { turnId: input.id, conversationId: input.conversationId };
      void this.gate.track(this.interrupt(stop));
    }
    for (const settle of this.state.waiting.values()) settle(new Error('Turn ended'));
    this.state.waiting.clear();
    return this.gate.receipt(this.bridgeQuiet.bind(this));
  }

  /** Install the approved grant for the prepared thread. */
  private async installGrant(thread: string, turn: Turn, grant: Grant) {
    if (this.state.cancelled.has(turn.id) || !this.isActiveTurn(turn.id)) {
      throw new Error('Turn ended');
    }
    const installation = this.grantInstalls.get(turn.id) ?? { pending: 0, terminal: false };
    installation.pending++;
    this.grantInstalls.set(turn.id, installation);
    try {
      await this.driver.grant(thread, turn.conversationId, grant.token, grant.expiresAt, turn.id);
    } catch (error) {
      if (this.state.cancelled.has(turn.id)) {
        // Keep the signed gate's outcome when the proxy refuses a cancelled installation.
        if (this.gate.closed) return;
        throw new Error('Turn ended', { cause: error });
      }
      throw error;
    } finally {
      try {
        // Remove a late installation before another turn can reuse this thread.
        if (this.gate.closed) await this.gate.track(this.dropAccess(thread, turn));
        else if (this.state.cancelled.has(turn.id) || !this.isActiveTurn(turn.id)) {
          await this.dropAccess(thread, turn);
        }
      } finally {
        this.finishGrantInstall(turn.id);
      }
    }
    // Keep the signed gate's renewal outcome after its own revocation finishes.
    if (this.gate.closed) return;
    if (this.state.cancelled.has(turn.id) || !this.isActiveTurn(turn.id)) {
      throw new Error('Turn ended');
    }
  }

  /** Finish installing the grant only if the original turn still owns it. */
  private finishGrantInstall(turnId: string) {
    const installation = this.grantInstalls.get(turnId);
    if (!installation) return;
    installation.pending--;
    if (installation.pending) return;
    this.grantInstalls.delete(turnId);
    if (installation.terminal) this.releaseTurn(turnId);
  }

  /** Withdraw the thread's permission to use the gateway. */
  private async dropAccess(threadId: string, input: Turn) {
    await releaseLoad(this.loads, this.driver, threadId, input.conversationId, input.id);
  }

  /** Release a restricted thread and its private resources. */
  private async unloadPrivate(session: PrivateSession, threadId: string) {
    try {
      await unload(session, threadId);
    } finally {
      session.close();
    }
  }

  /** Check whether the bridge has finished all outstanding work. */
  private async bridgeQuiet() {
    if (this.gate.failed || this.gate.pending || this.gate.awaitingTerminal.size
      || this.preparingCount || this.renewals.size || this.state.preparing.size
      || this.state.running.size || this.approvals?.size) return false;
    await this.loads.quiet();
    return true;
  }

  /** Count pending and active private turns against the session limit. */
  private privateTurnCount() {
    let count = 0;
    for (const turn of this.state.preparing.values()) {
      if (computerSessionConfiguration(turn).process === 'fresh_isolated') count++;
    }
    for (const turn of this.state.running.values()) {
      if (computerSessionConfiguration(turn).process === 'fresh_isolated') count++;
    }
    return count;
  }

  /** Choose the connection belonging to the selected turn. */
  private rpcFor(turn: Turn) {
    const configuration = computerSessionConfiguration(turn);
    if (configuration.process !== 'fresh_isolated') return this.driver.rpc.bind(this.driver);
    const session = this.state.sessions.get(turn.id);
    if (!session) throw new Error('Missing private session');
    return session.rpc;
  }

  /** Release the turn and its outstanding state. */
  private releaseTurn(turnId: string) {
    if (this.keepInstallingTurn(turnId)) return;
    clearTimeout(this.routineStopTimers.get(turnId));
    this.routineStopTimers.delete(turnId);
    const threadId = this.findRunningThread(turnId);
    const turn = threadId && this.state.running.get(threadId);
    if (threadId) this.approvals?.endThread(threadId);
    deleteTurn(this.state, turnId);
    this.state.codexTurns.delete(turnId);
    this.turnModels.delete(turnId);
    this.artifactStarts.delete(turnId);
    this.state.cancelled.delete(turnId);
    this.stoppedTurns.delete(turnId);
    this.state.refusedTools.delete(turnId);
    const session = this.state.sessions.get(turnId);
    this.state.sessions.delete(turnId);
    if (this.gate.closed && threadId && turn && session) {
      const cleanup = this.unloadPrivate(session, threadId);
      void this.gate.track(cleanup);
    } else session?.close();
    for (const [sequence, settle] of this.state.waiting) {
      if (this.journal.reports[sequence - 1]?.turnId !== turnId) continue;
      this.state.waiting.delete(sequence);
      settle(new Error('Turn ended'));
    }
    if (threadId && turn) {
      this.releaseTurnAccess(threadId, turn);
    }
  }

  /** Remove the turn's permissions without affecting a replacement grant. */
  private releaseTurnAccess(threadId: string, turn: Turn) {
    // Keep a separate removal while Stop is pending, as the thread may be reused.
    // A completed private Stop has already removed that private grant.
    const configuration = computerSessionConfiguration(turn);
    if (configuration.process === 'fresh_isolated' && this.stoppedAccessRemoved.has(turn)) return;
    void this.gate.track(this.dropAccess(threadId, turn));
  }

  /** Retain the original turn until its grant installation finishes. */
  private keepInstallingTurn(turnId: string) {
    const installation = this.grantInstalls.get(turnId);
    if (!installation) return false;
    installation.terminal = true;
    // Keep an old installation from replacing or revoking the next turn's pass.
    this.state.cancelled.add(turnId);
    const threadId = this.findRunningThread(turnId);
    const turn = threadId && this.state.running.get(threadId);
    if (threadId && turn) {
      this.approvals?.endThread(threadId);
      void this.gate.track(this.dropAccess(threadId, turn));
    }
    return true;
  }

  /** Record a safe failure without overwriting an accepted stop. */
  private failTurn(input: Turn, reason: BridgeFailureReason = 'model_error',
    nativeTermination?: 'turn_completed') {
    if (computerSessionConfiguration(input).process === 'fresh_isolated') this.cancelTurn(input);
    if (!this.isFinished(input.id)) {
      // Keep Stop when removing its connection makes Codex report a failure.
      if (this.stoppedTurns.has(input.id)) {
        reason = 'stop_interrupted';
      }
      const extra: Partial<BridgeReport> = { reason };
      if (nativeTermination) {
        extra.nativeTermination = nativeTermination;
      }
      if (this.state.refusedTools.has(input.id)) extra.reason = 'restricted_tool_refused';
      logTurnFailure(input.id, extra.reason ?? reason);
      this.appendReport(input, 'agent.turn_failed', extra);
    }
    this.releaseTurn(input.id);
  }

  /** Handle closure of the private session that owns this turn. */
  private privateSessionClosed(input: Turn) {
    if (this.isActiveTurn(input.id)) {
      if (this.gate.closed) this.gate.failed = true;
      this.failTurn(input);
    }
  }

  /** Open a restricted thread with the required owner and permission checks. */
  private async preparePrivateThread(input: Turn) {
    if (input.senderAttemptId) {
      const prepared = this.routines.take(input);
      this.keepPrivateSession(input, prepared.session);
      return prepared.response;
    }
    if (!this.driver.privateSession) throw new Error('Private sessions unavailable');
    const session = await this.driver.privateSession();
    this.keepPrivateSession(input, session);
    if (carriesMemoryTools(input)) {
      const identity = this.driver.credential().gateIdentity;
      if (!identity || !session.recallOwner) throw new Error('Private recall unavailable');
      const recall = privateRecall(input, session.recallOwner, session, identity, this.loads);
      this.recalls.set(input.id, recall);
      const forget = this.recalls.delete.bind(this.recalls, input.id);
      void session.closed.then(forget, forget);
      const started = await recall.start();
      this.signal(started.receipt);
      return started.response;
    }
    return startPrivateThread(session, input.taskKind);
  }

  /** Apply a Recall request to its prepared private session. */
  async loadRecall(value: Record<string, unknown>) {
    const turnId = requiredString(value, 'turnId');
    const recall = this.recalls.get(turnId);
    if (!recall || this.gate.closed || this.state.cancelled.has(turnId)) {
      throw new Error('Private recall unavailable');
    }
    return recall.load(value);
  }

  /** Track the private child until its closure and exit are known. */
  private keepPrivateSession(input: Turn, session: PrivateSession) {
    this.state.sessions.set(input.id, session);
    const sessionClosed = this.privateSessionClosed.bind(this, input);
    void session.closed.then(sessionClosed, sessionClosed);
    if (session.exited) {
      const processExited = this.privateProcessExited.bind(this, input);
      void session.exited.then(processExited);
    }
  }

  /** Record private process termination before confirming cleanup. */
  private privateProcessExited(input: Turn) {
    const started = this.lastStartedReport(input.id);
    if (started && computerSessionConfiguration(started).process === 'fresh_isolated') {
      try {
        this.appendReport(input, 'agent.private_exited');
      } catch {
        // Leave closure pending if the exit proof cannot be saved.
      }
    }
  }

  /** Prepare a one-use private session for an unattended turn. */
  async prepareRoutine(value: Record<string, unknown>) {
    if (this.gate.closed) throw new Error('Bridge stopped');
    this.preparingCount++;
    try {
      return await this.routines.prepare(value, this.privateTurnCount());
    } finally {
      this.preparingCount--;
    }
  }

  /** Select a thread and start work after checking the available session. */
  private async prepareAndRun(input: Turn) {
    const configuration = computerSessionConfiguration(input);
    let response: Record<string, unknown>;
    if (configuration.process === 'fresh_isolated') {
      response = await this.preparePrivateThread(input);
    } else {
      response = await this.prepareMemoryFreeThread(input);
    }
    if (!this.isActiveTurn(input.id)) return;
    const threadValue = record(response['thread'])['id'];
    if (typeof threadValue !== 'string') throw new Error('Missing thread');
    const activeTurn = this.state.running.get(threadValue);
    if (activeTurn && (configuration.process === 'fresh_isolated'
      || computerSessionConfiguration(activeTurn).process === 'fresh_isolated')) {
      throw new Error('Private thread is already active');
    }
    this.state.preparing.delete(input.conversationId);
    this.state.running.set(threadValue, input);
    if (this.gate.closed || this.state.cancelled.has(input.id)) {
      this.failTurn(input);
      return;
    }
    if (configuration.process === 'persistent_thread' && this.driver.artifactSnapshot) {
      const snapshot = await this.driver.artifactSnapshot();
      this.artifactStarts.set(input.id, snapshot);
    }
    await this.runThread(input, threadValue);
  }

  /** Choose or load a thread for an ordinary turn. */
  private async prepareMemoryFreeThread(input: Turn) {
    const previousReport = this.lastThreadReport(input);
    const previousThread = previousReport?.threadId;
    const params = { cwd: '/workspace', model: modelForTask(input.taskKind),
      approvalPolicy: 'never', sandbox: 'danger-full-access' };
    return this.loads.load(input, previousThread, params);
  }

  /** Send the approved input to Codex after recording execution. */
  private async runThread(input: Turn, threadId: string) {
    const previousStart = this.lastStartedReport(input.id);
    let sequence: number;
    if (previousStart) {
      sequence = previousStart.sequence;
    } else {
      const startedReport = this.appendReport(input, 'agent.turn_started', { threadId });
      sequence = startedReport.sequence;
    }

    const grant = await this.waitForGrant(sequence, previousStart);
    if (!this.isActiveTurn(input.id) || this.gate.closed
      || this.state.cancelled.has(input.id)) throw new Error('Turn ended');
    const { model, inputText } = await this.prepareGrantedInput(input, grant);
    await this.installGrant(threadId, input, grant);
    if (!this.isActiveTurn(input.id)) return;
    if (this.gate.closed || this.state.cancelled.has(input.id)) {
      this.failTurn(input);
      await this.driver.grant(threadId, input.conversationId, '', 0, input.id);
      return;
    }

    // Mark execution after validating the input. Memory-free prepared turns can still retry.
    this.journal.recordExecution(input.id);
    this.gate.awaitingTerminal.add(input.id);
    const turnParams: Record<string, unknown> = {
      threadId,
      model,
      input: [{ type: 'text', text: inputText, text_elements: [] }],
    };
    // Ask Codex for memory tool consent so the private handler can check this one call.
    if (this.recalls.get(input.id)?.ready) turnParams['approvalPolicy'] = 'on-request';
    const turnResponse = record(await this.rpcFor(input)('turn/start', turnParams));
    await this.rememberTurn(input, threadId, turnResponse);
  }

  /** Build the authorised input and retain the model chosen by Server. */
  private async prepareGrantedInput(input: Turn, grant: Grant) {
    if (carriesMemoryTools(input) && computerSessionConfiguration(input).process === 'fresh_isolated'
      && !this.recalls.get(input.id)?.ready) throw new Error('Private recall unavailable');
    // Keep the server's admitted model for every call and renewal in this turn.
    const model = grant.model ?? modelForTask(input.taskKind);
    const inputText = await grantedTurnInput(input, grant.context, grant.initialInput);
    const frame = { ...input, text: inputText, token: grant.token,
      expiresAt: grant.expiresAt, model };
    if (Buffer.byteLength(JSON.stringify(frame)) > 120 * 1024) {
      throw new Error('Turn input too large');
    }
    if (!this.isActiveTurn(input.id) || this.gate.closed
      || this.state.cancelled.has(input.id)) throw new Error('Turn ended');
    this.turnModels.set(input.id, model);
    return { model, inputText };
  }

  /** Remember the native turn identity so later interruptions reach it. */
  private async rememberTurn(input: Turn, threadId: string, result: Record<string, unknown>) {
    const turnResult = result['turn'];
    if (!turnResult || !this.state.running.has(threadId)) {
      return;
    }
    const codexTurnId = requiredString(record(turnResult), 'id');
    this.state.codexTurns.set(input.id, codexTurnId);
    if (!this.state.cancelled.has(input.id)) {
      return;
    }
    try {
      const stop = { threadId, turnId: input.id, conversationId: input.conversationId };
      await this.interrupt(stop);
    } catch {
      if (computerSessionConfiguration(input).process === 'fresh_isolated') {
        this.state.sessions.get(input.id)?.close();
        return;
      }
      // Keep the active turn so a reconnect can retry Stop after the transport recovers.
      this.closeCurrentSocket(1011, 'Interrupt unavailable');
    }
  }

  /** Apply a Server acknowledgement to the matching report or grant wait. */
  acknowledge(sequence: unknown, value?: Record<string, unknown>) {
    if (typeof sequence !== 'number' || !Number.isSafeInteger(sequence)
      || sequence < 1 || sequence > this.journal.reports.length) {
      throw new Error('Invalid ack');
    }
    if (value?.['retryable'] === true) return;
    this.journal.forgetText(sequence);
    const resolve = this.state.waiting.get(sequence);
    if (resolve && typeof value?.['refused'] === 'string') {
      this.state.waiting.delete(sequence);
      resolve(new Error(value['refused']));
      return;
    }
    if (resolve && typeof value?.['token'] === 'string'
      && typeof value['expiresAt'] === 'number' && value['expiresAt'] > Date.now()) {
      this.state.waiting.delete(sequence);
      const grant = readAcknowledgedGrant(value, value['token'], value['expiresAt']);
      resolve(grant);
    }
  }

  /** Withdraw the selected turn and clear private text before asynchronous cleanup. */
  async interrupt(value: Record<string, unknown>, cleared?: () => void) {
    const turnId = requiredString(value, 'turnId');
    const conversationId = requiredString(value, 'conversationId');
    // Ignore delayed withdrawal for a thread that has already been replaced.
    const expectedThread = value['threadId'];
    if (expectedThread !== undefined) {
      const started = this.lastStartedReport(turnId);
      const threadId = this.findRunningThread(turnId) ?? started?.threadId;
      if (expectedThread !== threadId || started?.conversationId !== conversationId) return;
    }
    this.routines.cancel(turnId, conversationId);
    // Clear queued and replayable private text before any asynchronous cleanup.
    this.journal.forgetTurnText(conversationId, turnId);
    const input = findTurn(this.state, turnId, conversationId);
    if (!input) {
      this.confirmPrivateClearance(turnId, cleared);
      return;
    }
    const privateSession = computerSessionConfiguration(input).process === 'fresh_isolated'
      ? this.state.sessions.get(input.id) : undefined;

    if (!this.gate.closed) {
      this.stoppedTurns.add(turnId);
    }
    this.cancelTurn(input);
    this.boundRoutineStop(input);
    this.confirmPrivateClearance(turnId, cleared);
    const heldThread = this.findRunningThread(turnId);
    await this.stopRunningTurn(input, heldThread, privateSession, value['reason']);
  }

  /** Stop Codex work and account for any pending tool approvals. */
  private async stopRunningTurn(input: Turn, heldThread: string | undefined,
    privateSession: PrivateSession | undefined, reason: unknown) {
    // Close this process only for a closed chat. Other Stops keep their terminal ordering.
    const sessionToClose = !this.gate.closed && reason === 'conversation_closed'
      ? privateSession : undefined;
    if (!this.gate.closed) {
      try {
        await this.removeStoppedAccess(input, heldThread);
      } catch (error) {
        sessionToClose?.close();
        // Retry this private turn on the next Stop without disconnecting its neighbours.
        if (input.senderAttemptId && computerSessionConfiguration(input).process === 'fresh_isolated') {
          return;
        }
        throw error;
      }
    } else this.endTurnHolds(heldThread);
    const codexTurnId = this.state.codexTurns.get(input.id);
    if (!codexTurnId) {
      sessionToClose?.close();
      return;
    }
    const threadId = this.findRunningThread(input.id);
    if (!threadId) {
      sessionToClose?.close();
      return;
    }
    try {
      await this.interruptOnce(input, threadId, codexTurnId);
    } finally {
      sessionToClose?.close();
    }
  }

  /** Check whether the interruption belongs to this prepared routine. */
  private boundRoutineStop(input: Turn) {
    if (!input.senderAttemptId || computerSessionConfiguration(input).process !== 'fresh_isolated' ||
        this.routineStopTimers.has(input.id)) {
      return;
    }
    const session = this.state.sessions.get(input.id);
    if (!session) {
      return;
    }
    const expired = session.close;
    // Keep the original deadline across retries and a delayed native start reply.
    const timer = setTimeout(expired, 10_000);
    this.routineStopTimers.set(input.id, timer);
  }

  /** Confirm private cleanup before acknowledging withdrawal. */
  private confirmPrivateClearance(turnId: string, cleared: (() => void) | undefined) {
    const started = this.lastStartedReport(turnId);
    if (!started) {
      return;
    }
    const configuration = computerSessionConfiguration(started);
    if (configuration.executionMode === 'restricted'
      && configuration.context !== 'shared_exchanges') {
      cleared?.();
    }
  }

  /** Release access owned by a stopped turn and track the result. */
  private removeStoppedAccess(input: Turn, threadId: string | undefined) {
    const existing = this.stopRemovals.get(input);
    if (existing) return existing;
    const revoke = this.dropStoppedAccess.bind(this, input, threadId);
    const endHolds = this.endTurnHolds.bind(this, threadId);
    const pending = revokeTurnAccess(input.id, this.state.waiting,
      this.journal.reports, revoke, endHolds);
    const removals = this.stopRemovals;
    const removed = this.stoppedAccessRemoved;
    /** Record that permission removal has finished. */
    function finished() { removed.add(input); }
    /** Propagate the cleanup failure without claiming access was removed. */
    function failed(error: unknown): never {
      removals.delete(input);
      throw error;
    }
    const removal = pending.then(finished, failed);
    removals.set(input, removal);
    return removal;
  }

  /** Share one interruption request for the same active turn. */
  private async interruptOnce(input: Turn, threadId: string, codexTurnId: string) {
    const existing = this.interrupts.get(input);
    if (existing) return existing;
    // Share pending and successful work for this exact turn, including a late start reply.
    // Forget failures so an ordinary turn can retry after its connection recovers.
    const pending = this.interruptNative(input, threadId, codexTurnId);
    this.interrupts.set(input, pending);
    try {
      await pending;
    } catch (error) {
      this.interrupts.delete(input);
      throw error;
    }
  }

  /** Send the interruption to the Codex instance that owns the turn. */
  private async interruptNative(input: Turn, threadId: string, codexTurnId: string) {
    const interruptParams = { threadId, turnId: codexTurnId };
    try {
      await this.rpcFor(input)('turn/interrupt', interruptParams);
    } catch (error) {
      if (computerSessionConfiguration(input).process !== 'fresh_isolated') throw error;
      this.state.sessions.get(input.id)?.close();
    }
  }

  /** Close tool approvals still waiting on this thread. */
  private endTurnHolds(threadId: string | undefined) {
    if (threadId) this.approvals?.endThread(threadId);
  }

  /** Mark the turn cancelled before releasing its pending work. */
  private cancelTurn(input: Turn) {
    // Refuse new content and clear shared queue records before cleanup can yield.
    this.state.cancelled.add(input.id);
    this.journal.forgetTurnText(input.conversationId, input.id);
  }

  /** Withdraw work that cannot continue after a lost connection. */
  connectionLost() {
    this.routines.stop();
    // Include finished replies whose acknowledgements were lost with the connection.
    for (const report of this.journal.reports) this.journal.forgetText(report.sequence);
    for (const input of this.state.preparing.values()) {
      if (computerSessionConfiguration(input).process === 'fresh_isolated') this.cancelTurn(input);
    }
    for (const input of this.state.running.values()) {
      if (computerSessionConfiguration(input).process === 'fresh_isolated') this.failTurn(input);
    }
  }

  /** Drop the stopped turn's access without revoking a replacement. */
  private async dropStoppedAccess(input: Turn, threadId: string | undefined) {
    if (threadId) await this.dropAccess(threadId, input);
    else await this.loads.cancel(input.id);
  }

  /** Find the thread that currently owns this turn. */
  private findRunningThread(turnId: string) {
    for (const [threadId, turn] of this.state.running) {
      if (turn.id === turnId) {
        return threadId;
      }
    }
    return undefined;
  }

  /** Release a closed thread and its remaining grant. */
  private releaseClosedThread(threadId: string, input: Turn | undefined) {
    if (input) this.failTurn(input);
    else void this.gate.track(releaseLoad(this.loads, this.driver, threadId, '', ''));
  }

  /** Check a native item against the rules for the private session. */
  private permitsPrivateItem(input: Turn, item: Record<string, unknown>) {
    return PRIVATE_ITEM_TYPES.has(String(item['type']))
      || this.recalls.get(input.id)?.permitsItem(item) === true;
  }

  /** Handle the final native notification for the active turn. */
  complete(value: unknown) {
    const event = record(value);
    const params = record(event['params'] ?? {});
    const threadId = params['threadId'];
    if (typeof threadId !== 'string') {
      return;
    }
    if (this.deferUntilCommandReport(threadId, value)) return;
    const input = this.state.running.get(threadId);
    if (event['method'] === 'thread/closed') {
      this.releaseClosedThread(threadId, input);
      return;
    }
    if (!this.isUnfinishedTurn(input)) {
      return;
    }

    if (this.refuseUnpermittedItem(input, threadId, event, params)) return;
    const stopped = this.finishStoppedPrivateTurn(input, threadId, event['method'], params);
    if (stopped) return;
    notifyTerminal(this.driver, input, event);
    let itemId = input.id;
    if (typeof params['itemId'] === 'string') {
      itemId = params['itemId'];
    }
    if (event['method'] === 'item/agentMessage/delta' && typeof params['delta'] === 'string') {
      this.appendReport(input, 'agent.message_delta', { messageId: itemId, text: params['delta'] });
    }
    if (event['method'] === 'item/reasoning/summaryTextDelta' && typeof params['delta'] === 'string') {
      this.appendReport(input, 'agent.reasoning_summarised', { text: params['delta'] });
    }
    this.reportItem(input, params, event);
    if (event['method'] !== 'turn/completed') {
      return;
    }
    this.completeTurn(input, threadId, params);
  }

  /** Preserve command report ordering before completing the turn. */
  private deferUntilCommandReport(threadId: string, value: unknown): boolean {
    const pending = this.pendingCommandReports.get(threadId);
    if (!pending) return false;
    // Keep later native events behind command masking so report positions stay ordered.
    const resume = this.complete.bind(this, value);
    const failed = this.closeCurrentSocket.bind(this, 1011, 'Command report unavailable');
    void pending.then(resume, failed);
    return true;
  }

  /** Refuse an item that the current session cannot execute. */
  private refuseUnpermittedItem(input: Turn, threadId: string,
    event: Record<string, unknown>, params: Record<string, unknown>): boolean {
    if (computerSessionConfiguration(input).localTools
      || !['item/started', 'item/completed'].includes(String(event['method']))) return false;
    const item = record(params['item']);
    if (this.permitsPrivateItem(input, item)) return false;
    this.refuseTool(input, threadId);
    return true;
  }

  /** Record completion of a stopped private turn after its final notification. */
  private finishStoppedPrivateTurn(input: Turn, threadId: string, method: unknown,
    params: Record<string, unknown>) {
    const configuration = computerSessionConfiguration(input);
    // Refuse late output after withdrawal for personal Memory as well as isolated work.
    if (configuration.executionMode !== 'restricted' || !this.state.cancelled.has(input.id)) {
      return false;
    }
    if (method === 'turn/completed') {
      this.completeTurn(input, threadId, params);
    }
    return true;
  }

  /** Translate an allowed item into conversation activity. */
  private reportItem(input: Turn, params: Record<string, unknown>,
    event: Record<string, unknown>) {
    if (this.gate.closed && event['id'] !== undefined) return;
    const item = record(params['item'] ?? {});
    const command = item['command'];
    if (event['method'] === 'item/completed' && item['type'] === 'commandExecution'
      && computerSessionConfiguration(input).localTools && typeof command === 'string'
      && typeof item['exitCode'] === 'number') {
      const threadId = String(params['threadId']);
      const commandText = command;
      /** Save the item report while its original turn is still current. */
      async function saveReport(this: TurnRunner) {
        const preview = await redactCommand(commandText);
        if (!this.isUnfinishedTurn(input)) return;
        const report = itemReport(input, params, event['method'], event['id'],
          this.state.codexTurns.get(input.id), preview ?? undefined);
        if (report) this.appendReport(input, report.type, report.data);
      }
      const clear = this.pendingCommandReports.delete.bind(this.pendingCommandReports, threadId);
      const pending = saveReport.call(this).finally(clear);
      this.pendingCommandReports.set(threadId, pending);
      void this.gate.track(pending);
      return;
    }
    const report = itemReport(input, params, event['method'], event['id'],
      this.state.codexTurns.get(input.id));
    if (report) this.appendReport(input, report.type, report.data);
  }

  /** Check that no final report has superseded this work. */
  private isUnfinishedTurn(input: Turn | undefined): input is Turn {
    return input !== undefined && this.grantInstalls.get(input.id)?.terminal !== true;
  }

  /** Refuse the disallowed tool and halt the affected turn. */
  private refuseTool(input: Turn, threadId: string) {
    if (this.state.refusedTools.has(input.id)) return;
    this.state.refusedTools.add(input.id);
    this.cancelTurn(input);
    const revoke = this.dropStoppedAccess.bind(this, input, threadId);
    const endHolds = this.endTurnHolds.bind(this, threadId);
    const revoking = revokeTurnAccess(input.id, this.state.waiting,
      this.journal.reports, revoke, endHolds);
    void this.gate.track(revoking);
    const session = this.state.sessions.get(input.id);
    const codexTurnId = this.state.codexTurns.get(input.id);
    if (!codexTurnId) { session?.close(); return; }
    /** Close the private session if the native interruption fails. */
    function interruptFailed() { session?.close(); }
    const params = { threadId, turnId: codexTurnId };
    void this.rpcFor(input)('turn/interrupt', params).catch(interruptFailed);
  }

  /** Require a terminal notification matching the original native turn. */
  private confirmedTerminal(input: Turn, terminal: Record<string, unknown>) {
    const expected = this.state.codexTurns.get(input.id);
    const routineStopping = input.senderAttemptId && this.stoppedTurns.has(input.id);
    if ((this.gate.closed || routineStopping) && !nativeTurnTermination(terminal, expected)) {
      return false;
    }
    this.gate.awaitingTerminal.delete(input.id);
    return true;
  }

  /** Read an authorised artifact chunk for a bridge request. */
  async readArtifact(value: Record<string, unknown>) {
    const id = requiredString(value, 'id');
    const offset = value['offset'];
    if (typeof offset !== 'number' || !this.driver.readArtifact) {
      throw new Error('Artifact read unavailable');
    }
    const bytes = await this.driver.readArtifact(id, offset);
    return { type: 'artifact_chunk', id, offset, chunk: bytes.toString('base64') };
  }

  /** Collect new workspace files before reporting successful completion. */
  private async finishArtifacts(input: Turn, nativeTermination: 'turn_completed' | undefined) {
    try {
      const before = this.artifactStarts.get(input.id);
      let artifacts: NonNullable<BridgeReport['artifacts']> = [];
      if (before !== undefined && this.driver.artifactList) {
        artifacts = await this.driver.artifactList(before);
      }
      if (!this.isActiveTurn(input.id) || this.state.cancelled.has(input.id)) return;
      const completion: Partial<BridgeReport> = { artifacts };
      if (nativeTermination) {
        completion.nativeTermination = nativeTermination;
      }
      this.appendReport(input, 'agent.turn_completed', completion);
      this.releaseTurn(input.id);
    } catch {
      this.failTurn(input);
    } finally {
      this.finishing.delete(input.id);
    }
  }

  /** Record the final turn result and release its resources. */
  private completeTurn(input: Turn, _threadId: string, params: Record<string, unknown>) {
    const turn = record(params['turn']);
    if (!this.confirmedTerminal(input, turn)) return;
    // Retain matched native evidence even when completion arrives before Stop.
    const expected = this.state.codexTurns.get(input.id);
    const nativeTermination = nativeTurnTermination(turn, expected);
    if (this.driver.modelRefusal?.(input.id) || this.stoppedTurns.has(input.id)
      || this.state.refusedTools.has(input.id) || turn['status'] !== 'completed') {
      let reason = nativeTurnFailure(turn, this.driver.modelRefusal?.(input.id));
      // Keep the existing interrupted outcome for a computer-wide stop as well.
      if (turn['status'] === 'interrupted' && this.state.cancelled.has(input.id)) {
        reason = 'stop_interrupted';
      }
      this.failTurn(input, reason, nativeTermination);
      return;
    }
    if (!this.artifactStarts.has(input.id)) {
      const completion: Partial<BridgeReport> = {};
      if (nativeTermination) {
        completion.nativeTermination = nativeTermination;
      }
      this.appendReport(input, 'agent.turn_completed', completion);
      this.releaseTurn(input.id);
      return;
    }
    if (this.finishing.has(input.id)) return;
    this.finishing.add(input.id);
    void this.gate.track(this.finishArtifacts(input, nativeTermination));
  }
}

/** Remove the thread's loaded catalogue through its own driver. */
async function releaseLoad(loads: ReturnType<typeof threadLoads>, driver: TurnDriver,
  threadId: string, conversationId: string, turnId: string) {
  const revoking = driver.grant(threadId, conversationId, '', 0, turnId);
  const dropping = loads.forget(threadId);
  await Promise.all([revoking, dropping]);
}

/** Create a runner bound to the supplied driver and report journal. */
export function turnRunner(
  driver: TurnDriver,
  journal: ReturnType<typeof reportJournal>,
  send: (report: BridgeReport) => void,
  closeCurrentSocket: (code: number, reason: string) => void,
  signal: (value: Record<string, unknown>) => void = ignoreSignal,
  approvals?: Pick<ReturnType<typeof approvalHolds>, 'endThread'>
    & Partial<Pick<ReturnType<typeof approvalHolds>, 'stop' | 'size'>>,
) {
  return new TurnRunner(driver, journal, send, closeCurrentSocket, signal, approvals);
}

/** Allow a caller without a signalling channel to ignore temporary updates. */
function ignoreSignal() {}
