/** @file Check the first child message against the original request and source author. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { assert, afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { databases, openfga } from '@opencrane/authz/testing';
import { addChildFirstInput, createRequestedChild, requestChild }
  from '@opencrane/conversations/children/requests';
import { chatHistory, ChatConflict } from '@opencrane/conversations/commands';
import { ParticipationApplying } from '@opencrane/conversations/participation';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { createLogger } from '@opencrane/observability';
import { conversations } from '@opencrane/projections/conversations';
import { computers } from '@opencrane/projections/computers';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../../support/process/events/duplicate-window.ts';
import {
  ChatEvent, Content, Reply, ChildEvent, ChatAccess, MessageField,
} from '../wire-examples.ts';
import { Change, InputField, CreationField } from './activation-cases.ts';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let storage: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let options: Parameters<typeof addChildFirstInput>[0];
let auth: ReturnType<typeof memberAuthorisation>;
let runner: ProjectionRunner;
let directory: string;
let counter = 0;
const creationSchema = eventEnvelopeSchema(conversationCreatedDataSchema);
const sourceText = '  Reviewed **source**\nwith exact spacing.  ';
async function append(saved: StoredEvent['event'], apply = true)
{
  const command = { event: saved, expectedSequence: await nats.store.head(saved.subject) };
  const natsStoreStatusCheck = expect((await nats.store.append(command)).status);
  natsStoreStatusCheck.toBe(Reply.Appended);
  if (apply && auth.handler.eventTypes.includes(saved.type)) {
    await auth.handler.handle(saved, options.db);
  }
  return saved;
}
async function save(subject: string, type: string, data: EventPayload, apply = true)
{
  const saved = { ...event(`fixture-${++counter}`, subject, type), data };
  return append(saved, apply);
}
async function initialise()
{
  const fixture = await natsFixture();
  await initialiseWithNats(fixture);
}
async function initialiseWithNats(fixture: typeof nats)
{
  nats = fixture;
  storage = await databases();
  fga = await openfga();
  directory = await mkdtemp(`${tmpdir()}/child-first-input-`);
  const db = pgDb(storage.queue);
  const binding = await createStore(fga.apiUrl, 'test');
  options = { silo: 'test', store: nats.store, db, binding };
  auth = memberAuthorisation(binding, nats.store);
  runner = new ProjectionRunner(db, nats.reader, createLogger('child-input-test'));
  await runner.initialise(computers);
  await runner.initialise(conversations);
  for (const memberId of ['alice', 'bob']) {
    await save(`member-${memberId}`, 'member.joined', { memberId, role: ChatAccess.Member,
      email: `${memberId}@example.test`, displayName: memberId });
  }
  for (const teamId of [ChatAccess.Owners, ChatAccess.Payer]) {
    await save(`team-${teamId}`, 'team.created', { teamId, name: teamId, createdBy: 'alice' });
    await save(`team-${teamId}`, 'team.member_added', { teamId, memberId: 'alice',
      addedBy: 'alice' });
  }
  await save('assistant-assistant', 'assistant.created', { assistantId: 'assistant',
    ownerId: ChatAccess.Owners, kind: ChatAccess.Team, payingGroupId: ChatAccess.Payer });
}
beforeAll(initialise, 60_000);
async function close()
{
  await nats?.close();
  await storage?.close();
  await fga?.close();
  if (directory)
    await rm(directory, { recursive: true, force: true });
}
afterAll(close);
afterEach(vi.restoreAllMocks);
async function post(conversationId: string, authorId: string, text: string)
{
  const prose = { utterance: text };
  const data = { conversationId, authorId, authorKind: Content.Human,
    contentType: MessageField.Markdown,
    ...prose };
  const saved = { ...event(`message-${++counter}`, `conversation-${conversationId}`,
    ChatEvent.Posted),
    principal: { kind: Content.Human, id: authorId }, data };
  return append(saved);
}
async function prepare(create = true)
{
  const conversationId = `parent-${++counter}`;
  await save(`conversation-${conversationId}`, ChatEvent.Created,
    { conversationId, createdBy: 'alice', mode: ChatAccess.Group, participantIds: ['alice',
      'bob'] });

  for (const author of ['alice', 'bob']) await post(conversationId, author,
    `${author} BEFORE canary`);
  const source = await post(conversationId, 'alice', sourceText);
  for (const author of ['alice', 'bob']) await post(conversationId, author,
    `${author} AFTER canary`);
  const input = { conversationId, sourceMessageId: source.id, requestId: `request-${counter}`,
    assistantId: 'assistant', payingGroupId: ChatAccess.Payer, participantIds: ['alice', 'bob'] };
  const intent = await requestChild(options, 'alice', input);
  const data = childRequestedDataSchema.parse(intent.event.data);
  let creation: StoredEvent | undefined;
  if (create)
    creation = await createRequestedChild(options, 'alice', input);
  return { input, data, creation };
}
type Prepared = Awaited<ReturnType<typeof prepare>>;
async function applyCreation(prepared: Prepared)
{
  await auth.handler.handle(prepared.creation!.event, options.db);
}
async function copiesAfterReceipt()
{
  const prepared = await prepare();
  const { input, data, creation } = prepared;
  const parentBefore = await chatHistory(nats.store, 'test', input.conversationId);
  const before = await nats.store.head();
  const firstMessageCheck = expect(addChildFirstInput(options, 'alice', input));
  await firstMessageCheck.rejects.toThrow(ParticipationApplying);
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
  await applyCreation(prepared);
  const heads = vi.spyOn(nats.store, 'head');
  const reads = vi.spyOn(nats.store, 'readStream');
  const appends = vi.spyOn(nats.store, 'append');
  const first = await addChildFirstInput(options, 'alice', input);
  const appendsCheck = expect(appends);
  appendsCheck.toHaveBeenCalledTimes(1);
  const appendsMockEntryCheck = expect(appends.mock.calls[0]![0]);
  appendsMockEntryCheck.toMatchObject({ expectedSequence: creation!.sequence,
    event: { type: ChatEvent.Posted } });
  const firstHead = heads.mock.invocationCallOrder[0]!;
  const subjects = [`conversation-${input.conversationId}`,
    `conversation-${data.childConversationId}`];
  for (const subject of subjects) {
    function matchesSubject(call: Parameters<typeof nats.store.readStream>)
    {
      return call[0] === subject;
    }
    const index = reads.mock.calls.findIndex(matchesSubject);
    const readsMockIndexCheck = expect(reads.mock.invocationCallOrder[index]);
    readsMockIndexCheck.toBeLessThan(firstHead);
    const readsMockEntryCheck = expect(reads.mock.calls[index]![2]);
    readsMockEntryCheck.toBeGreaterThan(performance.now() + 5000);
  }
  const watched = new Set<string>();
  for (const [subject] of heads.mock.calls) {
    if (subject)
      watched.add(subject);
  }
  const watchedCheck = expect(watched);
  watchedCheck.toEqual(new Set(['member-alice', 'assistant-assistant', 'team-owners',
    'team-payer', `participation-${input.conversationId}`,
      `participation-${data.childConversationId}`]));
  const firstEventCheck = expect(first.event);
  firstEventCheck.toMatchObject({ id: data.firstInputId, commandId: data.firstInputId,
    source: 'opencrane-server', principal: { kind: Content.Human, id: 'alice' },
    data: { authorId: 'alice', authorKind: Content.Human, contentType: MessageField.Markdown } });
  const firstEventDataCheck = expect(first.event.data);
  firstEventDataCheck.not.toHaveProperty('executionMode');
  assert.strictEqual(conversationUtteranceSchema.parse(first.event.data), sourceText);
  const childHistoryCheck = expect(await chatHistory(nats.store, 'test',
    data.childConversationId));
  childHistoryCheck.toEqual([creation, first]);
  const parentHistoryCheck = expect(await chatHistory(nats.store, 'test',
    input.conversationId));
  parentHistoryCheck.toEqual(parentBefore);
  const stringifyFirstCheck = expect(JSON.stringify(first));
  stringifyFirstCheck.not.toMatch(/canary/u);
  appends.mockClear();
  await runner.rebuild(conversations);
  const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader,
    { verifyAgainst: options.binding });
  const rebuiltVerifiedCheck = expect(rebuilt.verified);
  rebuiltVerifiedCheck.toBe(true);
  const replayWritesCheck = expect(appends);
  replayWritesCheck.not.toHaveBeenCalled();
}

it('copies only the exact source after the receipt, with short access checks and quiet rebuilds',
  copiesAfterReceipt);

async function refusesChangedState(kind: string)
{
  const prepared = await prepare(kind !== Change.NoChild);
  const { input, data } = prepared;
  let removal: StoredEvent['event'] | undefined;
  if (prepared.creation)
    await applyCreation(prepared);
  if (kind === Change.ParentClosed || kind === Change.ChildClosed) {
    let conversationId = input.conversationId;
    if (kind === Change.ChildClosed)
      conversationId = data.childConversationId;
    await save(`participation-${conversationId}`, ChatEvent.Closed,
      { conversationId, closedBy: 'alice' }, false);
  }
  if (kind === Change.Removed || kind === Change.Rejoined) {
    await save(`participation-${input.conversationId}`, ChatEvent.ParticipantRemoved,
      { conversationId: input.conversationId, participantId: 'alice', removedBy: 'bob' }, false);
    if (kind === Change.Rejoined) {
      await save(`participation-${input.conversationId}`, ChatEvent.ParticipantAdded,
        { conversationId: input.conversationId, participantId: 'alice', addedBy: 'bob' });
    }
  }
  if (kind === Change.SiloRemoved) {
    removal = await save('member-alice', 'member.removed',
      { memberId: 'alice', removedBy: 'bob', reason: ChatAccess.Left }, false);
  }
  if (kind === Change.LaterEntry) {

    await post(data.childConversationId, 'alice', 'unrelated input');
  }
  const before = await nats.store.head();
  const firstMessageCheck = expect(addChildFirstInput(options, 'alice', input));
  await firstMessageCheck.rejects.toThrow();
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
  if (kind === Change.SiloRemoved) {
    await auth.handler.handle(removal!, options.db);
    await save('member-alice', 'member.joined', { memberId: 'alice', role: ChatAccess.Member,
      email: 'alice@example.test', displayName: 'Alice' });
  }
}
it.each([Change.NoChild, Change.ParentClosed, Change.ChildClosed, Change.Removed, Change.Rejoined,
  Change.SiloRemoved, Change.LaterEntry])('refuses %s without appending', refusesChangedState);
async function refusesChoices(patch: object)
{
  const prepared = await prepare();
  await applyCreation(prepared);
  const before = await nats.store.head();
  const input = { ...prepared.input, ...patch };
  const firstMessageCheck = expect(addChildFirstInput(options, 'alice', input));
  await firstMessageCheck.rejects.toThrow(ChatConflict);
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([{ assistantId: 'other' }, { payingGroupId: 'other' },
  { participantIds: ['alice'] }, { allowanceBoundCents: 999 }])(
  'refuses changed reviewed choices %j', refusesChoices);

async function retriesLostReply()
{
  const previous = { nats, storage, fga, options, auth, runner, directory };
  const fixture = await shortDuplicateWindowFixture();
  await initialiseWithNats(fixture);
  try {
    await retriesLostReplyAfterExpiry();
  } finally {
    vi.restoreAllMocks();
    await close();
    ({ nats, storage, fga, options, auth, runner, directory } = previous);
  }
}
async function retriesLostReplyAfterExpiry()
{
  const prepared = await prepare();
  await applyCreation(prepared);
  const original = nats.store.append.bind(nats.store);
  async function losesReply(command: Parameters<typeof original>[0]): Promise<never>
  {
    await original(command);
    throw new Error('Lost reply');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(losesReply);
  const preparedMessageCheck = expect(addChildFirstInput(options, 'alice',
    prepared.input));
  await preparedMessageCheck.rejects.toThrow('Lost reply');
  appendSpy.mockRestore();
  const rows = await chatHistory(nats.store, 'test', prepared.data.childConversationId);
  await waitForDuplicateWindow(nats);
  const retry = { ...prepared.input, requestId: 'another-request' };
  const retryMessageCheck = expect(await addChildFirstInput(options, 'alice',
    retry));
  retryMessageCheck.toEqual(rows[1]);
  const childHistoryCheck = expect(await chatHistory(nats.store, 'test',
    prepared.data.childConversationId));
  childHistoryCheck.toEqual(rows);
}
it('returns the saved id, position and prose after a lost reply beyond deduplication',
  retriesLostReply);
async function concurrentCalls()
{
  const prepared = await prepare();
  await applyCreation(prepared);
  const append = nats.store.append.bind(nats.store);
  let release!: () => void;
  const bothReady = new Promise<void>(ready);
  function ready(resolve: () => void)
  {
    release = resolve;
  }
  let calls = 0;
  async function together(command: Parameters<typeof append>[0])
  {
    calls += 1;
    if (calls === 2)
      release();
    await bothReady;
    return append(command);
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(together);
  const results = await Promise.all([addChildFirstInput(options, 'alice', prepared.input),
    addChildFirstInput(options, 'alice', prepared.input)]);
  const resultsEntryCheck = expect(results[0]);
  resultsEntryCheck.toEqual(results[1]);
  const spyCheck = expect(spy);
  spyCheck.toHaveBeenCalledTimes(2);
  for (const [command] of spy.mock.calls) {
    const commandEventCheck = expect(command.event);
    commandEventCheck.toMatchObject({ type: ChatEvent.Posted });
  }
  spy.mockRestore();
  const childHistoryCheck = expect(await chatHistory(nats.store, 'test',
    prepared.data.childConversationId));
  childHistoryCheck
    .toEqual([prepared.creation, results[0]]);
}
it('returns one identical saved input to two concurrent calls', concurrentCalls);

async function refusesDifferentInput(patch: string)
{
  const prepared = await prepare();
  const { data, input } = prepared;
  await applyCreation(prepared);

  let text = sourceText;
  if (patch === InputField.Text)
    text = 'a different message';
  const prose = { utterance: text };
  let payload: EventPayload = { conversationId: data.childConversationId, authorId: 'alice',
    authorKind: Content.Human, contentType: MessageField.Markdown, ...prose };
  if (patch === InputField.Author)
    payload = { ...payload, authorId: 'bob' };
  if (patch === InputField.Authorship)
    payload = { ...payload, authorKind: MessageField.Agent };
  if (patch === InputField.Format)
    payload = { ...payload, contentType: Content.Text };
  if (patch === InputField.Execution)
    payload = { ...payload, executionMode: MessageField.MemoryFree };
  const saved = { ...event(data.firstInputId, `conversation-${data.childConversationId}`,
    ChatEvent.Posted), commandId: data.firstInputId,
    principal: { kind: Content.Human, id: 'alice' }, data: payload };
  if (patch === InputField.CommandId)
    saved.commandId = 'another-command';
  if (patch === InputField.Principal)
    saved.principal.id = 'bob';
  if (patch === InputField.Source)
    saved.source = 'other-server';
  if (patch === InputField.Correlation)
    saved.correlation = { request: 'unexpected' };
  if (patch === InputField.Event) {
    saved.type = ChildEvent.StopRequested;
    saved.data = { conversationId: data.childConversationId, turnId: 'turn', requestedBy: 'alice' };
  }
  await append(saved, false);
  const before = await nats.store.head();
  const firstMessageCheck = expect(addChildFirstInput(options, 'alice', input));
  await firstMessageCheck.rejects.toThrow(ChatConflict);
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([InputField.Text, InputField.Author, InputField.Authorship, InputField.Format, InputField.Execution,
  InputField.CommandId, InputField.Principal, InputField.Source, InputField.Correlation,
  InputField.Event])(
  'refuses an existing input with different %s', refusesDifferentInput);

async function refusesChangedCreation(field: string)
{
  const prepared = await prepare(false);
  const original = nats.store.append.bind(nats.store);
  async function changeOrigin(command: Parameters<typeof original>[0])
  {
    const saved = creationSchema.parse(command.event);
    const data = saved.data;
    if (!('contextKind' in data))
      throw new Error('Shared child required');
    const changedData = { ...data };
    if (field === CreationField.Input) {
      changedData.origin = { ...data.origin, firstInputId: 'different-input' };
    }
    if (field === CreationField.Assistant)
      changedData.assistantId = 'other';
    if (field === CreationField.Payer)
      changedData.payingGroupId = 'other';
    if (field === CreationField.Audience)
      changedData.initialJoins = [data.initialJoins[0]!];
    if (field === CreationField.Intent) {
      changedData.origin = { ...data.origin, intentEventId: 'other-intent' };
    }
    const changed = { ...saved, data: changedData };
    const changedCommand = { ...command, event: changed };
    return original(changedCommand);
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementationOnce(changeOrigin);
  const creationCheck = expect(createRequestedChild(options, 'alice',
    prepared.input));
  await creationCheck.rejects.toThrow(ChatConflict);
  spy.mockRestore();
  const rows = await chatHistory(nats.store, 'test', prepared.data.childConversationId);
  await auth.handler.handle(rows[0]!.event, options.db);
  const before = await nats.store.head();
  const preparedMessageCheck = expect(addChildFirstInput(options, 'alice',
    prepared.input));
  await preparedMessageCheck.rejects.toThrow(ChatConflict);
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([CreationField.Input, CreationField.Assistant, CreationField.Payer, CreationField.Audience,
  CreationField.Intent])(
  'refuses a saved creation with different %s from the intent', refusesChangedCreation);
