/** @file Use the Computer journal to recover unfinished work and report turn progress. */

import { BridgeFailure } from '@opencrane/events-conversations-reports/failure-reasons';
import { SessionProcess } from '@opencrane/events/session-configuration/types';
import { ComputerReportType } from '@opencrane/events-conversations-reports';

import { computerSessionConfiguration } from '../../codex/codex-config.ts';
import type { reportJournal } from '../../reports/report-journal.ts';
import type { BridgeReport } from '../../reports/report-journal.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { TurnDriver } from '../driver/turn-driver.types.ts';

/** Determine which work can resume from the records that survived a bridge restart. */
export class TurnReports
{
  private readonly journal: ReturnType<typeof reportJournal>;
  private readonly send: (report: BridgeReport) => void;
  private readonly driver: Pick<TurnDriver, 'terminalEnd'>;

  /** Bind the journal and its delivery channel to the same Computer. */
  constructor(
    journal: ReturnType<typeof reportJournal>,
    send: (report: BridgeReport) => void,
    driver: Pick<TurnDriver, 'terminalEnd'>,
  )
  {
    this.journal = journal;
    this.send = send;
    this.driver = driver;
  }

  /** Record a report and arrange for delivery to Server. */
  appendReport(input: Turn | BridgeReport, type: string,
    extra: Partial<BridgeReport> = {})
  {
    const report = this.journal.append(input, type, extra);
    this.send(report);
    if (type === ComputerReportType.TurnCompleted || type === ComputerReportType.TurnFailed) {
      this.driver.terminalEnd?.(report.turnId);
    }
    return report;
  }

  /** Check whether this turn already has a terminal report. */
  isFinished(turnId: string)
  {
    /** Match a report that ends the selected turn. */
    function reportFinishesTurn(report: BridgeReport)
    {
      return report.turnId === turnId
        && (report.type === ComputerReportType.TurnCompleted || report.type === ComputerReportType.TurnFailed);
    }
    return this.journal.reports.some(reportFinishesTurn);
  }

  /** Check for evidence that prevents repeating an earlier execution. */
  private mayHaveExecuted(report: BridgeReport)
  {
    // A prepared turn has no execution marker and can safely wait for a fresh delivery.
    // Older journals lack that marker, so their started turns are uncertain and must fail.
    return this.journal.executions.has(report.turnId) || report.previousSequence === undefined;
  }

  /** Check whether this turn already reported its start. */
  private isStarted(report: BridgeReport)
  {
    return report.type === ComputerReportType.TurnStarted;
  }

  /** Find the most recent report that names a thread. */
  lastThreadReport(input: Turn)
  {
    /** Select a report that identifies the requested thread. */
    function reportHasThread(report: BridgeReport)
    {
      return report.conversationId === input.conversationId
        && report.requesterId === input.requesterId && Boolean(report.threadId)
        && computerSessionConfiguration(report).process !== SessionProcess.Isolated;
    }
    return this.journal.findLast(reportHasThread);
  }

  /** Locate the start report for this turn. */
  lastStartedReport(turnId: string)
  {
    /** Match the event that recorded this turn's start. */
    function reportStartedTurn(report: BridgeReport)
    {
      return report.turnId === turnId && report.type === ComputerReportType.TurnStarted;
    }
    return this.journal.findLast(reportStartedTurn);
  }

  /** Recover recorded work without running an attempted turn twice. */
  recover()
  {
    for (const report of [...this.journal.reports]) {
      const configuration = computerSessionConfiguration(report);
      // Fail unfinished work because its old process died with the bridge.
      // Re-running it would start new work without the member asking.
      // Keep a saved but undelivered Stop from disguising a restart as a stopped reply.
      if (this.isStarted(report)
        && (configuration.process === SessionProcess.Isolated || this.mayHaveExecuted(report))
        && !this.isFinished(report.turnId)) {
        this.journal.append(report, ComputerReportType.TurnFailed, { reason: BridgeFailure.Restarted });
      }
    }
  }
}
