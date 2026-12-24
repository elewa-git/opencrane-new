/** @file Stop only the requested turn and withdraw its access before confirming cleanup. */

import { conversationClosedReason, TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { SessionContext, SessionProcess } from '@opencrane/events/session-configuration/types';
import { computerSessionConfiguration } from '../../codex/codex-config.ts';
import { CodexRequest } from '../../codex/notifications/requests.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import { findTurn } from '../active/active-turns.ts';
import { requiredString } from '../input/turn-frame.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { PrivateSession } from '../threads/routine-threads.types.ts';
import { revokeTurnAccess } from '../turn-stop.ts';
import type { StopControl } from './stop.types.ts';

const routineStopDeadlineMs = 10_000;

/** Share cancellation work when a stop is repeated during preparation or execution. */
export class TurnStops
{
  /** Tell completion handlers to preserve the outcome of a requested stop. */
  readonly stoppedTurns = new Set<string>();
  private readonly routineStopTimers = new Map<string, NodeJS.Timeout>();
  private readonly stoppedAccessRemoved = new WeakSet<Turn>();
  private readonly stopRemovals = new WeakMap<Turn, Promise<void>>();
  private readonly interrupts = new WeakMap<Turn, Promise<void>>();
  private readonly control: StopControl;

  /** Share the current bridge's access and reporting operations. */
  constructor(control: StopControl)
  {
    this.control = control;
  }

  /** Cancel the original deadline when the runner releases this turn. */
  release(turnId: string)
  {
    clearTimeout(this.routineStopTimers.get(turnId));
    this.routineStopTimers.delete(turnId);
    this.stoppedTurns.delete(turnId);
  }

  /** Avoid revoking a new grant when the old one has already been removed. */
  removedAccess(turn: Turn)
  {
    return this.stoppedAccessRemoved.has(turn);
  }

  /** Withdraw the selected turn and clear private text before asynchronous cleanup. */
  async interrupt(value: JsonObject, cleared?: () => void)
  {
    const turnId = requiredString(value, 'turnId');
    const conversationId = requiredString(value, 'conversationId');
    // Ignore delayed withdrawal for a thread that has already been replaced.
    const expectedThread = value['threadId'];
    if (expectedThread !== undefined) {
      const started = this.control.reports.lastStartedReport(turnId);
      const threadId = this.findRunningThread(turnId) ?? started?.threadId;
      if (expectedThread !== threadId || started?.conversationId !== conversationId)
        return;
    }
    this.control.routines.cancel(turnId, conversationId);
    // Clear queued and replayable private text before any asynchronous cleanup.
    this.control.journal.forgetTurnText(conversationId, turnId);
    const input = findTurn(this.control.state, turnId, conversationId);
    if (!input) {
      this.confirmPrivateClearance(turnId, cleared);
      return;
    }
    const privateSession = computerSessionConfiguration(input).process === SessionProcess.Isolated
      ? this.control.state.sessions.get(input.id) : undefined;

    if (!this.control.gate.closed) {
      this.stoppedTurns.add(turnId);
    }
    this.cancelTurn(input);
    this.boundRoutineStop(input);
    this.confirmPrivateClearance(turnId, cleared);
    const heldThread = this.findRunningThread(turnId);
    await this.stopRunningTurn(input, heldThread, privateSession, value['reason']);
  }

  /** Stop Codex work and account for any pending tool approvals. */
  private async stopRunningTurn(
    input: Turn,
    heldThread: string | undefined,
    privateSession: PrivateSession | undefined,
    reason: JsonValue | undefined,
  )
  {
    // Close this process only for a closed chat. Other Stops keep their terminal ordering.
    const sessionToClose = !this.control.gate.closed && reason === conversationClosedReason
      ? privateSession : undefined;
    if (!this.control.gate.closed) {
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
    } else {
      this.endTurnHolds(heldThread);
    }
    const codexTurnId = this.control.state.codexTurns.get(input.id);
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
  private boundRoutineStop(input: Turn)
  {
    if (!input.senderAttemptId || computerSessionConfiguration(input).process !== SessionProcess.Isolated ||
        this.routineStopTimers.has(input.id)) {
      return;
    }
    const session = this.control.state.sessions.get(input.id);
    if (!session) {
      return;
    }
    const expired = session.close;
    // Keep the original deadline across retries and a delayed native start reply.
    const timer = setTimeout(expired, routineStopDeadlineMs);
    this.routineStopTimers.set(input.id, timer);
  }

  /** Confirm private cleanup before acknowledging withdrawal. */
  private confirmPrivateClearance(turnId: string, cleared: (() => void) | undefined)
  {
    const started = this.control.reports.lastStartedReport(turnId);
    if (!started) {
      return;
    }
    const configuration = computerSessionConfiguration(started);
    if (configuration.executionMode === TurnExecutionMode.Restricted
      && configuration.context !== SessionContext.SharedExchanges) {
      cleared?.();
    }
  }

  /** Release access owned by a stopped turn and track the result. */
  private removeStoppedAccess(input: Turn, threadId: string | undefined)
  {
    const existing = this.stopRemovals.get(input);
    if (existing)
      return existing;
    const revoke = this.dropStoppedAccess.bind(this, input, threadId);
    const endHolds = this.endTurnHolds.bind(this, threadId);
    const pending = revokeTurnAccess(input.id, this.control.state.waiting,
      this.control.journal.reports, revoke, endHolds);
    const removal = this.recordRemoval(input, pending);
    this.stopRemovals.set(input, removal);
    return removal;
  }

  /** Retain a successful removal and let the next stop retry after a failure. */
  private async recordRemoval(input: Turn, pending: Promise<void>)
  {
    try {
      await pending;
      this.stoppedAccessRemoved.add(input);
    } catch (error) {
      this.stopRemovals.delete(input);
      throw error;
    }
  }

  /** Share one interruption request for the same active turn. */
  private async interruptOnce(input: Turn, threadId: string, codexTurnId: string)
  {
    const existing = this.interrupts.get(input);
    if (existing)
      return existing;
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
  private async interruptNative(input: Turn, threadId: string, codexTurnId: string)
  {
    try {
      await this.requestInterrupt(input, threadId, codexTurnId);
    } catch (error) {
      if (computerSessionConfiguration(input).process !== SessionProcess.Isolated)
        throw error;
      const session = this.control.state.sessions.get(input.id);
      session?.close();
    }
  }

  /** Wait for the interrupt acknowledgement without keeping the provider's response. */
  private async requestInterrupt(input: Turn, threadId: string, turnId: string): Promise<void>
  {
    const rpc = this.control.rpcFor(input);
    const params = { threadId, turnId };
    await rpc(CodexRequest.TurnInterrupt, params);
  }

  /** Close tool approvals still waiting on this thread. */
  private endTurnHolds(threadId: string | undefined)
  {
    if (threadId)
      this.control.approvals?.endThread(threadId);
  }

  /** Mark the turn cancelled before releasing its pending work. */
  cancelTurn(input: Turn)
  {
    // Refuse new content and clear shared queue records before cleanup can yield.
    this.control.state.cancelled.add(input.id);
    this.control.journal.forgetTurnText(input.conversationId, input.id);
  }

  /** Drop the stopped turn's access without revoking a replacement. */
  private async dropStoppedAccess(input: Turn, threadId: string | undefined)
  {
    if (threadId)
      await this.control.dropAccess(threadId, input);
    else
      await this.control.loads.cancel(input.id);
  }

  /** Find the thread that currently owns this turn. */
  findRunningThread(turnId: string)
  {
    for (const [threadId, turn] of this.control.state.running) {
      if (turn.id === turnId) {
        return threadId;
      }
    }
    return undefined;
  }

  /** Refuse the disallowed tool and halt the affected turn. */
  refuseTool(input: Turn, threadId: string)
  {
    if (this.control.state.refusedTools.has(input.id))
      return;
    this.control.state.refusedTools.add(input.id);
    this.cancelTurn(input);
    const revoke = this.dropStoppedAccess.bind(this, input, threadId);
    const endHolds = this.endTurnHolds.bind(this, threadId);
    const revoking = revokeTurnAccess(input.id, this.control.state.waiting,
      this.control.journal.reports, revoke, endHolds);
    void this.control.gate.track(revoking);
    const session = this.control.state.sessions.get(input.id);
    const codexTurnId = this.control.state.codexTurns.get(input.id);
    if (!codexTurnId) {
      session?.close();
      return;
    }
    /** Close the private session if the native interruption fails. */
    function interruptFailed()
    {
      session?.close();
    }
    const interruption = this.requestInterrupt(input, threadId, codexTurnId);
    void interruption.catch(interruptFailed);
  }
}
