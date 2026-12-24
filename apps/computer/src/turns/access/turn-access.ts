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
  private readonly turnModels = new Map<string, string>();
  private readonly renewals = new Map<string, Promise<void>>();
  private readonly installations = new Map<string, GrantInstallation>();
  private readonly control: TurnAccessControl;

  /** Use the same live turn and driver for admission and renewal. */
  constructor(control: TurnAccessControl)
  {
    this.control = control;
  }

  /** Keep terminal output on hold until the last installation has finished. */
  get grantInstalls(): ReadonlyMap<string, GrantInstallation>
  {
    return this.installations;
  }

  /** Tell the bridge when the proxy still has renewals in progress. */
  get renewing()
  {
    return this.renewals.size > 0;
  }

  /** Forget the original model only after the last grant has been removed. */
  releaseModel(turnId: string)
  {
    this.turnModels.delete(turnId);
  }

  /** Share a pending grant renewal for the same thread. */
  renew(thread: string)
  {
    const existing = this.renewals.get(thread);
    if (existing)
      return existing;
    const pending = this.renewGrant(thread);
    const clear = this.renewals.delete.bind(this.renewals, thread);
    const renewal = pending.finally(clear);
    this.renewals.set(thread, renewal);
    return renewal;
  }

  /** Ask Server to renew access for a running turn. */
  private async renewGrant(thread: string)
  {
    const turn = this.control.state.running.get(thread);
    const started = turn && this.control.reports.lastStartedReport(turn.id);
    if (!turn || !started || this.control.state.cancelled.has(turn.id))
      throw new Error(turnEnded);
    const requests = this.control.grantRequests;
    const pending = requests.waitForGrant(started.sequence, started);
    const expire = requests.expireRenewal.bind(requests, started.sequence);
    const timer = setTimeout(expire, renewalDeadlineMs);
    try {
      const grant = await pending;
      if (this.control.state.running.get(thread) !== turn || this.control.state.cancelled.has(turn.id)) {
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

  /** Prevent an outstanding reply from granting access to a stopped or replaced turn. */
  private requireActiveTurn(turnId: string)
  {
    if (this.control.state.cancelled.has(turnId) || !this.control.isActiveTurn(turnId))
      throw new Error(turnEnded);
  }

  /** Install the approved grant for the prepared thread. */
  async installGrant(thread: string, turn: Turn, grant: Grant)
  {
    this.requireActiveTurn(turn.id);
    const installation = this.installations.get(turn.id) ?? { pending: 0, terminal: false };
    installation.pending++;
    this.installations.set(turn.id, installation);
    try {
      await this.control.driver.grant(thread, turn.conversationId, grant.token, grant.expiresAt, turn.id);
    } catch (cause) {
      if (this.control.state.cancelled.has(turn.id)) {
        // Keep the signed gate's outcome when the proxy refuses a cancelled installation.
        if (this.control.gate.closed)
          return;
        throw new Error(turnEnded, { cause });
      }
      throw cause;
    } finally {
      try {
        // Remove a late installation before another turn can reuse this thread.
        if (this.control.gate.closed) {
          const dropping = this.control.dropAccess(thread, turn);
          await this.control.gate.track(dropping);
        } else if (this.control.state.cancelled.has(turn.id) || !this.control.isActiveTurn(turn.id)) {
          await this.control.dropAccess(thread, turn);
        }
      } finally {
        this.finishGrantInstall(turn.id);
      }
    }
    // Keep the signed gate's renewal outcome after its own revocation finishes.
    if (this.control.gate.closed)
      return;
    this.requireActiveTurn(turn.id);
  }

  /** Finish installing the grant only if the original turn still owns it. */
  private finishGrantInstall(turnId: string)
  {
    const installation = this.installations.get(turnId);
    if (!installation)
      return;
    installation.pending--;
    if (installation.pending)
      return;
    this.installations.delete(turnId);
    if (installation.terminal)
      this.control.releaseTurn(turnId);
  }

  /** Retain the original turn until its grant installation finishes. */
  keepInstallingTurn(turnId: string)
  {
    const installation = this.installations.get(turnId);
    if (!installation)
      return false;
    installation.terminal = true;
    // Keep an old installation from replacing or revoking the next turn's pass.
    this.control.state.cancelled.add(turnId);
    const threadId = this.control.stops.findRunningThread(turnId);
    const turn = threadId && this.control.state.running.get(threadId);
    if (threadId && turn) {
      this.control.approvals?.endThread(threadId);
      const dropping = this.control.dropAccess(threadId, turn);
      void this.control.gate.track(dropping);
    }
    return true;
  }

  /** Build the authorised input and retain the model chosen by Server. */
  async prepareGrantedInput(input: Turn, grant: Grant)
  {
    if (carriesMemoryTools(input)
      && computerSessionConfiguration(input).process === SessionProcess.Isolated
      && !this.control.recalls.get(input.id)?.ready)
      throw new Error(privateRecallUnavailable);
    // Keep the server's admitted model for every call and renewal in this turn.
    const model = grant.model ?? modelForTask(input.taskKind);
    const inputText = await grantedTurnInput(input, grant.context, grant.initialInput);
    const frame = { ...input, text: inputText, token: grant.token,
      expiresAt: grant.expiresAt, model };
    const encoded = JSON.stringify(frame);
    if (Buffer.byteLength(encoded) > maximumInitialFrameBytes) {
      throw new Error('Turn input too large');
    }
    if (this.control.gate.closed)
      throw new Error(turnEnded);
    this.requireActiveTurn(input.id);
    this.turnModels.set(input.id, model);
    return { model, inputText };
  }
}
