/** @file Connect turn execution, the durable report journal and the current Server socket. */

import type { Server } from 'node:http';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import type { TurnSignal } from '../turns/active/runner.types.ts';
import { launchBoundRunner } from '../private/private-launch-context.ts';
import type { approvalHolds } from '../turns/approval-holds.ts';
import { bridgeSocket } from './bridge-socket.ts';
import type { BridgeSocketState } from './socket/connection.types.ts';
import { reportJournal, type BridgeReport } from '../reports/report-journal.ts';
import { turnRunner } from '../turns/turn-runner.ts';
import type { TurnDriver } from '../turns/driver/turn-driver.types.ts';

/** Durable reports are sent in arrival order; each thread waits for its own start acknowledgement. */
export function bridgeChannel(server: Server, driver: TurnDriver,
  approvals?: ReturnType<typeof approvalHolds>)
{
  const journal = reportJournal(driver);
  journal.load();

  const socketState: BridgeSocketState = { resumed: false };
  const socketMethods: { send?: (report: BridgeReport) => void } = {};

  /** Send a newly recorded report through the active connection. */
  function sendReport(report: BridgeReport)
  {
    const send = socketMethods.send;
    if (send) {
      send(report);
    }
  }

  /** Close the current socket with the supplied status and reason. */
  function closeCurrentSocket(code: number, reason: string)
  {
    socketState.socket?.close(code, reason);
  }

  /** Forward a control message without adding it to the journal. */
  function signal(value: TurnSignal): void
  {
    const socket = socketState.socket;
    if (socketState.resumed && socket?.readyState === socket?.OPEN) {
      socket?.send(JSON.stringify(value));
    }
  }
  const controls = { signal, approvals };
  const runner = turnRunner(driver, journal, sendReport, closeCurrentSocket, controls);

  /** Read the number of reports available for replay. */
  function reportCount()
  {
    return journal.reports.length;
  }

  /** Replay recorded reports after the requested position. */
  function replayReports(since: number, send: (report: BridgeReport) => void)
  {
    const waiting = runner.waiting;
    journal.replay(since, waiting, send);
  }

  const boundRunner = launchBoundRunner(runner);
  const bridge = bridgeSocket(server, driver, socketState, boundRunner, reportCount,
    replayReports, approvals);
  socketMethods.send = bridge.send;

  /** Route a native notification to the running turn. */
  function notification<Message>(value: Message): void
  {
    const message: JsonObject = jsonObject(value);
    runner.complete(message);
  }

  return { notification, approvalWaiting: runner.approvalWaiting.bind(runner),
    renew: runner.renew.bind(runner), close: bridge.close };
}
