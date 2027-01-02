/** @file Recognise a replay using the saved report receipts and the original Computer output. */
import { z } from 'zod';

import type { ComputerReport as Report } from '@opencrane/conversations-reports/types';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { sha256HexOfJson } from '@opencrane/events-digest';

/** Refuse a repeated sequence unless the original report and receipt agree. */
export const reusedSequence = 'Report sequence reused';

const turnId = z.string();
const savedOutput = z.object({ turnId: turnId.optional() });

/** Identify a replay even after a restart has removed the temporary command preview. */
export function reportDigest(report: Report)
{
  let stableReport: Report = report;
  if ('preview' in report) {
    // The bridge does not keep a preview after restart; its sequence still identifies this report.
    const { preview: _preview, ...journalFields } = report;
    stableReport = journalFields;
  }
  return sha256HexOfJson(stableReport);
}

/** Identify the three forms of assistant text that can be discarded after a Memory change. */
export function isAssistantText(type: string): boolean
{
  return type === ComputerReportType.MessageDelta ||
    type === ComputerReportType.MessageCompleted ||
    type === ComputerReportType.ReasoningSummarised;
}

/** Recognise a repeat of output discarded after a Memory change. */
function isLostOutputReplay(previous: StoredEvent, report: Report)
{
  if (report.type !== ComputerReportType.OutputLost)
    return false;
  const data = savedOutput.parse(previous.event.data);
  const previousType = previous.event.type;
  const discarded = isAssistantText(previousType) || previousType === ComputerReportType.OutputLost;
  return data.turnId === report.turnId && discarded;
}

/** Reject a receipt that belongs to a different report. */
export function verifyDigest(row: StoredEvent | undefined, digest: string, expectedId?: string)
{
  if (expectedId !== undefined && row?.event.id !== expectedId) {
    throw new ReportRejected(reusedSequence);
  }
  if (row?.event.report?.digest !== digest)
    throw new ReportRejected(reusedSequence);
}

/** Verify the original digest at the reported sequence. */
export function verifyReportReplay(previous: StoredEvent, report: Report, digest: string)
{
  if (isLostOutputReplay(previous, report))
    return;
  const receipt = previous.event.report;
  if (receipt?.sequence === report.sequence) {
    verifyDigest(previous, digest);
    return;
  }
  /** Find the original receipt within the saved batch. */
  function matchesSequence(saved: Pick<Report, 'sequence'>)
  {
    return saved.sequence === report.sequence;
  }
  const saved = receipt?.preceding?.find(matchesSequence);
  if (saved?.digest !== digest)
    throw new ReportRejected(reusedSequence);
}
