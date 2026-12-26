/** @file Verify access to side conversations after removals, new joins and replay. */
import assert from 'node:assert/strict';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { expect, it } from 'vitest';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { computers } from '@opencrane/projections/computers';
import {
  conversations, readConversation, listConversations,
} from '@opencrane/projections/conversations';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { databases, openfga } from '@opencrane/authz/testing';
import { participation } from '@opencrane/conversations/participation';

/** Check the membership values accepted when a side conversation is replayed. */
const Saved = {
  Member: 'member',
  AgentSession: 'agent_session',
  SharedChild: 'shared_child',
  ExplicitJoin: 'explicit_child',
} as const;

async function replaysChildParticipation()
{
  const nats = await natsFixture();
  const storage = await databases();
  const fga = await openfga();
  const db = pgDb(storage.queue);
  const binding = await createStore(fga.apiUrl, 'test');
  const authorisation = memberAuthorisation(binding, nats.store);
  async function save(id: string, subject: string, type: string, data: EventPayload)
  {
    const saved = { ...event(id, subject, type), data };
    const expectedSequence = await nats.store.head(subject);
    const command = { event: saved, expectedSequence };
    assert.equal((await nats.store.append(command)).status, 'appended');
    return saved;
  }
  try {
    const aliceData = { memberId: 'alice', email: 'alice@example.test',
      displayName: 'Alice', role: Saved.Member };
    const bobData = { memberId: 'bob', email: 'bob@example.test',
      displayName: 'Bob', role: Saved.Member };
    const alice = await save('alice', 'member-alice', 'member.joined', aliceData);
    const bob = await save('bob', 'member-bob', 'member.joined', bobData);
    const creationData = {
      conversationId: 'child', mode: Saved.AgentSession, contextKind: Saved.SharedChild,
      createdBy: 'alice', assistantId: 'assistant', payingGroupId: 'team',
      origin: { parentConversationId: 'parent', sourceMessageId: 'source', sourcePosition: 2,
        intentEventId: 'intent', intentPosition: 3, requestId: 'request', firstInputId: 'input' },
      initialJoins: [
        { participantId: 'alice', parentJoinEventId: 'parent-created', parentJoinPosition: 1 },
        { participantId: 'bob', parentJoinEventId: 'parent-created', parentJoinPosition: 1 },
      ],
    };
    const created = await save('created', 'conversation-child', 'conversation.created', creationData);
    const reader = await participation(nats.store, 'test', 'child', 'bob');
    const initialParticipants = expect(reader.participantIds);
    initialParticipants.toEqual(['alice', 'bob']);
    assert.equal(reader.joinEventId, 'created');
    const runner = new ProjectionRunner(db, nats.reader, createLogger('child-replay'));
    await runner.initialise(computers);
    await runner.initialise(conversations);
    await runner.run(conversations);
    const beforeRemoval = expect(await listConversations(db, 'test', 'bob'));
    beforeRemoval.toHaveLength(1);
    const removalData = {
      conversationId: 'child', participantId: 'bob', removedBy: 'alice',
      contextKind: Saved.SharedChild, reviewPosition: 3,
    };
    const removed = await save('removed', 'participation-child', 'participant.removed', removalData);
    await runner.run(conversations);
    const before = await readConversation(db, 'test', 'child');
    const afterRemoval = expect(await listConversations(db, 'test', 'bob'));
    afterRemoval.toEqual([]);
    await authorisation.handler.handle(alice, db);
    await authorisation.handler.handle(bob, db);
    await authorisation.handler.handle(removed, db);
    await authorisation.handler.handle(created, db);
    assert.equal((await authorisation.conversation('bob', 'child', 'read')).allowed, false);
    const permission = await authorisation.conversation('alice', 'child', 'manage_participants');
    assert.equal(permission.allowed, true);
    const additionData = {
      conversationId: 'child', participantId: 'bob', addedBy: 'alice',
      contextKind: Saved.SharedChild, joinKind: Saved.ExplicitJoin, reviewPosition: 4,
    };
    const added = await save('rejoined', 'participation-child', 'participant.added', additionData);
    await runner.run(conversations);
    await authorisation.handler.handle(added, db);
    const rejoined = await participation(nats.store, 'test', 'child', 'bob');
    assert.equal(rejoined.joinEventId, 'rejoined');
    assert.equal(rejoined.historyPosition, 3);
    assert.equal((await authorisation.conversation('bob', 'child', 'read')).allowed, true);
    assert.equal((await authorisation.conversation('bob', 'parent', 'read')).allowed, false);
    const participants = await listConversations(db, 'test', 'bob');
    const participantsCheck = expect(participants);
    participantsCheck.toHaveLength(1);
    const intervals = await db.query(
      'SELECT * FROM conversation_participants ORDER BY participant_id, join_position');
    const intervalCount = expect(intervals.rows);
    intervalCount.toHaveLength(3);
    const firstBobInterval = expect(intervals.rows[1]);
    firstBobInterval.toMatchObject({ participant_id: 'bob', join_event_id: 'created',
      end_event_id: 'removed' });
    const after = await readConversation(db, 'test', 'child');
    const originalJoins = expect(after.rows.slice(0, 2));
    originalJoins.toEqual(before.rows);
    await runner.rebuild(conversations);
    const rebuiltMessages = expect((await readConversation(db, 'test', 'child')).rows);
    rebuiltMessages.toEqual(after.rows);
    const afterReplay = expect(await listConversations(db, 'test', 'bob'));
    afterReplay.toEqual(participants);
    const rebuiltIntervals = expect((await db.query(
      'SELECT * FROM conversation_participants ORDER BY participant_id, join_position')).rows);
    rebuiltIntervals.toEqual(intervals.rows);
    const rebuildOptions = { verifyAgainst: binding };
    const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader, rebuildOptions);
    assert.equal(rebuilt.verified, true);
  } finally {
    await fga.close();
    await storage.close();
    await nats.close();
  }
}
it('replays child joins and removals and keeps delayed creation from restoring a removed person',
  replaysChildParticipation, 45_000);
