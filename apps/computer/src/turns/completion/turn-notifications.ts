/** @file Keep native updates in order and report the final outcome of the matching turn. */

import { BridgeFailure } from '@opencrane/events/bridge-failure-reason';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import type { BridgeGate } from '../../bridge/bridge-gate.ts';
import { computerSessionConfiguration } from '../../codex/codex-config.ts';
import { record } from '../../codex/http.ts';
import { redactCommand } from '../../reports/command-redaction.ts';
import { itemReport } from '../../reports/item-reports.ts';
import type { BridgeReport } from '../../reports/report-journal.ts';
import type { TurnReports } from '../active/turn-reports.ts';
import type { TurnDriver } from '../driver/turn-driver.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import { notifyTerminal } from '../turn-driver.ts';
import { nativeTurnFailure, nativeTurnTermination } from '../turn-outcome.ts';
import type { TurnOutcomes, TurnProgress } from './completion.types.ts';

const PRIVATE_ITEM_TYPES = new Set(['userMessage', 'agentMessage', 'reasoning', 'contextCompaction']);

/** Hold later messages until command text is safe and finish each turn at most once. */
export class TurnNotifications
{
  private readonly finishing = new Set<string>();
  private readonly pendingCommandReports = new Map<string, Promise<void>>();
  private readonly driver: TurnDriver;
  private readonly gate: BridgeGate;
  private readonly reports: Pick<TurnReports, 'appendReport'>;
  private readonly state: TurnProgress['state'];
  private readonly recalls: TurnProgress['recalls'];
  private readonly artifactStarts: TurnProgress['artifactStarts'];
  private readonly stoppedTurns: TurnProgress['stoppedTurns'];
  private readonly grantInstalls: TurnProgress['grantInstalls'];
  private readonly closeCurrentSocket: TurnOutcomes['closeCurrentSocket'];
  private readonly releaseClosedThread: TurnOutcomes['releaseClosedThread'];
  private readonly refuseTool: TurnOutcomes['refuseTool'];
  private readonly isActiveTurn: TurnOutcomes['isActiveTurn'];
  private readonly releaseTurn: TurnOutcomes['releaseTurn'];
  private readonly failTurn: TurnOutcomes['failTurn'];

  /** Share progress with the runner so a pending stop can still prevent delivery. */
  constructor(
    driver: TurnDriver,
    gate: BridgeGate,
    reports: Pick<TurnReports, 'appendReport'>,
    progress: TurnProgress,
    outcomes: TurnOutcomes,
  )
  {
    this.driver = driver;
    this.gate = gate;
    this.reports = reports;
    this.state = progress.state;
    this.recalls = progress.recalls;
    this.artifactStarts = progress.artifactStarts;
    this.stoppedTurns = progress.stoppedTurns;
    this.grantInstalls = progress.grantInstalls;
    this.closeCurrentSocket = outcomes.closeCurrentSocket;
    this.releaseClosedThread = outcomes.releaseClosedThread;
    this.refuseTool = outcomes.refuseTool;
    this.isActiveTurn = outcomes.isActiveTurn;
    this.releaseTurn = outcomes.releaseTurn;
    this.failTurn = outcomes.failTurn;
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
      this.reports.appendReport(input, ComputerReportType.MessageDelta, { messageId: itemId, text: params['delta'] });
    }
    if (event['method'] === 'item/reasoning/summaryTextDelta' && typeof params['delta'] === 'string') {
      this.reports.appendReport(input, ComputerReportType.ReasoningSummarised, { text: params['delta'] });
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
      async function saveReport(this: TurnNotifications) {
        const preview = await redactCommand(commandText);
        if (!this.isUnfinishedTurn(input)) return;
        const report = itemReport(input, params, event['method'], event['id'],
          this.state.codexTurns.get(input.id), preview ?? undefined);
        if (report)
          this.reports.appendReport(input, report.type, report.data);
      }
      const clear = this.pendingCommandReports.delete.bind(this.pendingCommandReports, threadId);
      const pending = saveReport.call(this).finally(clear);
      this.pendingCommandReports.set(threadId, pending);
      void this.gate.track(pending);
      return;
    }
    const report = itemReport(input, params, event['method'], event['id'],
      this.state.codexTurns.get(input.id));
    if (report)
      this.reports.appendReport(input, report.type, report.data);
  }

  /** Check that no final report has superseded this work. */
  private isUnfinishedTurn(input: Turn | undefined): input is Turn {
    return input !== undefined && this.grantInstalls.get(input.id)?.terminal !== true;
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
      this.reports.appendReport(input, ComputerReportType.TurnCompleted, completion);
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
        reason = BridgeFailure.Stopped;
      }
      this.failTurn(input, reason, nativeTermination);
      return;
    }
    if (!this.artifactStarts.has(input.id)) {
      const completion: Partial<BridgeReport> = {};
      if (nativeTermination) {
        completion.nativeTermination = nativeTermination;
      }
      this.reports.appendReport(input, ComputerReportType.TurnCompleted, completion);
      this.releaseTurn(input.id);
      return;
    }
    if (this.finishing.has(input.id)) return;
    this.finishing.add(input.id);
    void this.gate.track(this.finishArtifacts(input, nativeTermination));
  }
}
