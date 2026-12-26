/** @file Coordinate admitted assistant turns, access grants, interruption and final reports. */

import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { nativeTurnCompleted, TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { BridgeFailure } from '@opencrane/events-conversations-reports/failure-reasons';
import type { BridgeFailureReason } from '@opencrane/events-conversations-reports/types';
import { SessionProcess } from '@opencrane/events/session-configuration/types';
import { ApprovalFrame } from '@opencrane/protocol-tools-call-status/frames';
import { BridgeGate } from '../bridge/bridge-gate.ts';
import { BridgeFrame } from '../bridge/frames.ts';
import { computerSessionConfiguration } from '../codex/codex-config.ts';
import { CodexPolicy, CodexRequest, codexTextInput } from '../codex/notifications/requests.ts';
import type { CodexTurnStart } from '../codex/notifications/requests.types.ts';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import { reportJournal } from '../reports/report-journal.ts';
import type { BridgeReport } from '../reports/report-journal.types.ts';
import { turnEnded } from './access/messages.ts';
import { TurnAccess } from './access/turn-access.ts';
import { containsTurn, deleteTurn } from './active/active-turns.ts';
import { GrantRequests } from './active/grant-requests.ts';
import type { SettleGrant, TurnControls, TurnRunnerState, TurnSignal } from './active/runner.types.ts';
import { TurnReports } from './active/turn-reports.ts';
import { TurnNotifications } from './completion/turn-notifications.ts';
import type { TurnDriver } from './driver/turn-driver.types.ts';
import { requiredString } from './input/turn-frame.ts';
import type { Turn } from './input/turn-frame.types.ts';
import { TurnSessions } from './sessions/turn-sessions.ts';
import { TurnStops } from './stop/turn-stops.ts';
import { concurrentTurnLimit, routineThreads } from './threads/routine-threads.ts';
import type { PrivateSession } from './threads/routine-threads.types.ts';
import { threadLoads, ThreadLoadFailed } from './threads/thread-loads.ts';
import { logTurnFailure } from './turn-outcome.ts';

const interruptedSocketCode = 1011;

/** Coordinate the turn and keep asynchronous work tied to the bridge that admitted it. */
class TurnRunner
{
  /** Refuse new work and track pending cleanup during a transfer of control. */
  readonly gate = new BridgeGate();
  private readonly sessions: TurnSessions;
  private readonly artifactStarts = new Map<string, Record<string, string>>();
  private preparingCount = 0;
  private readonly driver: TurnDriver;
  private readonly approvals: TurnControls['approvals'];
  private readonly loads: ReturnType<typeof threadLoads>;
  private readonly routines: ReturnType<typeof routineThreads>;
  private readonly reports: TurnReports;
  private readonly access: TurnAccess;
  private readonly stops: TurnStops;
  private readonly notifications: TurnNotifications;
  private readonly journal: ReturnType<typeof reportJournal>;
  private readonly grantRequests: GrantRequests;
  private readonly closeCurrentSocket: (code: number, reason: string) => void;
  private readonly signal: (value: TurnSignal) => void;
  private readonly state: TurnRunnerState = {
    preparing: new Map<string, Turn>(),
    running: new Map<string, Turn>(),
    cancelled: new Set<string>(),
    codexTurns: new Map<string, string>(),
    waiting: new Map<number, SettleGrant>(),
    sessions: new Map<string, PrivateSession>(),
    refusedTools: new Set<string>(),
  };

  /** Connect the runner to its driver, report journal and signalling channel. */
  constructor(
    driver: TurnDriver,
    journal: ReturnType<typeof reportJournal>,
    send: (report: BridgeReport) => void,
    closeCurrentSocket: (code: number, reason: string) => void,
    controls: TurnControls,
  )
  {
    this.driver = driver;
    this.approvals = controls.approvals;
    this.signal = controls.signal ?? ignoreSignal;
    this.loads = threadLoads(driver, this.state.cancelled);
    const openSession = driver.privateSession?.bind(driver);
    const track = this.gate.track.bind(this.gate);
    this.routines = routineThreads(openSession, track);
    this.journal = journal;
    this.grantRequests = new GrantRequests(journal, send, this.state);
    this.closeCurrentSocket = closeCurrentSocket;
    this.reports = new TurnReports(journal, send, driver);
    const shared = {
      gate: this.gate,
      state: this.state,
      reports: this.reports,
      loads: this.loads,
      routines: this.routines,
      isActiveTurn: this.isActiveTurn.bind(this),
    };
    const sessionControl = {
      ...shared,
      driver,
      signal: this.signal.bind(this),
      failTurn: this.failTurn.bind(this),
    };
    this.sessions = new TurnSessions(sessionControl);
    const control = {
      ...shared,
      journal,
      approvals: this.approvals,
      dropAccess: this.dropAccess.bind(this),
      rpcFor: this.sessions.rpcFor.bind(this.sessions),
    };
    this.stops = new TurnStops(control);
    const access = {
      ...control,
      driver,
      stops: this.stops,
      recalls: this.sessions.recalls,
      grantRequests: this.grantRequests,
      releaseTurn: this.releaseTurn.bind(this),
    };
    this.access = new TurnAccess(access);
    const progress = {
      state: this.state,
      recalls: this.sessions.recalls,
      artifactStarts: this.artifactStarts,
      stoppedTurns: this.stops.stoppedTurns,
      grantInstalls: this.access.grantInstalls,
    };
    const outcomes = {
      closeCurrentSocket: this.closeCurrentSocket.bind(this),
      releaseClosedThread: this.releaseClosedThread.bind(this),
      refuseTool: this.stops.refuseTool.bind(this.stops),
      isActiveTurn: shared.isActiveTurn,
      releaseTurn: access.releaseTurn,
      failTurn: sessionControl.failTurn,
    };
    this.notifications = new TurnNotifications(driver, this.gate, this.reports, progress, outcomes);
    this.reports.recover();
  }


  /** Tell Server which live turn is waiting for a tool decision. */
  approvalWaiting(thread: string, approvalId: string)
  {
    const turn = this.state.running.get(thread);
    if (!turn || this.state.cancelled.has(turn.id))
      return false;
    const value: TurnSignal = {
      type: ApprovalFrame.Waiting,
      approvalId,
      conversationId: turn.conversationId,
      turnId: turn.id,
    };
    this.signal(value);
    return true;
  }

  /** Renew the active turn without changing its assigned model. */
  renew(thread: string)
  {
    return this.access.renew(thread);
  }

  /** Check whether a grant reply still has a waiting caller. */
  get waiting()
  {
    return this.state.waiting;
  }

  /** Check whether the conversation already has work in progress. */
  private hasActiveConversation(conversationId: string)
  {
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
  private isActiveTurn(turnId: string)
  {
    return containsTurn(this.state.preparing.values(), turnId)
      || containsTurn(this.state.running.values(), turnId);
  }

  /** Admit one turn for preparation and execution. */
  async start(input: Turn)
  {
    if (this.gate.closed)
      return;
    if (this.reports.isFinished(input.id) || this.isActiveTurn(input.id)) {
      return;
    }
    if (this.hasActiveConversation(input.conversationId)) {
      return;
    }

    if (computerSessionConfiguration(input).process === SessionProcess.Isolated && !input.senderAttemptId
      && this.sessions.privateTurnCount() + this.routines.size >= concurrentTurnLimit) {
      return;
    }
    const previousStart = this.reports.lastStartedReport(input.id);
    if (previousStart && (previousStart.executionMode ?? TurnExecutionMode.MemoryFree) !== input.executionMode) {
      this.reports.appendReport(input, ComputerReportType.TurnFailed, { reason: BridgeFailure.Model });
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
        this.reports.appendReport(input, ComputerReportType.MessageCompleted, { messageId: input.id, text });
      }
      this.failTurn(input);
    } finally {
      this.preparingCount--;
    }
  }

  /** Stop admitting work after accepting a verified transfer of control. */
  stopBridge(value: JsonObject, accept: (value: JsonObject) => void)
  {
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
    for (const settle of this.state.waiting.values()) settle(new Error(turnEnded));
    this.state.waiting.clear();
    return this.gate.receipt(this.bridgeQuiet.bind(this));
  }

  /** Withdraw the thread's permission to use the gateway. */
  private async dropAccess(threadId: string, input: Turn)
  {
    await releaseLoad(this.loads, this.driver, threadId, input.conversationId, input.id);
  }

  /** Check whether the bridge has finished all outstanding work. */
  private async bridgeQuiet()
  {
    if (this.gate.failed || this.gate.pending || this.gate.awaitingTerminal.size
      || this.preparingCount || this.access.renewing || this.state.preparing.size
      || this.state.running.size || this.approvals?.size)
      return false;
    await this.loads.quiet();
    return true;
  }

  /** Release the turn and its outstanding state. */
  private releaseTurn(turnId: string)
  {
    if (this.access.keepInstallingTurn(turnId))
      return;
    this.stops.release(turnId);
    const threadId = this.stops.findRunningThread(turnId);
    const turn = threadId && this.state.running.get(threadId);
    if (threadId)
      this.approvals?.endThread(threadId);
    deleteTurn(this.state, turnId);
    this.state.codexTurns.delete(turnId);
    this.access.releaseModel(turnId);
    this.artifactStarts.delete(turnId);
    this.state.cancelled.delete(turnId);
    this.state.refusedTools.delete(turnId);
    const session = this.state.sessions.get(turnId);
    this.state.sessions.delete(turnId);
    if (this.gate.closed && threadId && turn && session) {
      const cleanup = this.sessions.unloadPrivate(session, threadId);
      void this.gate.track(cleanup);
    } else {
      session?.close();
    }
    for (const [sequence, settle] of this.state.waiting) {
      if (this.journal.reports[sequence - 1]?.turnId !== turnId)
        continue;
      this.state.waiting.delete(sequence);
      settle(new Error(turnEnded));
    }
    if (threadId && turn) {
      this.releaseTurnAccess(threadId, turn);
    }
  }

  /** Remove the turn's permissions without affecting a replacement grant. */
  private releaseTurnAccess(threadId: string, turn: Turn)
  {
    // Keep a separate removal while Stop is pending, as the thread may be reused.
    // A completed private Stop has already removed that private grant.
    const configuration = computerSessionConfiguration(turn);
    if (configuration.process === SessionProcess.Isolated && this.stops.removedAccess(turn))
      return;
    void this.gate.track(this.dropAccess(threadId, turn));
  }

  /** Record a safe failure without overwriting an accepted stop. */
  private failTurn(input: Turn, reason: BridgeFailureReason = BridgeFailure.Model,
    nativeTermination?: typeof nativeTurnCompleted)
  {
    if (computerSessionConfiguration(input).process === SessionProcess.Isolated)
      this.stops.cancelTurn(input);
    if (!this.reports.isFinished(input.id)) {
      // Keep Stop when removing its connection makes Codex report a failure.
      if (this.stops.stoppedTurns.has(input.id)) {
        reason = BridgeFailure.Stopped;
      }
      const extra: Partial<BridgeReport> = { reason };
      if (nativeTermination) {
        extra.nativeTermination = nativeTermination;
      }
      if (this.state.refusedTools.has(input.id))
        extra.reason = BridgeFailure.RestrictedTool;
      logTurnFailure(input.id, extra.reason ?? reason);
      this.reports.appendReport(input, ComputerReportType.TurnFailed, extra);
    }
    this.releaseTurn(input.id);
  }

  /** Load private Memory only through its prepared session. */
  loadRecall(value: JsonObject)
  {
    return this.sessions.loadRecall(value);
  }

  /** Prepare a one-use private session for an unattended turn. */
  async prepareRoutine(value: JsonObject)
  {
    if (this.gate.closed)
      throw new Error('Bridge stopped');
    this.preparingCount++;
    try {
      return await this.routines.prepare(value, this.sessions.privateTurnCount());
    } finally {
      this.preparingCount--;
    }
  }

  /** Select a thread and start work after checking the available session. */
  private async prepareAndRun(input: Turn)
  {
    const configuration = computerSessionConfiguration(input);
    let response: JsonObject;
    if (configuration.process === SessionProcess.Isolated) {
      response = await this.sessions.preparePrivateThread(input);
    } else {
      response = await this.sessions.prepareMemoryFreeThread(input);
    }
    if (!this.isActiveTurn(input.id))
      return;
    const thread = jsonObject(response['thread']);
    const threadValue = thread['id'];
    if (typeof threadValue !== 'string')
      throw new Error('Missing thread');
    const activeTurn = this.state.running.get(threadValue);
    if (activeTurn && (configuration.process === SessionProcess.Isolated
      || computerSessionConfiguration(activeTurn).process === SessionProcess.Isolated)) {
      throw new Error('Private thread is already active');
    }
    this.state.preparing.delete(input.conversationId);
    this.state.running.set(threadValue, input);
    if (this.gate.closed || this.state.cancelled.has(input.id)) {
      this.failTurn(input);
      return;
    }
    if (configuration.process === SessionProcess.Persistent && this.driver.artifactSnapshot) {
      const snapshot = await this.driver.artifactSnapshot();
      this.artifactStarts.set(input.id, snapshot);
    }
    await this.runThread(input, threadValue);
  }

  /** Send the approved input to Codex after recording execution. */
  private async runThread(input: Turn, threadId: string)
  {
    const previousStart = this.reports.lastStartedReport(input.id);
    let sequence: number;
    if (previousStart) {
      sequence = previousStart.sequence;
    } else {
      const startedReport = this.reports.appendReport(input, ComputerReportType.TurnStarted, { threadId });
      sequence = startedReport.sequence;
    }

    const grant = await this.grantRequests.waitForGrant(sequence, previousStart);
    if (!this.isActiveTurn(input.id) || this.gate.closed
      || this.state.cancelled.has(input.id))
      throw new Error(turnEnded);
    const { model, inputText } = await this.access.prepareGrantedInput(input, grant);
    await this.access.installGrant(threadId, input, grant);
    if (!this.isActiveTurn(input.id))
      return;
    if (this.gate.closed || this.state.cancelled.has(input.id)) {
      this.failTurn(input);
      await this.driver.grant(threadId, input.conversationId, '', 0, input.id);
      return;
    }

    // Mark execution after validating the input. Memory-free prepared turns can still retry.
    this.journal.recordExecution(input.id);
    this.gate.awaitingTerminal.add(input.id);
    const turnParams: CodexTurnStart = {
      threadId,
      model,
      input: [{ type: codexTextInput, text: inputText, text_elements: [] }],
    };
    // Ask Codex for memory tool consent so the private handler can check this one call.
    if (this.sessions.recalls.get(input.id)?.ready)
      turnParams.approvalPolicy = CodexPolicy.OnRequest;
    const rpc = this.sessions.rpcFor(input);
    const turnResponse = jsonObject(await rpc(CodexRequest.TurnStart, turnParams));
    await this.rememberTurn(input, threadId, turnResponse);
  }

  /** Remember the native turn identity so later interruptions reach it. */
  private async rememberTurn(input: Turn, threadId: string, result: JsonObject)
  {
    const turnResult = result['turn'];
    if (!turnResult || !this.state.running.has(threadId)) {
      return;
    }
    const nativeTurn = jsonObject(turnResult);
    const codexTurnId = requiredString(nativeTurn, 'id');
    this.state.codexTurns.set(input.id, codexTurnId);
    if (!this.state.cancelled.has(input.id)) {
      return;
    }
    try {
      const stop = { threadId, turnId: input.id, conversationId: input.conversationId };
      await this.interrupt(stop);
    } catch {
      if (computerSessionConfiguration(input).process === SessionProcess.Isolated) {
        const session = this.state.sessions.get(input.id);
        session?.close();
        return;
      }
      // Keep the active turn so a reconnect can retry Stop after the transport recovers.
      this.closeCurrentSocket(interruptedSocketCode, 'Interrupt unavailable');
    }
  }

  /** Match a bridge acknowledgement against a saved report and its pending grant. */
  acknowledge<Sequence, Reply extends object>(sequence: Sequence, value?: Reply)
  {
    this.grantRequests.acknowledge(sequence, value);
  }

  /** Stop the selected turn and confirm private text removal to the bridge. */
  interrupt(value: JsonObject, cleared?: () => void)
  {
    return this.stops.interrupt(value, cleared);
  }

  /** Withdraw work that cannot continue after a lost connection. */
  connectionLost()
  {
    this.routines.stop();
    // Include finished replies whose acknowledgements were lost with the connection.
    for (const report of this.journal.reports) this.journal.forgetText(report.sequence);
    for (const input of this.state.preparing.values()) {
      if (computerSessionConfiguration(input).process === SessionProcess.Isolated)
        this.stops.cancelTurn(input);
    }
    for (const input of this.state.running.values()) {
      if (computerSessionConfiguration(input).process === SessionProcess.Isolated)
        this.failTurn(input);
    }
  }

  /** Keep one ordered notification queue per bridge across socket changes. */
  complete<Message>(value: Message)
  {
    const event = jsonObject(value);
    this.notifications.complete(event);
  }

  /** Release a closed thread and its remaining grant. */
  private releaseClosedThread(threadId: string, input: Turn | undefined)
  {
    if (input) {
      this.failTurn(input);
      return;
    }
    const release = releaseLoad(this.loads, this.driver, threadId, '', '');
    void this.gate.track(release);
  }

  /** Read an authorised artifact chunk for a bridge request. */
  async readArtifact(value: JsonObject)
  {
    const id = requiredString(value, 'id');
    const offset = value['offset'];
    if (typeof offset !== 'number' || !this.driver.readArtifact) {
      throw new Error('Artifact read unavailable');
    }
    const bytes = await this.driver.readArtifact(id, offset);
    return { type: BridgeFrame.ArtifactChunk, id, offset, chunk: bytes.toString('base64') };
  }
}

/** Remove the thread's loaded catalogue through its own driver. */
async function releaseLoad(loads: ReturnType<typeof threadLoads>, driver: TurnDriver,
  threadId: string, conversationId: string, turnId: string)
{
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
  controls: TurnControls = {},
)
{
  return new TurnRunner(driver, journal, send, closeCurrentSocket, controls);
}

/** Allow a caller without a signalling channel to ignore temporary updates. */
function ignoreSignal()
{
  // This bridge has no recipient for temporary updates.
}
