/** @file Keep native updates in order and report the final outcome of the matching turn. */

import { BridgeFailure } from '@opencrane/events/bridge-failure-reason';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import type { BridgeGate } from '../../bridge/bridge-gate.ts';
import { computerSessionConfiguration } from '../../codex/codex-config.ts';
import { CodexItem, CodexNotification, CodexTurnStatus } from '../../codex/notifications/methods.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import { redactCommand } from '../../reports/command-redaction.ts';
import { itemReport } from '../../reports/item-reports.ts';
import type { BridgeReport } from '../../reports/report-journal.types.ts';
import type { TurnReports } from '../active/turn-reports.ts';
import type { TurnDriver } from '../driver/turn-driver.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import { notifyTerminal } from '../turn-driver.ts';
import { nativeTurnFailure, nativeTurnTermination } from '../turn-outcome.ts';
import type { TurnOutcomes, TurnProgress } from './completion.types.ts';

const privateItems = new Set<string>([
  CodexItem.UserMessage, CodexItem.AgentMessage, CodexItem.Reasoning, CodexItem.ContextCompaction,
]);
const commandReportFailureCode = 1011;

/** Read an object from an already checked notification without walking the message again. */
function notificationFields(value: JsonValue | undefined): JsonObject
{
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected object');

  return value;
}

/** Hold later messages until command text is safe and finish each turn at most once. */
export class TurnNotifications
{
  private readonly finishing = new Set<string>();
  private readonly pendingCommandReports = new Map<string, Promise<void>>();
  private readonly driver: TurnDriver;
  private readonly gate: BridgeGate;
  private readonly reports: Pick<TurnReports, 'appendReport'>;
  private readonly progress: TurnProgress;
  private readonly outcomes: TurnOutcomes;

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
    this.progress = progress;
    this.outcomes = outcomes;
  }

  /** Check a native item against the rules for the private session. */
  private permitsPrivateItem(input: Turn, item: JsonObject)
  {
    const type = item['type'];
    if (typeof type === 'string' && privateItems.has(type))
      return true;
    const recall = this.progress.recalls.get(input.id);
    return recall?.permitsItem(item) === true;
  }

  /** Handle the final native notification for the active turn. */
  complete(event: JsonObject)
  {
    const params = notificationFields(event['params'] ?? {});
    const threadId = params['threadId'];
    if (typeof threadId !== 'string') {
      return;
    }
    if (this.deferUntilCommandReport(threadId, event))
      return;
    const input = this.progress.state.running.get(threadId);
    if (event['method'] === CodexNotification.ThreadClosed) {
      this.outcomes.releaseClosedThread(threadId, input);
      return;
    }
    if (!this.isUnfinishedTurn(input)) {
      return;
    }

    if (this.refuseUnpermittedItem(input, threadId, event, params))
      return;
    const stopped = this.finishStoppedPrivateTurn(input, event['method'], params);
    if (stopped)
      return;
    notifyTerminal(this.driver, input, event);
    let itemId = input.id;
    if (typeof params['itemId'] === 'string') {
      itemId = params['itemId'];
    }
    if (event['method'] === CodexNotification.AgentMessageDelta && typeof params['delta'] === 'string') {
      const delta = { messageId: itemId, text: params['delta'] };
      this.reports.appendReport(input, ComputerReportType.MessageDelta, delta);
    }
    if (event['method'] === CodexNotification.ReasoningSummaryDelta
      && typeof params['delta'] === 'string') {
      const summary = { text: params['delta'] };
      this.reports.appendReport(input, ComputerReportType.ReasoningSummarised, summary);
    }
    this.reportItem(input, threadId, params, event);
    if (event['method'] !== CodexNotification.TurnCompleted) {
      return;
    }
    this.completeTurn(input, params);
  }

  /** Preserve command report ordering before completing the turn. */
  private deferUntilCommandReport(threadId: string, value: JsonObject): boolean
  {
    const pending = this.pendingCommandReports.get(threadId);
    if (!pending)
      return false;
    // Keep later native events behind command masking so report positions stay ordered.
    const resume = this.complete.bind(this, value);
    const failed = this.outcomes.closeCurrentSocket.bind(
      this.outcomes, commandReportFailureCode, 'Command report unavailable',
    );
    void pending.then(resume, failed);
    return true;
  }

  /** Refuse an item that the current session cannot execute. */
  private refuseUnpermittedItem(
    input: Turn,
    threadId: string,
    event: JsonObject,
    params: JsonObject,
  ): boolean
  {
    if (computerSessionConfiguration(input).localTools)
      return false;
    const method = event['method'];
    if (method !== CodexNotification.ItemStarted && method !== CodexNotification.ItemCompleted)
      return false;
    const item = notificationFields(params['item']);
    if (this.permitsPrivateItem(input, item))
      return false;
    this.outcomes.refuseTool(input, threadId);
    return true;
  }

  /** Record completion of a stopped private turn after its final notification. */
  private finishStoppedPrivateTurn(
    input: Turn,
    method: JsonValue | undefined,
    params: JsonObject,
  )
  {
    const configuration = computerSessionConfiguration(input);
    // Refuse late output after withdrawal for personal Memory as well as isolated work.
    if (configuration.executionMode !== TurnExecutionMode.Restricted
      || !this.progress.state.cancelled.has(input.id)) {
      return false;
    }
    if (method === CodexNotification.TurnCompleted) {
      this.completeTurn(input, params);
    }
    return true;
  }

  /** Translate an allowed item into conversation activity. */
  private reportItem(input: Turn, threadId: string, params: JsonObject, event: JsonObject)
  {
    if (this.gate.closed && event['id'] !== undefined)
      return;
    const item = notificationFields(params['item'] ?? {});
    const command = item['command'];
    if (event['method'] === CodexNotification.ItemCompleted
      && item['type'] === CodexItem.CommandExecution
      && computerSessionConfiguration(input).localTools && typeof command === 'string'
      && typeof item['exitCode'] === 'number') {
      const commandText = command;
      /** Save the item report while its original turn is still current. */
      async function saveReport(this: TurnNotifications)
      {
        const preview = await redactCommand(commandText);
        if (!this.isUnfinishedTurn(input))
          return;
        const report = itemReport(input, params, event['method'], event['id'],
          this.progress.state.codexTurns.get(input.id), preview ?? undefined);
        if (report)
          this.reports.appendReport(input, report.type, report.data);
      }
      const clear = this.pendingCommandReports.delete.bind(this.pendingCommandReports, threadId);
      const saving = saveReport.call(this);
      const pending = saving.finally(clear);
      this.pendingCommandReports.set(threadId, pending);
      void this.gate.track(pending);
      return;
    }
    const report = itemReport(input, params, event['method'], event['id'],
      this.progress.state.codexTurns.get(input.id));
    if (report)
      this.reports.appendReport(input, report.type, report.data);
  }

  /** Check that no final report has superseded this work. */
  private isUnfinishedTurn(input: Turn | undefined): input is Turn
  {
    return input !== undefined && this.progress.grantInstalls.get(input.id)?.terminal !== true;
  }

  /** Require a terminal notification matching the original native turn. */
  private confirmedTerminal(input: Turn, terminal: JsonObject)
  {
    const expected = this.progress.state.codexTurns.get(input.id);
    const routineStopping = input.senderAttemptId && this.progress.stoppedTurns.has(input.id);
    if ((this.gate.closed || routineStopping) && !nativeTurnTermination(terminal, expected)) {
      return false;
    }
    this.gate.awaitingTerminal.delete(input.id);
    return true;
  }

  /** Collect new workspace files before reporting successful completion. */
  private async finishArtifacts(
    input: Turn,
    nativeTermination: ReturnType<typeof nativeTurnTermination>,
  )
  {
    try {
      const before = this.progress.artifactStarts.get(input.id);
      let artifacts: NonNullable<BridgeReport['artifacts']> = [];
      if (before !== undefined && this.driver.artifactList) {
        artifacts = await this.driver.artifactList(before);
      }
      if (!this.outcomes.isActiveTurn(input.id) || this.progress.state.cancelled.has(input.id))
        return;
      const completion: Partial<BridgeReport> = { artifacts };
      if (nativeTermination) {
        completion.nativeTermination = nativeTermination;
      }
      this.reports.appendReport(input, ComputerReportType.TurnCompleted, completion);
      this.outcomes.releaseTurn(input.id);
    } catch {
      this.outcomes.failTurn(input);
    } finally {
      this.finishing.delete(input.id);
    }
  }

  /** Record the final turn result and release its resources. */
  private completeTurn(input: Turn, params: JsonObject)
  {
    const turn = notificationFields(params['turn']);
    if (!this.confirmedTerminal(input, turn))
      return;
    // Retain matched native evidence even when completion arrives before Stop.
    const expected = this.progress.state.codexTurns.get(input.id);
    const nativeTermination = nativeTurnTermination(turn, expected);
    if (this.driver.modelRefusal?.(input.id) || this.progress.stoppedTurns.has(input.id)
      || this.progress.state.refusedTools.has(input.id) || turn['status'] !== CodexTurnStatus.Completed) {
      let reason = nativeTurnFailure(turn, this.driver.modelRefusal?.(input.id));
      // Keep the existing interrupted outcome for a computer-wide stop as well.
      if (turn['status'] === CodexTurnStatus.Interrupted && this.progress.state.cancelled.has(input.id)) {
        reason = BridgeFailure.Stopped;
      }
      this.outcomes.failTurn(input, reason, nativeTermination);
      return;
    }
    if (!this.progress.artifactStarts.has(input.id)) {
      const completion: Partial<BridgeReport> = {};
      if (nativeTermination) {
        completion.nativeTermination = nativeTermination;
      }
      this.reports.appendReport(input, ComputerReportType.TurnCompleted, completion);
      this.outcomes.releaseTurn(input.id);
      return;
    }
    if (this.finishing.has(input.id))
      return;
    this.finishing.add(input.id);
    void this.gate.track(this.finishArtifacts(input, nativeTermination));
  }
}
