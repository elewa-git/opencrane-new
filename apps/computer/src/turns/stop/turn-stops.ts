/** @file Stop only the requested turn and withdraw its access before confirming cleanup. */

import { SessionProcess } from '@opencrane/events/session-configuration/types';
import { computerSessionConfiguration } from '../../codex/codex-config.ts';
import { findTurn } from '../active/active-turns.ts';
import { requiredString } from '../input/turn-frame.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { PrivateSession } from '../threads/routine-threads.types.ts';
import { revokeTurnAccess } from '../turn-stop.ts';
import type { StopControl } from './stop.types.ts';

/** Share cancellation work when a stop is repeated during preparation or execution. */
export class TurnStops
{
  readonly stoppedTurns = new Set<string>();
  readonly routineStopTimers = new Map<string, NodeJS.Timeout>();
  readonly stoppedAccessRemoved = new WeakSet<Turn>();
  private readonly stopRemovals = new WeakMap<Turn, Promise<void>>();
  private readonly interrupts = new WeakMap<Turn, Promise<void>>();
  private readonly state: StopControl['state'];
  private readonly gate: StopControl['gate'];
  private readonly journal: StopControl['journal'];
  private readonly reports: StopControl['reports'];
  private readonly approvals: StopControl['approvals'];
  private readonly loads: StopControl['loads'];
  private readonly routines: StopControl['routines'];
  private readonly dropAccess: StopControl['dropAccess'];
  private readonly rpcFor: StopControl['rpcFor'];

  /** Use the live runner's access and reporting operations for the lifetime of the bridge. */
  constructor(control: StopControl)
  {
    this.state = control.state;
    this.gate = control.gate;
    this.journal = control.journal;
    this.reports = control.reports;
    this.approvals = control.approvals;
    this.loads = control.loads;
    this.routines = control.routines;
    this.dropAccess = control.dropAccess;
    this.rpcFor = control.rpcFor;
  }

  /** Withdraw the selected turn and clear private text before asynchronous cleanup. */
  async interrupt(value: Record<string, unknown>, cleared?: () => void) {
    const turnId = requiredString(value, 'turnId');
    const conversationId = requiredString(value, 'conversationId');
    // Ignore delayed withdrawal for a thread that has already been replaced.
    const expectedThread = value['threadId'];
    if (expectedThread !== undefined) {
      const started = this.reports.lastStartedReport(turnId);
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
    const privateSession = computerSessionConfiguration(input).process === SessionProcess.Isolated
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
        if (input.senderAttemptId && computerSessionConfiguration(input).process === SessionProcess.Isolated) {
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
    if (!input.senderAttemptId || computerSessionConfiguration(input).process !== SessionProcess.Isolated ||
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
    const started = this.reports.lastStartedReport(turnId);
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
      if (computerSessionConfiguration(input).process !== SessionProcess.Isolated)
        throw error;
      this.state.sessions.get(input.id)?.close();
    }
  }

  /** Close tool approvals still waiting on this thread. */
  private endTurnHolds(threadId: string | undefined) {
    if (threadId) this.approvals?.endThread(threadId);
  }

  /** Mark the turn cancelled before releasing its pending work. */
  cancelTurn(input: Turn) {
    // Refuse new content and clear shared queue records before cleanup can yield.
    this.state.cancelled.add(input.id);
    this.journal.forgetTurnText(input.conversationId, input.id);
  }

  /** Drop the stopped turn's access without revoking a replacement. */
  private async dropStoppedAccess(input: Turn, threadId: string | undefined) {
    if (threadId) await this.dropAccess(threadId, input);
    else await this.loads.cancel(input.id);
  }

  /** Find the thread that currently owns this turn. */
  findRunningThread(turnId: string) {
    for (const [threadId, turn] of this.state.running) {
      if (turn.id === turnId) {
        return threadId;
      }
    }
    return undefined;
  }

  /** Refuse the disallowed tool and halt the affected turn. */
  refuseTool(input: Turn, threadId: string) {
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
}
