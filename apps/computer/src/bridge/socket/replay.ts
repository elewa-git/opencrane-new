/** @file Limit unacknowledged Computer reports so that Server can still interrupt a turn. */

import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import { wireReport } from '../../reports/report-journal.ts';
import type { BridgeReport } from '../../reports/report-journal.types.ts';
import type { ReportDeliveryOptions } from './connection.types.ts';

const maximumPendingReports = 32;
const socketBufferBytes = 1_048_576;
const reportWindowBytes = 524_288;
const retryDelayMs = 1000;

/** Replay only the reports the authenticated Server has yet to acknowledge. */
export function reportDelivery(options: ReportDeliveryOptions)
{
  const { runner, state, reportCount, replayReports } = options;
  const pending = new Map<number, BridgeReport>();
  const inFlight = new Map<number, { bytes: number; report: BridgeReport }>();
  let inFlightBytes = 0;

  /** Send queued reports in order while leaving room for stop commands. */
  function flushReports()
  {
    const socket = state.socket;
    if (!state.resumed || !socket || socket.readyState !== socket.OPEN)
      return;
    // Leave room below the server's 64-report limit so Stop can share this connection.
    for (const [sequence, report] of pending) {
      if (inFlight.size >= maximumPendingReports)
        return;
      if (socket.bufferedAmount > socketBufferBytes) {
        socket.close(1013);
        return;
      }
      const frame = JSON.stringify(wireReport(report));
      const bytes = Buffer.byteLength(frame);
      if (inFlightBytes + bytes > reportWindowBytes && inFlight.size > 0)
        return;
      pending.delete(sequence);
      const sent = { bytes, report };
      inFlight.set(sequence, sent);
      inFlightBytes += bytes;
      socket.send(frame);
    }
  }

  /** Queue one report for delivery on the resumed connection. */
  function send(report: BridgeReport)
  {
    if (!state.resumed || inFlight.has(report.sequence))
      return;
    pending.set(report.sequence, report);
    flushReports();
  }

  /** Advance delivery only after checking the acknowledgement and its sequence. */
  function acknowledge(sequence: JsonValue | undefined, value?: JsonObject)
  {
    runner.acknowledge(sequence, value);
    if (typeof sequence !== 'number')
      return;
    const sent = inFlight.get(sequence);
    inFlightBytes -= sent?.bytes ?? 0;
    inFlight.delete(sequence);
    flushReports();
    if (value?.['retryable'] === true && sent) {
      // Keep the report and its waiting turn while the server recovers.
      const report = sent.report;
      /** Resend the retained report when Server is ready again. */
      function retry()
      {
        send(report);
      }
      setTimeout(retry, retryDelayMs);
    }
  }

  /** Resume journal replay from the position acknowledged by Server. */
  function resume(since: JsonValue | undefined)
  {
    if (typeof since !== 'number' || !Number.isSafeInteger(since) || since < 0
      || since > reportCount()) {
      throw new Error('Sequence gap');
    }
    pending.clear();
    inFlight.clear();
    inFlightBytes = 0;
    state.resumed = true;
    replayReports(since, send);
  }

  return { send, acknowledge, resume };
}
