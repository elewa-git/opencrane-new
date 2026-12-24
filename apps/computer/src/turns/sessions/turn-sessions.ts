/** @file Choose the Codex process that may prepare a thread and receive later requests. */

import { SessionProcess } from '@opencrane/events/session-configuration/types';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { modelForTask } from '@opencrane/models/routing';
import { computerSessionConfiguration } from '../../codex/codex-config.ts';
import type { CodexThreadStart } from '../../codex/notifications/requests.types.ts';
import type { JsonObject } from '../../json/message.types.ts';
import { privateRecall } from '../../private/private-recall.ts';
import { privateRecallUnavailable } from '../access/messages.ts';
import { carriesMemoryTools } from '../active/active-turns.ts';
import { requiredString } from '../input/turn-frame.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import { startPrivateThread } from '../threads/routine-threads.ts';
import type { PrivateSession } from '../threads/routine-threads.types.ts';
import { unload } from '../threads/thread-loads.ts';
import type { SessionControl } from './sessions.types.ts';

/** Keep each isolated process and its Memory operations with the turn that opened it. */
export class TurnSessions
{
  readonly recalls = new Map<string, ReturnType<typeof privateRecall>>();
  private readonly state: SessionControl['state'];
  private readonly gate: SessionControl['gate'];
  private readonly driver: SessionControl['driver'];
  private readonly reports: SessionControl['reports'];
  private readonly loads: SessionControl['loads'];
  private readonly routines: SessionControl['routines'];
  private readonly signal: SessionControl['signal'];
  private readonly isActiveTurn: SessionControl['isActiveTurn'];
  private readonly failTurn: SessionControl['failTurn'];

  /** Keep session preparation and closure on the same Computer bridge. */
  constructor(control: SessionControl)
  {
    this.state = control.state;
    this.gate = control.gate;
    this.driver = control.driver;
    this.reports = control.reports;
    this.loads = control.loads;
    this.routines = control.routines;
    this.signal = control.signal;
    this.isActiveTurn = control.isActiveTurn;
    this.failTurn = control.failTurn;
  }

  /** Release a restricted thread and its private resources. */
  async unloadPrivate(session: PrivateSession, threadId: string) {
    try {
      await unload(session, threadId);
    } finally {
      session.close();
    }
  }

  /** Count pending and active private turns against the session limit. */
  privateTurnCount() {
    let count = 0;
    for (const turn of this.state.preparing.values()) {
      if (computerSessionConfiguration(turn).process === SessionProcess.Isolated)
        count++;
    }
    for (const turn of this.state.running.values()) {
      if (computerSessionConfiguration(turn).process === SessionProcess.Isolated)
        count++;
    }
    return count;
  }

  /** Choose the connection belonging to the selected turn. */
  rpcFor(turn: Turn) {
    const configuration = computerSessionConfiguration(turn);
    if (configuration.process !== SessionProcess.Isolated)
      return this.driver.rpc.bind(this.driver);
    const session = this.state.sessions.get(turn.id);
    if (!session) throw new Error('Missing private session');
    return session.rpc;
  }

  /** Handle closure of the private session that owns this turn. */
  private privateSessionClosed(input: Turn) {
    if (this.isActiveTurn(input.id)) {
      if (this.gate.closed) this.gate.failed = true;
      this.failTurn(input);
    }
  }

  /** Open a restricted thread with the required owner and permission checks. */
  async preparePrivateThread(input: Turn) {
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
      if (!identity || !session.recallOwner) throw new Error(privateRecallUnavailable);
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
  async loadRecall(value: JsonObject) {
    const turnId = requiredString(value, 'turnId');
    const recall = this.recalls.get(turnId);
    if (!recall || this.gate.closed || this.state.cancelled.has(turnId)) {
      throw new Error(privateRecallUnavailable);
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
    const started = this.reports.lastStartedReport(input.id);
    if (started && computerSessionConfiguration(started).process === SessionProcess.Isolated) {
      try {
        this.reports.appendReport(input, ComputerReportType.PrivateExited);
      } catch {
        // Leave closure pending if the exit proof cannot be saved.
      }
    }
  }

  /** Choose or load a thread for an ordinary turn. */
  async prepareMemoryFreeThread(input: Turn) {
    const previousReport = this.reports.lastThreadReport(input);
    const previousThread = previousReport?.threadId;
    const params: CodexThreadStart = { cwd: '/workspace', model: modelForTask(input.taskKind),
      approvalPolicy: 'never', sandbox: 'danger-full-access' };
    return this.loads.load(input, previousThread, params);
  }
}
