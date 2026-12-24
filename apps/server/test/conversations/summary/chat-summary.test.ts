import type { z } from 'zod';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { agentCommandRanDataSchema } from '@opencrane/events';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { setTimeout as delay } from 'node:timers/promises';

import { afterEach, expect, it, vi } from 'vitest';
import { readEventAt, wireSubject, type StoredEvent, type AppendCommand } from '@opencrane/event-store';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { countReads, event as fixtureEvent, expectNoWholeReads,
  natsFixture } from '@opencrane/event-store/testing';

import { recordReport, recordReports, reportPosition } from '../../../src/chat/reports.ts';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { chatCommand, chatHistory, type chatInput } from '@opencrane/conversations/commands';
import { readChatCommandFacts, readChatFacts } from '@opencrane/conversations/chat-summary';
import { chatDisplayData } from '@opencrane/conversations';

let nats: Awaited<ReturnType<typeof natsFixture>>;
const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
const subject = 'conversation-chat';
const report = { conversationId: 'chat', turnId: 'message', assistantId: 'assistant',
  requesterId: 'alice', type: 'agent.message_delta', messageId: 'reply', text: 'Hello' };

async function close() {
  vi.restoreAllMocks();
  await nats?.close();
}
afterEach(close);

function event(id: string, type: string, data: EventPayload): EventEnvelope {
  const base = fixtureEvent(id, subject, type);
  return { ...base, data };
}
async function setup() {
  nats = await natsFixture();

  const joined = fixtureEvent('joined', 'member-alice', 'member.joined');
  joined.data = { ...joined.data, memberId: 'alice' };
  await nats.seed([joined,
    event('created', 'conversation.created', {
      conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice', mode: 'agent_session',
    }),
    event('message', 'message.posted', { conversationId: 'chat', authorId: 'alice',
      authorKind: 'human', contentType: 'text', ...({ utterance: 'Hello' }) }),
  ]);
}
async function record(sequence: number, previousSequence: number) {
  return recordReport(nats.store, context, { ...report, sequence, previousSequence });
}
async function warmReportReadsOnlyNewRows() {
  await setup();
  const events: EventEnvelope[] = [];
  for (let sequence = 1; sequence <= 498; sequence++) {
    const base = event(`output-${sequence}`, 'agent.output_lost', {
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
  expect(await record(500, 499)).toBe('recorded');
  expectNoWholeReads(reads.calls);
  let rows = 0;
  for (const call of reads.calls) {
    if (call.subject === subject) rows += call.rows;
  }
  expect(rows).toBeLessThanOrEqual(3);
  expect(append).toHaveBeenCalledWith(expect.objectContaining({ historyChecked: true }));
}
it('records a warm report on a 500-event chat with at most three rows and no whole reads',
  warmReportReadsOnlyNewRows);

async function reportReplayMakesNoAppend() {
  await setup();
  const append = vi.spyOn(nats.store, 'append');
  expect(await record(1, 0)).toBe('recorded');
  expect(append).toHaveBeenCalledWith(expect.objectContaining({ historyChecked: true }));
  append.mockClear();
  expect(await record(1, 0)).toBe('duplicate');
  expect(append).not.toHaveBeenCalled();
  const rows = await chatHistory(nats.store, 'test', 'chat');
  expect(rows).toHaveLength(3);
}
it('checks report repeats before an append that opts into historyChecked', reportReplayMakesNoAppend);

it('stores the masked command as a readable preview', async () => {
  await setup();
  const preview = 'rg ••• •••';
  const command = { sequence: 1, previousSequence: 0, conversationId: 'chat',
    turnId: 'message', assistantId: 'assistant', type: 'agent.command_ran',
    commandDigest: 'a'.repeat(64), exitCode: 0, activityLabel: 'Searched files', preview };
  expect(await recordReport(nats.store, context, command)).toBe('recorded');
  const history = await chatHistory(nats.store, 'test', 'chat');
  const saved = history.find(row => row.event.type === 'agent.command_ran');
  expect(saved).toBeDefined();
  const data = agentCommandRanDataSchema.parse(saved?.event.data);
  expect(data.view).toEqual({ preview });
  const display = chatDisplayData('agent.command_ran', data);
  expect(display).toMatchObject({ preview });
  expect(display).not.toHaveProperty('view');
  const { preview: _preview, ...journalReplay } = command;
  expect(await recordReport(nats.store, context, journalReplay)).toBe('duplicate');
});

it('accepts a large masked preview and records it as a redacted view', async () => {
  await setup();
  const preview = `echo ${'••• '.repeat(4_000)}…`;
  expect(preview.length).toBeLessThanOrEqual(16_384);
  expect(preview).toMatch(/^echo (?:••• )+…$/u);
  const command = { sequence: 1, previousSequence: 0, conversationId: 'chat',
    turnId: 'message', assistantId: 'assistant', type: 'agent.command_ran',
    commandDigest: 'a'.repeat(64), exitCode: 0, activityLabel: 'Ran a command',
    preview };
  expect(await recordReport(nats.store, context, command)).toBe('recorded');
  expect(await recordReport(nats.store, context, command)).toBe('duplicate');
});

it('refuses a command preview on a different report kind', async () => {
  await setup();
  await expect(recordReport(nats.store, context, {
    ...report, sequence: 1, previousSequence: 0, preview: 'rg ••• •••',
  })).rejects.toThrow('Command preview report mismatch');
});

async function refusesAClaimedSharedClassOnAPrivateSession() {
  await setup();
  const forged = {
    sequence: 1,
    previousSequence: 0,
    conversationId: 'chat',
    turnId: 'message',
    assistantId: 'assistant',
    requesterId: 'alice',
    threadId: 'private-thread',
    executionMode: 'restricted',
    sharingClass: 'shared_only',
    type: 'agent.turn_started',
  };
  await expect(recordReport(nats.store, context, forged))
    .rejects.toThrow('Turn context class mismatch');
  const rows = await chatHistory(nats.store, 'test', 'chat');
  expect(rows).toHaveLength(2);
}
it('refuses a forged shared context class on a private session',
  refusesAClaimedSharedClassOnAPrivateSession);

async function seedAssistant() {
  await nats.seed([
    { ...event('assistant', 'assistant.created', {
      assistantId: 'assistant', ownerId: 'alice', kind: 'personal',
    }), subject: 'assistant-assistant' },
    { ...event('ready', 'computer.ready', {
      assistantId: 'assistant', computerId: 'computer', generation: 1,
    }), subject: 'computer-assistant' },
    { ...event('budget', 'budget.ceiling_set', {
      scope: 'global', dailyCeilingCents: 2000, ceilingCents: 20000,
      setBy: 'alice', defaultPayingGroupId: 'personal',
    }), subject: 'budget-test' },
  ]);
}
const start = { conversationId: 'chat', turnId: 'message', threadId: 'thread',
  status: 'started' as const };
async function turnReplayMakesNoAppend() {
  await setup();
  await seedAssistant();
  const append = vi.spyOn(nats.store, 'append');
  const first = await turnCommand(nats.store, context, start);
  const firstCommand = append.mock.calls[0]?.[0];
  append.mockClear();
  expect(await turnCommand(nats.store, context, { ...start, replay: true })).toEqual(first);
  expect(append).not.toHaveBeenCalled();
  expect(firstCommand).toMatchObject({ historyChecked: true });
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream('computer-assistant')) rows.push(row);
  function isStart(row: (typeof rows)[number]) {
    return row.event.type === 'computer.turn_started';
  }
  expect(rows.filter(isStart)).toHaveLength(1);
  await turnCommand(nats.store, context, { ...start, status: 'completed' });
  append.mockClear();
  expect(await turnCommand(nats.store, context, { ...start, status: 'completed' })).toBeUndefined();
  expect(append).not.toHaveBeenCalled();
}
it('checks turn repeats before an append that opts into historyChecked', turnReplayMakesNoAppend);

async function warmTurnReadsOnlyNewChatRows() {
  await setup();
  await seedAssistant();
  const events: EventEnvelope[] = [];
  for (let index = 0; index < 498; index++) {
    events.push(event(`lost-${index}`, 'agent.output_lost', {
      conversationId: 'chat', turnId: 'message',
    }));
  }
  await nats.seed(events);
  await record(1, 0);
  const reads = countReads(nats.store);
  await turnCommand(nats.store, context, start);
  await turnCommand(nats.store, context, { ...start, replay: true });
  await turnCommand(nats.store, context, { ...start, status: 'completed' });
  function isConversationRead(call: (typeof reads.calls)[number]) {
    return call.subject === subject;
  }
  const chatReads = reads.calls.filter(isConversationRead);
  expectNoWholeReads(chatReads);
  let rows = 0;
  for (const call of chatReads) rows += call.rows;
  expect(rows).toBeLessThanOrEqual(1);
}
it('starts, replays and closes a turn without rereading a warm 500-event chat',
  warmTurnReadsOnlyNewChatRows);

async function keepsReplayAndGapRules() {
  await setup();
  expect(await record(1, 0)).toBe('recorded');
  const append = vi.spyOn(nats.store, 'append');
  const lost = { ...report, sequence: 1, previousSequence: 0, type: 'agent.output_lost' };
  expect(await recordReport(nats.store, context, lost)).toBe('duplicate');
  await expect(recordReport(nats.store, context, {
    ...report, sequence: 1, previousSequence: 0, text: 'Changed',
  })).rejects.toThrow('Report sequence reused');
  await expect(record(2, 0)).rejects.toThrow('Report sequence gap');
  await expect(recordReport(nats.store, context, {
    ...report, sequence: 2, previousSequence: 1, requesterId: 'bob',
  })).rejects.toThrow('Requester mismatch');
  expect(append).not.toHaveBeenCalled();
  expect(await recordReport(nats.store, context, {
    ...report, sequence: 2,
  })).toBe('recorded');
}
it('keeps lost-output replay, reused-sequence, gap, requester and old-journal rules',
  keepsReplayAndGapRules);

async function picksUpPostsAndClosure() {
  await setup();
  await seedAssistant();
  await record(1, 0);
  await nats.seed([event('new-message', 'message.posted', {
    conversationId: 'chat', authorId: 'bob', authorKind: 'human', contentType: 'text',
    ...({ utterance: 'New request' }),
  })]);
  const next = { ...report, turnId: 'new-message', requesterId: 'bob',
    sequence: 2, previousSequence: 1 };
  expect(await recordReport(nats.store, context, next)).toBe('recorded');
  await recordReport(nats.store, context, {
    ...next, sequence: 3, previousSequence: 2, type: 'agent.turn_completed',
  });
  const nextStart = { ...start, turnId: 'new-message' };
  await expect(turnCommand(nats.store, context, nextStart)).rejects.toThrow('Turn is closed');
  expect(await turnCommand(nats.store, context, { ...nextStart, replay: true })).toBeUndefined();
}
it('picks up a user post between reports and refuses a start after its final report',
  picksUpPostsAndClosure);

async function refusesIncorrectReportReadBack(position: 'missing' | 'different') {
  await setup();
  const value = { ...report, sequence: 1, previousSequence: 0 };
  const append = nats.store.append.bind(nats.store);
  async function wrongPosition(command: AppendCommand) {
    const result = await append(command);
    if (result.status !== 'appended') return result;
    if (position === 'missing') return { ...result, sequence: result.sequence + 1 };
    const saved = await readEventAt(nats.store, subject, result.sequence, Infinity);
    if (!saved) throw new Error('Missing fixture report');
    const other = { ...saved.event, id: 'other-report', commandId: 'other-report' };
    await nats.seed([other]);
    return { ...result, sequence: await nats.store.head(subject) };
  }
  vi.spyOn(nats.store, 'append').mockImplementation(wrongPosition);
  await expect(recordReport(nats.store, context, value)).rejects.toThrow(
    'Report sequence reused');
}
it.each(['missing', 'different'] as const)(
  'refuses a %s event at the report append position with the existing error',
  refusesIncorrectReportReadBack);

async function keepsConditionalAppend(operation: 'report' | 'turn') {
  await setup();
  await seedAssistant();
  const append = nats.store.append.bind(nats.store);
  async function writeAfterHistory(command: AppendCommand) {
    let concurrent = event('concurrent', 'agent.output_lost', {
      conversationId: 'chat', turnId: 'message',
    });
    if (operation === 'turn') {
      concurrent = { ...event('concurrent', 'computer.suspended', {
        assistantId: 'assistant', computerId: 'computer',
      }), subject: 'computer-assistant' };
    }
    await nats.seed([concurrent]);
    return append(command);
  }
  const writes = vi.spyOn(nats.store, 'append').mockImplementationOnce(writeAfterHistory);
  if (operation === 'report') {
    expect(await record(1, 0)).toBe('recorded');
    expect(writes).toHaveBeenCalledTimes(2);
    const first = writes.mock.calls[0]![0];
    const retry = writes.mock.calls[1]![0];
    expect(retry.expectedSequence).toBeGreaterThan(first.expectedSequence);
    expect(retry.historyChecked).toBe(true);
    const concurrent = await readEventAt(nats.store, subject, retry.expectedSequence, Infinity);
    expect(concurrent?.event.id).toBe('concurrent');
    expect(await record(1, 0)).toBe('duplicate');
    expect(writes).toHaveBeenCalledTimes(2);
  } else {
    await expect(turnCommand(nats.store, context, start)).rejects.toThrow(
      'Turn append conflict or unavailable');
  }
}
it.each(['report', 'turn'] as const)(
  'keeps the conditional append when another writer changes the %s stream', keepsConditionalAppend);

async function keepsSecondComputerStarts() {
  await setup();
  await seedAssistant();
  const first = await turnCommand(nats.store, context, start);
  const secondContext = { ...context, computerId: 'second-computer' };
  const append = vi.spyOn(nats.store, 'append');
  expect(await turnCommand(nats.store, secondContext, start)).toEqual(first);
  expect(append).toHaveBeenCalledTimes(1);
  append.mockClear();
  expect(await turnCommand(nats.store, secondContext, { ...start, replay: true })).toEqual(first);
  expect(append).not.toHaveBeenCalled();
  const starts: StoredEvent[] = [];
  for await (const row of nats.store.readStream('computer-assistant')) {
    if (row.event.type === 'computer.turn_started') starts.push(row);
  }
  expect(starts).toHaveLength(2);
}
it('keeps a second computer start and checks that computer\'s own repeat', keepsSecondComputerStarts);

function originalReport(sequence: number, text = `piece ${sequence} `) {
  return { ...report, sequence, previousSequence: sequence - 1, text };
}
async function checksRegroupedReplay(partlySaved: boolean) {
  await setup();
  const originals = [originalReport(1), originalReport(2), originalReport(3),
    originalReport(4)];
  await recordReports(nats.store, context, originals.slice(0, 2));
  if (!partlySaved) await recordReports(nats.store, context, originals.slice(2));
  const append = vi.spyOn(nats.store, 'append');
  expect(await recordReports(nats.store, context, originals.slice(1, 3))).toBe('duplicate');
  expect(append).toHaveBeenCalledTimes(partlySaved ? 1 : 0);
  expect(await reportPosition(nats.store, 'test', 'computer')).toBe(partlySaved ? 3 : 4);
  const rows = await chatHistory(nats.store, 'test', 'chat');
  let text = '';
  for (const row of rows) {
    if (row.event.type === 'agent.message_delta') {
      text += conversationUtteranceSchema.parse(row.event.data);
    }
  }
  expect(text).toBe(partlySaved ? 'piece 1 piece 2 piece 3 ' : 'piece 1 piece 2 piece 3 piece 4 ');
}
it.each([false, true])('checks every regrouped original (partly saved %s)',
  checksRegroupedReplay);

async function refusesChangedBatchOriginal(change: 'earlier' | 'later' | 'reordered') {
  await setup();
  const originals = [originalReport(1), originalReport(2), originalReport(3)];
  await recordReports(nats.store, context, originals);
  const submitted = [...originals];
  if (change === 'earlier') submitted[0] = originalReport(1, 'changed');
  if (change === 'later') submitted[1] = originalReport(2, 'changed');
  if (change === 'reordered') {
    submitted[0] = originalReport(1, originals[1]!.text);
    submitted[1] = originalReport(2, originals[0]!.text);
  }
  const append = vi.spyOn(nats.store, 'append');
  await expect(recordReports(nats.store, context, submitted))
    .rejects.toThrow('Report sequence reused');
  expect(append).not.toHaveBeenCalled();
}
it.each(['earlier', 'later', 'reordered'] as const)(
  'refuses a replay with a changed %s original and an unchanged final report',
  refusesChangedBatchOriginal);
async function savesStopWithoutRereadingStreamedReports() {
  await setup();
  const events: EventEnvelope[] = [];
  for (let sequence = 1; sequence <= 200; sequence++) {
    const base = event(`piece-${sequence}`, 'agent.output_lost', {
      conversationId: 'chat', turnId: 'message',
    });
    const report = { computerId: 'computer', sequence, digest: 'a'.repeat(64) };
    const saved = { ...base, report };
    events.push(saved);
  }
  await nats.seed(events);
  await record(201, 200);
  const read = nats.store.readStream.bind(nats.store);
  async function* delayedRows(...args: Parameters<typeof read>) {
    for await (const row of read(...args)) {
      if (args[0] === subject) await delay(12);
      yield row;
    }
  }
  vi.spyOn(nats.store, 'readStream').mockImplementation(delayedRows);
  const startedAt = performance.now();
  const input = { id: 'stop', conversationId: 'chat', stopTurnId: 'message' };
  const commandContext = { silo: 'test', memberId: 'admin' };
  const saved = await chatCommand(nats.store, commandContext, input);
  expect(saved.status).toBe('appended');
  expect(performance.now() - startedAt).toBeLessThan(2000);
  expect(await chatCommand(nats.store, commandContext, input)).toEqual(saved);
}
it('saves Stop within two seconds without rereading an already consumed reply',
  savesStopWithoutRereadingStreamedReports);

async function keepsChatCommandsSeparateFromInvalidMemoryEvidence() {
  await setup();
  const completed = event('completed', 'agent.turn_completed', {
    conversationId: 'chat', turnId: 'message',
  });
  const lateMemory = event('late-memory', 'agent.memory_context_recorded', {
    conversationId: 'chat', turnId: 'message', requesterId: 'alice', assistantId: 'assistant',
    computerId: 'computer', generation: 1, threadId: 'thread', inputGeneration: 'context',
    action: 'prepared', delivery: null, callDigest: null, dispatchDigest: null,
    additions: [], scopePositions: [], projectionGeneration: 'projection', byteCount: 0,
    hasOmissions: false, reason: 'none',
  });
  lateMemory.source = 'opencrane-server';
  lateMemory.principal = { kind: 'system', id: 'server' };
  lateMemory.correlation = {};
  await nats.seed([completed, lateMemory]);
  const commandContext = { silo: 'test', memberId: 'admin' };
  const input = { id: 'next-message', conversationId: 'chat', text: 'Another request' };
  const saved = await chatCommand(nats.store, commandContext, input);
  expect(saved.status).toBe('appended');
  const stop = { id: 'next-stop', conversationId: 'chat', stopTurnId: 'next-message' };
  const stopped = await chatCommand(nats.store, commandContext, stop);
  expect(stopped.status).toBe('appended');
  const reading = readChatFacts(nats.store, 'test', 'chat', 'message');
  await expect(reading).rejects.toThrow('Memory evidence arrived after the turn closed');
}
it('allows chat and Stop commands while strict memory reads still reject late evidence',
  keepsChatCommandsSeparateFromInvalidMemoryEvidence);

async function bindsOnlyCleanOwnUploadsToTheMessage() {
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
    reason: 'infected' };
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
  expect(saved.status).toBe('appended');
  const rows = await chatHistory(nats.store, 'test', 'chat');
  const posted = rows.find(row => row.event.id === input.id);
  expect(posted?.event.data).toMatchObject({ attachmentIds: ['clean-file'] });
  expect(await chatCommand(nats.store, commandContext, input)).toEqual(saved);
  const changed = { ...input, attachmentIds: ['other-file'] };
  await expect(chatCommand(nats.store, commandContext, changed))
    .rejects.toThrow('Id reused');
  await expect(chatCommand(nats.store, commandContext, {
    id: 'foreign-file', conversationId: 'chat', text: '', attachmentIds: ['missing'],
  })).rejects.toThrow('Attachment unavailable');
  for (const fileId of ['foreign-file', 'rejected-file', 'other-chat-file',
    'assistant-file', 'screen-file']) {
    const refused = { id: `refused-${fileId}`, conversationId: 'chat', text: '',
      attachmentIds: [fileId] };
    await expect(chatCommand(nats.store, commandContext, refused))
      .rejects.toThrow('Attachment unavailable');
  }
  const duplicated = { id: 'duplicate-files', conversationId: 'chat', text: '',
    attachmentIds: ['clean-file', 'clean-file'] };
  await expect(chatCommand(nats.store, commandContext, duplicated))
    .rejects.toThrow('Duplicate attachment');
  const empty = { id: 'empty-message', conversationId: 'chat', text: '' };
  await expect(chatCommand(nats.store, commandContext, empty))
    .rejects.toThrow();
  const finalRows = await chatHistory(nats.store, 'test', 'chat');
  expect(finalRows.filter(row => row.event.type === 'message.posted')).toHaveLength(2);
}
it('saves files-only messages with their clean own upload ids and checks retries',
  bindsOnlyCleanOwnUploadsToTheMessage);

async function refusesAnOldReportId(operation: 'message' | 'stop', warm: boolean) {
  await setup();
  const oldReport = event('old-report', 'agent.output_lost', {
    conversationId: 'chat', turnId: 'message',
  });
  // Publish without a broker duplicate entry, as after the duplicate window expires.
  await nats.connection.request(wireSubject(subject), JSON.stringify(oldReport));
  if (warm) await readChatFacts(nats.store, 'test', 'chat', 'message');
  const before = await chatHistory(nats.store, 'test', 'chat');
  const commandContext = { silo: 'test', memberId: 'admin' };
  let input: z.input<typeof chatInput>;
  if (operation === 'stop') {
    input = { id: oldReport.id, conversationId: 'chat', stopTurnId: 'message' };
  } else {
    input = { id: oldReport.id, conversationId: 'chat', text: 'Next request' };
  }
  await expect(chatCommand(nats.store, commandContext, input)).rejects.toThrow('Id reused');
  expect(await chatHistory(nats.store, 'test', 'chat')).toEqual(before);
}
it.each(['message', 'stop'] as const)(
  'refuses a %s reusing an old report id with a cold summary',
  refusesAnOldReportIdWithColdSummary);
async function refusesAnOldReportIdWithColdSummary(operation: 'message' | 'stop') {
  await refusesAnOldReportId(operation, false);
}
it.each(['message', 'stop'] as const)(
  'refuses a %s reusing an old report id with a warm summary',
  refusesAnOldReportIdWithWarmSummary);
async function refusesAnOldReportIdWithWarmSummary(operation: 'message' | 'stop') {
  await refusesAnOldReportId(operation, true);
}

async function keepsTheFirstCommandPosition() {
  await setup();
  const original = await readChatCommandFacts(nats.store, 'test', 'chat', 'message');
  const repeated = event('message', 'message.posted', {
    conversationId: 'chat', authorId: 'admin', authorKind: 'human', contentType: 'text',
    ...({ utterance: 'Changed request' }),
  });
  await nats.connection.request(wireSubject(subject), JSON.stringify(repeated));
  const warm = await readChatCommandFacts(nats.store, 'test', 'chat', 'message');
  expect(warm.sequence).toBeGreaterThan(original.sequence);
  expect(warm.position).toBe(original.position);
  const cold = await readChatCommandFacts(nats.reader, 'test', 'chat', 'message');
  expect(cold.position).toBe(original.position);
}
it('keeps the first command position when stored history repeats its id',
  keepsTheFirstCommandPosition);
