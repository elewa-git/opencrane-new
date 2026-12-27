/** @file Check which saved Memory records can be replayed for the current turn. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { systemClock } from '@opencrane/event-store-nats-connection/clock';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { envelope } from '@opencrane/event-store/model-event';
import { readChatFacts } from '@opencrane/conversations-history-summary';

import {
  ActorId, WorkStatus, MessageField,
} from '../../conversations/examples.ts';
import { ContextExample } from './examples.ts';

const privateWords = 'private words';
const initialLoad = 'initial';
const recallCall = 'recall';
const missingTurn = 'missing';
const stopTurn = 'stop';

const type = ContextExample.Recorded;
const personal = { scopeId: 'a'.repeat(64), memoryId: 'personal', revision: 1 };
const shared = { scopeId: 'b'.repeat(64), memoryId: 'shared', revision: 1 };
const identity = { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
  requesterId: ActorId.Alice,
  assistantId: 'assistant', computerId: 'computer', generation: 1, threadId: 'thread',
  inputGeneration: 'context' };
const prepared = { ...identity, action: ContextExample.Prepared, delivery: null, callDigest: null,
  dispatchDigest: null, additions: [], scopePositions: [], projectionGeneration: 'projection',
  byteCount: 0, hasOmissions: false, reason: ContextExample.Empty };
const loaded = { ...prepared, action: ContextExample.Loaded, delivery: recallCall,
  callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), additions: [personal],
  scopePositions: [{ scopeId: personal.scopeId, position: 1 }], byteCount: 100 };

/** Construct a Memory event with a known identity and optional altered fields. */
function event(id: string, data: EventPayload, patch: Partial<EventEnvelope> = {}): EventEnvelope
{
  return { id, commandId: id, principal: { kind: ContextExample.Server, id: 'server' }, type,
    source: 'opencrane-server', subject: 'conversation-chat', silo: 'test',
    time: '2026-10-12T00:00:00Z', correlation: {}, data, ...patch };
}

/** Replay Memory records from a private history that can receive a late event. */
function fixture(events: EventEnvelope[])
{
  const rows: StoredEvent[] = [];
  for (const saved of events) {
    const row = { event: saved, sequence: rows.length + 1 };
    rows.push(row);
  }

  /** Yield saved records starting with the requested position. */
  async function* readStream(_subject: string, from = 1)
  {
    await Promise.resolve();
    for (const row of rows) {
      if (row.sequence >= from) {
        yield row;
      }
    }
  }
  const store = { readStream, clock: systemClock };

  /** Read the selected turn using the same rules as Server. */
  function read(turnId: string = ContextExample.TurnId)
  {
    return readChatFacts(store, 'test', ContextExample.ChatId, turnId);
  }

  /** Record one more change for the next read. */
  function append(saved: EventEnvelope)
  {
    rows.push({ event: saved, sequence: rows.length + 1 });
  }
  return { read, append };
}
/** Read a turn from a new history while leaving live replay scenarios free to append rows. */
function readFacts(events: EventEnvelope[], turnId: string = ContextExample.TurnId)
{
  const source = fixture(events);
  return source.read(turnId);
}

/** Check that prepared and loaded records belong to the conversation catalogue. */
function contract()
{
  assert.equal(getEventDefinition(type)?.stream, 'conversation');
  assert.equal(parseEventByType(event(ContextExample.Prepared, prepared)).success, true);
  assert.equal(parseEventByType(event(ContextExample.Loaded, loaded)).success, true);
}
it('registers server memory evidence on the conversation stream', contract);

/** Compare a repeated read and a cold replay after a duplicate delivery. */
async function lostReply()
{
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded)];
  const live = fixture(events);
  const expected = { memoryContext: { status: ContextExample.Loaded, references: [personal],
    recallCalls: 1, recallBytes: 100, executionAvailable: false } };
  const readCheck = expect(await live.read());
  readCheck.toMatchObject(expected);
  const secondRead = expect(await live.read());
  secondRead.toMatchObject(expected);
  const fixtureCheck = expect(await readFacts(events));
  fixtureCheck.toMatchObject(expected);
  live.append(events[1]!);
  const afterDuplicate = expect(await live.read());
  afterDuplicate.toMatchObject(expected);
}
it('retains loaded references after a lost reply, repeated reads and cold replay', lostReply);

/** Refuse to infer a load from preparation alone. */
async function missingEvidence()
{
  const facts = await readFacts([event(ContextExample.Prepared, prepared)]);
  const factsCheck = expect(facts);
  factsCheck.toMatchObject({ memoryContext: { status: ContextExample.Prepared, references: [],
    recallCalls: 0, executionAvailable: false } });
}
it('does not treat preparation as proof of delivery', missingEvidence);

/** Keep evidence for different Memory scopes and turns separate. */
async function separatesScopes()
{
  const next = { ...loaded, callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64),
    additions: [shared], scopePositions: [{ scopeId: shared.scopeId, position: 2 }] };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded),
    event('shared', next)];
  const facts = await readFacts(events);
  const factsCheck = expect(facts);
  factsCheck.toMatchObject({ memoryContext: { references: [personal, shared],
    recallCalls: 2, recallBytes: 200, executionAvailable: false } });
  const fixtureCheck = expect(await readFacts(events, 'other'));
  fixtureCheck.toMatchObject({ memoryContext: undefined });
}
it('keeps personal and shared references distinct and confined to their turn', separatesScopes);

const changes = [{ requesterId: ActorId.Bob }, { assistantId: 'other' }, { computerId: 'other' },
  { generation: 2 }, { threadId: 'other' }, { inputGeneration: 'other' },
  { projectionGeneration: 'replacement' }];

/** Reject an altered identity for the same prepared turn. */
async function changedIdentity(patch: object)
{
  const changed = { ...loaded, ...patch };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, changed)];
  await assert.rejects(readFacts(events), Error);
}
it.each(changes)('refuses changed identity or generation: %j', changedIdentity);

/** Require a repeated delivery to match the original call. */
async function duplicateCall()
{
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded),
    event('retry', loaded)];
  await assert.rejects(readFacts(events), Error);
  const changed = { ...loaded, additions: [shared] };
  events[2] = event(ContextExample.Loaded, changed);
  await assert.rejects(readFacts(events), Error);
}
it('refuses a second call record and conflicting duplicate event data', duplicateCall);

/** Retain earlier references when a context closes and reject later delivery. */
async function terminal(action: string, reason: string)
{
  const stopped = { ...prepared, action, reason };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded),
    event(stopTurn, stopped)];
  const fixtureCheck = expect(await readFacts(events));
  fixtureCheck.toMatchObject({ memoryContext: {
    status: action, references: [personal], recallCalls: 1 } });
  events.push(event('late', { ...loaded, callDigest: 'e'.repeat(64),
    dispatchDigest: 'f'.repeat(64) }));
  await assert.rejects(readFacts(events), Error);
}
it.each([[ContextExample.Invalidated, 'expired'], [ContextExample.Invalidated, 'access_changed'],
  [ContextExample.Ended, ContextExample.Ended]])(
  'retains evidence and refuses late delivery after %s (%s)', terminal);

/** Count empty replies towards the limit without evicting earlier references. */
async function recallLimit()
{
  const events = [event(ContextExample.Prepared, prepared)];
  for (let index = 0; index < 4; index++) {
    const digit = String(index);
    const digest = digit.repeat(64);
    const next = { ...loaded, additions: [], byteCount: 16384,
      callDigest: digest, dispatchDigest: digest };
    events.push(event(`call-${index}`, next));
  }
  const fixtureCheck = expect(await readFacts(events));
  fixtureCheck.toMatchObject({ memoryContext: {
    recallCalls: 4, recallBytes: 65536, references: [] } });
  events.push(event('fifth', { ...loaded, additions: [], byteCount: 0 }));
  await assert.rejects(readFacts(events), Error);
}
it('counts empty recalls and refuses a fifth reply without dropping earlier evidence', recallLimit);

/** Count each distinct reference once across initial input and later recalls. */
async function referenceLimit()
{
  const additions: Array<typeof personal> = [];
  for (let index = 0; index < 32; index++) {
    additions.push({ ...personal, memoryId: `fact-${index}` });
  }
  const initial = { ...loaded, delivery: initialLoad, callDigest: null, dispatchDigest: null,
    additions, byteCount: 16384 };
  const events = [event(ContextExample.Prepared, prepared), event(initialLoad, initial)];
  const repeated = { ...loaded, additions: [additions[0]!] };
  events.push(event('repeated', repeated));
  const fixtureCheck = expect(await readFacts(events));
  fixtureCheck.toMatchObject({ memoryContext: { recallCalls: 1 } });
  events.push(event('overflow', { ...loaded, callDigest: 'e'.repeat(64),
    dispatchDigest: 'f'.repeat(64) }));
  await assert.rejects(readFacts(events), Error);
}
it('counts unique references across initial input and recall, with no eviction', referenceLimit);

/** Reject private text and derived text fields in the event payload. */
function privateFields(field: string)
{
  const definition = getEventDefinition(type);
  assert.notEqual(definition, undefined);
  const data = { ...loaded, [field]: 'private-canary' };
  assert.equal(definition!.dataSchema.safeParse(data).success, false);
}
it.each([MessageField.Text, 'ciphertext', 'keyId', 'result', 'textDigest'])(
  'refuses private payload field %s', privateFields);

/** Reject records written by the wrong principal or to the wrong conversation. */
function untrusted(patch: Partial<EventEnvelope>)
{
  assert.equal(parseEventByType(event('valid', loaded)).success, true);
  assert.equal(parseEventByType(event('invalid', loaded, patch)).success, false);
}
it.each([{ source: 'computer-bridge' }, { subject: 'conversation-other' },
  { report: { computerId: 'computer', sequence: 1, digest: 'a'.repeat(64) } }])(
  'refuses computer reports and a mismatched stream: %j', untrusted);

/** Require a single preparation before any references are loaded. */
async function needsPreparation()
{
  await assert.rejects(readFacts([event(ContextExample.Loaded, loaded)]), Error);
  const events = [event(ContextExample.Prepared, prepared), event('again', prepared)];
  await assert.rejects(readFacts(events), Error);
}
it('requires exactly one preparation before any load', needsPreparation);

const tooManyReferences = new Array<typeof personal>(21);
tooManyReferences.fill(personal);
const invalidRecords = [
  { additions: tooManyReferences }, { byteCount: 16385 },
  { byteCount: 1.5 }, { reason: privateWords },
  { callDigest: null }, { dispatchDigest: null },
  { additions: [{ ...personal, revision: 0 }] },
  { scopePositions: [{ scopeId: personal.scopeId, position: -1 }] },
  { additions: [{ ...personal, text: 'private-canary' }] },
];

/** Exercise malformed references and invalid load limits. */
function invalidRecord(patch: object)
{
  assert.equal(parseEventByType(event('valid', loaded)).success, true);
  assert.equal(parseEventByType(event('invalid', { ...loaded, ...patch })).success, false);
}
it.each(invalidRecords)('refuses malformed evidence: %j', invalidRecord);

/** Keep a loaded fact tied to its original revision. */
async function changedReference()
{
  const next = { ...loaded, callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64),
    additions: [{ ...personal, revision: 2 }] };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded),
    event('changed', next)];
  await assert.rejects(readFacts(events), Error);
}
it('refuses replacing an already loaded revision', changedReference);

/** Check that parallel readers see the same saved evidence. */
async function concurrentReads()
{
  const saved = fixture([event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded)]);
  const results = await Promise.all([saved.read(), saved.read()]);
  const responseCheck = expect(results[0]);
  responseCheck.toEqual(results[1]);
  const responseCheckAgain = expect(results[0]);
  responseCheckAgain.toMatchObject({ memoryContext: { recallCalls: 1, references: [personal] } });
}
it('does not count a call twice when two summary reads race', concurrentReads);

/** Reject a record that exceeds the allowed size. */
function oversizedRecord()
{
  assert.equal(parseEventByType(event('x'.repeat(16384), loaded)).success, false);
}
it('refuses a complete evidence event above the byte limit', oversizedRecord);

/** Stop accepting Memory delivery after turn completion. */
async function turnClosed()
{
  const closed = event('closed', { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId },
    { type: ContextExample.Completed });
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded), closed];
  const fixtureCheck = expect(await readFacts(events));
  fixtureCheck.toMatchObject({ turnEnded: true, memoryContext: {
    status: ContextExample.Ended, references: [personal], executionAvailable: false } });
  events.push(event('late', { ...loaded, callDigest: 'e'.repeat(64),
    dispatchDigest: 'f'.repeat(64) }));
  await assert.rejects(readFacts(events), Error);
}
it('keeps references when the turn closes and refuses later load records', turnClosed);

/** Apply conversation closure consistently to live and replayed contexts. */
async function participationClose(lateDelivery: typeof initialLoad | typeof recallCall)
{
  const nats = await natsFixture();
  try {

    /** Record one more change for the next read. */
    async function append(saved: EventEnvelope)
    {
      const expectedSequence = await nats.store.head(saved.subject);
      const result = await nats.store.append({ event: saved, expectedSequence });
      assert.equal(result.status, WorkStatus.Appended);
    }
    await append(event(ContextExample.Prepared, prepared));
    if (lateDelivery === recallCall) {
      await append(event(ContextExample.Loaded, loaded));
    }
    const warm = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
    const references = lateDelivery === recallCall ? [personal] : [];
    const status = lateDelivery === recallCall ? ContextExample.Loaded : ContextExample.Prepared;
    const memoryContextCheck = expect(warm.memoryContext);
    memoryContextCheck.toMatchObject({ status, references });

    const close = envelope('test', 'participation-chat', 'conversation.closed', {
      conversationId: ContextExample.ChatId, closedBy: ActorId.Alice,
    });
    await append(close);
    const coldStore = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
    for (const store of [nats.store, coldStore]) {
      const facts = await readChatFacts(store, 'test', ContextExample.ChatId, ContextExample.TurnId);
      const beforeLateDelivery = expect.soft(facts);
      beforeLateDelivery.toMatchObject({ turnEnded: false, conversationClosed: true,
        memoryContext: { status: ContextExample.Ended, references, executionAvailable: false } });
    }

    const lateLoad = lateDelivery === initialLoad
      ? { ...loaded, delivery: initialLoad, callDigest: null, dispatchDigest: null }
      : { ...loaded, callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64) };
    await append(event('late-load', lateLoad));
    for (const store of [nats.store, coldStore]) {
      const reading = readChatFacts(store, 'test', ContextExample.ChatId, ContextExample.TurnId);
      if (lateDelivery === initialLoad) {
        await assert.rejects(reading, /Memory evidence arrived after the turn closed/u);
      } else {
        const replayed = expect(await reading);
        replayed.toMatchObject({ turnEnded: false, conversationClosed: true,
          memoryContext: { status: ContextExample.Ended, reason: ContextExample.Ended,
            references: [personal],
            recallCalls: 2, recallBytes: 200, executionAvailable: false } });
      }
    }
  } finally {
    await nats.close();
  }
}
it.each([initialLoad, recallCall] as const)(
  'keeps a participation close terminal when later %s evidence arrives',
  participationClose);

/** Compare warm projection reads with a fresh read after an intervening write. */
async function savedAppendRace()
{
  const nats = await natsFixture();
  try {
    const first = { event: event(ContextExample.Prepared, prepared), expectedSequence: 0 };
    const saved = await nats.store.append(first);
    assert.equal(saved.status, WorkStatus.Appended);
    if (saved.status !== WorkStatus.Appended) {
      throw new Error('Preparation was not saved');
    }
    const firstLoad = { event: event(ContextExample.Loaded, loaded), expectedSequence: saved.sequence };
    const secondLoad = { event: event('racing', loaded), expectedSequence: saved.sequence };
    const appends = [nats.store.append(firstLoad), nats.store.append(secondLoad)];
    const results = await Promise.all(appends);

    /** Read the recorded Memory state for comparison. */
    function status(result: typeof results[number])
    {
      return result.status;
    }
    const statuses = results.map(status);
    const sortCheck = expect(statuses.sort());
    sortCheck.toEqual([WorkStatus.Appended, 'conflict']);
    // Discard the successful reply and rebuild from the event store alone.
    const coldStore = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
    const facts = await readChatFacts(coldStore, 'test', ContextExample.ChatId, ContextExample.TurnId);
    const factsCheck = expect(facts);
    factsCheck.toMatchObject({ memoryContext: { recallCalls: 1, references: [personal],
      executionAvailable: false } });
  } finally {
    await nats.close();
  }
}
it('keeps one durable load when conditional appends race and the reply is lost', savedAppendRace);

/** Reject repeated references in a single load. */
async function rejectsDuplicateAdditions()
{
  const duplicate = { ...loaded, additions: [personal, personal] };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, duplicate)];
  await assert.rejects(readFacts(events), /Memory reference changed or repeated/u);
}
it('refuses two additions of the same fact in one reply', rejectsDuplicateAdditions);

/** Distinguish equal fact identifiers that belong to different scopes. */
async function keepsEqualIdsInDifferentScopes()
{
  const sameId = { ...shared, memoryId: personal.memoryId };
  const additions = [personal, sameId];
  const scopePositions = [
    { scopeId: personal.scopeId, position: 1 }, { scopeId: shared.scopeId, position: 2 },
  ];
  const next = { ...loaded, additions, scopePositions };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, next)];
  const facts = await readFacts(events);
  const referencesCheck = expect(facts.memoryContext?.references);
  referencesCheck.toEqual(additions);
}
it('keeps equal memory ids in different scopes as separate references',
  keepsEqualIdsInDifferentScopes);

const invalidPositions = [
  { name: 'duplicate', positions: [
    { scopeId: personal.scopeId, position: 1 }, { scopeId: personal.scopeId, position: 1 },
  ] },
  { name: 'backwards', positions: [{ scopeId: personal.scopeId, position: 0 }] },
  { name: missingTurn, positions: [] },
];

/** Refuse a scope position that cannot justify the loaded references. */
async function refusesInvalidPositions(change: typeof invalidPositions[number])
{
  const next = { ...loaded, callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64),
    scopePositions: change.positions };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded),
    event('next', next)];
  await assert.rejects(readFacts(events), /Memory scope position/u);
}
it.each(invalidPositions)('refuses $name positions in a later recall', refusesInvalidPositions);

/** Keep each context within the maximum number of source scopes. */
async function refusesFourthScope()
{
  const third = { scopeId: 'e'.repeat(64), memoryId: 'third', revision: 1 };
  const additions = [personal, shared, third];
  const scopePositions: Array<{ scopeId: string; position: number }> = [];
  for (const reference of additions) {
    scopePositions.push({ scopeId: reference.scopeId, position: 1 });
  }
  const first = { ...loaded, additions, scopePositions };
  const fourth = { scopeId: 'f'.repeat(64), memoryId: 'fourth', revision: 1 };
  const next = { ...loaded, callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64),
    additions: [fourth], scopePositions: [{ scopeId: fourth.scopeId, position: 2 }] };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, first),
    event('next', next)];
  await assert.rejects(readFacts(events), /Memory scope limit exceeded/u);
}
it('refuses a fourth scope accumulated across replies', refusesFourthScope);

/** Forbid another initial load after the turn has started. */
async function refusesLateInitialLoad(firstDelivery: typeof initialLoad | typeof recallCall)
{
  const initial = { ...loaded, delivery: initialLoad, callDigest: null, dispatchDigest: null };
  const first = firstDelivery === initialLoad ? initial : loaded;
  const events = [event(ContextExample.Prepared, prepared), event('first', first), event('late', initial)];
  await assert.rejects(readFacts(events), /Initial memory already loaded/u);
}
it.each([initialLoad, recallCall] as const)(
  'refuses initial input after an earlier %s reply', refusesLateInitialLoad);

/** Prevent a dispatch from being counted twice. */
async function refusesReusedDispatch()
{
  const next = { ...loaded, callDigest: 'e'.repeat(64) };
  const events = [event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded),
    event('next', next)];
  await assert.rejects(readFacts(events), /Memory call already recorded/u);
}
it('refuses a reused dispatch with a different call digest', refusesReusedDispatch);

/** Keep one reader from changing the references seen by another. */
async function keepsReturnedMemorySeparate()
{
  const saved = fixture([event(ContextExample.Prepared, prepared), event(ContextExample.Loaded, loaded)]);
  const first = await saved.read();
  first.memoryContext!.references[0]!.revision = 99;
  first.memoryContext!.scopePositions[0]!.position = 99;
  const second = await saved.read();
  const referencesCheck = expect(second.memoryContext?.references);
  referencesCheck.toEqual([personal]);
  const scopePositionsCheck = expect(second.memoryContext?.scopePositions);
  scopePositionsCheck.toEqual([{ scopeId: personal.scopeId, position: 1 }]);
}
it('keeps changes to returned memory separate from saved accounting', keepsReturnedMemorySeparate);
