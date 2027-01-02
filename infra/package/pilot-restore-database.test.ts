import { expect, it } from 'vitest';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { parseEventByType } from '@opencrane/events/parse';
import { database } from '@opencrane/projections-database/testing';
import { readConversation } from '@opencrane/projections-conversations-feed/reading';
import { readPersonalToolPermissions } from '@opencrane/projections-tools-permissions';
import { envelope } from '@opencrane/event-store/model-event';
import { replayPilotTables, checkPilotCheckpoints } from './pilot-restore-database.ts';

async function replaysReadableContentWithoutEffects() {
  const events = await natsFixture();
  const first = await database('pg');
  const second = await database('pg');
  try {
    const created = envelope('test', 'conversation-chat', 'conversation.created', {
      conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice', mode: 'agent_session',
    });
    const message = envelope('test', 'conversation-chat', 'message.posted', {
      conversationId: 'chat', authorId: 'alice', authorKind: 'human', contentType: 'text',
      utterance: 'A saved conversation',
    });
    await events.store.append({ event: created, expectedSequence: 0 });
    await events.store.append({ event: message, expectedSequence: 1 });
    await replayPilotTables(first.db, events.store, 2);
    await replayPilotTables(second.db, events.store, 2);
    await checkPilotCheckpoints(first.db, 2);
    const before = await readConversation(first.db, 'test', 'chat');
    expect(await readConversation(second.db, 'test', 'chat')).toEqual(before);
    expect(before.rows[1]?.data).toMatchObject({ utterance: 'A saved conversation' });
    expect(await events.store.head()).toBe(2);
    await expect(replayPilotTables(second.db, events.store, 1)).rejects.toThrow('Event position differs');
  } finally {
    await first.close();
    await second.close();
    await events.close();
  }
}
it('replays every installed projection from real events without appending effects',
  replaysReadableContentWithoutEffects);

async function replaysTheProviderRoutinesProjection() {
  const events = await natsFixture();
  const content = await database('pg');
  try {
    const created = envelope('test', 'conversation-chat', 'conversation.created', {
      conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice', mode: 'agent_session',
    });
    await events.store.append({ event: created, expectedSequence: 0 });
    await replayPilotTables(content.db, events.store, 1, true);
    const tables = await content.db.query<{ relation: string | null }>(
      "SELECT to_regclass('public.routines') AS relation");
    expect(tables.rows[0]?.relation).toBe('routines');
    await checkPilotCheckpoints(content.db, 1, true);
    expect(await events.store.head()).toBe(1);
  } finally {
    await content.close();
    await events.close();
  }
}
it('rebuilds the provider-mode routines tables at the saved event position',
  replaysTheProviderRoutinesProjection);

async function restoresSecondaryCatalogueTables() {
  const events = await natsFixture();
  const content = await database('pg');
  try {
    const requestId = '00000000-0000-4000-8000-000000000001';
    const requestData = {
      requestId, requestedBy: 'alice', name: 'Notes', purpose: 'Read team notes',
    };
    const principal = { kind: 'human' as const, id: 'alice' };
    const requestFields = { silo: 'test', subject: `addon-${requestId}`, principal,
      type: 'addon.requested', commandId: requestId, data: requestData };
    const requested = serverEvent(requestFields);
    const choiceData = {
      memberId: 'alice', serverId: 'notes', toolName: 'read_notes', mode: 'block',
      expectedSequence: 0,
    };
    const choiceFields = { silo: 'test', subject: 'personal-alice', principal,
      type: 'permission.tool_mode_set', commandId: requestId, data: choiceData };
    const choice = serverEvent(choiceFields);
    expect(parseEventByType(requested).success).toBe(true);
    expect(parseEventByType(choice).success).toBe(true);
    await events.seed([requested, choice]);
    await replayPilotTables(content.db, events.store, 2);
    const requests = await content.db.query<{ details: unknown }>(
      'SELECT details FROM addon_requests');
    expect(requests.rows).toEqual([{ details: requested.data }]);
    const permissions = await readPersonalToolPermissions(content.db, 'test', 'alice', 'notes');
    expect(permissions).toEqual([{ toolName: 'read_notes', mode: 'block', sequence: 2 }]);
    await checkPilotCheckpoints(content.db, 2);
    expect(await events.store.head()).toBe(2);
  } finally {
    await content.close();
    await events.close();
  }
}
it('rebuilds saved add-on requests and personal tool choices from their events',
  restoresSecondaryCatalogueTables);
