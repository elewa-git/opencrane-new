/** @file Save Computer reports in order and recognise retries after a bridge reconnects. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { computerSummary } from '@opencrane/auth-computers/summary';
import type {
  ComputerSummary, TurnSummary,
} from '@opencrane/auth-computers/models/computer-summary';
import { agentSessionData } from '@opencrane/conversations-turns/agent-session';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';
import { chatWrite, ChatWriteKind } from '@opencrane/conversations-turns/write-priority';
import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import { reportData } from '@opencrane/conversations-reports';
import { maxReportTextLength, reportSchema } from '@opencrane/conversations-reports/schema';
import type { ComputerReport as Report } from '@opencrane/conversations-reports/types';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';
import { computerTurnClosedDataSchema } from '@opencrane/events-computers-turns';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { sharedOnly, TurnExecutionMode, TurnStatus } from '@opencrane/events-conversations-turns/fields';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { sha256Hex } from '@opencrane/events-digest';
import { FileRefusal, FileRefusalKind } from '@opencrane/files/refusals';
import { mustRefuseMemoryReport } from '@opencrane/memory-turn-privacy/reports';
import { readEvents } from '@opencrane/projections/event-range';

import { publishArtifacts } from '../../files/artifacts.ts';
import {
  isAssistantText, reportDigest, reusedSequence, verifyDigest, verifyReportReplay,
} from './report-replay.ts';
import { ReportResult, type ReportContext, type ReportPublication } from './reports.types.ts';

const reportTimeoutMs = 10_000;
const maximumBatchSize = 64;
const emptyText = '';
const privateExitMismatch = 'Private exit report mismatch';
const textField = z.string();
const savedPrivateStart = z.object({
  conversationId: textField,
  computerId: textField,
  executionMode: textField.optional(),
});

/** Allow the bridge to discard withdrawn assistant text while refusing other invalid reports. */
class MemoryReportRejected extends ReportRejected
{
}

/** Allow a command preview only when the Computer reports a command. */
function requireCommandPreviewShape(report: Report): void
{
  if ('preview' in report && report.preview !== undefined
    && report.type !== ComputerReportType.CommandRan) {
    throw new ReportRejected('Command preview report mismatch');
  }
}

/** Keep adjacent text together only when the turn and all other details match. */
export function canCombineReports(
  first: ComputerFrame | undefined,
  next: ComputerFrame,
  textLength: number,
): boolean
{
  const left = reportSchema.parse(first);
  const right = reportSchema.parse(next);
  if (left.type !== ComputerReportType.MessageDelta || right.type !== left.type)
    return false;
  if (left.previousSequence === undefined || right.previousSequence !== left.sequence)
    return false;
  if (right.sequence <= left.sequence || left.text === undefined || right.text === undefined)
    return false;
  if (textLength + right.text.length > maxReportTextLength)
    return false;

  // Include new fields by default so reports with different details cannot silently merge.
  const { sequence: _first, previousSequence: _before, text: _prefix, ...leftIdentity } = left;
  const { sequence: _next, previousSequence: _previous, text: _suffix, ...rightIdentity } = right;
  return isDeepStrictEqual(leftIdentity, rightIdentity);
}

/** Save consecutive pieces of text together and retain a receipt for each piece. */
export async function recordReports<Frame extends ComputerFrame>(store: EventStore,
  context: ReportContext, values: readonly Frame[])
{
  const reports: Report[] = [];
  let text = emptyText;
  for (const value of values) {
    const report = reportSchema.parse(value);
    const previous = reports.at(-1);
    if (previous && !canCombineReports(previous, report, text.length)) {
      throw new ReportRejected('Report batch mismatch');
    }
    if ('text' in report)
      text += report.text ?? emptyText;
    reports.push(report);
  }
  const last = reports.at(-1);
  if (!last || reports.length > maximumBatchSize)
    throw new ReportRejected('Invalid report batch');
  if (reports.length === 1)
    return recordReport(store, context, last);
  const combined = { ...last, text };
  return recordReport(store, context, combined, reports);
}

/** Acknowledge withdrawn Memory output without keeping its text or digest. */
export async function recordBridgeReports<Frame extends ComputerFrame>(store: EventStore,
  context: ReportContext, values: readonly Frame[])
{
  try {
    return await recordReports(store, context, values);
  } catch (error) {
    if (!(error instanceof MemoryReportRejected)) {
      throw error;
    }
    // Consume unavailable output without saving its bytes or a hash of those bytes.
    // Keep malformed status reports and command hashes permanently refused.
    const losses: Report[] = [];
    for (const value of values) {
      const report = reportSchema.parse(value);
      const hasCommandDigest = 'commandDigest' in report && report.commandDigest !== undefined;
      if (!isAssistantText(report.type) || hasCommandDigest)
        throw error;
      const loss: Report = { type: ComputerReportType.OutputLost, sequence: report.sequence,
        previousSequence: report.previousSequence, conversationId: report.conversationId,
        turnId: report.turnId, assistantId: context.assistantId };
      losses.push(loss);
    }
    let result: ReportResult = ReportResult.Duplicate;
    for (const loss of losses) {
      const saved = await recordReport(store, context, loss);
      if (saved === ReportResult.Recorded) {
        result = saved;
      }
    }
    return result;
  }
}

/** Find the last uninterrupted sequence of receipts for an older Computer. */
export async function reportPosition(store: EventStore, silo: string, computerId: string)
{
  const sequences = new Set<number>();
  for await (const { event } of readEvents(store, 1, await store.head())) {
    if (event.silo === silo && event.report?.computerId === computerId) {
      sequences.add(event.report.sequence);
      for (const receipt of event.report.preceding ?? [])
        sequences.add(receipt.sequence);
    }
  }
  let position = 0;
  while (sequences.has(position + 1))
    position++;
  return position;
}

/** Check who requested this turn and confirm the saved event before acknowledging it. */
export async function recordReport<Frame extends ComputerFrame>(store: EventStore,
  context: ReportContext, value: Frame, batch?: Report[],
  deadline = performance.now() + reportTimeoutMs): Promise<ReportResult>
{
  const report = reportSchema.parse(value);
  requireCommandPreviewShape(report);
  if (report.assistantId !== context.assistantId)
    throw new ReportRejected('Assistant mismatch');
  const first = batch?.[0] ?? report;
  let facts = await readChatFacts(store, context.silo, report.conversationId,
    report.turnId, context.computerId, first.sequence, deadline);
  const created = agentSessionData(facts.created);
  const authorId = reportAuthor(report, context.assistantId, created, facts.message);
  requirePrivateExitShape(report);
  await requireAllowedMemoryContent(store, context, report, facts);
  const subject = `conversation-${report.conversationId}`;
  if (facts.reportPosition !== undefined) {
    return verifyRecordedReport(store, context, report, batch, facts.reportPosition);
  }
  const digest = reportDigest(batch?.at(-1) ?? report);
  await requireSharedReportTurn(store, context, report, created, authorId);
  await requirePrivateExitTurn(store, context, report);
  let previousSequence = facts.lastReportSequence;
  let expectedPrevious = first.previousSequence;
  if (expectedPrevious === undefined) {
    previousSequence = await reportPosition(store, context.silo, context.computerId);
    expectedPrevious = report.sequence - 1;
  }
  if (expectedPrevious !== previousSequence)
    throw new ReportRejected('Report sequence gap');
  const checked = { facts, authorId, deadline };
  const publication = await publishReportArtifacts(store, report, context, checked);
  facts = publication.facts;
  deadline = publication.deadline;
  const event = reportEvent(report, context, batch, digest);
  const command: AppendCommand = { expectedSequence: facts.sequence, historyChecked: true, event };
  const append = store.append.bind(store, command);
  const result = await chatWrite(store, subject, ChatWriteKind.Report, append);
  if (result.status === AppendStatus.Conflict && performance.now() < deadline) {
    // Reload after a competing append, including memory evidence. Never repeat an uncertain append.
    return recordReport(store, context, value, batch, deadline);
  }
  if (result.status === AppendStatus.Rejected)
    throw new ReportRejected('Report append rejected');
  if (result.status !== AppendStatus.Appended)
    throw new Error('Report append unavailable');
  const committed = await readEventAt(store, subject, result.sequence, performance.now() + reportTimeoutMs);
  verifyDigest(committed, digest, event.id);
  if (batch) {
    // A concurrent append may save different groups with the same final report.
    // Check every original against its saved receipt before acknowledging the batch.
    await verifyAppendedBatch(store, context, batch, committed!);
  }
  return ReportResult.Recorded;
}

/** Publish files for a completed turn and recheck the chat after the upload. */
async function publishReportArtifacts(store: EventStore, report: Report, context: ReportContext,
  checked: ReportPublication)
{
  const { authorId } = checked;
  let { facts, deadline } = checked;
  if (!('artifacts' in report) || !report.artifacts?.length)
    return { facts, deadline };
  if (report.type !== ComputerReportType.TurnCompleted
    || await mustRefuseMemoryReport(store, context.silo, facts)
    || facts.turnEnded) {
    throw new ReportRejected('Artifact report refused');
  }
  try {
    await publishArtifacts(context, authorId, report.conversationId, report.turnId, report.artifacts);
  } catch (error) {
    if (error instanceof FileRefusal && error.kind === FileRefusalKind.ReusedId) {
      throw new ReportRejected('Artifact publication set changed');
    }
    throw error;
  }
  deadline = performance.now() + reportTimeoutMs;
  facts = await readChatFacts(store, context.silo, report.conversationId,
    report.turnId, context.computerId, report.sequence, deadline);
  return { facts, deadline };
}

/** Check the saved Memory references before any output can reach the event log. */
async function requireAllowedMemoryContent(store: EventStore, context: ReportContext,
  report: Report, facts: ChatFacts)
{
  if (facts.memoryContext === undefined)
    return;
  // Keep shared and routine Memory out of saved text and content hashes, even after closure.
  const hasText = 'text' in report && report.text !== undefined;
  const hasCommandDigest = 'commandDigest' in report && report.commandDigest !== undefined;
  const hasArtifacts = 'artifacts' in report && Boolean(report.artifacts?.length);
  if ((hasText || hasCommandDigest || hasArtifacts)
    && await mustRefuseMemoryReport(store, context.silo, facts)) {
    throw new MemoryReportRejected('Memory-bearing report content refused');
  }
}

/** Refuse any output hidden in a private process exit. */
function requirePrivateExitShape(report: Report)
{
  if (report.type !== ComputerReportType.PrivateExited)
    return;
  const allowed = new Set(['type', 'sequence', 'previousSequence', 'conversationId',
    'turnId', 'assistantId', 'requesterId', 'threadId', 'executionMode']);
  for (const name of Object.keys(report)) {
    if (!allowed.has(name))
      throw new ReportRejected(privateExitMismatch);
  }
  if (report.executionMode !== TurnExecutionMode.Restricted) {
    throw new ReportRejected(privateExitMismatch);
  }
}

/** Check every receipt in case another writer saved different pieces together. */
async function verifyAppendedBatch(store: EventStore, context: ReportContext,
  batch: Report[], committed: StoredEvent)
{
  for (const original of batch) {
    /** Find the original receipt within the saved batch. */
    function matchesSequence(receipt: Pick<Report, 'sequence'>)
    {
      return receipt.sequence === original.sequence;
    }
    const receipt = committed.event.report;
    let saved: StoredEvent | undefined = committed;
    if (receipt?.sequence !== original.sequence && !receipt?.preceding?.some(matchesSequence)) {
      const deadline = performance.now() + reportTimeoutMs;
      const facts = await readChatFacts(store, context.silo, original.conversationId,
        original.turnId, context.computerId, original.sequence, deadline);
      saved = undefined;
      if (facts.reportPosition !== undefined) {
        saved = await readEventAt(store, committed.event.subject, facts.reportPosition, deadline);
      }
    }
    if (!saved)
      throw new ReportRejected(reusedSequence);
    verifyReportReplay(saved, original, reportDigest(original));
  }
}

/** Identify the author of the saved request before trusting a reported requester. */
function reportAuthor(report: Report, assistantId: string,
  created: ReturnType<typeof agentSessionData>, message: ChatFacts['message'])
{
  if (created.assistantId !== assistantId || !message) {
    throw new ReportRejected('Unrequested report');
  }
  validateReportContextClass(report, created);
  if (report.requesterId && message.authorId !== report.requesterId)
    throw new ReportRejected('Requester mismatch');
  return message.authorId;
}

/** Check a replay against the original receipts even if the batch has changed. */
async function verifyRecordedReport(store: EventStore, context: ReportContext,
  report: Report, batch: Report[] | undefined, position: number)
{
  if (batch) {
    // Replay can split a previously saved batch. Check every original digest and position.
    for (const original of batch)
      await recordReport(store, context, original);
    return ReportResult.Duplicate;
  }
  const digest = reportDigest(report);
  const subject = `conversation-${report.conversationId}`;
  const previous = await readEventAt(store, subject, position, performance.now() + reportTimeoutMs);
  if (previous)
    verifyReportReplay(previous, report, digest);
  else verifyDigest(undefined, digest);
  return ReportResult.Duplicate;
}

/** Record the Computer identity and receipts alongside the checked event data. */
function reportEvent(report: Report, context: ReportContext,
  batch: Report[] | undefined, digest: string)
{
  const subject = `conversation-${report.conversationId}`;
  const data = reportData(report, context.assistantId);
  const id = `bridge-${sha256Hex(`${context.computerId}:${report.sequence}`)}`;
  const earlier = batch?.slice(0, -1);
  const preceding = earlier?.map(receiptFor);
  const event = {
    id, commandId: id, type: report.type, silo: context.silo, subject,
    source: EventSource.ComputerBridge,
    principal: { kind: PrincipalKind.Agent, id: context.assistantId },
    time: new Date().toISOString(),
    report: { computerId: context.computerId, sequence: report.sequence, digest,
      ...(preceding ? { preceding } : {}) }, data,
  };
  return event;
}

/** Require the saved start or a matching failure for a refused side conversation. */
async function requireSharedReportTurn(store: EventStore,
  context: Pick<ReportContext, 'silo' | 'assistantId' | 'computerId'>,
  report: Report, created: ReturnType<typeof agentSessionData>,
  requesterId: string)
{
  if (report.type === ComputerReportType.TurnStarted || report.type === ComputerReportType.PrivateExited)
    return;
  if (!('contextKind' in created) || created.contextKind !== sharedChildContext)
    return;
  /** Copy the turn details while the summary still describes the checked position. */
  function take(summary: ComputerSummary)
  {
    const turn = summary.turns.get(report.turnId);
    if (turn)
      return { ...turn };
    return undefined;
  }
  // Check saved admission before saving output. A computer's claim is not proof.
  const subject = `computer-${context.assistantId}`;
  const turn = await readStreamSummary(store, context.silo, subject,
    computerSummary, performance.now() + reportTimeoutMs, take);
  let savedTurn = turn?.firstStart;
  if (!savedTurn) {
    savedTurn = await refusedSharedTurn(store, subject, turn, report.type);
  }
  if (!savedTurn || savedTurn.event.source !== EventSource.Server) {
    throw new ReportRejected('Shared report has no admitted turn');
  }
  verifySharedReportBinding(savedTurn, context, report, requesterId);
}

/** Match the exit to the same Computer even if the start arrives later. */
async function requirePrivateExitTurn(store: EventStore, context: ReportContext, report: Report)
{
  if (report.type !== ComputerReportType.PrivateExited)
    return;
  const subject = `computer-${context.assistantId}`;
  /** Copy the turn details while the summary still describes the checked position. */
  function take(summary: ComputerSummary)
  {
    const turn = summary.turns.get(report.turnId);
    return { start: turn?.firstStart, closeSequence: turn?.firstClose?.sequence,
      closeStatus: turn?.firstClose?.status };
  }
  const saved = await readStreamSummary(store, context.silo, subject,
    computerSummary, performance.now() + reportTimeoutMs, take);
  let start = saved.start;
  if (!start && saved.closeSequence !== undefined) {
    start = await readEventAt(store, subject, saved.closeSequence,
      performance.now() + reportTimeoutMs);
  }
  // An exit can overtake the separate computer start save. The report carries no output.
  if (!start)
    return;
  const data = savedPrivateStart.parse(start?.event.data);
  const admitted = start?.event.type === ComputerTurnEventType.Started
    && data.executionMode === TurnExecutionMode.Restricted;
  const refused = start?.event.type === ComputerTurnEventType.Closed
    && saved.closeStatus === TurnStatus.Failed && !data.executionMode;
  if ((!admitted && !refused) || data.conversationId !== report.conversationId ||
      data.computerId !== context.computerId) {
    throw new ReportRejected('Private exit turn mismatch');
  }
}

// A refusal may precede thread creation. Use the saved close fields for that case.
const turnFields = computerTurnClosedDataSchema.options[0].shape;
const sharedBinding = z.object({
  assistantId: turnFields.assistantId,
  computerId: turnFields.computerId,
  conversationId: turnFields.conversationId,
  turnId: turnFields.turnId,
  requesterId: turnFields.requesterId,
  threadId: turnFields.threadId,
  executionMode: turnFields.executionMode,
  sharingClass: turnFields.sharingClass.unwrap(),
});
const sharedMismatch = 'Shared report turn mismatch';

/** Check the reported turn against the details saved by Server. */
function verifySharedReportBinding(
  savedTurn: StoredEvent,
  context: Pick<ReportContext, 'assistantId' | 'computerId'>,
  report: Report,
  requesterId: string,
): void
{
  const result = readEventFields(savedTurn.event, sharedBinding);
  if (!result.success)
    throw new ReportRejected(sharedMismatch);

  const saved = result.data;
  const started = savedTurn.event.type === ComputerTurnEventType.Started;
  if (started && (saved.executionMode !== TurnExecutionMode.Restricted || saved.threadId === undefined))
    throw new ReportRejected(sharedMismatch);

  const threadId = 'threadId' in report ? report.threadId : undefined;
  if (saved.computerId !== context.computerId || saved.assistantId !== context.assistantId ||
      saved.conversationId !== report.conversationId || saved.turnId !== report.turnId ||
      saved.requesterId !== requesterId || saved.threadId !== threadId)
    throw new ReportRejected(sharedMismatch);
}

/** Find the saved refusal that permits a final failure report. */
async function refusedSharedTurn(store: EventStore, subject: string,
  turn: TurnSummary | undefined, reportType: string)
{
  if (reportType !== ComputerReportType.TurnFailed || !turn || turn.hasStart
    || turn.firstClose?.status !== TurnStatus.Failed)
    return undefined;
  // Accept only the terminal reply to a saved refusal; it grants no execution or output access.
  const closed = await readEventAt(store, subject, turn.firstClose.sequence,
    performance.now() + reportTimeoutMs);
  if (closed?.event.type !== ComputerTurnEventType.Closed)
    return undefined;
  return closed;
}

/** Prevent a report from switching between private and shared history. */
function validateReportContextClass(report: Report,
  created: ReturnType<typeof agentSessionData>)
{
  const sharedChild = 'contextKind' in created && created.contextKind === sharedChildContext;
  const sharingClass = 'sharingClass' in report ? report.sharingClass : undefined;
  if (report.type !== ComputerReportType.TurnStarted) {
    if (sharingClass !== undefined)
      throw new ReportRejected('Context class is only valid on a turn start');
    return;
  }
  const expectedClass = sharedChild ? sharedOnly : undefined;
  if (sharingClass !== expectedClass
    || (sharedChild && report.executionMode !== TurnExecutionMode.Restricted)) {
    throw new ReportRejected('Turn context class mismatch');
  }
}

/** Require a chat with an assistant before accepting Computer reports. */
export function agentSession(rows: StoredEvent[])
{
  /** Find the event that fixes the conversation type. */
  function isCreated(row: StoredEvent)
  {
    return row.event.type === ConversationEventType.Created;
  }
  return agentSessionData(rows.find(isCreated)?.event.data);
}

/** Preserve the identity of an earlier piece when saving a combined message. */
function receiptFor(report: Report)
{
  return { sequence: report.sequence, digest: reportDigest(report) };
}

/** Translate a report into the corresponding turn status. */
export function turnStatus(type: string)
{
  if (type === ComputerReportType.TurnStarted) {
    return TurnStatus.Started;
  }
  if (type === ComputerReportType.TurnCompleted) {
    return TurnStatus.Completed;
  }
  return TurnStatus.Failed;
}
