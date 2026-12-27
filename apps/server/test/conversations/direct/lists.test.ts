/** @file Page and search conversations without disclosing earlier or inaccessible activity. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { conversations } from '@opencrane/projections/conversations';
import { envelope } from '@opencrane/event-store/model-event';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';

import { directFixture } from '../../support/conversations/sessions/direct-fixture.ts';
import {
  ActorId, AssistantKind, SessionContext, SharedEvent, MessageField,
} from '../examples.ts';
import {
  memberCarol, emptyQuery, conversationTopic, archiveEvent, advanceEvent, openChat,
  incompletePage, changedPage, serviceTimeoutMs,
} from './examples.ts';
import { ChatAccess, ChatEvent } from '../children/wire-examples.ts';

type ListFixture = Awaited<ReturnType<typeof directFixture>>;

/** Prepare a conversation with or without a matching permission in OpenFGA. */
async function seedListChat(fixture: ListFixture, conversationId: string, iam = true,
  participantIds: string[] = [ActorId.Alice, ActorId.Bob])
{
  const data = { conversationId, mode: ChatAccess.Group, createdBy: ActorId.Alice, participantIds };
  return fixture.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, data, iam);
}

/** Append the message used for the title and visible activity time. */
async function seedListMessage(fixture: ListFixture, conversationId: string, text: string)
{
  const encrypted = { utterance: text };
  const data = { conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, ...encrypted };
  await fixture.append(`conversation-${conversationId}`, SharedEvent.MessagePosted, data, false);
}

/** Read the requested page as a member and require the list contract. */
async function listPage(fixture: ListFixture, query: string = emptyQuery, memberId: string = ActorId.Bob)
{
  const response = await fixture.app.inject({
    url: `/api/conversations${query}`, headers: fixture.headers(memberId),
  });
  assert.equal(response.statusCode, 200);
  const parsed = chatListSchema.parse(response.json());
  assert.ok(parsed.nextCursor !== undefined);
  return { rows: parsed.rows, nextCursor: parsed.nextCursor };
}
type ListPreference = { archived: boolean } | { throughPosition: number; throughEventId: string };

/** Record a private read or archive choice against a specific join event. */
async function seedListPreference(fixture: ListFixture, conversationId: string,
  joinEventId: string, fields: ListPreference = { archived: true })
{
  const data = { conversationId, memberId: ActorId.Bob, joinEventId, ...fields };
  let type: typeof archiveEvent | typeof advanceEvent = archiveEvent;
  if (!('archived' in fields))
    type = advanceEvent;
  const base = envelope('test', `conversation-${conversationId}`, ChatEvent.Closed,
    { conversationId, closedBy: ActorId.Bob });
  const event = { ...base, subject: 'chat-state-bob', type, data,
    principal: { kind: MessageField.Human, id: ActorId.Bob } };
  await fixture.nats.seed([event]);
  await fixture.runner.run(conversations);
}

/** Order the page by visible activity and keep personal conversations in it. */
async function ordersVisibleListActivity()
{
  const fixture = await directFixture();
  try {
    await seedListChat(fixture, 'older');
    await seedListMessage(fixture, 'older', 'Older visible title');
    await seedListChat(fixture, 'newer');
    await seedListMessage(fixture, 'older', 'Recent message');
    await fixture.runner.run(conversations);
    const page = await listPage(fixture, '?limit=1');
    const mapCheck = expect(page.rows.map(conversationIdOf));
    mapCheck.toEqual(['older']);
    assert.ok(page.nextCursor);
    const next = await listPage(fixture, `?limit=1&cursor=${page.nextCursor}`);
    const mapCheckAgain = expect(next.rows.map(conversationIdOf));
    mapCheckAgain.toEqual(['newer']);
    await fixture.append('conversation-personal', SharedEvent.ConversationCreated, {
      conversationId: AssistantKind.Personal, mode: SessionContext.Agent, createdBy: ActorId.Alice,
      assistantId: 'assistant',
    });
    await fixture.runner.run(conversations);
    const personal = await listPage(fixture, emptyQuery, ActorId.Alice);
    const responseCheck = expect(personal.rows[0]);
    responseCheck.toMatchObject({ conversationId: AssistantKind.Personal, mode: SessionContext.Agent });
  } finally {
    await fixture.close();
  }
}
it('pages by visible activity and keeps personal sessions in the list', ordersVisibleListActivity);

/** Use only public conversation ids when comparing the order of two pages. */
function conversationIdOf(row: ChatConversation)
{
  return row.conversationId;
}

/** Search only visible titles and keep archived conversations separate. */
async function protectsListMetadata()
{
  const fixture = await directFixture();
  try {
    const archived = await seedListChat(fixture, 'archived');
    await seedListMessage(fixture, 'archived', 'Archived title');
    await seedListChat(fixture, 'late', true, [ActorId.Alice, memberCarol]);
    await seedListMessage(fixture, 'late', 'Secret before joining');
    await seedListChat(fixture, 'visible');
    await seedListMessage(fixture, 'visible', 'Visible title');
    await fixture.append('participation-late', 'participant.added', {
      conversationId: 'late', participantId: ActorId.Bob, addedBy: ActorId.Alice,
    });
    await seedListChat(fixture, 'denied', false);
    await seedListMessage(fixture, 'denied', 'Denied title');
    await fixture.runner.run(conversations);
    await seedListPreference(fixture, 'archived', archived.id);
    const recent = await listPage(fixture);
    const mapCheck = expect(recent.rows.map(conversationIdOf));
    mapCheck.toEqual(['visible', 'late']);
    const recentReply = expect(JSON.stringify(recent));
    recentReply.not.toMatch(/Secret|Denied|Archived/u);
    const listPageCheck = expect(await listPage(fixture, '?q=secret'));
    listPageCheck.toMatchObject({ rows: [], nextCursor: null });
    const saved = await listPage(fixture, '?section=archived&q=ARCHIVED');
    const mapCheckAgain = expect(saved.rows.map(conversationIdOf));
    mapCheckAgain.toEqual(['archived']);
    const visible = await listPage(fixture, '?q=visible');
    const responseCheck = expect(visible.rows.map(conversationIdOf));
    responseCheck.toEqual(['visible']);
    await fixture.append('participation-archived', ChatEvent.ParticipantRemoved, {
      conversationId: 'archived', participantId: ActorId.Bob, removedBy: ActorId.Alice,
    });
    await fixture.append('participation-archived', 'participant.added', {
      conversationId: 'archived', participantId: ActorId.Bob, addedBy: ActorId.Alice,
    });
    await fixture.runner.run(conversations);
    const responseCheckAgain = expect((await listPage(fixture, '?section=archived')).rows);
    responseCheckAgain.toEqual([]);
    const rejoined = await listPage(fixture, '?q=Archived');
    const rowsCheck = expect(rejoined.rows);
    rowsCheck.toEqual([]);
  } finally {
    await fixture.close();
  }
}
it('searches only authorised visible titles and separates archived choices', protectsListMetadata);

/** Stop a page that cannot prove visibility within the allowed read count. */
async function boundsDeniedListScan()
{
  const fixture = await directFixture();
  try {
    await seedListChat(fixture, 'allowed');
    for (let index = 0; index < 101; index++) {
      await seedListChat(fixture, `denied-${index}`, false);
    }
    await fixture.runner.run(conversations);
    const reads = vi.spyOn(fixture.options.store, 'readStream');
    const response = await fixture.app.inject({
      url: '/api/conversations', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: incompletePage });
    const maxReads = 202;
    assert.ok(reads.mock.calls.length <= maxReads);
    reads.mockRestore();
  } finally {
    await fixture.close();
  }
}
it('bounds denied candidates without returning their positions or an empty continuation',
  boundsDeniedListScan, serviceTimeoutMs);

/** Invalidate a cursor when content, caller, filter or projection changes. */
async function resetsChangedListPages()
{
  const fixture = await directFixture();
  try {
    const firstJoin = await seedListChat(fixture, 'first');
    await seedListChat(fixture, 'second');
    await seedListChat(fixture, 'third');
    await fixture.runner.run(conversations);

    /** Read a valid continuation for the first conversation on the page. */
    async function cursor()
    {
      return (await listPage(fixture, '?limit=1')).nextCursor;
    }

    /** Require a fresh first page after the cursor becomes invalid. */
    async function refused(saved: string | null, suffix: string = emptyQuery, memberId: string = ActorId.Bob)
    {
      const response = await fixture.app.inject({
        url: `/api/conversations?limit=1&cursor=${saved}${suffix}`,
        headers: fixture.headers(memberId),
      });
      assert.equal(response.statusCode, 409);
      const jsonCheck = expect(messageObjectSchema.parse(response.json()));
      jsonCheck.toEqual({ status: changedPage });
    }
    const original = await cursor();
    assert.ok(original);
    await refused(original, '&q=changed');
    await refused(original, '&section=archived');
    await refused(original, emptyQuery, ActorId.Alice);
    await refused(`${original}x`);
    const throughPosition = await fixture.nats.store.head('conversation-first');
    await seedListPreference(fixture, 'first', firstJoin.id, {
      throughPosition, throughEventId: firstJoin.id,
    });
    const afterRead = await listPage(fixture, `?limit=1&cursor=${original}`);
    const mapCheck = expect(afterRead.rows.map(conversationIdOf));
    mapCheck.toEqual(['second']);
    await seedListMessage(fixture, 'first', 'Ordering changed');
    await fixture.runner.run(conversations);
    await refused(original);
    const beforeArchive = await cursor();
    await seedListPreference(fixture, 'first', firstJoin.id);
    await refused(beforeArchive);
    const beforeParticipation = await cursor();
    await fixture.append('participation-second', 'participant.added', {
      conversationId: 'second', participantId: memberCarol, addedBy: ActorId.Alice,
    });
    await fixture.runner.run(conversations);
    await refused(beforeParticipation);
    const beforeRebuild = await cursor();
    await fixture.runner.rebuild(conversations);
    await refused(beforeRebuild);
  } finally {
    await fixture.close();
  }
}
it('resets pages after changes or rebuild and binds cursors to the caller and filters',
  resetsChangedListPages);

/** Enforce default and maximum page sizes and reject bad filter values. */
async function capsListPages()
{
  const fixture = await directFixture();
  try {
    for (let index = 0; index < 51; index++) {
      await seedListChat(fixture, `chat-${index}`);
    }
    await fixture.runner.run(conversations);
    assert.equal((await listPage(fixture)).rows.length, 20);
    const maximum = await listPage(fixture, '?limit=50');
    assert.equal(maximum.rows.length, 50);
    const last = await listPage(fixture, `?limit=50&cursor=${maximum.nextCursor}`);
    const mapCheck = expect(last.rows.map(conversationIdOf));
    mapCheck.toEqual(['chat-0']);
    assert.equal(last.nextCursor, null);
    const invalidQueries = ['limit=0', 'limit=51', 'section=other', 'extra=1', `q=${'a'.repeat(101)}`];
    for (const query of invalidQueries) {
      const response = await fixture.app.inject({
        url: `/api/conversations?${query}`, headers: fixture.headers(ActorId.Bob),
      });
      assert.equal(response.statusCode, 400);
    }
  } finally {
    await fixture.close();
  }
}
it('caps default and maximum pages and refuses invalid list queries', capsListPages, serviceTimeoutMs);

/** Continue paging after an inaccessible chat changes without reading silo-wide revisions. */
async function keepsPrivateActivityOutOfListRevision()
{
  const fixture = await directFixture();
  try {
    await seedListChat(fixture, 'first');
    await seedListChat(fixture, 'second');
    await seedListChat(fixture, 'denied', false);
    await fixture.runner.run(conversations);
    const original = await listPage(fixture, '?limit=1');
    const queries = vi.spyOn(fixture.options.db, 'query');
    await seedListChat(fixture, 'private', true, [ActorId.Alice, memberCarol]);
    await seedListMessage(fixture, 'private', 'Private activity');
    await seedListMessage(fixture, 'denied', 'Denied activity');
    await fixture.runner.run(conversations);
    const after = await listPage(fixture, '?limit=1');
    const afterCheck = expect(after);
    afterCheck.toEqual(original);
    const next = await listPage(fixture, `?limit=1&cursor=${original.nextCursor}`);
    const mapCheck = expect(next.rows.map(conversationIdOf));
    mapCheck.toEqual(['first']);
    for (const [sql] of queries.mock.calls) {
      const query = expect(sql);
      query.not.toMatch(/SELECT max\((latest_activity|join_position|end_position)/u);
    }
    queries.mockRestore();
  } finally {
    await fixture.close();
  }
}
it('keeps private and IAM-denied activity out of cursors without silo-wide revision scans',
  keepsPrivateActivityOutOfListRevision);

/** Compare the continuation with the last visible row in PostgreSQL. */
async function putsOnlyVisiblePositionsInCursor()
{
  const fixture = await directFixture();
  try {
    await seedListChat(fixture, 'denied-old', false);
    await seedListChat(fixture, 'first');
    await seedListChat(fixture, 'second');
    await seedListChat(fixture, 'denied', false);
    await fixture.runner.run(conversations);
    const page = await listPage(fixture, '?limit=1');
    const mapCheck = expect(page.rows.map(conversationIdOf));
    mapCheck.toEqual(['second']);
    assert.ok(page.nextCursor);
    const [encoded] = page.nextCursor.split('.');
    assert.ok(encoded);
    const bytes = Buffer.from(encoded, 'base64url');
    const visiblePositions = z.tuple([z.string(), z.number(), z.number()]);
    const payload = visiblePositions.parse(JSON.parse(bytes.toString()));
    const visible = await fixture.options.db.query<{ latest_activity: string;
      join_position: string }>(`SELECT latest_activity, join_position
      FROM conversation_participants WHERE conversation_id='second' AND participant_id='bob'`);
    const row = visible.rows[0];
    assert.ok(row);
    const [, activity, join] = payload;
    assert.equal(activity, Number(row.latest_activity));
    assert.equal(join, Number(row.join_position));
    const last = await listPage(fixture, `?limit=1&cursor=${page.nextCursor}`);
    const mapCheckAgain = expect(last.rows.map(conversationIdOf));
    mapCheckAgain.toEqual(['first']);
    assert.equal(last.nextCursor, null);
  } finally {
    await fixture.close();
  }
}
it('uses only visible rows for continuation positions and page existence',
  putsOnlyVisiblePositionsInCursor);

/** Show late members when they joined without revealing earlier group history. */
async function hidesPreJoinCreationTime()
{
  const fixture = await directFixture();
  try {
    const createdAt = new Date('2026-10-05T10:00:00.000Z');
    const joinedAt = new Date('2026-10-09T10:00:00.000Z');
    const created = envelope('test', 'conversation-late-time', SharedEvent.ConversationCreated, {
      conversationId: 'late-time', mode: ChatAccess.Group, createdBy: ActorId.Alice,
      participantIds: [ActorId.Alice, memberCarol], groupId: 'original-team',
      groupSnapshotPosition: 1,
    }, 'created-late-time', createdAt);
    const joined = envelope('test', 'participation-late-time', 'participant.added', {
      conversationId: 'late-time', participantId: ActorId.Bob, addedBy: ActorId.Alice,
    }, 'joined-late-time', joinedAt);
    await fixture.nats.seed([created, joined]);
    await fixture.auth.handler.handle(created, fixture.options.db);
    await fixture.auth.handler.handle(joined, fixture.options.db);
    await fixture.runner.run(conversations);
    const page = await listPage(fixture);
    assert.equal(page.rows.length, 1);
    const responseCheck = expect(page.rows[0]);
    responseCheck.toMatchObject({ conversationId: 'late-time',
      createdAt: joinedAt.toISOString() });
    const stringifyCheck = expect(JSON.stringify(page));
    stringifyCheck.not.toContain(createdAt.toISOString());
    const responseCheckAgain = expect(page.rows[0]);
    responseCheckAgain.not.toHaveProperty('createdBy');
    responseCheckAgain.not.toHaveProperty('groupId');
    responseCheckAgain.not.toHaveProperty('groupSnapshotPosition');
    const original = await listPage(fixture, emptyQuery, ActorId.Alice);
    const originalRow = expect(original.rows[0]);
    originalRow.toMatchObject({ createdBy: ActorId.Alice,
      createdAt: createdAt.toISOString(), groupId: 'original-team', groupSnapshotPosition: 1 });
  } finally {
    await fixture.close();
  }
}
it('shows the join time to ordinary late joiners instead of the original creation time',
  hidesPreJoinCreationTime);

/** Keep old timestamps, counts and content out of the list after a member joins. */
async function hidesPersonalSessionHistoryBeforeJoin()
{
  const fixture = await directFixture();
  try {
    const createdAt = new Date('2026-10-05T10:00:00.000Z');
    const messageAt = new Date('2026-10-06T10:00:00.000Z');
    const joinedAt = new Date('2026-10-09T10:00:00.000Z');
    const conversationId = 'personal-late-time';

    const created = envelope('test', `conversation-${conversationId}`, SharedEvent.ConversationCreated, {
      conversationId, mode: SessionContext.Agent, createdBy: ActorId.Alice, assistantId: 'assistant',
    }, 'created-personal-late-time', createdAt);
    const encrypted = ({ utterance: 'Secret before joining' });
    const message = envelope('test', `conversation-${conversationId}`, SharedEvent.MessagePosted, {
      conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
        contentType: MessageField.Text, ...encrypted,
    }, 'message-personal-late-time', messageAt);
    const joined = envelope('test', `participation-${conversationId}`, 'participant.added', {
      conversationId, participantId: ActorId.Bob, addedBy: ActorId.Alice,
    }, 'joined-personal-late-time', joinedAt);
    await fixture.nats.seed([created, message, joined]);
    await fixture.auth.handler.handle(created, fixture.options.db);
    await fixture.auth.handler.handle(joined, fixture.options.db);
    await fixture.runner.run(conversations);

    const request = { url: '/api/conversations', headers: fixture.headers(ActorId.Bob) };
    const response = await fixture.app.inject(request);
    assert.equal(response.statusCode, 200);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ rows: [{
      kind: conversationTopic, conversationId, mode: SessionContext.Agent, createdBy: ActorId.Alice,
      assistantId: 'assistant',
      assistantKind: AssistantKind.Personal, canClose: false,
      createdAt: joinedAt.toISOString(), title: 'New session', status: openChat,
      joinEventId: joined.id, archived: false, archivePosition: 0, throughPosition: 0,
    }], nextCursor: null });
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain(createdAt.toISOString());
    const bodyCheckAgain = expect(response.body);
    bodyCheckAgain.not.toContain(messageAt.toISOString());
    bodyCheckAgain.not.toMatch(/secret|count|snippet/iu);
    const listPageCheck = expect(await listPage(fixture, '?q=secret'));
    listPageCheck.toEqual({ rows: [], nextCursor: null });

    await seedListMessage(fixture, conversationId, 'Visible after joining');
    await fixture.runner.run(conversations);
    const later = await listPage(fixture);
    const responseCheck = expect(later.rows[0]);
    responseCheck.toMatchObject({ createdAt: joinedAt.toISOString(),
      title: 'visible-after-joining' });
    const stringifyCheck = expect(JSON.stringify(later));
    stringifyCheck.not.toContain(createdAt.toISOString());
    const original = await listPage(fixture, emptyQuery, ActorId.Alice);
    const responseCheckAgain = expect(original.rows[0]);
    responseCheckAgain.toMatchObject({ createdAt: createdAt.toISOString(),
      title: 'secret-before-joining' });
  } finally {
    await fixture.close();
  }
}
it('hides pre-join timestamps, counts and snippets from ordinary personal-session participants',
  hidesPersonalSessionHistoryBeforeJoin);
