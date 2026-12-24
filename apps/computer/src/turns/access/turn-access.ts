/** @file Install and renew a turn's gateway access without transferring it to a later turn. */

import { SessionProcess } from '@opencrane/events/session-configuration/types';
import { modelForTask } from '@opencrane/models/routing';
import { computerSessionConfiguration } from '../../codex/codex-config.ts';
import { carriesMemoryTools } from '../active/active-turns.ts';
import type { Grant } from '../active/runner.types.ts';
import type { GrantInstallation } from '../completion/completion.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import { grantedTurnInput, maximumInitialFrameBytes } from '../input/turn-input.ts';
import { privateRecallUnavailable, turnEnded } from './messages.ts';
import type { TurnAccessControl } from './access.types.ts';

const renewalDeadlineMs = 10_000;

/** Keep new and renewed access with the model approved by Server. */
export class TurnAccess
{
  readonly turnModels = new Map<string, string>();
  readonly renewals = new Map<string, Promise<void>>();
  readonly grantInstalls = new Map<string, GrantInstallation>();
  private readonly state: TurnAccessControl['state'];
  private readonly gate: TurnAccessControl['gate'];
  private readonly driver: TurnAccessControl['driver'];
  private readonly reports: TurnAccessControl['reports'];
  private readonly grantRequests: TurnAccessControl['grantRequests'];
  private readonly recalls: TurnAccessControl['recalls'];
  private readonly stops: TurnAccessControl['stops'];
  private readonly approvals: TurnAccessControl['approvals'];
  private readonly isActiveTurn: TurnAccessControl['isActiveTurn'];
  private readonly dropAccess: TurnAccessControl['dropAccess'];
  private readonly releaseTurn: TurnAccessControl['releaseTurn'];

  /** Use the same live turn and driver for admission and renewal. */
  constructor(control: TurnAccessControl)
  {
    this.state = control.state;
    this.gate = control.gate;
    this.driver = control.driver;
    this.reports = control.reports;
    this.grantRequests = control.grantRequests;
    this.recalls = control.recalls;
    this.stops = control.stops;
    this.approvals = control.approvals;
    this.isActiveTurn = control.isActiveTurn;
    this.dropAccess = control.dropAccess;
    this.releaseTurn = control.releaseTurn;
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
    const started = turn && this.reports.lastStartedReport(turn.id);
    if (!turn || !started || this.state.cancelled.has(turn.id)) throw new Error(turnEnded);
    const pending = this.grantRequests.waitForGrant(started.sequence, started);
    const expire = this.grantRequests.expireRenewal.bind(this.grantRequests, started.sequence);
    const timer = setTimeout(expire, renewalDeadlineMs);
    try {
      const grant = await pending;
      if (this.state.running.get(thread) !== turn || this.state.cancelled.has(turn.id)) {
        throw new Error(turnEnded);
      }
      const model = grant.model ?? modelForTask(turn.taskKind);
      if (model !== this.turnModels.get(turn.id)) {
        throw new Error('Turn model changed');
      }
      await this.installGrant(thread, turn, grant);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Install the approved grant for the prepared thread. */
  async installGrant(thread: string, turn: Turn, grant: Grant) {
    if (this.state.cancelled.has(turn.id) || !this.isActiveTurn(turn.id)) {
      throw new Error(turnEnded);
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
        throw new Error(turnEnded, { cause: error });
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
      throw new Error(turnEnded);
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

  /** Retain the original turn until its grant installation finishes. */
  keepInstallingTurn(turnId: string) {
    const installation = this.grantInstalls.get(turnId);
    if (!installation) return false;
    installation.terminal = true;
    // Keep an old installation from replacing or revoking the next turn's pass.
    this.state.cancelled.add(turnId);
    const threadId = this.stops.findRunningThread(turnId);
    const turn = threadId && this.state.running.get(threadId);
    if (threadId && turn) {
      this.approvals?.endThread(threadId);
      void this.gate.track(this.dropAccess(threadId, turn));
    }
    return true;
  }

  /** Build the authorised input and retain the model chosen by Server. */
  async prepareGrantedInput(input: Turn, grant: Grant) {
    if (carriesMemoryTools(input)
      && computerSessionConfiguration(input).process === SessionProcess.Isolated
      && !this.recalls.get(input.id)?.ready)
      throw new Error(privateRecallUnavailable);
    // Keep the server's admitted model for every call and renewal in this turn.
    const model = grant.model ?? modelForTask(input.taskKind);
    const inputText = await grantedTurnInput(input, grant.context, grant.initialInput);
    const frame = { ...input, text: inputText, token: grant.token,
      expiresAt: grant.expiresAt, model };
    if (Buffer.byteLength(JSON.stringify(frame)) > maximumInitialFrameBytes) {
      throw new Error('Turn input too large');
    }
    if (!this.isActiveTurn(input.id) || this.gate.closed
      || this.state.cancelled.has(input.id)) throw new Error(turnEnded);
    this.turnModels.set(input.id, model);
    return { model, inputText };
  }
}
