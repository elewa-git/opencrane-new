/** @file Check which reviewed answers a side chat may share with the original conversation. */
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { OpenFgaClient } from '@openfga/sdk';
import type { FastifyRequest } from 'fastify';
import { expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { z } from 'zod';
import { bindingSchema } from '@opencrane/conversations/child-publication-checks';
import { envelope } from '@opencrane/event-store/model-event';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { sharedChildConversationSchema } from '@opencrane/events-conversations-membership/children';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { conversations } from '@opencrane/projections/conversations';
import { chatMessageSchema, chatRowSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { attachWebSocketServer } from '../../../../src/realtime/websocket.ts';
import { childFixture, childSession } from '../../../support/conversations/sessions/child-fixture.ts';
import {
  ChatEvent, ChatStream, Conversation, Person, Mode, Join, Content, Reply, Method,
  SocketCommand,
} from '../wire-examples.ts';
import {
  Publication, ReviewReply, ReviewChange, AccessChange, SignedField, ReviewStage,
  ReviewFixture,
} from './publication-cases.ts';

// Retain extra row fields so replay cannot hide an unexpected change in the feed.
const publicationRow = chatRowSchema.catchall(messageJsonSchema);
const publicationHistory = z.object({ rows: z.array(publicationRow) });

type PublicationWarning = [details: { operation: string }, message: string];
type PublicationLogger = { warn(...args: PublicationWarning): void };
type PublicationUpdate = z.output<typeof chatMessageSchema> | ChatRow['data'];
type Fixture = Awaited<ReturnType<typeof childFixture>>;
function request(context: Fixture, path: string, payload?: object, memberId: string = Person.Alice,
  child: string = Conversation.Child)
{
  const options = { method: payload ? Method.Post : Method.Get,
    url: `/api/conversations/${child}/${path}`, headers: context.headers(memberId),
    ...(payload === undefined ? {} : { payload }) };
  return context.app.inject(options);
}
async function savedResult(context: Fixture, kind: string = Publication.Final)
{
  const append = context.append;
  async function withSource(...args: Parameters<typeof append>)
  {
    if (args[0] === ChatStream.ChildTeam) {

      const encrypted = ({ utterance: 'Please investigate' });
      const data = { conversationId: Conversation.Parent, authorId: Person.Alice,
        authorKind: Content.Human,
        contentType: Content.Text, ...encrypted };
      const source = envelope(ReviewFixture.Silo, ChatStream.Parent, ChatEvent.Posted, data);
      source.id = 'hidden-source';
      await context.nats.seed([source]);
    }
    return append(...args);
  }
  await childSession({ ...context, append: withSource });
  if (kind === Publication.Human) {
    return { publicationKind: Publication.Interim, resultEventId: undefined,
      text: '  Reviewed answer  ' };
  }
  const common = { conversationId: Conversation.Child, turnId: ReviewFixture.SavedTurn };
  const start = { ...common, assistantId: 'child-assistant',
    executionMode: Mode.Restricted, sharingClass: Publication.SharedOnly };
  await append(ChatStream.Child, ChatEvent.TurnStarted, start, false);
  const encrypted = ({ utterance: 'Saved answer' });
  const data = { ...common, messageId: 'saved-message', contentType: Content.Text, ...encrypted };
  const result = await append(ChatStream.Child, ChatEvent.MessageCompleted, data, false);
  if (kind === Publication.Final) {
    await append(ChatStream.Child, ChatEvent.TurnCompleted, common, false);
  }
  return { publicationKind: kind, resultEventId: result.id, text: '  Reviewed answer  ' };
}
async function publishesOnce(kind: string)
{
  const publicationKind = kind === Publication.Human ? Publication.Interim : kind;
  const context = await childFixture();
  try {
    const input = await savedResult(context, kind);
    const before = await context.nats.store.head();
    const review = await request(context, 'publication-review', input);
    const reviewStatusCheck = expect(review.statusCode, review.body);
    reviewStatusCheck.toBe(200);
    const reviewReplyCheck = expect(messageJsonSchema.parse(review.json()));
    reviewReplyCheck.toMatchObject({ status: ReviewReply.Reviewed, text: 'Reviewed answer',
      publicationKind, parentConversationId: Conversation.Parent,
      audience: [Person.Alice, Person.Bob], publishedBy: Person.Alice });
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
    const payload = { id: ReviewFixture.Submission, review: review.json<{ review: string }>().review,
      text: 'Reviewed answer' };
    const unrelated = { conversationId: Conversation.Parent, authorId: Person.Alice,
      authorKind: Content.Human,
      contentType: Content.Text, ...({ utterance: 'Unrelated message' }) };
    await context.append(ChatStream.Parent, ChatEvent.Posted, unrelated, false);
    await context.append(ChatStream.ChildAudience, ChatEvent.Closed,
      { conversationId: Conversation.Child, closedBy: Person.Alice }, false);
    if (kind !== Publication.Final) {
      const append = context.nats.store.append.bind(context.nats.store);
      async function loseReply(...args: Parameters<typeof append>)
      {
        const saved = await append(...args);
        if (saved.status === Reply.Appended)
          throw new Error('Lost reply');
        return saved;
      }
      context.nats.store.append = loseReply;
      const lost = await request(context, 'publications', payload);
      const lostStatusCheck = expect(lost.statusCode, lost.body);
      lostStatusCheck.toBe(503);
      context.nats.store.append = append;
    }
    const concurrent = [request(context, 'publications', payload),
      request(context, 'publications', payload)];
    const [sent, duplicate] = await Promise.all(concurrent);
    const sentStatusCheck = expect(sent!.statusCode, sent!.body);
    sentStatusCheck.toBe(200);
    const duplicateReplyCheck = expect(messageJsonSchema.parse(duplicate!.json()));
    duplicateReplyCheck.toEqual(sent!.json());
    const sequence = sent!.json<{ sequence: number }>().sequence;
    const sequenceCheck = expect(sequence);
    sequenceCheck.toBe(before + 3);
    const changed = { ...payload, text: 'Different answer' };
    const publicationResponseCheck = expect((await request(context, 'publications',
      changed)).statusCode);
    publicationResponseCheck.toBe(409);
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValue(Date.now() + 600_001);
    const retry = await request(context, 'publications', payload);
    const retryReplyCheck = expect(messageJsonSchema.parse(retry.json()));
    retryReplyCheck.toEqual(sent!.json());
    const retryPositionCheck = expect(await context.nats.store.head());
    retryPositionCheck.toBe(sequence);
    await context.runner.run(conversations);
    const receipt = await request(context, 'changes/publication', undefined, Person.Alice,
      Conversation.Parent);
    const receiptReplyCheck = expect(messageJsonSchema.parse(receipt.json()));
    receiptReplyCheck.toMatchObject({ status: Reply.Appended, sequence });
    await context.append(ChatStream.ChildAudience, ChatEvent.ParticipantRemoved,
      { conversationId: Conversation.Child, participantId: Person.Bob, removedBy: Person.Alice },
        false);
    const messages = await request(context, 'messages', undefined, Person.Bob, Conversation.Parent);
    const rows = publicationHistory.parse(messages.json()).rows;
    function isPublication(row: (typeof rows)[number])
    {
      return row.id === ReviewFixture.Submission;
    }
    const publishedDataCheck = expect(rows.find(isPublication)?.data);
    publishedDataCheck.toEqual({ text: 'Reviewed answer', authorId: Person.Alice,
      publicationKind, contentType: Content.Text });
    await context.runner.rebuild(conversations);
    const replay = await request(context, 'messages', undefined, Person.Bob, Conversation.Parent);
    const replayRowsCheck = expect(publicationHistory.parse(replay.json()).rows);
    replayRowsCheck.toEqual(rows);
    await socketPublication(context, publicationKind);
    await context.append(ChatStream.ParentAudience, ChatEvent.ParticipantRemoved,
      { conversationId: Conversation.Parent, participantId: Person.Bob, removedBy: Person.Alice },
        false);
    const repeated = await request(context, 'publications', payload);
    const repeatedReplyCheck = expect(messageJsonSchema.parse(repeated.json()));
    repeatedReplyCheck.toEqual(sent!.json());
  } finally {
    vi.restoreAllMocks();
    await context.close();
  }
}
it.each([Publication.Final, Publication.Interim, Publication.Human])(
  'reviews and cancels without saving; publishes once across retry and replay: %s',
  publishesOnce, 120_000);

async function refusesChangedReview(change: string, kind: string = Publication.Final)
{
  const context = await childFixture();
  const warnings: PublicationWarning[] = [];
  function recordWarning(...args: PublicationWarning)
  {
    warnings.push(args);
  }
  function captureWarnings(request: FastifyRequest)
  {
    const warnSpy = vi.spyOn<PublicationLogger, 'warn'>(request.log, 'warn');
    warnSpy.mockImplementation(recordWarning);
    return Promise.resolve();
  }
  context.app.addHook('onRequest', captureWarnings);
  try {
    const input = await savedResult(context, kind);
    const reviewed = await request(context, 'publication-review', input);
    const reviewedStatusCheck = expect(reviewed.statusCode, reviewed.body);
    reviewedStatusCheck.toBe(200);
    const payload = { id: 'refused-publication', text: 'Reviewed answer',
      review: reviewed.json<{ review: string }>().review };
    let status: string = ReviewReply.Stale;
    if (change === ReviewChange.Text)
      payload.text = 'Edited answer';
    if (change === ReviewChange.Expiry) {
      const nowSpy = vi.spyOn(Date, 'now');
      nowSpy.mockReturnValue(Date.now() + 600_001);
    }
    if (change === ReviewChange.Lost) {
      await context.append(ChatStream.Child, ChatEvent.OutputLost,
        { conversationId: Conversation.Child, turnId: ReviewFixture.SavedTurn }, false);
    }
    if (change === ReviewChange.Join || change === ReviewChange.Removal) {
      const type = change === ReviewChange.Join ? ChatEvent.ParticipantAdded : ChatEvent.ParticipantRemoved;
      const data = change === ReviewChange.Join
        ? { conversationId: Conversation.Parent, participantId: 'jane', addedBy: Person.Alice }
        : { conversationId: Conversation.Parent, participantId: Person.Bob,
          removedBy: Person.Alice };
      await context.append(ChatStream.ParentAudience, type, data, false);
    }
    if (change === ReviewChange.Closed) {
      await context.append(ChatStream.ParentAudience, ChatEvent.Closed,
        { conversationId: Conversation.Parent, closedBy: Person.Alice }, false);
      status = ReviewReply.ParentClosed;
    }
    const historyChanges: string[] = [
      ReviewChange.Moved, ReviewChange.Missing, ReviewChange.Incomplete,
      ReviewChange.Unshared, ReviewChange.Delta, ReviewChange.Outage,
    ];
    if (historyChanges.includes(change)) {
      const read = context.nats.store.readStream.bind(context.nats.store);
      async function* moved(...args: Parameters<typeof read>)
      {
        if (change === ReviewChange.Outage && args[0] === ChatStream.Parent) {
          throw new Error('Private upstream detail');
        }
        for await (const row of read(...args)) {
          const selected = row.event.id === input.resultEventId;
          if (selected && change === ReviewChange.Missing)
            continue;
          if (change === ReviewChange.Incomplete && row.event.type === ChatEvent.TurnCompleted)
            continue;
          if (change === ReviewChange.Unshared && row.event.type === ChatEvent.TurnStarted)
            continue;
          if (selected && change === ReviewChange.Delta) {
            yield { ...row, event: { ...row.event, type: ChatEvent.MessageDelta } };
            continue;
          }
          if (selected && change === ReviewChange.Moved)
            yield { ...row, sequence: row.sequence + 1 };
          else
            yield row;
        }
      }
      context.nats.store.readStream = moved;
    }
    const before = await context.nats.store.head();
    const sent = await request(context, 'publications', payload);
    let expected = 409;
    if (change === ReviewChange.Outage) {
      expected = 503;
      status = Reply.Unavailable;
      const warningsCheck = expect(warnings);
      warningsCheck.toEqual([[{ operation: ReviewFixture.SigningPurpose },
        'Publication unavailable']]);
    }
    const sentStatusCheck = expect(sent.statusCode, sent.body);
    sentStatusCheck.toBe(expected);
    const sentReplyCheck = expect(messageJsonSchema.parse(sent.json()));
    sentReplyCheck.toEqual({ status });
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
  } finally {
    vi.restoreAllMocks();
    await context.close();
  }
}
it.each([ReviewChange.Text, ReviewChange.Expiry, ReviewChange.Lost, ReviewChange.Moved,
  ReviewChange.Missing, ReviewChange.Incomplete, ReviewChange.Unshared,
  ReviewChange.Delta, ReviewChange.Outage, ReviewChange.Join, ReviewChange.Removal,
    ReviewChange.Closed])(
  'refuses a changed review without an entry: %s', refusesFinalChange, 120_000);

async function refusesUniformly(denial: string, kind: string = Publication.Final)
{
  const context = await childFixture();
  try {
    const input = await savedResult(context, kind);
    const reviewed = await request(context, 'publication-review', input);
    const payload = { id: 'denied-publication', text: 'Reviewed answer',
      review: reviewed.json<{ review: string }>().review };
    let member: string = Person.Alice;
    let child: string = Conversation.Child;
    if (denial === AccessChange.Signature)
      payload.review += 'changed';
    if (denial === AccessChange.AnotherPublisher)
      member = Person.Bob;
    if (denial === AccessChange.MissingChat || denial === AccessChange.Parent)
      child = denial;
    if (denial === AccessChange.ParentOnly || denial === AccessChange.ChildOnly) {
      member = Person.Bob;
      let removed: string = Conversation.Child;
      if (denial === AccessChange.ChildOnly) {
        removed = Conversation.Parent;
        const join = { conversationId: Conversation.Child, participantId: Person.Bob,
          addedBy: Person.Alice,
          contextKind: Join.SharedChild, joinKind: Join.ExplicitChild, reviewPosition: 1 };
        await context.append(ChatStream.ChildAudience, ChatEvent.ParticipantRemoved,
          { conversationId: Conversation.Child, participantId: Person.Bob,
            removedBy: Person.Alice });
        await context.append(ChatStream.ChildAudience, ChatEvent.ParticipantAdded, join);
      }
      await context.append(`participation-${removed}`, ChatEvent.ParticipantRemoved,
        { conversationId: removed, participantId: Person.Bob, removedBy: Person.Alice }, false);
    }
    if (denial === AccessChange.Private || denial === AccessChange.Foreign ||
      denial === AccessChange.OtherChild) {
      child = denial;
      let data: EventPayload = { conversationId: child, createdBy: Person.Alice,
        mode: Mode.AgentSession, assistantId: 'assistant' };
      if (denial === AccessChange.OtherChild) {
        for await (const row of context.nats.store.readStream(ChatStream.Child)) {
          const creation = sharedChildConversationSchema.parse(row.event.data);
          data = { ...creation, conversationId: child };
          break;
        }
      }
      const event = envelope(denial === AccessChange.Foreign ? ReviewFixture.Elsewhere : ReviewFixture.Silo,
        `conversation-${child}`, ChatEvent.Created, data);
      await context.nats.seed([event]);
      if (denial !== AccessChange.Foreign)
        await context.auth.handler.handle(event, context.db);
    }
    const before = await context.nats.store.head();
    const sent = await request(context, 'publications', payload, member, child);
    const sentStatusCheck = expect(sent.statusCode, sent.body);
    sentStatusCheck.toBe(403);
    const sentReplyCheck = expect(messageJsonSchema.parse(sent.json()));
    sentReplyCheck.toEqual({ status: Reply.Refused });
    const review = await request(context, 'publication-review', input, member, child);
    const publicationOnly: string[] = [
      AccessChange.Signature, AccessChange.AnotherPublisher, AccessChange.OtherChild,
    ];
    if (!publicationOnly.includes(denial)) {
      const reviewStatusCheck = expect(review.statusCode, review.body);
      reviewStatusCheck.toBe(403);
      const reviewReplyCheck = expect(messageJsonSchema.parse(review.json()));
      reviewReplyCheck.toEqual({ status: Reply.Refused });
    }
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
  } finally {
    await context.close();
  }
}
it.each([AccessChange.Signature, AccessChange.AnotherPublisher, AccessChange.MissingChat,
  AccessChange.Parent, AccessChange.Private, AccessChange.Foreign,
  AccessChange.OtherChild, AccessChange.ParentOnly, AccessChange.ChildOnly])(
  'uses the same refusal for %s', refusesFinalAccess, 120_000);

async function refusesFiles(fileIds: string[], kind: string = Publication.Final)
{
  const context = await childFixture();
  try {
    const input = { ...await savedResult(context, kind), fileIds };
    const malformed = { method: Method.Post,
      url: '/api/conversations/child/publication-review',
      headers: { ...context.headers(), 'content-type': 'application/json' },
      payload: '{"text":"private-body' };
    const invalid = await context.app.inject(malformed);
    const invalidReplyCheck = expect(messageJsonSchema.parse(invalid.json()));
    invalidReplyCheck.toEqual({ status: Reply.Refused });
    const invalidHeadersControlCheck = expect(invalid.headers['cache-control']);
    invalidHeadersControlCheck.toBe('no-store');
    const before = await context.nats.store.head();
    const response = await request(context, 'publication-review', input);
    const responseStatusCheck = expect(response.statusCode, response.body);
    responseStatusCheck.toBe(409);
    const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
    responseReplyCheck.toEqual({ status: ReviewReply.FilesUnavailable });
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
  } finally {
    await context.close();
  }
}
it.each([[[]], [['private-file-name']]])('refuses any file list without details: %j',
  refusesFinalFiles, 120_000);

async function socketPublication(context: Fixture, publicationKind: string)
{
  const address = await context.app.listen({ host: '127.0.0.1', port: 0 });
  const realtime = { feed: context.feed, binding: context.options.binding, chat: context.options };
  const server = attachWebSocketServer(context.app.server, context.app.log, context.config,
    realtime);
  const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`,
    { headers: context.headers(Person.Bob) });
  try {
    await once(socket, 'open');
    const received = Promise.withResolvers<PublicationUpdate>();
    function receive(raw: Buffer)
    {
      const message = chatMessageSchema.parse(JSON.parse(raw.toString()));
      if (message.type === Reply.Refused)
        received.resolve(message);
      if (message.row?.id === ReviewFixture.Submission)
        received.resolve(message.row.data);
    }
    socket.on('message', receive);
    socket.send(JSON.stringify({ type: SocketCommand.Subscribe, topic: 'conversation',
      conversationId: Conversation.Parent, since: 0 }));
    const receivedPromiseCheck = expect(await received.promise);
    receivedPromiseCheck.toEqual({ text: 'Reviewed answer', authorId: Person.Alice,
      publicationKind, contentType: Content.Text });
  } finally {
    socket.terminate();
    function close(resolve: () => void)
    {
      server.close(resolve);
    }
    await new Promise<void>(close);
  }
}
async function closesDuringHistory()
{
  const context = await childFixture();
  const released = Promise.withResolvers<void>();
  try {
    const input = await savedResult(context);
    const review = await request(context, 'publication-review', input);
    const payload = { id: 'close-race', text: 'Reviewed answer',
      review: review.json<{ review: string }>().review };
    const reached = Promise.withResolvers<void>();
    const read = context.nats.store.readStream.bind(context.nats.store);
    let paused = false;
    async function* pauseFirstHistoryRead(...args: Parameters<typeof read>)
    {
      yield* read(...args);
      if (!paused && args[0] === ChatStream.Parent) {
        paused = true;
        reached.resolve();
        await released.promise;
      }
    }
    context.nats.store.readStream = pauseFirstHistoryRead;
    const submission = request(context, 'publications', payload);
    const sending = submission.then();
    await reached.promise;
    await context.append(ChatStream.ParentAudience, ChatEvent.Closed,
      { conversationId: Conversation.Parent, closedBy: Person.Alice }, false);
    const before = await context.nats.store.head();
    released.resolve();
    const response = await sending;
    const responseStatusCheck = expect(response.statusCode, response.body);
    responseStatusCheck.toBe(409);
    const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
    responseReplyCheck.toEqual({ status: ReviewReply.ParentClosed });
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
  } finally {
    released.resolve();
    await context.close();
  }
}
it('refuses a parent close after command history loads', closesDuringHistory, 120_000);

async function parentHistory(context: Fixture)
{
  const rows: StoredEvent[] = [];
  for await (const row of context.nats.store.readStream(ChatStream.Parent)) {
    rows.push(row);
  }
  return rows;
}

async function changesAfterChildHistory(change: string)
{
  const context = await childFixture();
  const released = Promise.withResolvers<void>();
  try {
    const input = await savedResult(context);
    const review = await request(context, 'publication-review', input);
    const reviewStatusCheck = expect(review.statusCode, review.body);
    reviewStatusCheck.toBe(200);
    const payload = { id: 'result-race', text: 'Reviewed answer',
      review: review.json<{ review: string }>().review };
    const parentBefore = await parentHistory(context);
    const reached = Promise.withResolvers<void>();
    const read = context.nats.store.readStream.bind(context.nats.store);
    let paused = false;
    async function* pauseCompleteChildHistory(...args: Parameters<typeof read>)
    {
      let completed = false;
      for await (const row of read(...args)) {
        if (row.event.type === ChatEvent.TurnCompleted)
          completed = true;
        yield row;
      }
      // Wait for the full saved result, not an earlier read of child creation.
      if (!paused && args[0] === ChatStream.Child && completed) {
        paused = true;
        reached.resolve();
        await released.promise;
      }
    }
    context.nats.store.readStream = pauseCompleteChildHistory;
    const submission = request(context, 'publications', payload);
    const sending = submission.then();
    await reached.promise;
    if (change === ReviewChange.Message) {
      const encrypted = ({ utterance: 'Unrelated message' });
      const data = { conversationId: Conversation.Child, authorId: Person.Alice,
        authorKind: Content.Human,
        contentType: Content.Text, ...encrypted };
      await context.append(ChatStream.Child, ChatEvent.Posted, data, false);
    } else {
      let turnId: string = ReviewFixture.SavedTurn;
      if (change === ReviewChange.OtherTurn)
        turnId = ReviewFixture.OtherTurn;
      const data = { conversationId: Conversation.Child, turnId };
      await context.append(ChatStream.Child, ChatEvent.OutputLost, data, false);
    }
    released.resolve();
    const response = await sending;
    const parentAfter = await parentHistory(context);
    if (change === ReviewChange.Lost) {
      const responseStatusCheck = expect.soft(response.statusCode, response.body);
      responseStatusCheck.toBe(409);
      const responseReplyCheck = expect.soft(messageJsonSchema.parse(response.json()));
      responseReplyCheck.toEqual({ status: ReviewReply.Stale });
      const parentAfterCheck = expect(parentAfter);
      parentAfterCheck.toEqual(parentBefore);
    } else {
      const responseStatusCheck = expect(response.statusCode, response.body);
      responseStatusCheck.toBe(200);
      const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
      responseReplyCheck.toMatchObject({ status: Reply.Appended });
      const parentAfterCheck = expect(parentAfter);
      parentAfterCheck.toHaveLength(parentBefore.length + 1);
      const parentAfterLastIdCheck = expect(parentAfter.at(-1)?.event.id);
      parentAfterLastIdCheck.toBe('result-race');
    }
  } finally {
    released.resolve();
    await context.close();
  }
}
it.each([ReviewChange.Lost, ReviewChange.Message, ReviewChange.OtherTurn])(
  'checks result validity after complete child history loads: %s',
  changesAfterChildHistory, 120_000);

async function verifyPublicationWindow(kind: string, caseName: string)
{
  const [window, change] = caseName.split(':');
  const context = await childFixture();
  try {
    const input = await savedResult(context, kind);
    const review = await request(context, 'publication-review', input);
    const reviewStatusCheck = expect(review.statusCode, review.body);
    reviewStatusCheck.toBe(200);
    const payload = { id: 'verify-window', text: 'Reviewed answer',
      review: review.json<{ review: string }>().review };
    const parentBefore = await parentHistory(context);
    const childPosition = await context.nats.store.head(ChatStream.Child);
    let injected = false;
    let readCompleteHistory = false;
    async function injectChange()
    {
      if (injected)
        return;
      injected = true;
      if (change === ReviewChange.Message) {
        const encrypted = ({ utterance: 'Unrelated child message' });
        const data = { conversationId: Conversation.Child, authorId: Person.Alice,
          authorKind: Content.Human,
          contentType: Content.Text, ...encrypted };
        await context.append(ChatStream.Child, ChatEvent.Posted, data, false);
      } else {
        const otherTurn = change === ReviewChange.OtherTurn || change === ReviewChange.OtherFailed;
        const failed = change === ReviewChange.Failed || change === ReviewChange.OtherFailed;
        const turnId = otherTurn ? ReviewFixture.OtherTurn : ReviewFixture.SavedTurn;
        const type = failed ? ChatEvent.TurnFailed : ChatEvent.OutputLost;
        const data = { conversationId: Conversation.Child, turnId,
          ...(failed ? { reason: ReviewFixture.Interrupted } : {}) };
        await context.append(ChatStream.Child, type, data, false);
      }
    }
    const read = context.nats.store.readStream.bind(context.nats.store);
    async function* interceptRead(...args: Parameters<typeof read>)
    {
      let completed = false;
      for await (const row of read(...args)) {
        if (row.event.id === input.resultEventId)
          completed = true;
        yield row;
      }
      if (args[0] === ChatStream.Child && completed)
        readCompleteHistory = true;
      // Finish both parts of chatHistory, then insert the change before returning.
      if (window === ReviewStage.History && readCompleteHistory &&
        args[0] === ChatStream.ChildAudience) {
        await injectChange();
      }
      // The incremental recheck starts immediately after the saved content position.
      if (window === ReviewStage.Recheck && args[0] === ChatStream.Child &&
          args[1] === childPosition + 1)
        await injectChange();
    }
    context.nats.store.readStream = interceptRead;
    const append = context.nats.store.append.bind(context.nats.store);
    async function interceptAppend(...args: Parameters<typeof append>)
    {
      const eventKind = z.object({ type: z.string() });
      if (window === ReviewStage.Append && eventKind.parse(args[0].event).type ===
          ChatEvent.ResultPublished) {
        await injectChange();
      }
      return append(...args);
    }
    context.nats.store.append = interceptAppend;
    const head = context.nats.store.head.bind(context.nats.store);
    const watched = new Set<string>();
    async function recordHead(subject?: string, deadline?: number)
    {
      if (subject)
        watched.add(subject);
      return head(subject, deadline);
    }
    context.nats.store.head = recordHead;
    const response = await request(context, 'publications', payload);
    const watchedSortCheck = expect([...watched].sort());
    watchedSortCheck.toEqual([
      'member-alice', ChatStream.ChildAudience, ChatStream.ParentAudience,
    ]);
    const parentAfter = await parentHistory(context);
    const childAfter: StoredEvent[] = [];
    for await (const row of read(ChatStream.Child)) childAfter.push(row);
    const injectedCheck = expect(injected);
    injectedCheck.toBe(true);
    const lastChild = childAfter.at(-1)!;
    const lastChildSequenceCheck = expect(lastChild.sequence);
    lastChildSequenceCheck.toBeGreaterThan(childPosition);
    if (change === ReviewChange.Lost || change === ReviewChange.Failed) {
      const responseStatusCheck = expect.soft(response.statusCode, response.body);
      responseStatusCheck.toBe(409);
      const responseReplyCheck = expect.soft(messageJsonSchema.parse(response.json()));
      responseReplyCheck.toEqual({ status: ReviewReply.Stale });
      const parentAfterCheck = expect(parentAfter);
      parentAfterCheck.toEqual(parentBefore);
    } else {
      const responseStatusCheck = expect(response.statusCode, response.body);
      responseStatusCheck.toBe(200);
      const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
      responseReplyCheck.toMatchObject({ status: Reply.Appended });
      const parentAfterCheck = expect(parentAfter);
      parentAfterCheck.toHaveLength(parentBefore.length + 1);
    }
  } finally {
    await context.close();
  }
}
const publicationWindows = ['history:lost', 'history:message', 'history:other-turn',
  'recheck:lost', 'recheck:message', 'recheck:other-turn',
  'append:lost', 'append:message', 'append:other-turn',
  'history:failed', 'recheck:failed', 'append:failed',
  'history:other-failed', 'recheck:other-failed', 'append:other-failed'];
for (const kind of [Publication.Final, Publication.Interim]) {
  async function checkWindow(caseName: string)
  {
    await verifyPublicationWindow(kind, caseName);
  }
  it.each(publicationWindows)(
    `keeps ${kind} result valid through the parent append: %s`, checkWindow, 120_000);
}

async function refusesFinalChange(change: string)
{
  await refusesChangedReview(change);
}
async function refusesFinalAccess(denial: string)
{
  await refusesUniformly(denial);
}
async function refusesFinalFiles(fileIds: string[])
{
  await refusesFiles(fileIds);
}
async function refusesInterimChange(change: string)
{
  await refusesChangedReview(change, Publication.Interim);
}
async function refusesInterimAccess(denial: string)
{
  await refusesUniformly(denial, Publication.Interim);
}
async function refusesInterimFiles(fileIds: string[])
{
  await refusesFiles(fileIds, Publication.Interim);
}
it.each([ReviewChange.Text, ReviewChange.Expiry, ReviewChange.Lost, ReviewChange.Moved,
  ReviewChange.Missing, ReviewChange.Unshared, ReviewChange.Delta,
  ReviewChange.Outage, ReviewChange.Join, ReviewChange.Removal, ReviewChange.Closed])(
  'refuses changed interim review: %s', refusesInterimChange, 120_000);
it.each([AccessChange.Signature, AccessChange.AnotherPublisher, AccessChange.MissingChat,
  AccessChange.Parent, AccessChange.Private, AccessChange.Foreign,
  AccessChange.OtherChild, AccessChange.ParentOnly, AccessChange.ChildOnly])(
  'refuses interim access: %s', refusesInterimAccess, 120_000);
it.each([[[]], [['private-file-name']]])('refuses interim files: %j',
  refusesInterimFiles, 120_000);

async function refusesInterimSource(change: string)
{
  const context = await childFixture();
  try {
    const input = await savedResult(context, Publication.Interim);
    if (change === Publication.Final) {
      const data = { conversationId: Conversation.Child, turnId: ReviewFixture.SavedTurn };
      await context.append(ChatStream.Child, ChatEvent.TurnCompleted, data, false);
    } else {
      const data = { conversationId: Conversation.Child, turnId: ReviewFixture.OtherTurn,
        messageId: 'delta',
        ...({ utterance: 'Live text' }), contentType: Content.Text };
      const delta = await context.append(ChatStream.Child, ChatEvent.MessageDelta, data, false);
      input.resultEventId = delta.id;
    }
    const before = await parentHistory(context);
    const response = await request(context, 'publication-review', input);
    const responseStatusCheck = expect(response.statusCode, response.body);
    responseStatusCheck.toBe(409);
    const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
    responseReplyCheck.toEqual({ status: ReviewReply.Stale });
    const parentHistoryCheck = expect(await parentHistory(context));
    parentHistoryCheck.toEqual(before);
  } finally {
    await context.close();
  }
}
it.each([Publication.Final, ReviewChange.Delta])('refuses an interim source that is %s',
  refusesInterimSource, 120_000);

async function conflictsWithSavedId(change: string)
{
  const context = await childFixture();
  try {
    const input = await savedResult(context, Publication.Interim);
    const review = await request(context, 'publication-review', input);
    const reviewStatusCheck = expect(review.statusCode, review.body);
    reviewStatusCheck.toBe(200);
    const payload = { id: 'same-id', text: 'Reviewed answer',
      review: review.json<{ review: string }>().review };
    const publicationResponseCheck = expect((await request(context, 'publications',
      payload)).statusCode);
    publicationResponseCheck.toBe(200);
    if (change === ReviewChange.AnswerCategory) {
      await context.append(ChatStream.Child, ChatEvent.TurnCompleted,
        { conversationId: Conversation.Child, turnId: ReviewFixture.SavedTurn }, false);
      input.publicationKind = Publication.Final;
    } else if (change === ReviewChange.Text) {
      input.text = 'Another reviewed answer';
      payload.text = input.text;
    } else {
      input.resultEventId = undefined;
    }
    const changed = await request(context, 'publication-review', input);
    const changedStatusCheck = expect(changed.statusCode, changed.body);
    changedStatusCheck.toBe(200);
    payload.review = changed.json<{ review: string }>().review;
    const before = await parentHistory(context);
    const response = await request(context, 'publications', payload);
    const responseStatusCheck = expect(response.statusCode, response.body);
    responseStatusCheck.toBe(409);
    const parentHistoryCheck = expect(await parentHistory(context));
    parentHistoryCheck.toEqual(before);
  } finally {
    await context.close();
  }
}
it.each([ReviewChange.AnswerCategory, ReviewChange.Text,
  ReviewChange.Source])('conflicts with a saved id after changed %s',
  conflictsWithSavedId, 120_000);

async function refusesSignedChanges(change: string)
{
  const context = await childFixture();
  try {
    const input = await savedResult(context, Publication.Interim);
    const review = await request(context, 'publication-review', input);
    const reviewStatusCheck = expect(review.statusCode, review.body);
    reviewStatusCheck.toBe(200);
    const signed = review.json<{ review: string }>().review;
    const receiptBytes = Buffer.from(signed.split('.')[0]!, 'base64url');
    const decoded = receiptBytes.toString();
    const binding = bindingSchema.parse(JSON.parse(decoded));
    if (change === SignedField.Turn)
      binding.turnId = ReviewFixture.OtherTurn;
    if (change === SignedField.Ancestor)
      binding.parentConversationId = ReviewFixture.OtherParent;
    if (change === SignedField.Silo)
      binding.silo = ReviewFixture.OtherSilo;
    const changedBytes = Buffer.from(JSON.stringify(binding));
    const encoded = changedBytes.toString('base64url');
    let purpose: string = ReviewFixture.SigningPurpose;
    if (change === SignedField.Purpose)
      purpose = ReviewFixture.OtherPurpose;
    const hmac = createHmac('sha256', context.config.cookieSecret);
    hmac.update(`${purpose}:${encoded}`);
    const signature = hmac.digest('base64url');
    const payload = { id: 'forged', text: 'Reviewed answer', review: `${encoded}.${signature}` };
    const before = await parentHistory(context);
    const response = await request(context, 'publications', payload);
    const responseStatusCheck = expect(response.statusCode, response.body);
    responseStatusCheck.toBe(change === SignedField.Turn ? 409 : 403);
    const parentHistoryCheck = expect(await parentHistory(context));
    parentHistoryCheck.toEqual(before);
  } finally {
    await context.close();
  }
}
it.each([SignedField.Turn, SignedField.Ancestor, SignedField.Silo, SignedField.Purpose])(
  'refuses an interim review with substituted %s', refusesSignedChanges, 120_000);

async function removesAccessAfterHistory(change: string)
{
  const context = await childFixture();
  try {
    const input = await savedResult(context, Publication.Interim);
    const reviewed = await request(context, 'publication-review', input);
    const reviewedStatusCheck = expect(reviewed.statusCode, reviewed.body);
    reviewedStatusCheck.toBe(200);
    const payload = { id: 'access-race', text: 'Reviewed answer',
      review: reviewed.json<{ review: string }>().review };
    let injected = false;
    let historyLoaded = false;
    const read = context.nats.store.readStream.bind(context.nats.store);
    async function* interceptHistory(...args: Parameters<typeof read>)
    {
      for await (const row of read(...args)) {
        if (row.event.id === input.resultEventId)
          historyLoaded = true;
        yield row;
      }
      if (injected || !historyLoaded || args[0] !== ChatStream.ChildAudience)
        return;
      injected = true;
      if (change === AccessChange.RoleRevoked) {
        const person = Buffer.from(JSON.stringify([ReviewFixture.Silo, Person.Alice]));
        const silo = Buffer.from(JSON.stringify([ReviewFixture.Silo]));
        const personId = person.toString('base64url');
        const siloId = silo.toString('base64url');
        const tuple = { user: `person:${personId}`, relation: 'member', object: `silo:${siloId}` };
        const client = new OpenFgaClient(context.options.binding);
        await client.write({ deletes: [tuple] });
      } else if (change === AccessChange.Member) {
        const data = { memberId: Person.Alice, removedBy: Person.Bob };
        await context.append('member-alice', 'member.removed', data, false);
      } else {
        let conversationId: string = Conversation.Child;
        if (change === AccessChange.Parent || change === ReviewChange.Source ||
          change === AccessChange.Close) {
          conversationId = Conversation.Parent;
        }
        if (change === AccessChange.Close) {
          const data = { conversationId, closedBy: Person.Alice };
          await context.append(ChatStream.Parent, ChatEvent.Closed, data, false);
          return;
        }
        const data = { conversationId, participantId: Person.Alice, removedBy: Person.Bob };
        await context.append(`participation-${conversationId}`, ChatEvent.ParticipantRemoved, data,
          false);
        if (change === ReviewChange.Source) {
          const join = { conversationId, participantId: Person.Alice, addedBy: Person.Bob };
          await context.append(ChatStream.ParentAudience, ChatEvent.ParticipantAdded, join);
          const childJoin = { conversationId: Conversation.Child, participantId: Person.Alice,
            addedBy: Person.Bob,
            contextKind: Join.SharedChild, joinKind: Join.ExplicitChild, reviewPosition: 1 };
          await context.append(ChatStream.ChildAudience, ChatEvent.ParticipantRemoved,
            { conversationId: Conversation.Child, participantId: Person.Alice,
              removedBy: Person.Bob });
          await context.append(ChatStream.ChildAudience, ChatEvent.ParticipantAdded, childJoin);
        }
      }
    }
    context.nats.store.readStream = interceptHistory;
    const before = await parentHistory(context);
    const response = await request(context, 'publications', payload);
    const injectedCheck = expect(injected);
    injectedCheck.toBe(true);
    const responseStatusCheck = expect(response.statusCode, response.body);
    responseStatusCheck.toBe(change === AccessChange.Close ? 409 : 403);
    const after = await parentHistory(context);
    if (change === AccessChange.Close) {
      const afterCheck = expect(after);
      afterCheck.toHaveLength(before.length + 1);
    } else {
      const afterCheck = expect(after);
      afterCheck.toEqual(before);
    }
  } finally {
    await context.close();
  }
}
it.each([AccessChange.Child, AccessChange.Parent, ReviewChange.Source, AccessChange.Member,
  AccessChange.RoleRevoked, AccessChange.Close])(
  'refuses interim publication after history and loss of %s', removesAccessAfterHistory, 120_000);
/** Check access to both conversations before reporting a bad review or publication command. */
async function refusesInvalidPublicationBody()
{
  const context = await childFixture();
  try
  {
    await savedResult(context);
    const before = await context.nats.store.head();
    const malformed = { text: 'Sensitive draft' };
    const refusal = { status: Reply.Refused };
    const paths = ['publication-review', 'publications'];
    for (const path of paths)
    {
      const hidden = await request(context, path, malformed, Person.Alice, ReviewChange.Missing);
      const hiddenStatusCheck = expect(hidden.statusCode, hidden.body);
      hiddenStatusCheck.toBe(403);
      const hiddenReplyCheck = expect(messageJsonSchema.parse(hidden.json()));
      hiddenReplyCheck.toEqual(refusal);
      const visible = await request(context, path, malformed);
      const visibleStatusCheck = expect(visible.statusCode, visible.body);
      visibleStatusCheck.toBe(400);
      const visibleReplyCheck = expect(messageJsonSchema.parse(visible.json()));
      visibleReplyCheck.toEqual(refusal);
    }
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
  }
  finally
  {
    await context.close();
  }
}
it('checks conversation access before reporting an invalid publication body',
  refusesInvalidPublicationBody, 120_000);
