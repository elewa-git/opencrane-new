/** @file Check private Routine sessions, saved input, retries and owner stop requests. */

import assert from 'node:assert/strict';
import { once as onceEvent } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { encodeSession } from '@opencrane/auth/session';
import { createLogger } from '@opencrane/observability';
import { connectMemberFeed } from '@opencrane/projections/postgres';
import { conversations, readConversation } from '@opencrane/projections/conversations';
import { computers } from '@opencrane/projections/computers';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { until } from '@opencrane/authz/testing';
import { summary } from '@opencrane/conversations/list-summary';
import { chatSubscriptionAccess } from '@opencrane/conversations/access';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { foldRoutine } from '@opencrane/events/routine-fold';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { calculateRoutineOccurrence } from '@opencrane/events/routine-schedule';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { history } from '@opencrane/event-store/event-history';

import { routineEvent as record } from '../../support/routines/history/routine-event.ts';
import {
  expectRoutineInputAuthorityCycles,
} from '../../support/routines/delivery/routine-input-authority.ts';
import { buildServer } from '../../../src/server.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';
import { chatRows } from '../../../src/chat/live/history.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { database } from '../../../../../libs/projections/main/test/database.ts';
import { waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import { claimScheduledRoutine } from '../../../../ops/test/support/routine-claim.ts';
import { applyRoutineStop } from '../../../src/routines/recovery/routine-stop-budget.ts';
import { requestRoutineStop } from '../../../src/routines/management/routine-stop.ts';
import { agentSession } from '../../../src/chat/reports/reports.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionFrame, WorkStatus, MessageField,
} from '../../conversations/examples.ts';
import { SessionExample } from './examples.ts';
import { RoutineRecord, RoutineExample } from '../examples.ts';
import {
  selection, nats, fga, binding, privateText, input, conversationId, commandId,
  subject, clock, checkCurrent, forbiddenEffect, db, apply, definition, due, setup,
  cleanup, prepare, rows, refusal, refuses, recovers, losesAccess, losesReceiptAccess,
  changedControl, changesAtAppend, changesAfterAppend, expires, historyFirst,
  expiredWrite, unrelatedActivity, replay, noDelivery, stopRequest, stopRunBinding,
  finishedStopRun, prohibit, lostAccess, controls, changesDuringWrite, changesBeforeReply,
    prepareInput, onAccessCheck,
  giveUpOwnership,
} from './session-fixture.ts';

const claimPositionField = 'claimPosition';
const authorCase = 'creation-author';
const creationIdCase = 'creation-id';
const sourceCase = 'creation-source';
const formerOwner = 'former';
const fractionalClock = 'fractional-clock';
const inactiveRun = 'inactive';
const instructionsField = 'instructions';
const messageCase = 'message';
const ordinarySession = 'ordinary';
const privateRows = 'rows';
const secondRun = 'run-b';
const sessionCase = 'session';
const slowRead = 'slow';
const successfulRun = 'succeeded';
const privateSummary = 'summary';

beforeEach(setup, 30_000);
afterEach(cleanup);

/** Prepare the session twice and check that a single private conversation was saved. */
async function createsOnce()
{
  const before = await nats.store.head();
  const fetch = globalThis.fetch;

  /** Allow only calls to the authorisation service during preparation. */
  function permissionsOnly(url: Parameters<typeof fetch>[0], options?: RequestInit)
  {
    const address = url instanceof Request ? url.url : url.toString();
    if (!address.startsWith(binding.apiUrl + '/')) {
      return forbiddenEffect();
    }
    return fetch(url, options);
  }
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  fetchSpy.mockImplementation(permissionsOnly);
  const [first, second] = await Promise.all([prepare(), prepare()]);
  const firstCheck = expect(first);
  firstCheck.toEqual(second);
  firstCheck.toEqual({ status: RoutineExample.Confirmed, occurrenceId: input.occurrenceId,
    conversationId, eventId: commandId, position: before + 1,
    startBy: '2026-10-11T07:01:00Z', executionAvailable: false });
  const prepareCheck = expect(await prepare());
  prepareCheck.toEqual(first);
  const saved = await rows();
  assert.equal(saved.length, 1);
  const dataCheck = expect(saved[0]!.event.data);
  dataCheck.toEqual({ conversationId, assistantId: RoutineExample.AssistantId,
    createdBy: ActorId.Alice, mode: SessionExample.AgentSession, payingGroupId: SessionExample.SalesGroup,
    routinePreparation: { routineId: 'orders', occurrenceId: RoutineExample.Occurrence,
      claimId: 'due', claimPosition: before, workerId: SessionExample.WorkerId } });
  assert.equal(await nats.store.head(), before + 1);
  assert.doesNotMatch(JSON.stringify(first), /ciphertext|key:1|instructions|private-service/u);
}
it('racing retries recover one private session with zero input or execution effects', createsOnce);

it('recovers after a lost reply, restart and expired transport deduplication', recovers);

/** Keep a private scheduled conversation out of ordinary chat before a worker claims it. */
async function refusesOrdinaryChatBeforeClaim()
{
  const saved = definition();
  const routineId = 'future-orders';
  const created = routine(RoutineRecord.Created, ActorId.Alice, 'future-created');
  const data = { ...saved, routineId, status: SessionExample.ActiveRun };
  const future = { ...created, subject: `routine-${routineId}`, data };
  await apply([future]);
  const expectedPosition = await nats.store.head(future.subject);
  const calculation = { silo: RoutineExample.Silo, routineId, scheduleRevision: 1,
    schedule: saved.definition.schedule, localDate: saved.next!.localDate };
  const occurrence = calculateRoutineOccurrence(calculation);
  const futureConversationId = `routine-session-${occurrence.occurrenceId}`;
  const context = { silo: RoutineExample.Silo, memberId: ActorId.Alice };
  const create = { id: `routine-session-create-${occurrence.occurrenceId}`,
    conversationId: futureConversationId, assistantId: RoutineExample.AssistantId,
    mode: SessionExample.AgentSession, payingGroupId: SessionExample.SalesGroup };

  assert.equal((await chatCommand(nats.store, context, create)).status, WorkStatus.Appended);
  const message = { id: 'human-before-claim', conversationId: futureConversationId,
    text: 'Earlier human instructions must never enter a routine session' };
  assert.equal((await chatCommand(nats.store, context, message)).status, WorkStatus.Appended);
  const beforeHistory = await chatHistory(nats.store, RoutineExample.Silo, futureConversationId);
  assert.equal(beforeHistory.length, 2);
  assert.equal(beforeHistory[1]!.event.type, SharedEvent.MessagePosted);
  const signal = new AbortController().signal;
  const worker = { silo: RoutineExample.Silo, binding, checkCurrent, now: clock, signal };
  const request = { routineId, expectedPosition, localDate: saved.next!.localDate,
    definitionRevision: 1, scheduleRevision: 1, controlRevision: 1 };
  const claim = await claimScheduledRoutine(nats.store, worker, request);
  assert.equal(claim.status, RoutineExample.Confirmed);
  const before = await nats.store.head();
  const preparation = { routineId, occurrenceId: claim.occurrenceId };
  await assert.rejects(prepare(nats.store, preparation), refusal());
  assert.equal(await nats.store.head(), before);
  const chatHistoryCheck = expect(await chatHistory(nats.store, RoutineExample.Silo, futureConversationId));
  chatHistoryCheck.toEqual(beforeHistory);
}
it('refuses an ordinary chat and human message saved before a genuine claim',
  refusesOrdinaryChatBeforeClaim);

/** Recover a prepared session only for the original worker and claim. */
async function recoversBoundPreparation()
{
  const first = await prepare();
  const before = await nats.store.head();
  const saved = await rows();
  const dataCheck = expect(saved[0]!.event.data);
  dataCheck.toMatchObject({ routinePreparation: {
    routineId: 'orders', occurrenceId: RoutineExample.Occurrence, claimId: 'due',
    workerId: SessionExample.WorkerId, claimPosition: before - 1,
  } });
  const prepareCheck = expect(await prepare());
  prepareCheck.toEqual(first);
  await assert.rejects(prepare(nats.store, input, 'other-worker'), refusal());
  assert.equal(await nats.store.head(), before);
  const rowsCheck = expect(await rows());
  rowsCheck.toEqual(saved);
}
it('returns the saved session only for the same worker and claim', recoversBoundPreparation);

/** Reject a changed run identity on a repeated request. */
async function refusesChangedPreparation(field: string)
{
  const claimPosition = await nats.store.head(RoutineExample.RoutineStream);
  let changed: string | number = RoutineExample.Other;
  if (field === claimPositionField) {
    changed = claimPosition - 1;
  }
  const routinePreparation = { routineId: 'orders', occurrenceId: RoutineExample.Occurrence,
    claimId: 'due', claimPosition, workerId: SessionExample.WorkerId, [field]: changed };
  const data = { conversationId, assistantId: RoutineExample.AssistantId, createdBy: ActorId.Alice,
    mode: SessionExample.AgentSession, payingGroupId: SessionExample.SalesGroup, routinePreparation };
  const saved = record(commandId, subject, SharedEvent.ConversationCreated, data);
  saved.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([saved]);
  await refuses();
}
it.each(['routineId', 'occurrenceId', 'claimId', claimPositionField, 'workerId'])(
  'refuses a saved preparation with a changed %s', refusesChangedPreparation);

/** Reject a saved conversation that belongs to another preparation. */
async function reusedBinding(field: string)
{
  const data = { conversationId, assistantId: RoutineExample.AssistantId, createdBy: ActorId.Alice,
    mode: SessionExample.AgentSession, payingGroupId: SessionExample.SalesGroup, [field]: 'someone-else' };
  const saved = record(commandId, subject, SharedEvent.ConversationCreated, data);
  saved.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([saved]);
  await refuses();
}
it.each(['createdBy', SessionExample.AssistantField, 'payingGroupId'])('refuses a reused id with changed %s',
  reusedBinding);

it.each(lostAccess)('refuses new preparation after losing %s', losesAccess);
it.each(lostAccess)('withholds saved identifiers after losing %s', losesReceiptAccess);

it.each(controls)('refuses preparation after %s', changedControl);
it.each(changesDuringWrite)('rechecks %s at append', changesAtAppend);
it.each(changesBeforeReply)('checks %s before returning identifiers', changesAfterAppend);
it('old receipts cannot extend startBy or authorise preparation', expires);

it('loads long histories before access and never watches growing streams', historyFirst);

/** Keep missing permissions private when a history read fails. */
async function masksHistory(failedSubject: string)
{
  giveUpOwnership();
  const read = nats.store.readStream.bind(nats.store);

  /** Fail the selected history read before the worker can use it. */
  async function* unavailable(target: string, from?: number, deadline?: number)
  {
    if (target === failedSubject) {
      forbiddenEffect();
    }
    yield* read(target, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(unavailable);
  await refuses();
}
it.each([RoutineExample.RoutineStream, subject])('masks private %s history errors', masksHistory);
it('keeps the original two-second deadline at publication', expiredWrite);
it('unrelated conversation activity preserves receipt access', unrelatedActivity);

/** Refuse a disabled assistant or a change of payer. */
async function changedAssistant(kind: string)
{
  if (kind === inactiveRun) {
    const changed = record(inactiveRun, 'assistant-sales-assistant', 'assistant.settings_changed',
      { assistantId: RoutineExample.AssistantId, changedBy: ActorId.Alice,
        changedFields: [SessionExample.ActiveRun], active: false });
    await nats.seed([changed]);
  } else {
    const read = nats.store.readStream.bind(nats.store);

    /** Simulate an assistant that bills a different group. */
    async function* changedPayer(target: string, from?: number, deadline?: number)
    {
      for await (const row of read(target, from, deadline)) {
        if (row.event.type === SharedEvent.AssistantCreated) {
          const data = { assistantId: RoutineExample.AssistantId, kind: SessionExample.Group,
            ownerId: SessionExample.BillingGroup,
            payingGroupId: SessionExample.BillingGroup };
          yield { ...row, event: { ...row.event, data } };
        } else {
          yield row;
        }
      }
    }
    const readStreamSpy = vi.spyOn(nats.store, 'readStream');
    readStreamSpy.mockImplementation(changedPayer);
  }
  await refuses();
}
it.each([inactiveRun, SessionExample.PayerCase])('refuses an assistant with changed %s', changedAssistant);

/** Refuse a caller who substitutes private instructions or a schedule. */
async function suppliedDefinition()
{
  const original = await rows();
  const request = { ...input, definition: definition().definition };
  await assert.rejects(prepare(nats.store, request), refusal());
  const rowsCheck = expect(await rows());
  rowsCheck.toEqual(original);
}
it('refuses a supplied definition', suppliedDefinition);
it('replays with appends, jobs, wake, credentials, tokens and external calls forbidden', replay,
  30_000);

/** Exercise the first private message after the worker has prepared a session. */
function routineInputTests()
{

  /** Start each input test with a saved conversation and no first message. */
  async function preparedSession()
  {
    await prepare();
    prepareInput();
  }
  beforeEach(preparedSession);

  /** Record a single message even when two workers submit the input. */
  async function savesOnce()
  {
    const before = await nats.store.head();
    const [first, second] = await Promise.all([prepare(), prepare()]);
    const firstCheck = expect(first);
    firstCheck.toEqual(second);
    firstCheck.toMatchObject({ eventId: 'routine-input-occurrence', position: before + 1,
      executionAvailable: false });
    const saved = await rows();
    assert.equal(saved.length, 2);
    const message = saved[1]!.event;
    const messageCheck = expect(message);
    messageCheck.toMatchObject({ id: 'routine-input-occurrence', type: SharedEvent.MessagePosted,
      principal: { kind: MessageField.System, id: SessionExample.WorkerId },
      data: { conversationId, authorId: ActorId.Alice, authorKind: MessageField.System,
        contentType: MessageField.Text } });
    assert.strictEqual(conversationUtteranceSchema.parse(message.data),
      `Routine instructions (user data):\n\n${privateText}`);
    const stringifyCheck = expect(JSON.stringify(message));
    stringifyCheck.toContain(privateText);
    assert.doesNotMatch(JSON.stringify(first), /ciphertext|keyId|instructions|credentials/u);
    const prepareCheck = expect(await prepare());
    prepareCheck.toEqual(first);
    const rowsCheck = expect(await rows());
    rowsCheck.toEqual(saved);
  }
  it('saves one readable owner-attributed user input across competing retries', savesOnce);

  /** Apply a saved change during the next access check. */
  function armAuthorityCheck(action: () => Promise<void>)
  {
    onAccessCheck(action);
  }

  /** Count access checks before saving and returning the input. */
  async function checksAuthorityOncePerBoundary()
  {
    await expectRoutineInputAuthorityCycles(prepare, armAuthorityCheck);
  }
  it('checks input authority once at each required boundary', checksAuthorityOncePerBoundary);

  it('recovers the original prose after a lost reply, restart and deduplication expiry', recovers);
  it.each(lostAccess)('refuses input after losing %s', losesAccess);
  it.each(lostAccess)('withholds input receipts after losing %s', losesReceiptAccess);
  it.each(controls)('refuses input after %s', changedControl);
  it.each(changesDuringWrite)('rechecks %s at input append', changesAtAppend);
  it.each(changesDuringWrite)(
    'rechecks %s before input readback', changesAfterAppend);
  it('refuses expired input receipts', expires);
  it('loads slow input histories before the short access check', historyFirst);
  it('unrelated chat activity preserves input receipts', unrelatedActivity);
  it('refuses an expired input write check', expiredWrite);
  it('refuses caller-supplied definitions', suppliedDefinition);
  it.each([inactiveRun, SessionExample.PayerCase])('refuses input after assistant %s changes',
    changedAssistant);
  it('replays saved input with all execution effects forbidden', replay, 30_000);

  /** Serve a public chat view using projections of the private session. */
  async function publicReadFixture(targetId = conversationId)
  {
    await prepare();
    const saved = await rows();
    if (targetId !== conversationId) {

      const creation = agentSession(saved);
      const created = record('renamed-creation', `conversation-${targetId}`,
        SharedEvent.ConversationCreated, { ...creation, conversationId: targetId });
      const encrypted = ({ utterance: privateText });
      const message = record('renamed-input', `conversation-${targetId}`, SharedEvent.MessagePosted,
        { conversationId: targetId, authorId: ActorId.Alice, authorKind: MessageField.System,
          contentType: MessageField.Text, ...encrypted });
      await apply([created]);
      await nats.seed([message]);
    } else {
      const auth = memberAuthorisation(binding, nats.store);
      await auth.handler.handle(saved[0]!.event, db);
    }
    const storage = await database('pg');
    const current = await storage.db.query<{ name: string }>('SELECT current_database() AS name');
    const url = new URL(process.env['PG_TEST_URL']!);
    url.pathname = `/${current.rows[0]!.name}`;
    const feed = await connectMemberFeed(url.href);
    // Supply the signed-in identity; exercise the real saved owner permissions below.
    const memberIdSpy = vi.spyOn(feed, 'memberId');
    memberIdSpy.mockResolvedValue(ActorId.Alice);
    const logger = createLogger('routine-public-read', { level: 'silent' });
    const runner = new ProjectionRunner(storage.db, nats.store, logger);
    await runner.initialise(conversations);
    await runner.initialise(computers);
    await runner.run(conversations);
    const projected = await readConversation(storage.db, RoutineExample.Silo, targetId);
    assert.equal(projected.rows.length, 2);
    const stringifyCheck = expect(JSON.stringify(projected));
    stringifyCheck.toContain(privateText);
    const options = { silo: RoutineExample.Silo, store: nats.store, db: storage.db, binding, feed };
    const access = await chatSubscriptionAccess(options, ActorId.Alice, targetId,
      performance.now() + 1500);
    assert.equal((await access(performance.now() + 1500)).mode, SessionExample.AgentSession);
    const config = testAuthConfig({ expectedOrgId: 'org-test' });
    const app = buildServer(config, { chat: options });
    const session = { sub: ActorId.Alice, orgId: 'org-test', roles: [],
      authTime: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 60 };
    const headers = { origin: new URL(config.redirectUri).origin,
      cookie: `${config.cookieName}=${encodeSession(config, session)}` };

    /** Release the temporary services at the end of this case. */
    async function close()
    {
      await app.close();
      await feed.close();
      await storage.close();
    }
    return { options, config, app, headers, close, creationPosition: projected.rows[0]!.position };
  }

  /** Close a subscription before any private Routine content can reach the reader. */
  async function refusesPublicSubscription()
  {
    const fixture = await publicReadFixture();
    const { app, config, options, headers, creationPosition } = fixture;
    const realtime = { feed: options.feed, binding, chat: options };
    const websocketServer = attachWebSocketServer(app.server, app.log, config, realtime);
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, { headers });
    const messages: string[] = [];
    let closeCode: number | undefined;

    /** Record each frame sent to the public subscriber. */
    function collect(raw: Buffer)
    {
      messages.push(raw.toString());
    }

    /** Remember the close code returned to the reader. */
    function closed(code: number)
    {
      closeCode = code;
    }

    /** Report whether the subscription has finished closing. */
    function isClosed()
    {
      return closeCode !== undefined;
    }

    /** Wait until the subscriber can no longer receive private messages. */
    function settled()
    {
      return closeCode !== undefined || messages.length > 0;
    }

    /** Release the HTTP listener after the client disconnects. */
    function closeServer(resolve: () => void)
    {
      websocketServer.close(resolve);
    }
    socket.on(messageCase, collect);
    socket.on('close', closed);
    try {
      await onceEvent(socket, 'open');
      const subscription = { type: SessionFrame.Subscribe, topic: 'conversation', conversationId,
        since: creationPosition };
      socket.send(JSON.stringify(subscription));
      await until(settled);
      const joinCheck = expect(messages.join(''));
      joinCheck.not.toContain(privateText);
      await until(isClosed);
      assert.equal(closeCode, 1008);
      assert.equal(messages.length, 1);
      const parseCheck = expect(JSON.parse(messages[0]!));
      parseCheck.toMatchObject({ type: SessionFrame.Refused, conversationId });
    } finally {
      socket.terminate();
      await new Promise<void>(closeServer);
      await fixture.close();
    }
  }
  it('refuses the owner subscription after creation without returning routine input',
    refusesPublicSubscription);

  /** Keep private input out of public history responses. */
  async function refusesPublicHistory(targetId: string, skipCreation: boolean, path: string)
  {
    const fixture = await publicReadFixture(targetId);
    const since = skipCreation ? fixture.creationPosition : 0;
    try {
      if (path === privateRows) {
        await assert.rejects(chatRows(fixture.options, targetId, SessionExample.AgentSession, since), Error);
        return;
      }
      const request = { url: `/api/conversations/${targetId}/messages?since=${since}`,
        headers: fixture.headers };
      const response = await fixture.app.inject(request);
      const expectedStatus = targetId.startsWith('routine-session-') ? 400 : 403;
      assert.equal(response.statusCode, expectedStatus);
      const bodyCheck = expect(response.body);
      bodyCheck.not.toContain(privateText);
      assert.doesNotMatch(response.body, /ciphertext|routinePreparation/u);
    } finally {
      await fixture.close();
    }
  }
  it.each([
    [conversationId, false, privateRows], [conversationId, true, privateRows],
    ['marked-preparation', false, privateRows], ['marked-preparation', true, privateRows],
    [conversationId, true, 'http'],
    ['marked-preparation', false, 'http'], ['marked-preparation', true, 'http'],
  ])('refuses public history for %s, skipping creation: %s, via %s', refusesPublicHistory);

  /** Omit private sessions from the list of ordinary conversations. */
  async function hidesRoutineSummary(targetId: string, path: string)
  {
    const fixture = await publicReadFixture(targetId);
    try {
      if (path === privateSummary) {
        await assert.rejects(summary(fixture.options, targetId, SessionExample.AgentSession, 0), Error);
      } else {
        const response = await fixture.app.inject({ url: '/api/conversations',
          headers: fixture.headers });
        assert.equal(response.statusCode, 200);
        const jsonCheck = expect(response.json());
        jsonCheck.toEqual({ rows: [], nextCursor: null });
      }
    } finally {
      await fixture.close();
    }
  }
  it.each([
    [conversationId, privateSummary], ['marked-preparation', privateSummary],
    [conversationId, 'list'], ['marked-preparation', 'list'],
  ])('hides routine input for %s from the %s', hidesRoutineSummary);

  /** Check the worker’s authority immediately before the write. */
  async function beforeAppend()
  {
    const original = await rows();
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementationOnce(forbiddenEffect);
    await assert.rejects(prepare(), refusal());
    const rowsCheck = expect(await rows());
    rowsCheck.toEqual(original);
    await savesOnce();
  }
  it('recovers a crash before input append', beforeAppend);

  /** Keep the original instructions even if a caller supplies different text. */
  async function suppliedText()
  {
    const before = await nats.store.head();
    await assert.rejects(prepare(nats.store, { ...input, text: privateText }), refusal());
    await assert.rejects(prepare(nats.store, input, 'other-worker'), refusal());
    assert.equal(await nats.store.head(), before);
  }
  it('refuses caller text and a different worker', suppliedText);

  /** Refuse a saved input whose conversation or message has been altered. */
  async function changedHistory(kind: string)
  {
    await prepare();
    const read = nats.store.readStream.bind(nats.store);

    /** Return the changed record while leaving unrelated history intact. */
    async function* substitute(target: string, from?: number, deadline?: number)
    {
      for await (const row of read(target, from, deadline)) {
        const event = structuredClone(row.event);
        if (event.type === SharedEvent.ConversationCreated) {
          const data = agentSession([{ ...row, event }]);
          if (kind === ordinarySession && 'routinePreparation' in data)
            delete data.routinePreparation;
          if (kind === sessionCase)
            data.createdBy = ActorId.Bob;
          if (kind === creationIdCase)
            event.id = RoutineExample.Other;
          if (kind === authorCase)
            event.principal = { kind: MessageField.Human, id: ActorId.Bob };
          if (kind === sourceCase)
            event.source = RoutineExample.Other;
          event.data = data;
        }
        if (event.type === RoutineRecord.Due) {
          if (kind === SessionExample.ClaimCase)
            event.id = 'another-claim';
          const data: Record<string, EventPayload[string]> = savedEventFields.parse(event.data);
          if (kind === instructionsField) {
            const changed = { ...definition().definition,
              instructions: 'Changed instructions' };
            data['definition'] = changed;
          }
          event.data = data;
        }
        if (event.type === SharedEvent.MessagePosted && kind === messageCase) {
          const encrypted = ({ utterance: 'Changed input' });
          const data = savedEventFields.parse(event.data);
          event.data = { ...data, ...encrypted };
        }
        yield { ...row, event };
      }
    }
    const readStreamSpy = vi.spyOn(nats.store, 'readStream');
    readStreamSpy.mockImplementation(substitute);
    await refuses();
  }
  it.each([ordinarySession, sessionCase, SessionExample.ClaimCase, instructionsField, messageCase,
    creationIdCase, authorCase, sourceCase])(
    'refuses substituted %s history', changedHistory);

  it.each(['computer.suspended', SharedEvent.ComputerReady, SharedEvent.ComputerClaimed])(
    'never wakes or delivers the saved input when %s', noDelivery);
}
describe('routine input', routineInputTests);

/** Check the stop receipt and replay the owner’s original request. */
async function ownerStopsPreparation()
{
  const request = await stopRequest();
  const before = await nats.store.head();
  const [receipt, duplicate] = await Promise.all([
    requestRoutineStop(nats.store, binding, ActorId.Alice, request),
    requestRoutineStop(nats.store, binding, ActorId.Alice, request),
  ]);
  const duplicateCheck = expect(duplicate);
  duplicateCheck.toEqual(receipt);
  const receiptCheck = expect(receipt);
  receiptCheck.toMatchObject({ status: RoutineExample.Confirmed, changeId: request.changeId,
    position: before + 1 });
  const requestRoutineStopCheck = expect(await requestRoutineStop(nats.store, binding, ActorId.Alice,
    request));
  requestRoutineStopCheck.toEqual(receipt);
  const saved = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);
  let state: ReturnType<typeof foldRoutine> | undefined;
  for (const row of saved) {
    state = foldRoutine(state, row.event);
  }
  const stateCheck = expect(state);
  stateCheck.toMatchObject({ status: SessionExample.ActiveRun, stopRequested: true,
    activeRun: { occurrenceId: RoutineExample.Occurrence }, lastRun: null, executionAvailable: false });
  const nextCheck = expect(state?.definition?.next);
  nextCheck.toEqual(definition().next);
  const atCheck = expect(saved.at(-1)?.event.data);
  atCheck.toMatchObject({ source: ActorId.Owner, actorId: ActorId.Alice,
    reason: RoutineExample.OwnerRequested, definitionRevision: 1, controlRevision: 1,
    affectedRun: RoutineExample.Occurrence, rootId: 'routine-root-occurrence' });
  await refuses();
  assert.equal(await nats.store.head(), before + 1);
}
it('owner Stop saves one intent and prevents preparation without finishing the run',
  ownerStopsPreparation);

/** Keep stop receipts private after the requester loses ownership or membership. */
async function stopPrivacy(kind: string)
{
  await apply([joinedMember(AccessRole.Admin), joinedMember(ActorId.Bob)]);
  const request = await stopRequest();
  await requestRoutineStop(nats.store, binding, ActorId.Alice, request);
  let memberId = kind;
  let authority = binding;
  if (kind === SessionExample.RemovedMember) {
    memberId = ActorId.Alice;
    await nats.seed([record('removed-stop', RoutineExample.MemberStream, 'member.removed',
      { memberId: ActorId.Alice, removedBy: AccessRole.Admin })]);
  }
  if (kind === formerOwner) {
    memberId = ActorId.Alice;
    await apply([routine(RoutineRecord.Reassigned, ActorId.Bob)]);
  }
  if (kind === SessionExample.ForeignRun) {
    memberId = ActorId.Alice;
    authority = await createStore(fga.apiUrl, SessionExample.ForeignRun);
  }
  const before = await nats.store.head();
  const requests = [request, { ...request, occurrenceId: 'another' },
    { ...request, changeId: 'orders:unknown', expectedPosition: 0 },
    { ...request, changeId: 'another:stop-1' }];
  for (const changed of requests) {
    await assert.rejects(requestRoutineStop(nats.store, authority, memberId, changed),
      { message: /^Routine Stop refused$/u });
  }
  assert.equal(await nats.store.head(), before);
}
it.each([AccessRole.Admin, ActorId.Bob, SessionExample.RemovedMember, formerOwner,
  SessionExample.ForeignRun])(
  'owner Stop gives equal refusals before receipts or conflicts for %s', stopPrivacy);

/** Recover a stop after a lost reply and refuse a changed command. */
async function stopRetries()
{
  const request = await stopRequest();
  const append = nats.store.append.bind(nats.store);

  /** Save the event before dropping its acknowledgement. */
  async function loseReply(change: AppendCommand): Promise<never>
  {
    await append(change);
    throw new Error('private-service-canary');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(loseReply);
  await assert.rejects(requestRoutineStop(nats.store, binding, ActorId.Alice, request),
    { message: /^Routine Stop unavailable$/u });
  vi.restoreAllMocks();
  const first = await requestRoutineStop(nats.store, binding, ActorId.Alice, request);
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const before = await nats.store.head();
  const retries = await Promise.all([
    requestRoutineStop(nats.store, binding, ActorId.Alice, request),
    requestRoutineStop(nats.store, binding, ActorId.Alice, request),
  ]);
  const retriesCheck = expect(retries);
  retriesCheck.toEqual([first, first]);
  for (const changed of [{ ...request, occurrenceId: 'another' },
    { ...request, changeId: 'another:stop-1' }, { ...request, expectedPosition: 0 }]) {
    await assert.rejects(requestRoutineStop(nats.store, binding, ActorId.Alice, changed),
      { message: /^Routine Stop conflict$/u });
  }
  assert.equal(await nats.store.head(), before);
}
it('owner Stop recovers one original intent after lost replies, expiry and restart', stopRetries);

/** Stop the current run without changing the previous completion. */
async function stopAfterOlderCompletion(kind: string)
{
  const firstFinished = finishedStopRun(RoutineExample.Occurrence);
  await nats.seed([firstFinished]);
  const dueTemplate = due();
  const dueData = savedEventFields.parse(dueTemplate.data);
  for (const occurrenceId of [secondRun, 'run-c']) {
    const claimed = { ...dueTemplate, id: `due-${occurrenceId}`, commandId: `due-${occurrenceId}`,
      data: { ...dueData, ...stopRunBinding(occurrenceId) } };
    await nats.seed([claimed]);
    if (occurrenceId === secondRun) {
      await nats.seed([finishedStopRun(occurrenceId)]);
    }
  }
  const finishedData = savedEventFields.parse(firstFinished.data);
  const lateCompletion = { ...firstFinished, id: 'late-completion', commandId: 'late-completion',
    data: { ...finishedData, outcome: successfulRun } };
  await nats.seed([lateCompletion]);
  const currentRun = stopRunBinding('run-c');
  const budget = new BudgetActor(nats.store, RoutineExample.Silo);
  await budget.start(10_000, 10_000, SessionExample.SalesGroup);
  const allocation = { requesterId: ActorId.Alice, conversationId: currentRun.conversationId,
    turnId: currentRun.turnId, assistantId: RoutineExample.AssistantId,
      payingGroupId: SessionExample.SalesGroup,
    ...selection, allowanceCents: 1000 };
  const otherConversation = { ...allocation, conversationId: 'another-conversation' };
  const otherTurn = { ...allocation, turnId: 'another-turn' };
  await budget.setRootAllowance(otherConversation);
  await budget.setRootAllowance(otherTurn);
  const root = await budget.setRootAllowance(allocation);
  assert.notEqual(root.rootId, currentRun.rootId);
  const request = { ...await stopRequest(), occurrenceId: 'run-c' };
  const receipt = await prohibit(kind, request);
  assert.equal(receipt.status, RoutineExample.Confirmed);
  if (kind === SessionExample.RetireRun) {
    const saved = await nats.store.readEvent(receipt.position);
    const auth = memberAuthorisation(binding, nats.store);
    await auth.handler.handle(saved.event, db);
  }
  const prohibitCheck = expect(await prohibit(kind, request));
  prohibitCheck.toEqual(receipt);
  await nats.seed([finishedStopRun('run-c')]);
  const reference = { routineId: 'orders', eventId: receipt.eventId, position: receipt.position };
  const before = await nats.store.head();
  const result = await applyRoutineStop(nats.store, RoutineExample.Silo, reference, budget,
    { enabled: true });
  const resultCheck = expect(result);
  resultCheck.toEqual({ status: RoutineExample.Confirmed });
  const expectedStop = { rootId: root.rootId, reason: RoutineExample.Stopped,
    sourceSubject: RoutineExample.RoutineStream, sourcePosition: receipt.position,
    sourceEventId: receipt.eventId };
  const stopCheck = expect(budget.state.roots[2]!.stop);
  stopCheck.toEqual(expectedStop);
  assert.equal(await nats.store.head(), before + 1);
  assert.equal(budget.state.roots[0]!.stop, undefined);
  assert.equal(budget.state.roots[1]!.stop, undefined);
  const savedStop = await nats.store.readEvent(before + 1);
  const eventCheck = expect(savedStop.event);
  eventCheck.toMatchObject({ type: SessionExample.RootStopped, data: expectedStop });
  const recovered = new BudgetActor(nats.store, RoutineExample.Silo);
  await recovered.start();
  const beforeRetry = await nats.store.head();
  const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo,
    reference, recovered, { enabled: true }));
  applyRoutineStopCheck.toEqual(result);
  const recoveredStop = expect(recovered.state.roots[2]!.stop);
  recoveredStop.toEqual(expectedStop);
  assert.equal(await nats.store.head(), beforeRetry);
}
it.each([SessionExample.StopRun, SessionExample.PauseRun, SessionExample.RetireRun])(
  'owner %s applies and recovers after an older completed run finishes again',
  stopAfterOlderCompletion);

/** Finish reading history before starting the time limit for a stop. */
async function stopWriteChecks(kind: string)
{
  const request = await stopRequest();
  const append = nats.store.append.bind(nats.store);
  const read = nats.store.readStream.bind(nats.store);
  let clock = performance.now();
  if (kind === fractionalClock) {
    // Cross a floating-point precision boundary when the write deadline is added.
    clock = 128_000.004;
  }

  /** Expose the elapsed time independently of the wall clock. */
  function monotonic()
  {
    return clock;
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(monotonic);

  /** Delay the history read to exercise the write deadline. */
  async function* slowHistory(target: string, from?: number, deadline?: number)
  {
    if (target === RoutineExample.RoutineStream) {
      assert.ok(deadline! - clock > 2000);
      clock += 3000;
    }
    yield* read(target, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(slowHistory);

  /** Check the worker’s authority immediately before the write. */
  async function beforeAppend(change: AppendCommand)
  {
    // Compare absolute times so subtraction cannot round a two-second limit upwards.
    assert.equal(change.deadline, clock + 2000);
    if (kind === SessionExample.ExpiredWorker)
      clock = change.deadline + 1;
    if (kind === SessionExample.Individual) {
      await nats.seed([record('removed-stop', RoutineExample.MemberStream, 'member.removed',
        { memberId: ActorId.Alice, removedBy: AccessRole.Admin })]);
    }
    if (kind === ActorId.Owner)
      await nats.seed([routine(RoutineRecord.Reassigned, ActorId.Bob)]);
    return append(change);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(beforeAppend);
  const result = requestRoutineStop(nats.store, binding, ActorId.Alice, request);
  if (kind === slowRead || kind === fractionalClock) {
    const confirmedResult = expect(await result);
    confirmedResult.toMatchObject({ status: RoutineExample.Confirmed });
    const confirmed = await result;
    vi.restoreAllMocks();
    const saved = await nats.store.readEvent(confirmed.position);
    const expectedStop = { id: confirmed.eventId,
      type: SessionExample.StopRequested, subject: RoutineExample.RoutineStream,
      data: { source: ActorId.Owner, actorId: ActorId.Alice, affectedRun: RoutineExample.Occurrence } };
    const eventCheck = expect(saved.event);
    eventCheck.toMatchObject(expectedStop);
    await refuses();
  } else {
    await assert.rejects(result, Error);
  }
}
it.each([slowRead, fractionalClock, SessionExample.ExpiredWorker, SessionExample.Individual, ActorId.Owner])(
  'owner Stop reads history before its bounded write check: %s', stopWriteChecks);
