/** @file Check that activation uses the saved first message and current membership. */
import { once } from 'node:events';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import * as authz from '@opencrane/authz/members';
import { until } from '@opencrane/authz/testing';
import { activateRequestedChild } from '@opencrane/conversations/children/activation';
import { addChildFirstInput, createRequestedChild, requestChild, retryChildRequest }
  from '@opencrane/conversations/children/requests';
import { recordChildStartFailure } from '@opencrane/conversations/children/failure';
import { chatHistory } from '@opencrane/conversations/commands';
import { createEventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { conversations } from '@opencrane/projections/conversations';
import { attachWebSocketServer } from '../../../../src/realtime/websocket.ts';
import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../../support/process/events/duplicate-window.ts';
import {
  ChatEvent, Content, Reply, SocketCommand, ChildEvent, ChatAccess, ChildFailure,
} from '../wire-examples.ts';
import { Stage, Change, Outage, CreationField } from './activation-cases.ts';

let context: Awaited<ReturnType<typeof summonFixture>>;
async function initialise()
{
  const nats = await shortDuplicateWindowFixture();
  context = await summonFixture(nats);
}
async function close()
{
  await context?.close();
}
beforeAll(initialise, 60_000);
afterAll(close);
afterEach(vi.restoreAllMocks);
async function prepare(stage: string = Stage.Complete)
{
  const input = { ...await context.parent(), payingGroupId: ChatAccess.Payer };
  const intent = await requestChild(context.options, 'alice', input);
  const data = childRequestedDataSchema.parse(intent.event.data);
  let creation: StoredEvent | undefined;
  if (stage !== Stage.NoCreation) {
    creation = await createRequestedChild(context.options, 'alice', input);
    if (stage !== Stage.NotApplied)
      await context.auth.handler.handle(creation.event, context.db);
  }
  if (stage === Stage.Complete)
    await addChildFirstInput(context.options, 'alice', input);
  return { input, intent, data, creation };
}
async function savesOnce()
{
  const saved = await prepare();
  const before = await context.nats.store.head();
  const heads = vi.spyOn(context.nats.store, 'head');
  const reads = vi.spyOn(context.nats.store, 'readStream');
  const activated = await activateRequestedChild(context.options, 'alice', saved.input, 1);
  const activatedEventCheck = expect(activated.event);
  activatedEventCheck.toMatchObject({ type: ChildEvent.Activated,
    subject: `conversation-${saved.data.childConversationId}`,
    data: { intentEventId: saved.intent.event.id, intentPosition: saved.intent.sequence,
      creationEventId: saved.creation!.event.id, creationPosition: saved.creation!.sequence,
      firstInputId: saved.data.firstInputId, requestedBy: 'alice', attempt: 1,
      assistantId: 'helper', payingGroupId: ChatAccess.Payer } });
  const activatedSequenceCheck = expect(activated.sequence);
  activatedSequenceCheck.toBe(before + 1);
  for (const conversationId of [saved.input.conversationId, saved.data.childConversationId]) {
    function matches(call: Parameters<typeof context.nats.store.readStream>)
    {
      return call[0] === `conversation-${conversationId}`;
    }
    const index = reads.mock.calls.findIndex(matches);
    const indexCheck = expect(index);
    indexCheck.toBeGreaterThanOrEqual(0);
    const readsMockIndexCheck = expect(reads.mock.invocationCallOrder[index]);
    readsMockIndexCheck.toBeLessThan(heads.mock.invocationCallOrder[0]!);
  }
  for (const [subject] of heads.mock.calls) {
    if (subject) {
      const subjectCheck = expect(subject);
      subjectCheck.not.toMatch(/^conversation-/u);
    }
  }
  await waitForDuplicateWindow(context.nats);
  const head = await context.nats.store.head();
  const connection = await context.nats.client('command');
  const store = await createEventStore(connection);
  const refreshed = { ...context.options, store };
  const activationCheck = expect(await activateRequestedChild(refreshed, 'alice', saved.input, 1));
  activationCheck
    .toEqual(activated);
  await context.runner.rebuild(conversations);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(head);
  const response = await context.request(saved.data.childConversationId, 'messages');
  const responseStatusCheck = expect(response.statusCode, response.body);
  responseStatusCheck.toBe(200);
  const responseCheck = expect(response.body);
  responseCheck.toContain(ChatEvent.Posted);
  const hiddenEventCheck = expect(response.body);
  hiddenEventCheck.not.toContain('child_activated');
  const hiddenIdCheck = expect(response.body);
  hiddenIdCheck.not.toContain(activated.event.id);
  await socketMessages(saved.data.childConversationId);
}
it('saves one exact activation and recovers it after expiry and projection replay', savesOnce);
async function lostReply()
{
  const saved = await prepare();
  const append = context.nats.store.append.bind(context.nats.store);
  async function lose(command: Parameters<typeof append>[0]): Promise<never>
  {
    await append(command);
    throw new Error('Lost reply');
  }
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  const fault = appendSpy.mockImplementationOnce(lose);
  const activationCheck = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await activationCheck
    .rejects.toThrow('Lost reply');
  fault.mockRestore();
  await waitForDuplicateWindow(context.nats);
  const before = await context.nats.store.head();
  const rows = await chatHistory(context.nats.store, 'test', saved.data.childConversationId);
  const nextActivation = expect(await activateRequestedChild(context.options, 'alice', saved.input, 1));
  nextActivation.toEqual(rows.at(-1));
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it('recovers a lost activation reply beyond broker deduplication', lostReply);
async function refusesMissing(stage: string)
{
  const saved = await prepare(stage);
  const before = await context.nats.store.head();
  const activationCheck = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await activationCheck.rejects.toThrow();
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([Stage.NoCreation, Stage.NotApplied, Stage.NoInput])(
  'does not activate with %s', refusesMissing);
async function refusesChanged(patch: object)
{
  const saved = await prepare();
  const before = await context.nats.store.head();
  const input = { ...saved.input, ...patch };
  const changedActivation = expect(activateRequestedChild(context.options,
    'alice', input, 1));
  await changedActivation.rejects.toThrow();
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([{ requestId: 'other' }, { sourceMessageId: 'other' }, { payingGroupId: 'other' },
  { assistantId: 'other-helper' }, { participantIds: ['alice'] }])(
  'refuses changed saved choices %j', refusesChanged);
async function refusesAttempt()
{
  const saved = await prepare();
  await recordChildStartFailure(context.options, saved.intent.event.id, saved.data,
    'first_input', ChildFailure.AccessRefused);
  let before = await context.nats.store.head();
  const activationCheck = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await activationCheck.rejects.toThrow();
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
  const rows = await chatHistory(context.nats.store, 'test', saved.input.conversationId);
  const retry = { retryId: 'retry', failureEventId: rows.at(-1)!.event.id };
  await retryChildRequest(context.options, 'alice', saved.input.conversationId,
    saved.input.requestId, retry);
  before = await context.nats.store.head();
  const nextActivation = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await nextActivation.rejects.toThrow();
  const nextPositionCheck = expect(await context.nats.store.head());
  nextPositionCheck.toBe(before);
  const activated = await activateRequestedChild(context.options, 'alice', saved.input, 2);
  const activatedEventDataCheck = expect(activated.event.data);
  activatedEventDataCheck.toMatchObject({ attempt: 2 });
}
it('refuses failed and superseded attempts while permitting the current retry', refusesAttempt);
async function refusesStoredChange(kind: string)
{
  const saved = await prepare();
  const read = context.nats.store.readStream.bind(context.nats.store);
  async function* changed(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      let altered = row.event;
      if (row.event.id === saved.data.firstInputId) {
        if (kind === Change.Author)
          altered = { ...altered, principal: { kind: Content.Human, id: 'bob' } };
        if (kind === Change.Silo)
          altered = { ...altered, silo: 'foreign' };
        if (kind === Change.Input) {
          const encrypted = ({ utterance: 'changed' });
          const fields = savedEventFields.parse(row.event.data);
          altered = { ...altered, data: { ...fields, ...encrypted } };
        }
      }
      if (row.event.id === saved.input.sourceMessageId && kind === Change.SourceAuthor) {
        altered = { ...altered, principal: { kind: Content.Human, id: 'bob' } };
      }
      if (row.event.id === saved.creation!.event.id && kind === Change.Creation) {
        const fields = savedEventFields.parse(row.event.data);
        altered = { ...altered, data: { ...fields, payingGroupId: 'other' } };
      }
      yield { ...row, event: altered };
    }
  }
  const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
  readStreamSpy.mockImplementation(changed);
  const before = await context.nats.store.head();
  const activationCheck = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await activationCheck.rejects.toThrow();
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([Change.Author, Change.Silo, Change.Input, Change.Creation, Change.SourceAuthor])(
  'refuses changed stored %s', refusesStoredChange);

async function refusesAccess(kind: string, racing: boolean)
{
  const saved = await prepare();
  async function revoke()
  {
    const child = saved.data.childConversationId;
    const parent = saved.input.conversationId;
    if (kind.endsWith('closed')) {
      const conversationId = kind === Change.ParentClosed ? parent : child;
      await context.append(`participation-${conversationId}`, ChatEvent.Closed,
        { conversationId, closedBy: 'alice' }, false);
    } else if (kind === Change.Silo) {
      await context.append('member-alice', 'member.removed',
        { memberId: 'alice', removedBy: 'bob', reason: ChatAccess.Left });
    } else if (kind === Change.ParentRemoved || kind === Change.ChildRemoved) {
      const conversationId = kind === Change.ParentRemoved ? parent : child;
      await context.append(`participation-${conversationId}`, ChatEvent.ParticipantRemoved,
        { conversationId, participantId: 'alice', removedBy: 'bob' }, false);
    } else {
      await context.append(`team-${kind}`, 'team.member_removed',
        { teamId: kind, memberId: 'alice', removedBy: 'bob' });
    }
  }
  if (!racing)
    await revoke();
  const read = context.nats.store.readStream.bind(context.nats.store);
  async function* changeBeforeAppend(...args: Parameters<typeof read>)
  {
    if (args[0] === `conversation-${saved.input.conversationId}` && args[1]! > 1)
      await revoke();
    yield* read(...args);
  }
  if (racing) {
    const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
    readStreamSpy.mockImplementation(changeBeforeAppend);
  }
  const appends = vi.spyOn(context.nats.store, 'append');
  try {
    const activationCheck = expect(activateRequestedChild(context.options,
      'alice', saved.input, 1));
    await activationCheck.rejects.toThrow();
    const appendsCheck = expect(appends);
    appendsCheck.not.toHaveBeenCalled();
  } finally {
    if (kind === Change.Silo) {
      await context.append('member-alice', 'member.joined',
        { memberId: 'alice', role: ChatAccess.Member, email: 'alice@example.test',
          displayName: 'Alice' });
    }
    if (kind === ChatAccess.Payer || kind === ChatAccess.Owners) {
      await context.append(`team-${kind}`, 'team.member_added',
        { teamId: kind, memberId: 'alice', addedBy: 'alice' });
    }
  }
}
async function revoked(kind: string)
{
  await refusesAccess(kind, false);
}
it.each([Change.ParentClosed, Change.ChildClosed, Change.ParentRemoved, Change.ChildRemoved,
  ChatAccess.Payer, ChatAccess.Owners, Change.Silo])(
  'refuses revoked %s before checking', revoked);
async function racing(kind: string)
{
  await refusesAccess(kind, true);
}
it.each([Change.ParentClosed, Change.ChildClosed, Change.ParentRemoved, Change.ChildRemoved])(
  'refuses %s racing the append', racing);
async function uncertain(kind: string)
{
  const saved = await prepare();
  const original = authz.memberAuthorisation;
  function unavailable()
  {
    return Promise.resolve({ allowed: false as const, status: Reply.Unavailable,
      error: new Error('Unavailable') });
  }
  function changed(...args: Parameters<typeof original>)
  {
    return { ...original(...args), actsFor: unavailable };
  }
  function broken(): never
  {
    throw new Error('Unavailable');
  }
  let fault: { mockRestore(): void };
  if (kind === Outage.Authorisation) {
    const memberAuthorisationSpy = vi.spyOn(authz, 'memberAuthorisation');
    fault = memberAuthorisationSpy.mockImplementation(changed);
  } else {
    const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
    fault = readStreamSpy.mockImplementation(broken);
  }
  const before = await context.nats.store.head();
  const activationCheck = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await activationCheck.rejects.toThrow();
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
  fault.mockRestore();
  const retried = await activateRequestedChild(context.options, 'alice', saved.input, 1);
  const retryEventCheck = expect(retried.event.type);
  retryEventCheck
    .toBe(ChildEvent.Activated);
}
it.each([Outage.Authorisation, Outage.Storage])('keeps %s uncertainty retryable', uncertain);
async function keepsDeadline()
{
  const saved = await prepare();
  const read = context.nats.store.readStream.bind(context.nats.store);
  let originalDeadline = 0;
  async function* expired(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] === `conversation-${saved.input.conversationId}` && args[1]! > 1) {
      originalDeadline = args[2]!;
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockReturnValue(originalDeadline + 1);
    }
  }
  const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
  readStreamSpy.mockImplementation(expired);
  const appends = vi.spyOn(context.nats.store, 'append');
  const activationCheck = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await activationCheck
    .rejects.toThrow('Authority snapshot expired');
  const originalDeadlineCheck = expect(originalDeadline);
  originalDeadlineCheck.toBeGreaterThan(0);
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
}
it('retains the original write deadline after checking the parent attempt', keepsDeadline);
async function twoWorkers()
{
  const saved = await prepare();
  const connection = await context.nats.client('command');
  const store = await createEventStore(connection);
  const other = { ...context.options, store };
  const ready = Promise.withResolvers<void>();
  let waiting = 0;
  function paused(original: typeof store.append)
  {
    return async function append(command: Parameters<typeof original>[0])
    {
      waiting++;
      if (waiting === 2)
        ready.resolve();
      await ready.promise;
      return original(command);
    };
  }
  const firstAppend = paused(context.nats.store.append.bind(context.nats.store));
  const secondAppend = paused(store.append.bind(store));
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  appendSpy.mockImplementation(firstAppend);
  const secondAppendSpy = vi.spyOn(store, 'append');
  secondAppendSpy.mockImplementation(secondAppend);
  const results = await Promise.all([
    activateRequestedChild(context.options, 'alice', saved.input, 1),
    activateRequestedChild(other, 'alice', saved.input, 1),
  ]);
  const resultsEntryCheck = expect(results[0]);
  resultsEntryCheck.toEqual(results[1]);
  vi.restoreAllMocks();
  const before = await store.head();
  const changed = { ...saved.input, payingGroupId: ChatAccess.Owners };
  const otherWorkerCheck = expect(activateRequestedChild(other, 'alice',
    changed, 1));
  await otherWorkerCheck.rejects.toThrow();
  const storeHeadCheck = expect(await store.head());
  storeHeadCheck.toBe(before);
}
it('allows two workers to recover only one identical binding', twoWorkers);

async function socketMessages(conversationId: string)
{
  const address = await context.app.listen({ host: '127.0.0.1', port: 0 });
  const realtime = { feed: context.feed, binding: context.options.binding, chat: context.options };
  const server = attachWebSocketServer(context.app.server, context.app.log, context.config,
    realtime);
  const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`,
    { headers: context.headers() });
  const frames: string[] = [];
  function receive(raw: Buffer)
  {
    frames.push(raw.toString());
  }
  function ready()
  {
    const messages = frames.join('');
    return messages.includes('"type":"ready"');
  }
  socket.on('message', receive);
  try {
    await once(socket, 'open');
    socket.send(JSON.stringify({ type: SocketCommand.Subscribe, topic: 'conversation',
      conversationId, since: 0 }));
    await until(ready);
    const framesJoinCheck = expect(frames.join(''));
    framesJoinCheck.toContain(ChatEvent.Posted);
    const hiddenActivation = expect(frames.join(''));
    hiddenActivation.not.toContain('child_activated');
  } finally {
    socket.terminate();
    server.close();
  }
}

async function refusesChangedActivation(field: string)
{
  const saved = await prepare();
  const activation = await activateRequestedChild(context.options, 'alice', saved.input, 1);
  const read = context.nats.store.readStream.bind(context.nats.store);
  async function* altered(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      if (row.event.id !== activation.event.id)
        yield row;
      else {
        const data = { ...savedEventFields.parse(row.event.data), [field]: 'changed' };
        yield { ...row, event: { ...row.event, data } };
      }
    }
  }
  const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
  readStreamSpy.mockImplementation(altered);
  const before = await context.nats.store.head();
  const activationCheck = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await activationCheck.rejects.toThrow();
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it.each(['intentEventId', CreationField.Input, 'attempt', 'payingGroupId'])(
  'refuses an existing activation with changed %s', refusesChangedActivation);

async function failureDuringCheck()
{
  const saved = await prepare();
  const read = context.nats.store.readStream.bind(context.nats.store);
  async function* fails(...args: Parameters<typeof read>)
  {
    if (args[0] === `conversation-${saved.input.conversationId}` && args[1]! > 1) {
      await recordChildStartFailure(context.options, saved.intent.event.id, saved.data,
        'first_input', ChildFailure.AccessRefused);
    }
    yield* read(...args);
  }
  const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
  readStreamSpy.mockImplementation(fails);
  const activationCheck = expect(activateRequestedChild(context.options,
    'alice', saved.input, 1));
  await activationCheck.rejects.toThrow();
  const rows = await chatHistory(context.nats.store, 'test', saved.data.childConversationId);
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(2);
}
it('refuses a failure saved after loading history and before the append', failureDuringCheck);
