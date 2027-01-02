/** @file Check which saved positions can change a member’s conversation list revision. */
import assert from 'node:assert/strict';

import { afterAll, beforeAll, it } from 'vitest';

import { natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { database } from '@opencrane/projections-database/testing';

import { conversationListCandidates, conversationListRevision } from '../src/conversation-list.ts';

const Saved = {
  Created: 'conversation.created',
  Archived: 'conversation.archive_set',
  Session: 'agent_session',
  Server: 'opencrane-server',
  Human: 'human',
  Silent: 'silent',
} as const;

const member = 'alice';
const time = '2026-11-01T12:00:00Z';
const invalid = { name: 'ZodError' };
const missingGeneration = { message: 'Conversation list unavailable' };
let storage: Awaited<ReturnType<typeof database>>;
let events: Awaited<ReturnType<typeof natsFixture>>;
let runner: ProjectionRunner;

async function prepare()
{
  storage = await database('pg');
  events = await natsFixture();
  const options = { level: Saved.Silent };
  const logger = createLogger('conversation-list-test', options);
  runner = new ProjectionRunner(storage.db, events.reader, logger);
  await runner.initialise(conversations);
  await computers.create(storage.db);
}

async function close()
{
  try
  {
    await storage.close();
  }
  finally
  {
    await events.close();
  }
}

beforeAll(prepare);
afterAll(close);

async function join(silo: string, conversationId: string, position: number)
{
  const id = `create-${conversationId}`;
  const event: EventEnvelope = {
    id, silo, commandId: id, type: Saved.Created, source: Saved.Server,
    subject: `conversation-${conversationId}`, time, correlation: {},
    principal: { kind: Saved.Human, id: member },
    data: { conversationId, assistantId: 'assistant', createdBy: member, mode: Saved.Session },
  };
  await conversations.apply(storage.db, event, position);
}

async function archive(silo: string, conversationId: string, position: number)
{
  const id = `archive-${conversationId}`;
  const event: EventEnvelope = {
    id, silo, commandId: id, type: Saved.Archived, source: Saved.Server,
    subject: `chat-state-${member}`, time, correlation: {},
    principal: { kind: Saved.Human, id: member },
    data: { conversationId, memberId: member, joinEventId: `create-${conversationId}`, archived: true },
  };
  await conversations.apply(storage.db, event, position);
}

async function authorisedRevision()
{
  const silo = 'visible';
  const room = 'room';
  await join(silo, room, 8);
  await join(silo, 'hidden', 10);
  const rows = await conversationListCandidates(storage.db, silo, member);
  assert.equal(rows.length, 2);
  const visible = rows[1];
  assert.ok(visible);
  assert.equal(visible.conversation.conversationId, room);
  assert.equal(visible.state, null);
  const original = await conversationListRevision(storage.db, [visible]);
  assert.equal(original, '["0",[["room",[8,8],"create-room",8,0]]]');
  await archive(silo, room, 12);
  const updated = await conversationListCandidates(storage.db, silo, member);
  const archived = updated[1];
  assert.ok(archived);
  const changed = await conversationListRevision(storage.db, [archived]);
  assert.equal(changed, '["0",[["room",[8,8],"create-room",8,12]]]');
}

async function refuseInvalidCreation()
{
  const silo = 'damaged';
  await join(silo, 'broken', 14);
  // Corrupt only the disposable copy. Real conversation creation checks its fields before replay.
  await storage.db.query("UPDATE conversation_feed SET data = '{}' WHERE silo = $1", [silo]);
  const candidates = conversationListCandidates(storage.db, silo, member);
  await assert.rejects(candidates, invalid);
}

async function checkOnlySuppliedState()
{
  const silo = 'unreadable';
  const room = 'archived';
  await join(silo, room, 16);
  await archive(silo, room, 17);
  const data = { archived: true, archivePosition: -1 };
  await storage.db.query('UPDATE conversation_list_state SET state = $1 WHERE silo = $2',
    [JSON.stringify(data), silo]);
  const candidates = await conversationListCandidates(storage.db, silo, member);
  assert.equal(candidates.length, 1);
  const empty = await conversationListRevision(storage.db, []);
  assert.equal(empty, '["0",[]]');
  const invalidRevision = conversationListRevision(storage.db, candidates);
  await assert.rejects(invalidRevision, invalid);
}

async function requireGeneration()
{
  await storage.db.query("DELETE FROM projection_generations WHERE name = 'conversations'");
  try
  {
    const revision = conversationListRevision(storage.db, []);
    await assert.rejects(revision, missingGeneration);
  }
  finally
  {
    await runner.initialise(conversations);
  }
}

it('includes only supplied chats and their archive positions in a revision', authorisedRevision);
it('rejects an invalid creation before returning candidates', refuseInvalidCreation);
it('checks the archive state only when a candidate enters the revision', checkOnlySuppliedState);
it('refuses a revision if the worker generation is absent', requireGeneration);
