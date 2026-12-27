/** @file Exercise inherited permission and the last visible output in a closed conversation. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';

import { getEventDefinition } from '@opencrane/events/event-lookup';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import { until } from '@opencrane/authz/testing';
import { auditTrail } from '@opencrane/projections/audit';
import { conversations } from '@opencrane/projections/conversations';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { chatMessageSchema, chatFeedSchema } from '@opencrane/protocol-chat-feed';
import { conversationParticipationReader } from '@opencrane/conversations/access';
import { sha256Hex } from '@opencrane/events-digest';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';

import {
  ActorId, HttpMethod, SessionFrame, SessionContext, SharedEvent, WorkStatus,
  MessageField,
} from '../../examples.ts';
import {
  memberRemoved, closedChat, openChat, readChoice, serviceTimeoutMs, removalWindowMs,
} from '../../direct/examples.ts';
import {
  ChatEvent, ChatStream, Conversation, Join, Reply, StartWire,
} from '../../children/wire-examples.ts';
import {
  aliceMembership, reviewedWork, creatorMembership, messagesRoute, filesRoute,
  changesRoute, lateAnswer, rejectedCall, budgetExhausted,
} from '../../../support/conversations/access/examples.ts';
import { listedFiles, reviews } from '../../../support/conversations/access/replies.ts';
import { fixture } from '../../../support/conversations/access/installation.ts';
import {
  openChatSocket, pauseFirstHistoryRead,
} from '../../../support/conversations/access/socket.ts';
import {
  childSession, seedReadableScreenshot, seedEarlierChildProjectionRows,
  seedChildApproval,
} from '../../../support/conversations/access/child-session.ts';

type Fixture = Awaited<ReturnType<typeof fixture>>;

const childReadPaths = [messagesRoute, 'approvals', filesRoute];

/** Request part of the side conversation with the selected reader’s session. */
async function childRead(context: Fixture, path: string, memberId: string = ActorId.Bob)
{
  const request = { url: `/api/conversations/child/${path}`, headers: context.headers(memberId) };
  return context.app.inject(request);
}

/** End the membership that granted access to the side conversation. */
async function removeParentPerson(context: Fixture, memberId: string)
{
  const removal = { conversationId: Conversation.Parent, participantId: memberId, removedBy: ActorId.Alice };
  return context.append(ChatStream.ParentAudience, ChatEvent.ParticipantRemoved, removal, false);
}

/** End inherited access to messages and files when the parent no longer permits it. */
async function deniesInheritedChild(removal: string)
{
  const context = await fixture();
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  let pause: ReturnType<typeof pauseFirstHistoryRead> | undefined;
  try {
    const creation = await childSession(context);
    const downloadPath = await seedReadableScreenshot(context);
    const bobFiles = await childRead(context, filesRoute);
    assert.equal(bobFiles.statusCode, 200, bobFiles.body);
    const listedDownloads = expect(listedFiles.parse(bobFiles.json()).rows);
    listedDownloads.toContainEqual(
      expect.objectContaining({ path: 'uploads/child/bob-readable/shared.png' }));
    const bobDownload = await childRead(context, downloadPath);
    assert.equal(bobDownload.statusCode, 200, bobDownload.body);
    assert.equal(bobDownload.body, 'PNG!');
    const statusPath = `changes/${creation.id}`;
    const status = await childRead(context, statusPath);
    assert.equal(status.statusCode, 200, status.body);
    const jsonCheck = expect(chatChangeSchema.parse(status.json()));
    jsonCheck.toMatchObject({ status: WorkStatus.Appended, type: SharedEvent.ConversationCreated });
    const files = await childRead(context, filesRoute, ActorId.Alice);
    assert.equal(files.statusCode, 200, files.body);
    const firstRead = await childRead(context, messagesRoute);
    assert.equal(firstRead.statusCode, 200, firstRead.body);
    const bodyCheck = expect(firstRead.body);
    bodyCheck.toContain('Hello shared history');
    client = await openChatSocket(context, Conversation.Child, true, ActorId.Bob);
    pause = pauseFirstHistoryRead(context);
    const encrypted = ({ utterance: 'Never deliver child content' });
    const messageData = { conversationId: Conversation.Child, authorId: ActorId.Alice,
      authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted };
    await context.append(ChatStream.Child, SharedEvent.MessagePosted, messageData, false);
    await context.runner.run(conversations);
    await pause.reached;
    const started = performance.now();
    if (removal === creatorMembership) {
      const removal = { memberId: ActorId.Alice, removedBy: ActorId.Bob };
      await context.append(aliceMembership, memberRemoved, removal, false);
    } else {
      await removeParentPerson(context, removal);
    }
    const blockedAt = started;

    /** Detect when the removed member’s subscription is no longer available. */
    function closed()
    {
      return client?.socket.readyState === WebSocket.CLOSED;
    }
    await until(closed, 1900);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(client.closeCode(), 1008);
    const stringifyCheck = expect(JSON.stringify(client.received));
    stringifyCheck.not.toContain('Never deliver child content');
    // Leave OpenFGA unchanged so its old answer cannot restore inherited access.
    assert.equal((await context.auth.conversation(ActorId.Bob, Conversation.Child,
      readChoice)).allowed, true);
    const readPaths = [...childReadPaths, statusPath, downloadPath];
    for (const path of readPaths) {
      const readStarted = performance.now();
      const response = await childRead(context, path);
      assert.equal(response.statusCode, 403, response.body);
      assert.ok(performance.now() - readStarted < removalWindowMs);
      assert.ok(performance.now() - blockedAt < removalWindowMs);
    }
    if (removal !== ActorId.Bob) {
      const creatorFileRead = await childRead(context, filesRoute, ActorId.Alice);
      assert.equal(creatorFileRead.statusCode, 403);
    }
    await context.runner.run(conversations);
    const listRequest = { url: '/api/conversations', headers: context.headers(ActorId.Bob) };
    const list = await context.app.inject(listRequest);
    assert.equal(list.statusCode, 200, list.body);
    const bodyCheckAgain = expect(list.body);
    bodyCheckAgain.not.toContain('Hello shared history');
    assert.equal(list.body.includes('child-assistant'), false);
    if (removal !== creatorMembership) {
      const addition = { conversationId: Conversation.Parent, participantId: removal,
        addedBy: ActorId.Alice };
      await context.append(ChatStream.ParentAudience, ChatEvent.ParticipantAdded, addition);
      assert.equal((await childRead(context, 'approvals')).statusCode, 403);
    }
  } finally {
    pause?.release();
    await client?.close();
    await context.close();
  }
}
it.each([ActorId.Bob, ActorId.Alice, creatorMembership])(
  'denies inherited child reads and blocked delivery after %s leaves, before IAM removal',
  deniesInheritedChild, serviceTimeoutMs);

/** Keep a direct invitation valid while hiding details from the parent conversation. */
async function explicitChildJoin()
{
  const context = await fixture();
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    const creation = await childSession(context, Conversation.Child, true);
    const creationPosition = await context.db.query<{ position: string }>(
      `SELECT position FROM conversation_feed
        WHERE silo = $1 AND conversation_id = $2 AND event_id = $3`,
      ['test', Conversation.Child, creation.id]);
    const creationSequence = Number(creationPosition.rows[0]?.position);
    const earlierApproval = await context.db.query<{ position: string }>(
      `SELECT position FROM audit_entries WHERE silo = $1 AND approval_id = $2`,
      ['test', 'b'.repeat(64)]);
    const earlierPosition = Number(earlierApproval.rows[0]?.position);
    assert.ok(earlierPosition > 0);
    assert.ok(earlierPosition < creationSequence);
    await seedEarlierChildProjectionRows(context, earlierPosition);
    const laterApprovalId = 'd'.repeat(64);
    await seedChildApproval(context, Conversation.Child, laterApprovalId);
    const downloadPath = await seedReadableScreenshot(context);
    const childRemoval = { conversationId: Conversation.Child, participantId: ActorId.Bob,
      removedBy: ActorId.Alice,
      contextKind: SessionContext.Child, reviewPosition: 1 };
    await context.append(ChatStream.ChildAudience, ChatEvent.ParticipantRemoved, childRemoval);
    const childAddition = { conversationId: Conversation.Child, participantId: ActorId.Bob,
      addedBy: ActorId.Alice,
      contextKind: SessionContext.Child, joinKind: Join.ExplicitChild, reviewPosition: 1 };
    await context.append(ChatStream.ChildAudience, ChatEvent.ParticipantAdded, childAddition);
    await context.runner.run(conversations);
    const selectionStarts: { kind: string; position: number }[] = [];
    const originalQuery = context.db.query.bind(context.db);

    /** Record the starting position of a message, file or change lookup. */
    async function recordSelection<Args extends Parameters<typeof originalQuery>>(...args: Args)
    {
      const sql = args[0];
      if (sql.includes('FROM conversation_feed') && sql.includes('position > $3')) {
        selectionStarts.push({ kind: messagesRoute, position: Number(args[1]?.[2]) });
      }
      if (sql.includes('FROM conversation_files') && sql.includes('position >= $3')) {
        selectionStarts.push({ kind: filesRoute, position: Number(args[1]?.[2]) });
      }
      if (sql.includes('event_id = $3 AND position >= $4')) {
        selectionStarts.push({ kind: changesRoute, position: Number(args[1]?.[3]) });
      }
      return originalQuery(sql, args[1] ?? []);
    }
    const querySpy = vi.spyOn(context.db, 'query');
    querySpy.mockImplementation(recordSelection);
    const approvalStarts: number[] = [];
    const originalSubscribe = context.nats.store.subscribe.bind(context.nats.store);
    const subscribe = vi.spyOn(context.nats.store, SessionFrame.Subscribe);

    /** Check the first event requested for an approval review. */
    function recordSubscription(...args: Parameters<typeof originalSubscribe>)
    {
      approvalStarts.push(args[0] ?? 1);
      return originalSubscribe(...args);
    }
    subscribe.mockImplementation(recordSubscription);
    client = await openChatSocket(context, Conversation.Child, true, ActorId.Bob);
    await removeParentPerson(context, ActorId.Bob);
    await removeParentPerson(context, ActorId.Alice);
    const removal = { memberId: ActorId.Alice, removedBy: ActorId.Bob };
    await context.append(aliceMembership, memberRemoved, removal, false);
    await context.runner.run(conversations);
    const messages = await childRead(context, messagesRoute);
    assert.equal(messages.statusCode, 200, messages.body);
    const bodyCheck = expect(messages.body);
    bodyCheck.not.toContain('Earlier shared child message');
    const bodyCheckAgain = expect(messages.body);
    bodyCheckAgain.toContain('Hello shared history');
    for (const hidden of ['origin', 'initialJoins', 'hidden-source', 'parentJoinEventId']) {
      const bodyCheck = expect(messages.body);
      bodyCheck.not.toContain(hidden);
    }
    const listRequest = { url: '/api/conversations', headers: context.headers(ActorId.Bob) };
    const list = await context.app.inject(listRequest);
    assert.equal(list.statusCode, 200, list.body);
    assert.equal(list.body.includes('hello-shared-history'), true);
    assert.equal(list.body.includes('origin'), false);
    assert.equal(list.body.includes('initialJoins'), false);
    const approvals = await childRead(context, 'approvals');
    assert.equal(approvals.statusCode, 200, approvals.body);
    const approvalCards = reviews.parse(approvals.json()).cards;

    /** Compare the reviews offered to this reader by their identifiers. */
    function approvalId(card: typeof approvalCards[number])
    {
      return card.approvalId;
    }
    const mapCheck = expect(approvalCards.map(approvalId));
    mapCheck.not.toContain('b'.repeat(64));
    const mapCheckAgain = expect(approvalCards.map(approvalId));
    mapCheckAgain.toContain(laterApprovalId);
    const files = await childRead(context, filesRoute, ActorId.Bob);
    assert.equal(files.statusCode, 200, files.body);
    const fileRows = listedFiles.parse(files.json()).rows;

    /** Compare the files offered to this reader by their download paths. */
    function filePath(row: typeof fileRows[number])
    {
      return row.path;
    }
    const listedPaths = fileRows.map(filePath);
    const listedPathsCheck = expect(listedPaths);
    listedPathsCheck.not.toContain('uploads/child/before-creation/shared.png');
    const listedPathsCheckAgain = expect(listedPaths);
    listedPathsCheckAgain.toContain('uploads/child/bob-readable/shared.png');
    const earlierDownload = await childRead(context,
      'files/view?path=uploads%2Fchild%2Fbefore-creation%2Fshared.png');
    assert.equal(earlierDownload.statusCode, 403, earlierDownload.body);
    const download = await childRead(context, downloadPath);
    assert.equal(download.statusCode, 200, download.body);
    assert.equal(download.body, 'PNG!');
    const earlierMessageReceipt = await childRead(context, 'changes/before-creation-message');
    assert.equal(earlierMessageReceipt.statusCode, 404);
    const laterMessage = await originalQuery<{ event_id: string }>(
      `SELECT event_id FROM conversation_feed
        WHERE silo = $1 AND conversation_id = $2 AND type = 'message.posted'
          AND data->>'utterance' IS NOT NULL ORDER BY position DESC LIMIT 1`,
      ['test', Conversation.Child]);
    const laterMessageId = laterMessage.rows[0]?.event_id;
    const laterMessageIdResult = expect(laterMessageId);
    laterMessageIdResult.toBeDefined();
    const laterMessageReceipt = await childRead(context, `changes/${laterMessageId}`);
    assert.equal(laterMessageReceipt.statusCode, 200, laterMessageReceipt.body);
    const receipt = await childRead(context, `changes/${creation.id}`);
    assert.equal(receipt.statusCode, 200, receipt.body);
    await delay(300);
    assert.equal(client.socket.readyState, WebSocket.OPEN);
    const queriedPositions = expect(selectionStarts);
    queriedPositions.toContainEqual({ kind: messagesRoute, position: creationSequence - 1 });
    const filePositions = expect(selectionStarts);
    filePositions.toContainEqual({ kind: filesRoute, position: creationSequence });
    const changePositions = expect(selectionStarts);
    changePositions.toContainEqual({ kind: changesRoute, position: creationSequence });

    /** Check that reviews from before the side conversation started remain hidden. */
    function startsAtCreation(position: number)
    {
      return position >= creationSequence;
    }
    assert.equal(approvalStarts.some(startsAtCreation), true);

    /** Detect the first visible message on this connection. */
    function hasReceivedText(text: string)
    {
      const frames = JSON.stringify(client?.received);
      return frames.includes(text);
    }
    assert.equal(hasReceivedText('Earlier shared child message'), false);
    assert.equal(hasReceivedText('Hello shared history'), true);
    const stringifyCheck = expect(JSON.stringify(client.received));
    stringifyCheck.not.toContain('hidden-source');
  } finally {
    await client?.close();
    await context.close();
  }
}
it('keeps explicit child joins readable from creation without releasing parent references',
  explicitChildJoin, serviceTimeoutMs);

/** Reject a stale permission after the parent invitation has ended. */
async function refusesStaleInheritedAccess()
{
  const context = await fixture();
  try {
    await childSession(context);
    await removeParentPerson(context, ActorId.Bob);
    const permission = await context.auth.conversation(ActorId.Bob, Conversation.Child, readChoice);
    assert.equal(permission.allowed, true);
    const read = conversationParticipationReader(context.options, ActorId.Bob);
    const readPermission = expect(read(Conversation.Child));
    await readPermission.rejects.toThrow('Conversation refused');
  } finally {
    await context.close();
  }
}
it('refuses stale IAM inherited child permission after the parent join ends',
  refusesStaleInheritedAccess, serviceTimeoutMs);

/** End access to the parent while the child permission check is still running. */
async function removesParentDuringChildPermission()
{
  const context = await fixture();
  const originalHead = context.nats.store.head.bind(context.nats.store);
  try {
    await childSession(context);
    let checked = 0;

    /** Change participation as soon as OpenFGA returns its answer. */
    async function removeAfterPermission(subject?: string, deadline?: number)
    {
      if (subject === ChatStream.ChildAudience) {
        checked++;
        if (checked === 2)
          await removeParentPerson(context, ActorId.Bob);
      }
      return originalHead(subject, deadline);
    }
    context.nats.store.head = removeAfterPermission;
    const response = await childRead(context, 'approvals');
    assert.equal(response.statusCode, 403, response.body);
    assert.equal(checked, 2);
  } finally {
    context.nats.store.head = originalHead;
    await context.close();
  }
}
it('denies a parent removal saved while OpenFGA checks child read permission',
  removesParentDuringChildPermission, serviceTimeoutMs);

/** Withhold content when a reader cannot interpret an event safely. */
async function refusesUnrecognisedDisplayEvent()
{
  const context = await fixture();
  try {
    await childSession(context);
    const position = await context.nats.store.head();
    const data = { conversationId: Conversation.Parent, childConversationId: 'hidden-child',
      requestId: 'hidden-request', text: 'Private child question' };
    await context.db.query('INSERT INTO conversation_feed VALUES ($1,$2,$3,$4,$5,$6,$7)',
      ['test', Conversation.Parent, position + 1, 'hidden-intent-id', 'conversation.child_requested',
        JSON.stringify(data), new Date().toISOString()]);
    const request = { url: '/api/conversations/parent/messages', headers: context.headers(ActorId.Bob) };
    const response = await context.app.inject(request);
    assert.equal(response.statusCode, 503, response.body);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: Reply.Unavailable });
  } finally {
    await context.close();
  }
}
it('withholds an unrecognised display event from a parent reader',
  refusesUnrecognisedDisplayEvent, serviceTimeoutMs);

/** Keep another requester’s review details out of the shared reply. */
async function hidesOtherRequesterReview()
{
  const context = await fixture();
  try {
    await childSession(context);
    const review = { action: reviewedWork, tool: 'write', target: 'private-target',
      data: 'private-arguments', destination: 'private-destination', account: 'private-profile',
      consequence: 'Save the report' };
    const text = JSON.stringify(review);
    const reviewDigest = sha256Hex(text);
    const example = getEventDefinition('tool.approval_requested')?.example;
    const saved = toolApprovalRequestedDataSchema.parse(example);
    const approvalId = 'a'.repeat(64);
    const encrypted = ({ review: text });
    const request = { ...saved, conversationId: Conversation.Child, assistantId: 'child-assistant',
      approvalId, requesterId: ActorId.Alice, ...encrypted, reviewDigest };
    await context.append(`approval-${approvalId}`, 'tool.approval_requested', request, false);
    const expired = { approvalId };
    await context.append(`approval-${approvalId}`, 'approval.expired', expired, false);
    const otherReader = await childRead(context, 'approvals');
    assert.equal(otherReader.statusCode, 200, otherReader.body);
    const jsonCheck = expect(reviews.parse(otherReader.json()));
    jsonCheck.toMatchObject({ cards: [] });
    await context.runner.run(auditTrail);
    const requester = await childRead(context, 'approvals', ActorId.Alice);
    assert.equal(requester.statusCode, 200, requester.body);
    const bodyCheck = expect(requester.body);
    bodyCheck.toContain('private-arguments');
    const hidden = await childRead(context, 'approvals');
    const bodyCheckAgain = expect(hidden.body);
    bodyCheckAgain.not.toContain('private-arguments');
  } finally {
    await context.close();
  }
}
it('hides another requester’s child approval review before returning prose',
  hidesOtherRequesterReview, serviceTimeoutMs);

/** Save a piece of assistant output on either side of closure. */
async function appendCloseOutput(context: Fixture, type: string, text: string = lateAnswer)
{
  const encrypted = ({ utterance: text });
  const data = { conversationId: Conversation.Child, turnId: 'close-turn', messageId: 'close-answer',
    contentType: MessageField.Text, ...encrypted };
  return context.append(ChatStream.Child, type, data, false);
}

/** Read all visible output through the paged history route. */
async function readClosedHistory(context: Fixture, memberId: string)
{
  const rows: ReturnType<typeof chatFeedSchema.parse>['rows'] = [];
  let since = 0;
  for (let page = 0; page < 5; page++) {
    const response = await childRead(context, `messages?since=${since}`, memberId);
    assert.equal(response.statusCode, 200);
    const result = chatFeedSchema.parse(response.json());
    rows.push(...result.rows);
    if (result.rows.length < 100)
      return rows;
    const next = result.rows.at(-1)!.position;
    const nextResult = expect(next);
    nextResult.toBeGreaterThan(since);
    since = next;
  }
  throw new Error('History paging did not finish');
}

/** Compare the order of messages independently of their text. */
function chatRowId(row: ReturnType<typeof chatFeedSchema.parse>['rows'][number])
{
  return row.id;
}

/** Count access checks and the positions queried for each page without holding row data. */
function watchHistoryQueries(context: Fixture)
{
  const original = context.db.query.bind(context.db);
  const positions: number[] = [];
  const reads = { positionChecks: 0, positions };

  /** Record only the query fields that indicate repeated reads of a closed conversation. */
  function record<Args extends Parameters<typeof original>>(...args: Args)
  {
    const sql = args[0];
    if (sql.includes('AS computer_position'))
      reads.positionChecks++;
    if (sql.startsWith('SELECT * FROM conversation_feed')) {
      assert.ok(typeof args[1]?.[2] === 'number');
      positions.push(args[1][2]);
    }
    return original(args[0], args[1]);
  }
  const query = vi.spyOn(context.db, 'query');
  query.mockImplementation(record);
  return { query, reads };
}

/** Check that late replies stay hidden through paging, sockets and replay. */
async function frozenChildOutput(memberId: string)
{
  const context = await fixture();
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    const creation = await childSession(context);
    const humanText = ({ utterance: 'Earlier human post' });
    for (let index = 0; index < 101; index++) {
      const data = { conversationId: Conversation.Child, authorId: ActorId.Alice,
        authorKind: MessageField.Human,
        contentType: MessageField.Text, ...humanText };
      await context.append(ChatStream.Child, SharedEvent.MessagePosted, data, false);
    }
    const before = await appendCloseOutput(context, SharedEvent.MessageDelta, 'Partial answer');
    await context.runner.run(conversations);
    client = await openChatSocket(context, Conversation.Child, true, memberId);
    const initial = await readClosedHistory(context, memberId);
    let closeSubject: string = ChatStream.Child;
    if (memberId === ActorId.Bob)
      closeSubject = ChatStream.ChildAudience;
    const closed = await context.append(closeSubject, ChatEvent.Closed,
      { conversationId: Conversation.Child, closedBy: ActorId.Alice }, false);
    const closePosition = await context.nats.store.head(closeSubject);
    for (let index = 0; index < 105; index++) {
      await appendCloseOutput(context, SharedEvent.MessageDelta);
    }
    const late = await appendCloseOutput(context, SharedEvent.MessageCompleted);
    const latePosition = await context.nats.store.head(ChatStream.Child);
    const decisionExample = getEventDefinition('decision.recorded')!.example;
    const decisionData = { ...messageObjectSchema.parse(decisionExample),
      conversationId: Conversation.Child, turnId: 'close-turn', route: StartWire.Model,
        outcome: rejectedCall,
      reason: budgetExhausted };
    const decision = await context.append('decision-late-budget',
      'decision.recorded', decisionData, false);
    const dispatchExample = getEventDefinition(SharedEvent.DispatchRecorded)!.example;
    const dispatchData = { ...messageObjectSchema.parse(dispatchExample),
      conversationId: Conversation.Child, turnId: 'close-turn' };
    const dispatch = await context.append('decision-late-dispatch',
      SharedEvent.DispatchRecorded, dispatchData, false);
    const publicationExample = getEventDefinition(ChatEvent.ResultPublished)!.example;
    const publicationData = { ...messageObjectSchema.parse(publicationExample),
      conversationId: Conversation.Child, childConversationId: 'grandchild',
      ...({ utterance: 'Late child publication' }) };
    const publication = await context.append(ChatStream.Child,
      ChatEvent.ResultPublished, publicationData, false);
    const publicationPosition = await context.nats.store.head(ChatStream.Child);
    for (const type of [SharedEvent.TurnFailed, SharedEvent.OutputLost, SharedEvent.TurnCompleted]) {
      const example = messageObjectSchema.parse(getEventDefinition(type)!.example);
      const data = { ...example, conversationId: Conversation.Child, turnId: 'close-turn' };
      await context.append(ChatStream.Child, type, data, false);
    }
    const latePosts: Array<{ id: string; position: number }> = [];
    for (const authorKind of [MessageField.System, 'agent'] as const) {
      const encryptedPost = ({ utterance: `Late ${authorKind} post` });
      const postData = { conversationId: Conversation.Child, authorId: authorKind,
        authorKind, contentType: MessageField.Text, ...encryptedPost };
      const post = await context.append(ChatStream.Child, SharedEvent.MessagePosted, postData, false);
      const position = await context.nats.store.head(ChatStream.Child);
      latePosts.push({ id: post.id, position });
    }

    /** Identify each human post saved during the close. */
    function latePostId(post: typeof latePosts[number])
    {
      return post.id;
    }
    const latePostIds = latePosts.map(latePostId);
    // Retain saved human posts that raced close admission.
    const encrypted = ({ utterance: 'Retained human post' });
    const humanData = { conversationId: Conversation.Child, authorId: ActorId.Bob,
      authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted };
    const human = await context.append(ChatStream.Child, SharedEvent.MessagePosted, humanData, false);
    const humanPosition = await context.nats.store.head(ChatStream.Child);
    const duplicateClose = await context.append(ChatStream.Child, ChatEvent.Closed,
      { conversationId: Conversation.Child, closedBy: ActorId.Bob }, false);
    const duplicatePosition = await context.nats.store.head(ChatStream.Child);
    const socketReads = watchHistoryQueries(context);
    await context.runner.run(conversations);

    /** Check whether a saved human message remains visible after closing. */
    function receivedHuman()
    {
      return client!.received.some(isHuman);
    }

    /** Identify the human post that raced closure. */
    function isHuman(message: ReturnType<typeof chatMessageSchema.parse>)
    {
      return message.row?.id === human.id;
    }
    await until(receivedHuman);

    const initialPositionChecks = socketReads.reads.positionChecks;

    /** Wait for enough later passes to detect unwanted rereads. */
    function hasPolledThreeMoreTimes()
    {
      return socketReads.reads.positionChecks >= initialPositionChecks + 3;
    }
    await until(hasPolledThreeMoreTimes, 5000);

    /** Find repeat queries after the final human message. */
    function isTrailingRead(position: number)
    {
      return position === humanPosition;
    }
    const trailingReads = socketReads.reads.positions.filter(isTrailingRead);
    assert.ok(trailingReads.length <= 1);
    socketReads.query.mockRestore();
    const expected = [...initial.map(chatRowId), closed.id, human.id];
    const historyReads = watchHistoryQueries(context);
    const rows = await readClosedHistory(context, memberId);
    const scans = historyReads.reads.positions;
    historyReads.query.mockRestore();
    assert.ok(scans.length > 2);
    assert.equal(new Set(scans).size, scans.length);
    const mapCheck = expect(rows.map(chatRowId));
    mapCheck.toEqual(expected);
    for (const hiddenId of [decision.id, dispatch.id, publication.id, ...latePostIds]) {
      const mapCheck = expect(rows.map(chatRowId));
      mapCheck.not.toContain(hiddenId);
    }
    assert.equal(rows.find(isBefore)?.data.text, 'Partial answer');

    /** Find the piece of output that arrived before closure. */
    function isBefore(row: typeof rows[number])
    {
      return row.id === before.id;
    }
    const delivered: string[] = [];
    for (const message of client.received) {
      if (message.row)
        delivered.push(message.row.id);
    }
    const deliveredCheck = expect(delivered);
    deliveredCheck.toEqual(expected);
    for (const hiddenId of [decision.id, dispatch.id, publication.id, ...latePostIds]) {
      const deliveredCheck = expect(delivered);
      deliveredCheck.not.toContain(hiddenId);
    }
    assert.equal(client.socket.readyState, WebSocket.OPEN);
    const list = await context.app.inject({ url: '/api/conversations?limit=1',
      headers: context.headers(memberId) });
    assert.equal(list.statusCode, 200);
    const listed = chatListSchema.parse(list.json());
    const rowsCheck = expect(listed.rows);
    rowsCheck.toEqual([expect.objectContaining({ conversationId: Conversation.Child,
      status: closedChat })]);
    assert.notEqual(listed.nextCursor, null);
    const next = await context.app.inject({
      url: `/api/conversations?limit=1&cursor=${encodeURIComponent(listed.nextCursor!)}`,
      headers: context.headers(memberId) });
    const jsonCheck = expect(chatListSchema.parse(next.json()));
    jsonCheck.toMatchObject({ rows: [{ conversationId: Conversation.Parent, status: openChat }],
      nextCursor: null });
    const read = { id: `closed-read-${memberId}`, action: readChoice, joinEventId: creation.id,
      throughPosition: humanPosition, throughEventId: human.id };
    const acknowledgement = await context.app.inject({ method: HttpMethod.Write,
      url: '/api/conversations/child/state', headers: context.headers(memberId), payload: read });
    assert.equal(acknowledgement.statusCode, 200);
    for (const post of latePosts) {
      const hiddenPostRead = { ...read, id: `hidden-post-read-${memberId}-${post.id}`,
        throughPosition: post.position, throughEventId: post.id };
      const hiddenPostAcknowledgement = await context.app.inject({ method: HttpMethod.Write,
        url: '/api/conversations/child/state', headers: context.headers(memberId),
        payload: hiddenPostRead });
      assert.equal(hiddenPostAcknowledgement.statusCode, 409);
    }
    const hiddenRead = { ...read, id: `hidden-read-${memberId}`,
      throughPosition: latePosition, throughEventId: late.id };
    const hiddenAcknowledgement = await context.app.inject({ method: HttpMethod.Write,
      url: '/api/conversations/child/state', headers: context.headers(memberId),
      payload: hiddenRead });
    assert.equal(hiddenAcknowledgement.statusCode, 409);
    const publicationRead = { ...read, id: `publication-read-${memberId}`,
      throughPosition: publicationPosition, throughEventId: publication.id };
    const publicationAcknowledgement = await context.app.inject({ method: HttpMethod.Write,
      url: '/api/conversations/child/state', headers: context.headers(memberId),
      payload: publicationRead });
    assert.equal(publicationAcknowledgement.statusCode, 409);
    const repeatedCloseRead = { ...read, id: `repeated-close-read-${memberId}`,
      throughPosition: duplicatePosition, throughEventId: duplicateClose.id };
    const repeatedCloseAcknowledgement = await context.app.inject({ method: HttpMethod.Write,
      url: '/api/conversations/child/state', headers: context.headers(memberId),
      payload: repeatedCloseRead });
    assert.equal(repeatedCloseAcknowledgement.statusCode, 409);
    await context.runner.run(conversations);
    await client.close();
    client = undefined;
    const restarted = new ProjectionRunner(context.db, context.nats.store,
      createLogger('closed-restart', { level: 'silent' }));
    await restarted.initialise(conversations);
    await restarted.run(conversations);
    await restarted.rebuild(conversations);
    const replayedRows = await readClosedHistory(context, memberId);
    const responseCheck = expect(replayedRows.map(chatRowId));
    responseCheck.toEqual(expected);
    const rebuilt = await context.app.inject({ url: '/api/conversations?limit=1',
      headers: context.headers(memberId) });
    const jsonCheckAgain = expect(chatListSchema.parse(rebuilt.json()));
    jsonCheckAgain.toMatchObject({ rows: [{ status: closedChat,
      throughPosition: humanPosition, throughEventId: human.id }] });
    const evidence = await context.db.query<{ event_id: string }>(
      'SELECT event_id FROM conversation_feed WHERE event_id=$1', [late.id]);
    assert.equal(evidence.rows.length, 1);
    const metadata = await context.db.query<{ closed_position: string }>(
      "SELECT closed_position FROM conversations WHERE conversation_id='child'");
    assert.equal(Number(metadata.rows[0]!.closed_position), closePosition);
  } finally {
    await client?.close();
    await context.close();
  }
}
it.each([ActorId.Alice, ActorId.Bob])('freezes closed output for %s through paging, sockets and replay',
  frozenChildOutput, serviceTimeoutMs);

/** Keep the side conversation available after its parent closes. */
async function closedParentKeepsChildOutput()
{
  const context = await fixture();
  try {
    await childSession(context);
    await context.append(ChatStream.Parent, ChatEvent.Closed,
      { conversationId: Conversation.Parent, closedBy: ActorId.Alice }, false);
    const output = await appendCloseOutput(context, SharedEvent.MessageCompleted, 'Child continues');
    await context.runner.run(conversations);
    const rows = await readClosedHistory(context, ActorId.Bob);
    const mapCheck = expect(rows.map(chatRowId));
    mapCheck.toContain(output.id);
  } finally {
    await context.close();
  }
}
it('keeps child output visible after its parent closes', closedParentKeepsChildOutput, serviceTimeoutMs);
