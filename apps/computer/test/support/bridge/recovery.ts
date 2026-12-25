/** @file Reopen the Computer report journal and exercise the real runner after a restart. */

import type { JsonObject } from '../../../src/json/message.types.ts';
import { reportJournal } from '../../../src/reports/report-journal.ts';
import type { BridgeReport } from '../../../src/reports/report-journal.types.ts';
import type { TurnDriver } from '../../../src/turns/driver/turn-driver.types.ts';
import { parseTurn } from '../../../src/turns/input/turn-frame.ts';
import { turnRunner } from '../../../src/turns/turn-runner.ts';

/** Load the saved reports from disk so a test can check what survived a disconnect. */
export function savedJournal(driver: TurnDriver)
{
  const saved = reportJournal(driver);
  saved.load();
  return saved;
}

/** Receive turn updates in order, then recover or replay them without opening another socket. */
export function recoveryComputer(driver: TurnDriver)
{
  const reports: BridgeReport[] = [];

  /** Keep each report until Server has had a chance to acknowledge it. */
  function send(report: BridgeReport)
  {
    reports.push(report);
  }

  /** Fail the test if the runner tries to drop the connection. */
  function closeSocket(): never
  {
    throw new Error('Unexpected socket closure');
  }

  const journal = reportJournal(driver);
  const runner = turnRunner(driver, journal, send, closeSocket);

  /** Check the same incoming turn fields as a live Computer before starting work. */
  function start(turn: JsonObject)
  {
    const input = parseTurn(turn);
    return runner.start(input);
  }

  /** Reconstruct unfinished work from the journal without delivering a Stop request. */
  function restart()
  {
    const recovered = savedJournal(driver);
    turnRunner(driver, recovered, send, closeSocket);
  }

  /** Read reports after a saved sequence without introducing any new grants. */
  function replayAfter(sequence: number)
  {
    const reloaded = savedJournal(driver);
    const replayed: BridgeReport[] = [];
    function replay(report: BridgeReport)
    {
      replayed.push(report);
    }
    const noPendingGrants = new Map<number, never>();
    reloaded.replay(sequence, noPendingGrants, replay);
    return replayed;
  }

  return { reports, runner, start, restart, replayAfter };
}
