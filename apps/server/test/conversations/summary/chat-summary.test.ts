/** @file Check which saved messages and Computer reports the Server can safely replay. */
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import type { z } from 'zod';
import { afterEach, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { agentCommandRanDataSchema }
  from '@opencrane/events-conversations-activity/command-activity';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import { wireSubject, type StoredEvent, type AppendCommand } from '@opencrane/event-store/contract';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { countReads, event as fixtureEvent, expectNoWholeReads,
  natsFixture } from '@opencrane/event-store/testing';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import type { chatInput } from '@opencrane/conversations-commands';
import { readChatCommandFacts, readChatFacts } from '@opencrane/conversations/chat-summary';
import { chatDisplayData } from '@opencrane/conversations/display';

import { recordReport, recordReports, reportPosition } from '../../../src/chat/reports/reports.ts';
import {
  AccessCase, AssistantKind, Execution, MessageField, SessionContext, SharedEvent, WorkStatus,
} from '../examples.ts';

const ReadBack = {
  Missing: 'missing',
  Different: 'different',
} as const;
const ConcurrentWrite = {
  Report: 'report',
  Turn: 'turn',
} as const;
const BatchChange = {
  Earlier: 'earlier',
  Later: 'later',
  Reordered: 'reordered',
} as const;
const UserCommand = {
  Message: 'message',
  Stop: 'stop',
} as const;
const SavedText = {
  Partial: 'piece 1 piece 2 piece 3 ',
  Complete: 'piece 1 piece 2 piece 3 piece 4 ',
} as const;
const RecallResult = {
  Prepared: 'prepared',
  NoOmissions: 'none',
} as const;
const infectedUpload = 'infected';

let nats: Awaited<ReturnType<typeof natsFixture>>;
const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
const subject = 'conversation-chat';
const report = { conversationId: 'chat', turnId: 'message', assistantId: 'assistant',
  requesterId: 'alice', type: SharedEvent.MessageDelta, messageId: 'reply', text: 'Hello' };

async function close()
{
  vi.restoreAllMocks();
  await nats?.close();
}
afterEach(close);

function event(id: string, type: string, data: EventPayload): EventEnvelope
{
  const base = fixtureEvent(id, subject, type);
  return { ...base, data };
}
async function setup()
{
  nats = await natsFixture();

  const joined = fixtureEvent('joined', 'member-alice', SharedEvent.MemberJoined);
  joined.data = { ...joined.data, memberId: 'alice' };
  await nats.seed([joined,
    event('created', 'conversation.created', {
      conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice', mode: SessionContext.Agent,
    }),
    event('message', SharedEvent.MessagePosted, { conversationId: 'chat', authorId: 'alice',
      authorKind: MessageField.Human, contentType: MessageField.Text, ...({ utterance: 'Hello' }) }),
  ]);
}
async function record(sequence: number, previousSequence: number)
{
  return recordReport(nats.store, context, { ...report, sequence, previousSequence });
}
async function warmReportReadsOnlyNewRows()
{
  await setup();
  const events: EventEnvelope[] = [];
  for (let sequence = 1; sequence <= 498; sequence++) {
    const base = event(`output-${sequence}`, SharedEvent.OutputLost, {
      conversationId: 'chat', turnId: 'message',
    });
    const report = { computerId: 'computer', sequence, digest: 'a'.repeat(64) };
    const saved = { ...base, report };
    events.push(saved);
  }
  await nats.seed(events);
  await record(499, 498);
  const reads = countReads(nats.store);
  const append = vi.spyOn(nats.store, 'append');
  assert.equal(await record(500, 499), 'recorded');
  expectNoWholeReads(reads.calls);
  let rows = 0;
  for (const call of reads.calls) {
    if (call.subject === subject)
      rows += call.rows;
  }
  const rowsCheck = expect(rows);
  rowsCheck.toBeLessThanOrEqual(3);
  const appendCheck = expect(append);
  appendCheck.toHaveBeenCalledWith(expect.objectContaining({ historyChecked: true }));
}
it('records a warm report on a 500-event chat with at most three rows and no whole reads',
  warmReportReadsOnlyNewRows);

async function reportReplayMakesNoAppend()
{
  await setup();
  const append = vi.spyOn(nats.store, 'append');
  assert.equal(await record(1, 0), 'recorded');
  const appendCheck = expect(append);
  appendCheck.toHaveBeenCalledWith(expect.objectContaining({ historyChecked: true }));
  append.mockClear();
  assert.equal(await record(1, 0), 'duplicate');
  const replayAppendCheck = expect(append);
  replayAppendCheck.not.toHaveBeenCalled();
  const rows = await chatHistory(nats.store, 'test', 'chat');
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(3);
}
it('checks report repeats before an append that opts into historyChecked', reportReplayMakesNoAppend);

async function savesMaskedPreview()
{
  await setup();
  const preview = 'rg ••• •••';
  const command = { sequence: 1, previousSequence: 0, conversationId: 'chat',
    turnId: 'message', assistantId: 'assistant', type: SharedEvent.CommandRan,
    commandDigest: 'a'.repeat(64), exitCode: 0, activityLabel: 'Searched files', preview };
  assert.equal(await recordReport(nats.store, context, command), 'recorded');
  const history = await chatHistory(nats.store, 'test', 'chat');
  function isCommand(row: StoredEvent)
  {
    return row.event.type === SharedEvent.CommandRan;
  }
  const saved = history.find(isCommand);
  const savedCheck = expect(saved);
  savedCheck.toBeDefined();
  const data = agentCommandRanDataSchema.parse(saved?.event.data);
  const dataViewCheck = expect(data.view);
  dataViewCheck.toEqual({ preview });
  const display = chatDisplayData(SharedEvent.CommandRan, data);
  const displayCheck = expect(display);
  displayCheck.toMatchObject({ preview });
  displayCheck.not.toHaveProperty('view');
  const { preview: _preview, ...journalReplay } = command;
  assert.equal(await recordReport(nats.store, context, journalReplay), 'duplicate');
}
it('stores the masked command as a readable preview', savesMaskedPreview);

async function recordsLargePreview()
{
  await setup();
  const preview = `echo ${'••• '.repeat(4_000)}…`;
  const previewLengthCheck = expect(preview.length);
  previewLengthCheck.toBeLessThanOrEqual(16_384);
  const previewCheck = expect(preview);
  previewCheck.toMatch(/^echo (?:••• )+…$/u);
  const command = { sequence: 1, previousSequence: 0, conversationId: 'chat',
    turnId: 'message', assistantId: 'assistant', type: SharedEvent.CommandRan,
    commandDigest: 'a'.repeat(64), exitCode: 0, activityLabel: 'Ran a command',
    preview };
  assert.equal(await recordReport(nats.store, context, command), 'recorded');
  assert.equal(await recordReport(nats.store, context, command), 'duplicate');
}
it('accepts a large masked preview and records it as a redacted view', recordsLargePreview);

async function refusesUnexpectedPreview()
{
  await setup();
  const reportCheck = expect(recordReport(nats.store, context, {
    ...report, sequence: 1, previousSequence: 0, preview: 'rg ••• •••',
  }));
  await reportCheck.rejects.toThrow('Command preview report mismatch');
}
it('refuses a command preview on a different report kind', refusesUnexpectedPreview);

async function refusesAClaimedSharedClassOnAPrivateSession()
{
  await setup();
  const forged = {
    sequence: 1,
    previousSequence: 0,
    conversationId: 'chat',
    turnId: 'message',
    assistantId: 'assistant',
    requesterId: 'alice',
    threadId: 'private-thread',
    executionMode: Execution.Restricted,
    sharingClass: 'shared_only',
    type: SharedEvent.TurnStarted,
  };
  const reportCheck = expect(recordReport(nats.store, context, forged));
  await reportCheck
    .rejects.toThrow('Turn context class mismatch');
  const rows = await chatHistory(nats.store, 'test', 'chat');
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(2);
}
it('refuses a forged shared context class on a private session',
  refusesAClaimedSharedClassOnAPrivateSession);

async function seedAssistant()
{
  await nats.seed([
    { ...event('assistant', 'assistant.created', {
      assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal,
    }), subject: 'assistant-assistant' },
    { ...event('ready', 'computer.ready', {
      assistantId: 'assistant', computerId: 'computer', generation: 1,
    }), subject: 'computer-assistant' },
    { ...event('budget', 'budget.ceiling_set', {
      scope: AccessCase.Global, dailyCeilingCents: 2000, ceilingCents: 20000,
      setBy: 'alice', defaultPayingGroupId: 'personal',
    }), subject: 'budget-test' },
  ]);
}
const start = { conversationId: 'chat', turnId: 'message', threadId: 'thread',
  status: WorkStatus.Started };
async function turnReplayMakesNoAppend()
{
  await setup();
  await seedAssistant();
  const append = vi.spyOn(nats.store, 'append');
  const first = await turnCommand(nats.store, context, start);
  const firstCommand = append.mock.calls[0]?.[0];
  append.mockClear();
  const turnCheck = expect(await turnCommand(nats.store, context, { ...start, replay: true }));
  turnCheck.toEqual(first);
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  const firstCommandCheck = expect(firstCommand);
  firstCommandCheck.toMatchObject({ historyChecked: true });
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream('computer-assistant')) rows.push(row);
  function isStart(row: (typeof rows)[number])
  {
    return row.event.type === SharedEvent.ComputerStarted;
  }
  const startedTurnsCheck = expect(rows.filter(isStart));
  startedTurnsCheck.toHaveLength(1);
  await turnCommand(nats.store, context, { ...start, status: WorkStatus.Completed });
  append.mockClear();
  assert.equal(await turnCommand(nats.store, context, { ...start, status: WorkStatus.Completed }), undefined);
  const replayAppendCheck = expect(append);
  replayAppendCheck.not.toHaveBeenCalled();
}
it('checks turn repeats before an append that opts into historyChecked', turnReplayMakesNoAppend);

async function warmTurnReadsOnlyNewChatRows()
{
  await setup();
  await seedAssistant();
  const events: EventEnvelope[] = [];
  for (let index = 0; index < 498; index++) {
    events.push(event(`lost-${index}`, SharedEvent.OutputLost, {
      conversationId: 'chat', turnId: 'message',
    }));
  }
  await nats.seed(events);
  await record(1, 0);
  const reads = countReads(nats.store);
  await turnCommand(nats.store, context, start);
  await turnCommand(nats.store, context, { ...start, replay: true });
  await turnCommand(nats.store, context, { ...start, status: WorkStatus.Completed });
  function isConversationRead(call: (typeof reads.calls)[number])
  {
    return call.subject === subject;
  }
  const chatReads = reads.calls.filter(isConversationRead);
  expectNoWholeReads(chatReads);
  let rows = 0;
  for (const call of chatReads) rows += call.rows;
  const rowsCheck = expect(rows);
  rowsCheck.toBeLessThanOrEqual(1);
}
it('starts, replays and closes a turn without rereading a warm 500-event chat',
  warmTurnReadsOnlyNewChatRows);

async function keepsReplayAndGapRules()
{
  await setup();
  assert.equal(await record(1, 0), 'recorded');
  const append = vi.spyOn(nats.store, 'append');
  const lost = { ...report, sequence: 1, previousSequence: 0, type: SharedEvent.OutputLost };
  assert.equal(await recordReport(nats.store, context, lost), 'duplicate');
  const reportCheck = expect(recordReport(nats.store, context, {
    ...report, sequence: 1, previousSequence: 0, text: 'Changed',
  }));
  await reportCheck.rejects.toThrow('Report sequence reused');
  const secondReportCheck = expect(record(2, 0));
  await secondReportCheck.rejects.toThrow('Report sequence gap');
  const lateReportCheck = expect(recordReport(nats.store, context, {
    ...report, sequence: 2, previousSequence: 1, requesterId: 'bob',
  }));
  await lateReportCheck.rejects.toThrow('Requester mismatch');
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  assert.equal(await recordReport(nats.store, context, {
    ...report, sequence: 2,
  }), 'recorded');
}
it('keeps lost-output replay, reused-sequence, gap, requester and old-journal rules',
  keepsReplayAndGapRules);

async function picksUpPostsAndClosure()
{
  await setup();
  await seedAssistant();
  await record(1, 0);
  await nats.seed([event('new-message', SharedEvent.MessagePosted, {
    conversationId: 'chat', authorId: 'bob', authorKind: MessageField.Human, contentType: MessageField.Text,
    ...({ utterance: 'New request' }),
  })]);
  const next = { ...report, turnId: 'new-message', requesterId: 'bob',
    sequence: 2, previousSequence: 1 };
  assert.equal(await recordReport(nats.store, context, next), 'recorded');
  await recordReport(nats.store, context, {
    ...next, sequence: 3, previousSequence: 2, type: SharedEvent.TurnCompleted,
  });
  const nextStart = { ...start, turnId: 'new-message' };
  const turnCheck = expect(turnCommand(nats.store, context, nextStart));
  await turnCheck.rejects.toThrow('Turn is closed');
  assert.equal(await turnCommand(nats.store, context, { ...nextStart, replay: true }), undefined);
}
it('picks up a user post between reports and refuses a start after its final report',
  picksUpPostsAndClosure);

async function refusesIncorrectReportReadBack(position: typeof ReadBack[keyof typeof ReadBack])
{
  await setup();
  const value = { ...report, sequence: 1, previousSequence: 0 };
  const append = nats.store.append.bind(nats.store);
  async function wrongPosition(command: AppendCommand)
  {
    const result = await append(command);
    if (result.status !== WorkStatus.Appended)
      return result;
    if (position === ReadBack.Missing)
      return { ...result, sequence: result.sequence + 1 };
    const saved = await readEventAt(nats.store, subject, result.sequence, Infinity);
    if (!saved)
      throw new Error('Missing fixture report');
    const other = { ...saved.event, id: 'other-report', commandId: 'other-report' };
    await nats.seed([other]);
    return { ...result, sequence: await nats.store.head(subject) };
  }
  const write = vi.spyOn(nats.store, 'append');
  write.mockImplementation(wrongPosition);
  const reportCheck = expect(recordReport(nats.store, context, value));
  await reportCheck.rejects.toThrow(
    'Report sequence reused');
}
const invalidReadBack = it.each([ReadBack.Missing, ReadBack.Different] as const);
invalidReadBack(
  'refuses a %s event at the report append position with the existing error',
  refusesIncorrectReportReadBack);

async function keepsConditionalAppend(operation: typeof ConcurrentWrite[keyof typeof ConcurrentWrite])
{
  await setup();
  await seedAssistant();
  const append = nats.store.append.bind(nats.store);
  async function writeAfterHistory(command: AppendCommand)
  {
    let concurrent = event('concurrent', SharedEvent.OutputLost, {
      conversationId: 'chat', turnId: 'message',
    });
    if (operation === ConcurrentWrite.Turn) {
      concurrent = { ...event('concurrent', 'computer.suspended', {
        assistantId: 'assistant', computerId: 'computer',
      }), subject: 'computer-assistant' };
    }
    await nats.seed([concurrent]);
    return append(command);
  }
  const writes = vi.spyOn(nats.store, 'append');
  writes.mockImplementationOnce(writeAfterHistory);
  if (operation === ConcurrentWrite.Report) {
    assert.equal(await record(1, 0), 'recorded');
    const writesCheck = expect(writes);
    writesCheck.toHaveBeenCalledTimes(2);
    const first = writes.mock.calls[0]![0];
    const retry = writes.mock.calls[1]![0];
    const retryExpectedSequenceCheck = expect(retry.expectedSequence);
    retryExpectedSequenceCheck.toBeGreaterThan(first.expectedSequence);
    assert.equal(retry.historyChecked, true);
    const concurrent = await readEventAt(nats.store, subject, retry.expectedSequence, Infinity);
    assert.equal(concurrent?.event.id, 'concurrent');
    assert.equal(await record(1, 0), 'duplicate');
    const replayedWritesCheck = expect(writes);
    replayedWritesCheck.toHaveBeenCalledTimes(2);
  } else {
    const turnCheck = expect(turnCommand(nats.store, context, start));
    await turnCheck.rejects.toThrow(
      'Turn append conflict or unavailable');
  }
}
const conditionalAppends = it.each([ConcurrentWrite.Report, ConcurrentWrite.Turn] as const);
conditionalAppends(
  'keeps the conditional append when another writer changes the %s stream', keepsConditionalAppend);

async function keepsSecondComputerStarts()
{
  await setup();
  await seedAssistant();
  const first = await turnCommand(nats.store, context, start);
  const secondContext = { ...context, computerId: 'second-computer' };
  const append = vi.spyOn(nats.store, 'append');
  const turnCheck = expect(await turnCommand(nats.store, secondContext, start));
  turnCheck.toEqual(first);
  const appendCheck = expect(append);
  appendCheck.toHaveBeenCalledTimes(1);
  append.mockClear();
  const replayedTurnCheck = expect(await turnCommand(nats.store, secondContext, { ...start, replay: true }));
  replayedTurnCheck.toEqual(first);
  const replayAppendCheck = expect(append);
  replayAppendCheck.not.toHaveBeenCalled();
  const starts: StoredEvent[] = [];
  for await (const row of nats.store.readStream('computer-assistant')) {
    if (row.event.type === SharedEvent.ComputerStarted)
      starts.push(row);
  }
  const startsCheck = expect(starts);
  startsCheck.toHaveLength(2);
}
it('keeps a second computer start and checks that computer\'s own repeat', keepsSecondComputerStarts);

function originalReport(sequence: number, text = `piece ${sequence} `)
{
  return { ...report, sequence, previousSequence: sequence - 1, text };
}
async function checksRegroupedReplay(partlySaved: boolean)
{
  await setup();
  const originals = [originalReport(1), originalReport(2), originalReport(3),
    originalReport(4)];
  await recordReports(nats.store, context, originals.slice(0, 2));
  if (!partlySaved)
    await recordReports(nats.store, context, originals.slice(2));
  const append = vi.spyOn(nats.store, 'append');
  assert.equal(await recordReports(nats.store, context, originals.slice(1, 3)), 'duplicate');
  const appendCheck = expect(append);
  appendCheck.toHaveBeenCalledTimes(partlySaved ? 1 : 0);
  assert.equal(await reportPosition(nats.store, 'test', 'computer'), partlySaved ? 3 : 4);
  const rows = await chatHistory(nats.store, 'test', 'chat');
  let text = '';
  for (const row of rows) {
    if (row.event.type === SharedEvent.MessageDelta) {
      text += conversationUtteranceSchema.parse(row.event.data);
    }
  }
  assert.equal(text, partlySaved ? SavedText.Partial : SavedText.Complete);
}
const regroupedBatches = it.each([false, true]);
regroupedBatches('checks every regrouped original (partly saved %s)',
  checksRegroupedReplay);

async function refusesChangedBatchOriginal(change: typeof BatchChange[keyof typeof BatchChange])
{
  await setup();
  const originals = [originalReport(1), originalReport(2), originalReport(3)];
  await recordReports(nats.store, context, originals);
  const submitted = [...originals];
  if (change === BatchChange.Earlier)
    submitted[0] = originalReport(1, 'changed');
  if (change === BatchChange.Later)
    submitted[1] = originalReport(2, 'changed');
  if (change === BatchChange.Reordered) {
    submitted[0] = originalReport(1, originals[1]!.text);
    submitted[1] = originalReport(2, originals[0]!.text);
  }
  const append = vi.spyOn(nats.store, 'append');
  const submittedBatchCheck = expect(recordReports(nats.store, context, submitted));
  await submittedBatchCheck
    .rejects.toThrow('Report sequence reused');
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
}
const changedOriginals = it.each([BatchChange.Earlier, BatchChange.Later, BatchChange.Reordered] as const);
changedOriginals(
  'refuses a replay with a changed %s original and an unchanged final report',
  refusesChangedBatchOriginal);
async function savesStopWithoutRereadingStreamedReports()
{
  await setup();
  const events: EventEnvelope[] = [];
  for (let sequence = 1; sequence <= 200; sequence++) {
    const base = event(`piece-${sequence}`, SharedEvent.OutputLost, {
      conversationId: 'chat', turnId: 'message',
    });
    const report = { computerId: 'computer', sequence, digest: 'a'.repeat(64) };
    const saved = { ...base, report };
    events.push(saved);
  }
  await nats.seed(events);
  await record(201, 200);
  const read = nats.store.readStream.bind(nats.store);
  async function* delayedRows(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      if (args[0] === subject)
        await delay(12);
      yield row;
    }
  }
  const streamSpy = vi.spyOn(nats.store, 'readStream');
  streamSpy.mockImplementation(delayedRows);
  const startedAt = performance.now();
  const input = { id: 'stop', conversationId: 'chat', stopTurnId: 'message' };
  const commandContext = { silo: 'test', memberId: 'admin' };
  const saved = await chatCommand(nats.store, commandContext, input);
  assert.equal(saved.status, 'appended');
  const elapsedTimeCheck = expect(performance.now() - startedAt);
  elapsedTimeCheck.toBeLessThan(2000);
  const messageResultCheck = expect(await chatCommand(nats.store, commandContext, input));
  messageResultCheck.toEqual(saved);
}
it('saves Stop within two seconds without rereading an already consumed reply',
  savesStopWithoutRereadingStreamedReports);

async function keepsChatCommandsSeparateFromInvalidMemoryEvidence()
{
  await setup();
  const completed = event('completed', SharedEvent.TurnCompleted, {
    conversationId: 'chat', turnId: 'message',
  });
  const lateMemory = event('late-memory', 'agent.memory_context_recorded', {
    conversationId: 'chat', turnId: 'message', requesterId: 'alice', assistantId: 'assistant',
    computerId: 'computer', generation: 1, threadId: 'thread', inputGeneration: 'context',
    action: RecallResult.Prepared, delivery: null, callDigest: null, dispatchDigest: null,
    additions: [], scopePositions: [], projectionGeneration: 'projection', byteCount: 0,
    hasOmissions: false, reason: RecallResult.NoOmissions,
  });
  lateMemory.source = 'opencrane-server';
  lateMemory.principal = { kind: MessageField.System, id: 'server' };
  lateMemory.correlation = {};
  await nats.seed([completed, lateMemory]);
  const commandContext = { silo: 'test', memberId: 'admin' };
  const input = { id: 'next-message', conversationId: 'chat', text: 'Another request' };
  const saved = await chatCommand(nats.store, commandContext, input);
  assert.equal(saved.status, 'appended');
  const stop = { id: 'next-stop', conversationId: 'chat', stopTurnId: 'next-message' };
  const stopped = await chatCommand(nats.store, commandContext, stop);
  assert.equal(stopped.status, 'appended');
  const reading = readChatFacts(nats.store, 'test', 'chat', 'message');
  const readingCheck = expect(reading);
  await readingCheck.rejects.toThrow('Memory evidence arrived after the turn closed');
}
it('allows chat and Stop commands while strict memory reads still reject late evidence',
  keepsChatCommandsSeparateFromInvalidMemoryEvidence);

async function bindsOnlyCleanOwnUploadsToTheMessage()
{
  await setup();
  const upload = { conversationId: 'chat', fileId: 'clean-file', uploadedBy: 'admin',
    name: 'notes.txt', size: 5, mime: 'text/plain', sha256: 'a'.repeat(64),
    objectKey: 'test/chat/clean-file' };
  const anotherPerson = { ...upload, fileId: 'foreign-file', uploadedBy: 'alice' };
  const anotherConversation = { ...upload, fileId: 'other-chat-file',
    conversationId: 'other-chat' };
  const assistantFile = { ...upload, fileId: 'assistant-file', turnId: 'message' };
  const screenshot = { ...upload, fileId: 'screen-file', screenshot: {
    computerId: 'computer', generation: 1, capturedAt: '2026-11-09T10:00:00Z',
    width: 1280, height: 720,
  } };
  const rejected = { conversationId: 'chat', fileId: 'rejected-file',
    uploadedBy: 'admin', name: 'notes.txt', size: 5, sha256: 'a'.repeat(64),
    reason: infectedUpload };
  await nats.seed([event('uploaded', 'file.uploaded', upload),
    event('foreign-upload', 'file.uploaded', anotherPerson),
    event('other-chat-upload', 'file.uploaded', anotherConversation),
    event('assistant-upload', 'file.uploaded', assistantFile),
    event('screen-upload', 'file.uploaded', screenshot),
    event('rejected-upload', 'file.rejected', rejected)]);
  const commandContext = { silo: 'test', memberId: 'admin' };
  const input = { id: 'files-only', conversationId: 'chat', text: '',
    attachmentIds: ['clean-file'] };
  const saved = await chatCommand(nats.store, commandContext, input);
  assert.equal(saved.status, 'appended');
  const rows = await chatHistory(nats.store, 'test', 'chat');
  function wasPosted(row: StoredEvent)
  {
    return row.event.id === input.id;
  }
  const posted = rows.find(wasPosted);
  const postedEventDataCheck = expect(posted?.event.data);
  postedEventDataCheck.toMatchObject({ attachmentIds: ['clean-file'] });
  const messageResultCheck = expect(await chatCommand(nats.store, commandContext, input));
  messageResultCheck.toEqual(saved);
  const changed = { ...input, attachmentIds: ['other-file'] };
  const changedFileCheck = expect(chatCommand(nats.store, commandContext, changed));
  await changedFileCheck
    .rejects.toThrow('Id reused');
  const missingFileCheck = expect(chatCommand(nats.store, commandContext, {
    id: 'foreign-file', conversationId: 'chat', text: '', attachmentIds: ['missing'],
  }));
  await missingFileCheck.rejects.toThrow('Attachment unavailable');
  for (const fileId of ['foreign-file', 'rejected-file', 'other-chat-file',
    'assistant-file', 'screen-file']) {
    const refused = { id: `refused-${fileId}`, conversationId: 'chat', text: '',
      attachmentIds: [fileId] };
    const refusedFileCheck = expect(chatCommand(nats.store, commandContext, refused));
    await refusedFileCheck
      .rejects.toThrow('Attachment unavailable');
  }
  const duplicated = { id: 'duplicate-files', conversationId: 'chat', text: '',
    attachmentIds: ['clean-file', 'clean-file'] };
  const duplicateFileCheck = expect(chatCommand(nats.store, commandContext, duplicated));
  await duplicateFileCheck
    .rejects.toThrow('Duplicate attachment');
  const empty = { id: 'empty-message', conversationId: 'chat', text: '' };
  const emptyMessageCheck = expect(chatCommand(nats.store, commandContext, empty));
  await emptyMessageCheck
    .rejects.toThrow();
  const finalRows = await chatHistory(nats.store, 'test', 'chat');
  function isMessage(row: StoredEvent)
  {
    return row.event.type === SharedEvent.MessagePosted;
  }
  const messages = finalRows.filter(isMessage);
  const messagesCheck = expect(messages);
  messagesCheck.toHaveLength(2);
}
it('saves files-only messages with their clean own upload ids and checks retries',
  bindsOnlyCleanOwnUploadsToTheMessage);

async function refusesAnOldReportId(operation: typeof UserCommand[keyof typeof UserCommand], warm: boolean)
{
  await setup();
  const oldReport = event('old-report', SharedEvent.OutputLost, {
    conversationId: 'chat', turnId: 'message',
  });
  // Publish without a broker duplicate entry, as after the duplicate window expires.
  await nats.connection.request(wireSubject(subject), JSON.stringify(oldReport));
  if (warm)
    await readChatFacts(nats.store, 'test', 'chat', 'message');
  const before = await chatHistory(nats.store, 'test', 'chat');
  const commandContext = { silo: 'test', memberId: 'admin' };
  let input: z.input<typeof chatInput>;
  if (operation === UserCommand.Stop) {
    input = { id: oldReport.id, conversationId: 'chat', stopTurnId: 'message' };
  } else {
    input = { id: oldReport.id, conversationId: 'chat', text: 'Next request' };
  }
  const messageResultCheck = expect(chatCommand(nats.store, commandContext, input));
  await messageResultCheck.rejects.toThrow('Id reused');
  const unchangedHistoryCheck = expect(await chatHistory(nats.store, 'test', 'chat'));
  unchangedHistoryCheck.toEqual(before);
}
const coldCommands = it.each([UserCommand.Message, UserCommand.Stop] as const);
coldCommands(
  'refuses a %s reusing an old report id with a cold summary',
  refusesAnOldReportIdWithColdSummary);
async function refusesAnOldReportIdWithColdSummary(operation: typeof UserCommand[keyof typeof UserCommand])
{
  await refusesAnOldReportId(operation, false);
}
const warmCommands = it.each([UserCommand.Message, UserCommand.Stop] as const);
warmCommands(
  'refuses a %s reusing an old report id with a warm summary',
  refusesAnOldReportIdWithWarmSummary);
async function refusesAnOldReportIdWithWarmSummary(operation: typeof UserCommand[keyof typeof UserCommand])
{
  await refusesAnOldReportId(operation, true);
}

async function keepsTheFirstCommandPosition()
{
  await setup();
  const original = await readChatCommandFacts(nats.store, 'test', 'chat', 'message');
  const repeated = event('message', SharedEvent.MessagePosted, {
    conversationId: 'chat', authorId: 'admin', authorKind: MessageField.Human, contentType: MessageField.Text,
    ...({ utterance: 'Changed request' }),
  });
  await nats.connection.request(wireSubject(subject), JSON.stringify(repeated));
  const warm = await readChatCommandFacts(nats.store, 'test', 'chat', 'message');
  const warmSequenceCheck = expect(warm.sequence);
  warmSequenceCheck.toBeGreaterThan(original.sequence);
  assert.equal(warm.position, original.position);
  const cold = await readChatCommandFacts(nats.reader, 'test', 'chat', 'message');
  assert.equal(cold.position, original.position);
}
it('keeps the first command position when stored history repeats its id',
  keepsTheFirstCommandPosition);
