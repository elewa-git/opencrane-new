/** @file Record Computer turn reports and replay them in order when Server reconnects. */

import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { isBridgeFailureReason } from '@opencrane/events-conversations-reports/failure-reasons';
import { isCommandActivityLabel } from '@opencrane/events-conversations-reports/command-labels';
import { SessionMemory } from '@opencrane/events/session-configuration/types';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import {
  NativeRequestKind, NativeRequestOutcome,
} from '@opencrane/events-conversations-reports/native';
import {
  nativeTurnCompleted, sharedOnly, TurnExecutionMode, TurnStatus,
} from '@opencrane/events-conversations-turns/fields';
import { computerSessionConfiguration } from '../codex/codex-config.ts';
import { parseArtifacts } from '../files/artifacts.ts';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import { readAssistantKind, requiredString } from '../turns/input/turn-frame.ts';
import type { ComputerSessionFacts } from '../turns/input/turn-frame.types.ts';
import type { BridgeReport } from './report-journal.types.ts';

const requestKindSchema = z.enum(NativeRequestKind);
const outcomeSchema = z.enum(NativeRequestOutcome);

/** Identify the turn and its access restrictions before the first report is saved. */
interface ReportInput {
  assistantKind?: ComputerSessionFacts['assistantKind'];
  messageId?: string;
  rootId?: string;
  senderAttemptId?: string;
  executionMode?: typeof TurnExecutionMode[keyof typeof TurnExecutionMode];
  sharingClass?: typeof sharedOnly;
  id: string;
  conversationId: string;
  assistantId: string;
  requesterId?: string;
}

/** Require the routine message identities when reporting its start. */
function addRoutineStart(report: BridgeReport, input: ReportInput | BridgeReport)
{
  if (report.type !== ComputerReportType.TurnStarted || !input.senderAttemptId)
    return;
  if (!input.messageId || !input.rootId)
    throw new Error('Invalid routine start');
  report.messageId = input.messageId;
  report.rootId = input.rootId;
  report.senderAttemptId = input.senderAttemptId;
}

/** Locate the two local files that survive a bridge reconnect. */
interface JournalDriver {
  journal: string;
}

/** Read a string only when the stored report includes it. */
function optionalString(value: JsonObject, name: string)
{
  const result = value[name];
  if (typeof result === 'string') {
    return result;
  }
  return undefined;
}

/** Read a numeric field only when it was recorded. */
function optionalNumber(value: JsonObject, name: string)
{
  const result = value[name];
  if (typeof result === 'number') {
    return result;
  }
  return undefined;
}

/** Check a saved report before allowing it to be replayed. */
function parseStoredReport(line: string): BridgeReport
{
  const value = jsonObject(JSON.parse(line));
  const sequence = value['sequence'];
  if (typeof sequence !== 'number' || !Number.isSafeInteger(sequence)) {
    throw new Error('Invalid journal');
  }

  const report: BridgeReport = {
    sequence,
    conversationId: requiredString(value, 'conversationId'),
    turnId: requiredString(value, 'turnId'),
    assistantId: requiredString(value, 'assistantId'),
    type: requiredString(value, 'type'),
  };
  const rootId = optionalString(value, 'rootId');
  const senderAttemptId = optionalString(value, 'senderAttemptId');
  if (rootId)
    report.rootId = rootId;
  if (senderAttemptId)
    report.senderAttemptId = senderAttemptId;
  const requesterId = optionalString(value, 'requesterId');
  if (requesterId)
    report.requesterId = requesterId;
  const previousSequence = optionalNumber(value, 'previousSequence');
  const commandDigest = optionalString(value, 'commandDigest');
  const exitCode = optionalNumber(value, 'exitCode');
  const activityLabel = value['activityLabel'];
  const threadId = optionalString(value, 'threadId');
  const messageId = optionalString(value, 'messageId');
  const text = optionalString(value, 'text');

  if (previousSequence !== undefined) {
    report.previousSequence = previousSequence;
  }
  if (commandDigest !== undefined) {
    report.commandDigest = commandDigest;
  }
  if (exitCode !== undefined) {
    report.exitCode = exitCode;
  }
  if (activityLabel !== undefined) {
    if (!isCommandActivityLabel(activityLabel))
      throw new Error('Invalid journal activity label');
    report.activityLabel = activityLabel;
  }
  if (threadId !== undefined) {
    report.threadId = threadId;
  }
  if (messageId !== undefined) {
    report.messageId = messageId;
  }
  if (text !== undefined) {
    report.text = text;
  }
  if (value['artifacts'] !== undefined) {
    report.artifacts = parseArtifacts(value['artifacts']);
  }
  readToolDetails(value, report);
  readStorageDetails(value, report);
  return report;
}

/** Ignore blank lines left between stored records. */
function hasContent(line: string)
{
  return line.length > 0;
}

/** Read the saved report records for this computer. */
function readReportLines(path: string)
{
  if (!existsSync(path)) {
    return [];
  }
  const fileContents = readFileSync(path, 'utf8');
  const contents = fileContents.trim();
  if (!contents) {
    return [];
  }
  const lines = contents.split('\n');
  return lines.filter(hasContent);
}

/** Read the turn identities already marked for execution. */
function readExecutionLines(path: string)
{
  if (!existsSync(path)) {
    return [];
  }
  const fileContents = readFileSync(path, 'utf8');
  const contents = fileContents.trim();
  if (!contents) {
    return [];
  }
  const lines = contents.split('\n');
  return lines;
}

/** Recover reported events and previously attempted turns from disk. */
function loadJournal(driver: JournalDriver, reports: BridgeReport[], executions: Set<string>): void
{
  const reportLines = readReportLines(driver.journal);
  for (const line of reportLines) {
    const report = parseStoredReport(line);
    reports.push(report);
  }

  const executionLines = readExecutionLines(`${driver.journal}.executions`);
  for (const turnId of executionLines) {
    executions.add(turnId);
  }
}

// Retain personal Memory replies like ordinary chat history. Keep other restricted replies
// temporary so reconnecting the journal cannot reveal them to another session.
/** Keep restricted reply text temporary unless the session permits retention. */
function markTemporaryText(report: BridgeReport, input: ReportInput | BridgeReport)
{
  if (input.executionMode !== TurnExecutionMode.Restricted || report.text === undefined) {
    return;
  }
  const configuration = computerSessionConfiguration(input);
  if (configuration.memory !== SessionMemory.Personal) {
    report.memoryOnly = true;
  }
}

/** Forget an acknowledged reply's temporary contents. */
function forgetReportText(reports: BridgeReport[], sequence: number): void
{
  const report = reports[sequence - 1];
  if (report?.memoryOnly)
    delete report.text;
  if (report?.preview)
    delete report.preview;
}

/** Remove withdrawn text from disk before confirming clearance. */
function clearWithdrawnTurnText(driver: JournalDriver, reports: BridgeReport[],
  conversationId: string, turnId: string)
{
  /** Match the turn whose text was withdrawn. */
  function isAffected(report: BridgeReport)
  {
    return report.conversationId === conversationId && report.turnId === turnId;
  }
  /** Find affected reports that still contain saved text. */
  function isRetainedText(report: BridgeReport)
  {
    return isAffected(report) && report.executionMode === TurnExecutionMode.Restricted
      && report.text !== undefined && !report.memoryOnly;
  }
  /** Produce a journal entry without the withdrawn reply. */
  function clearedLine(report: BridgeReport)
  {
    if (!isRetainedText(report)) {
      return storedLine(report);
    }
    const cleared = { ...report, memoryOnly: true };
    return storedLine(cleared);
  }
  if (reports.some(isRetainedText)) {
    // Finish disk removal before changing replay or confirming clearance.
    const storedReports = reports.map(clearedLine);
    const contents = `${storedReports.join('\n')}\n`;
    const replacement = `${driver.journal}.clearing`;
    writeFileSync(replacement, contents, { mode: 0o600, flush: true });
    renameSync(replacement, driver.journal);
  }
  for (const report of reports) {
    if (!isAffected(report)) {
      continue;
    }
    if (isRetainedText(report)) {
      report.memoryOnly = true;
    }
    forgetReportText(reports, report.sequence);
  }
}

/** Keep later shared reports on the thread that received the turn, even after a reconnect. */
function addSharedThread(
  report: BridgeReport,
  reports: readonly BridgeReport[],
  type: string,
  turnId: string,
  conversationId: string,
)
{
  if (type === ComputerReportType.TurnStarted) {
    report.sharingClass = sharedOnly;
    return;
  }

  /** Match the saved start in this conversation before copying its thread. */
  function isTurnStart(saved: BridgeReport)
  {
    return saved.turnId === turnId && saved.conversationId === conversationId
      && saved.type === ComputerReportType.TurnStarted;
  }

  const start = reports.find(isTurnStart);
  if (start?.threadId)
    report.threadId = start.threadId;
}

/** Own ordered report delivery and durable execution records. */
export function reportJournal(driver: JournalDriver)
{
  const reports: BridgeReport[] = [];
  const executions = new Set<string>();
  const forgetText = forgetReportText.bind(undefined, reports);
  const forgetTurnText = clearWithdrawnTurnText.bind(undefined, driver, reports);

  /** Load the saved state before accepting new reports. */
  function load()
  {
    loadJournal(driver, reports, executions);
  }

  /** Find the most recent report that meets the caller's condition. */
  function findLast(predicate: (report: BridgeReport) => boolean)
  {
    return reports.findLast(predicate);
  }

  /** Append an ordered report and make it available for delivery. */
  function append(input: ReportInput | BridgeReport, type: string,
    extra: Partial<BridgeReport> = {})
  {
    let turnId: string;
    if ('id' in input) {
      turnId = input.id;
    } else {
      turnId = input.turnId;
    }

    /** Find the previous sequence for this conversation. */
    function isPreviousConversationReport(report: BridgeReport)
    {
      return report.conversationId === input.conversationId;
    }
    const previousReport = findLast(isPreviousConversationReport);
    const report: BridgeReport = {
      conversationId: input.conversationId,
      assistantId: input.assistantId,
      turnId,
      type,
      ...extra,
      previousSequence: previousReport?.sequence ?? 0,
      sequence: reports.length + 1,
    };
    addRoutineStart(report, input);
    if (type === ComputerReportType.TurnStarted && input.assistantKind) {
      report.assistantKind = input.assistantKind;
    }
    if (input.requesterId)
      report.requesterId = input.requesterId;
    if (input.executionMode === TurnExecutionMode.Restricted)
      report.executionMode = TurnExecutionMode.Restricted;
    if (input.sharingClass === sharedOnly)
      addSharedThread(report, reports, type, turnId, input.conversationId);

    markTemporaryText(report, input);
    const serializedReport = storedLine(report);
    const reportLine = `${serializedReport}\n`;
    appendFileSync(driver.journal, reportLine, { mode: 0o600, flush: true });
    reports.push(report);
    return report;
  }

  /** Resend reports after the position already accepted by Server. */
  function replay(since: number, waiting: Pick<ReadonlySet<number>, 'has'>,
    send: (report: BridgeReport) => void)
  {
    for (const report of reports) {
      if (report.sequence <= since)
        forgetText(report.sequence);
      if (report.sequence > since || waiting.has(report.sequence)) {
        send(report);
      }
    }
  }

  /** Mark a turn as attempted before running it again could duplicate work. */
  function recordExecution(turnId: string)
  {
    const executionPath = `${driver.journal}.executions`;
    const executionLine = `${turnId}\n`;
    appendFileSync(executionPath, executionLine, { mode: 0o600, flush: true });
    executions.add(turnId);
  }

  return { reports, executions, load, findLast, append, replay, recordExecution,
    forgetText, forgetTurnText };
}

/** Exclude temporary reply text from a record written to disk. */
function storedLine(report: BridgeReport)
{
  // Keep the masked view in memory only until the server encrypts it.
  const { preview: _preview, ...withoutPreview } = report;
  if (!report.memoryOnly)
    return JSON.stringify(withoutPreview);
  const { text: _text, ...outline } = withoutPreview;
  return JSON.stringify(outline);
}

/** Prepare the fields permitted on the connection to Server. */
export function wireReport(report: BridgeReport): BridgeReport
{
  // Keep the admitted assistant kind in the journal; the server checks its own saved assistant.
  // Keep command reports shared with the journal so acknowledgement removes their preview.
  let publicReport = report;
  if (report.assistantKind !== undefined) {
    const { assistantKind: _assistantKind, ...withoutKind } = report;
    publicReport = withoutKind;
  }
  if (!publicReport.memoryOnly) {
    return publicReport;
  }
  if (publicReport.text !== undefined) {
    const { memoryOnly: _memoryOnly, ...withText } = publicReport;
    return withText;
  }
  const lost: BridgeReport = {
    sequence: report.sequence,
    conversationId: report.conversationId,
    turnId: report.turnId,
    assistantId: report.assistantId,
    type: ComputerReportType.OutputLost,
  };
  if (report.previousSequence !== undefined)
    lost.previousSequence = report.previousSequence;
  if (report.requesterId !== undefined)
    lost.requesterId = report.requesterId;
  if (report.threadId !== undefined)
    lost.threadId = report.threadId;
  return lost;
}

/** Validate the report's saved file metadata. */
function readStorageDetails(value: JsonObject, report: BridgeReport)
{
  const assistantKind = readAssistantKind(value['assistantKind']);
  if (assistantKind !== undefined) {
    report.assistantKind = assistantKind;
  }
  const mode = value['executionMode'];
  if (mode !== undefined) {
    if (mode !== TurnExecutionMode.Restricted && mode !== TurnExecutionMode.MemoryFree) {
      throw new Error('Invalid journal mode');
    }
    report.executionMode = mode;
  }
  const sharingClass = value['sharingClass'];
  if (sharingClass !== undefined) {
    if (sharingClass !== sharedOnly || mode !== TurnExecutionMode.Restricted) {
      throw new Error('Invalid journal context class');
    }
    report.sharingClass = sharedOnly;
  }
  const reason = value['reason'];
  if (reason !== undefined) {
    if (!isBridgeFailureReason(reason)) {
      throw new Error('Invalid journal reason');
    }
    report.reason = reason;
  }
  readNativeTermination(value, report);
  const memoryOnly = value['memoryOnly'];
  if (memoryOnly !== undefined) {
    if (typeof memoryOnly !== 'boolean') {
      throw new Error('Invalid journal storage');
    }
    report.memoryOnly = memoryOnly;
  }
}

/** Read checked tool activity fields from a saved report. */
function readToolDetails(value: JsonObject, report: BridgeReport)
{
  readNativeDetails(value, report);
  const callId = optionalString(value, 'callId');
  const serverId = optionalString(value, 'serverId');
  const toolName = optionalString(value, 'toolName');
  const durationMs = optionalNumber(value, 'durationMs');
  const status = value['status'];
  if (callId !== undefined)
    report.callId = callId;
  if (serverId !== undefined)
    report.serverId = serverId;
  if (toolName !== undefined)
    report.toolName = toolName;
  if (durationMs !== undefined)
    report.durationMs = durationMs;
  if (status !== undefined) {
    if (status !== TurnStatus.Completed && status !== TurnStatus.Failed)
      throw new Error('Invalid tool status');
    report.status = status;
  }
}

/** Read the outcome of a native request from disk. */
function readNativeDetails(value: JsonObject, report: BridgeReport)
{
  const requestKind = value['requestKind'];
  if (requestKind !== undefined) {
    const kind = requestKindSchema.safeParse(requestKind);
    if (!kind.success)
      throw new Error('Invalid request kind', { cause: kind.error });

    report.requestKind = kind.data;
  }
  const outcome = value['outcome'];
  if (outcome !== undefined) {
    const result = outcomeSchema.safeParse(outcome);
    if (!result.success)
      throw new Error('Invalid request outcome', { cause: result.error });

    report.outcome = result.data;
  }
  const nativeRequestId = optionalString(value, 'nativeRequestId');
  const serverName = optionalString(value, 'serverName');
  if (nativeRequestId !== undefined)
    report.nativeRequestId = nativeRequestId;
  if (serverName !== undefined)
    report.serverName = serverName;
}

/** Validate the recorded evidence for a completed native turn. */
function readNativeTermination(value: JsonObject, report: BridgeReport)
{
  const nativeTermination = value['nativeTermination'];
  if (nativeTermination !== undefined) {
    if (nativeTermination !== nativeTurnCompleted) {
      throw new Error('Invalid native termination');
    }
    report.nativeTermination = nativeTermination;
  }
}
