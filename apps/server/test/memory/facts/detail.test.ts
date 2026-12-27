import { strictEqual } from 'node:assert/strict';

import { afterAll, assert, beforeAll, expect, it, vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';

import {
  append, auth, cleanup, createSourceConversation, get, keys, memory, nats, path, projection,
  runner, setup, storage, write,
} from '../../support/memory/http/server.ts';
import { interruptMessageReads } from '../source-outage.ts';
import {
  FactSample, MemberSample, OutcomeSample, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setup, 120_000);
afterAll(cleanup);

it('returns authorised fact detail within 16 KiB and uses uniform refusals', async function detail()
{
  const response = await get(`${path('bob')}/facts/own`);
  strictEqual(response.statusCode, 200);
  strictEqual(response.headers['cache-control'], 'no-store');
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ fact: { memoryId: 'own', revision: 1,
    text: 'Deliveries café 東京' }, sources: [] });
  const byteLengthResultCheck = expect(Buffer.byteLength(response.body));
  byteLengthResultCheck.toBeLessThanOrEqual(16384);
  for (const url of [`${path('bob')}/facts/unseen`, `${path('owner')}/facts/private`,
    `/api/memory/${memoryScopeId('foreign', 'person', 'bob')}/facts/foreign`]) {
    const readReply = await get(url);
    const readReplyBodyValue = expect(readReply.json());
    readReplyBodyValue.toEqual({ status: OutcomeSample.Refused });
  }
  await storage.queue.query('UPDATE memory_facts SET search_text=$1 WHERE memory_id=$2',
    ['\u0001'.repeat(4096), 'own']);
  strictEqual((await get(`${path('bob')}/facts/own`)).statusCode, 503);
});

it('resolves source status separately and hides denied source references', async function sources()
{
  await createSourceConversation('detail_chat');
  const message = await append('conversation-detail_chat', 'message.posted', {
    conversationId: 'detail_chat', authorId: 'bob', authorKind: MemberSample.Human,
    utterance: 'Saved conversation prose', contentType: FactSample.Text,
  });
  const references = [{ conversationId: 'detail_chat', messageId: message.id }];
  await write('bob', 'person', 'with_source', 'A sourced fact', { sources: references });
  await runner.run(projection);
  await runner.run(conversations);
  const url = `${path('bob')}/facts/with_source`;
  const readReply = await get(url);
  const readReplyBodyShape = expect(readReply.json());
  readReplyBodyShape.toMatchObject({ sources: [{ status: FactSample.Available,
    reference: references[0] }] });
  const denied = { allowed: false, status: OutcomeSample.Ok };
  const permission = vi.spyOn(auth, 'conversation');
  permission.mockResolvedValue(denied);
  let refused: Awaited<ReturnType<typeof get>>;
  try {
    refused = await get(url);
  }
  finally {
    permission.mockRestore();
  }
  strictEqual(refused.statusCode, 200);
  const refusedBodyShape = expect(refused.json());
  refusedBodyShape.toMatchObject({ fact: { text: 'A sourced fact' },
    sources: [{ status: OutcomeSample.Refused }] });
  assert.notInclude(refused.body, 'detail_chat');
});

it('returns a typed unavailable result after a fact key is destroyed', async function destroyedDetail()
{
  await write('bob', 'person', 'detail-destroyed', 'Destroyed private text');
  const identity = { silo: 'acme', scopeId: memoryScopeId('acme', 'person', 'bob'),
    scopeKind: ScopeSample.Person, ownerId: 'bob', memoryId: 'detail-destroyed', revision: 1 };
  keys.delete(identity);
  await runner.rebuild(projection);
  const response = await get(`${path('bob')}/facts/detail-destroyed`);
  strictEqual(response.statusCode, 200);
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ status: OutcomeSample.Unavailable, memoryId: 'detail-destroyed',
    revision: 1, reason: FactSample.Destroyed });
  assert.notInclude(response.body, 'Destroyed private text');
  const responseBodyFields = expect(response.json());
  responseBodyFields.not.toHaveProperty('fact');
});

it('returns quarantined fact detail without any text', async function quarantinedDetail()
{
  await write('bob', 'person', 'detail-quarantined', 'Quarantined private text');
  await runner.run(projection);
  await storage.queue.query("UPDATE memory_facts SET content_status='quarantined' WHERE memory_id=$1",
    ['detail-quarantined']);
  const response = await get(`${path('bob')}/facts/detail-quarantined`);
  strictEqual(response.statusCode, 200);
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ status: OutcomeSample.Unavailable, memoryId: 'detail-quarantined',
    revision: 1, reason: OutcomeSample.Quarantined });
  assert.notInclude(response.body, 'Quarantined private text');
  const responseBodyFields = expect(response.json());
  responseBodyFields.not.toHaveProperty('fact');
});

it('refuses expired detail and waits for projection catch-up', async function detailExpiryAndLag()
{
  await write('bob', 'person', 'detail-lag');
  const url = `${path('bob')}/facts/detail-lag`;
  strictEqual((await get(url)).statusCode, 503);
  await runner.run(projection);
  strictEqual((await get(url)).statusCode, 200);
  await storage.queue.query('UPDATE memory_facts SET expires_at=$1, expires_at_ms=$3 WHERE memory_id=$2',
    ['2020-01-01T00:00:00Z', 'detail-lag', Date.UTC(2020, 0, 1)]);
  strictEqual((await get(url)).statusCode, 404);
});

it('checks read grants for notes detail separately from write grants', async function notesDetail()
{
  for (const operation of ['memory_read', 'memory_write']) {
    const assistantId = `detail-${operation}`;
    await append(`assistant-${assistantId}`, 'assistant.created',
      { assistantId, kind: ScopeSample.Personal, ownerId: 'bob' });
    const scopeId = memoryScopeId('acme', 'assistant_notes', assistantId);
    await append(grantStream(operation, scopeId), 'grant.given', {
      resourceType: operation, resourceId: scopeId, granteeKind: MemberSample.Member, granteeId: 'bob',
      grantedBy: 'owner',
    });
    await write(assistantId, 'assistant_notes', 'detail-note');
  }
  await runner.run(computers);
  await runner.run(projection);
  const readable = await get(`${path('detail-memory_read', 'assistant_notes')}/facts/detail-note`);
  strictEqual(readable.statusCode, 200);
  const readableBodyShape = expect(readable.json());
  readableBodyShape.toMatchObject({ fact: { memoryId: 'detail-note' } });
  const writeOnly = await get(`${path('detail-memory_write', 'assistant_notes')}/facts/detail-note`);
  strictEqual(writeOnly.statusCode, 404);
  const writeOnlyBodyValue = expect(writeOnly.json());
  writeOnlyBodyValue.toEqual({ status: OutcomeSample.Refused });
});

it('keeps memory source links within the latest participation period',
  async function lateSourceLinks()
  {
    const conversationId = 'detail-late-source';
    const subject = `conversation-${conversationId}`;
    await append(subject, 'conversation.created', {
      conversationId, createdBy: 'owner', mode: ScopeSample.Group, participantIds: ['owner', 'admin'],
    });
    const messageData = { conversationId, authorId: 'owner', authorKind: MemberSample.Human,
      utterance: 'Saved conversation prose', contentType: FactSample.Text };
    const older = await append(subject, 'message.posted', messageData);
    await append(`participation-${conversationId}`, 'participant.added', {
      conversationId, participantId: 'bob', addedBy: 'owner',
    });
    const newer = await append(subject, 'message.posted', messageData);
    const sources = [{ conversationId, messageId: older.id },
      { conversationId, messageId: newer.id }];
    await write('bob', 'person', 'detail-late-links', 'Readable fact', { sources });
    await runner.run(projection);
    await runner.run(conversations);
    const url = `${path('bob')}/facts/detail-late-links`;
    const response = await get(url);
    strictEqual(response.statusCode, 200);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ sources: [
      { status: OutcomeSample.Refused }, { status: FactSample.Available, reference: sources[1] },
    ] });
    assert.notInclude(response.body, older.id);
  });

it('checks chat access first and looks up only the selected source message', async function boundedSources()
{
  const conversationId = 'detail-source-only-chat';
  await createSourceConversation(conversationId);
  const messageData = { conversationId, authorId: 'bob', authorKind: MemberSample.Human,
    utterance: 'Saved conversation prose', contentType: FactSample.Text };
  const message = await append(`conversation-${conversationId}`, 'message.posted', messageData);
  for (let index = 0; index < 100; index++) {
    await append(`conversation-${conversationId}`, 'message.posted', messageData);
  }
  const sources = [{ conversationId, messageId: message.id }];
  await write('bob', 'person', 'detail-bounded', 'Readable sourced text', { sources });
  await runner.run(projection);
  await runner.run(conversations);
  const original = nats.store.readStream.bind(nats.store);
  async function* bounded(subject: string, from?: number, deadline?: number)
  {
    let count = 0;
    for await (const row of original(subject, from, deadline)) {
      if (subject === `conversation-${conversationId}`) {
        const resultCheck = expect(++count);
        resultCheck.toBeLessThanOrEqual(1);
      }
      yield row;
    }
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(bounded);
  const querySpy = vi.spyOn(memory.db, 'query');
  try {
    const url = `${path('bob')}/facts/detail-bounded`;
    const readReply = await get(url);
    const readReplyBodyShape = expect(readReply.json());
    readReplyBodyShape.toMatchObject({ sources: [{ status: FactSample.Available,
      reference: sources[0] }] });
    const denied = { allowed: false, status: OutcomeSample.Ok };
    const permission = vi.spyOn(auth, 'conversation');
    permission.mockResolvedValue(denied);
    querySpy.mockClear();
    let refused: Awaited<ReturnType<typeof get>>;
    try {
      refused = await get(url);
    }
    finally {
      permission.mockRestore();
    }
    strictEqual(refused.statusCode, 200);
    const refusedBodyShape = expect(refused.json());
    refusedBodyShape.toMatchObject({ sources: [{ status: OutcomeSample.Refused }] });
    assert.notInclude(refused.body, conversationId);
    for (const [sql] of querySpy.mock.calls) {
      const sqlCheck = expect(sql);
      sqlCheck.not.toContain('conversation_feed');
    }
  } finally {
    readSpy.mockRestore();
    querySpy.mockRestore();
  }
});

it('hides missing messages and keeps readable facts available during source outages',
  async function missingAndUnavailableSources()
  {
    const conversationId = 'detail-missing-source';
    await createSourceConversation(conversationId);
    const sources = [{ conversationId, messageId: 'missing-message' }];
    await write('bob', 'person', 'detail-missing', 'Fact with a missing source', { sources });
    await runner.run(projection);
    await runner.run(conversations);
    const url = `${path('bob')}/facts/detail-missing`;
    const missing = await get(url);
    strictEqual(missing.statusCode, 200);
    const missingBodyShape = expect(missing.json());
    missingBodyShape.toMatchObject({ fact: { text: 'Fact with a missing source' },
      sources: [{ status: OutcomeSample.Refused }] });
    assert.notInclude(missing.body, 'missing-message');
    const spy = interruptMessageReads(memory.db);
    try {
      const response = await get(url);
      strictEqual(response.statusCode, 200);
      const responseBodyShape = expect(response.json());
      responseBodyShape.toMatchObject({ fact: { text: 'Fact with a missing source' },
        sources: [{ status: OutcomeSample.Unavailable }] });
      assert.notInclude(response.body, conversationId);
      assert.notInclude(response.body, 'missing-message');
    } finally {
      spy.mockRestore();
    }
  });

it('labels a departed member statement without exposing their identity or command',
  async function neutralStatement()
  {
    await append('member-statement-author', 'member.joined', {
      memberId: 'statement-author', role: MemberSample.Member, email: 'author@example.test',
      displayName: 'Former author',
    });
    const sources = [{ memberId: 'statement-author', commandId: 'private-statement-command' }];
    await write('bob', 'person', 'detail-statement', 'A saved member statement', { sources });
    await append('member-statement-author', 'member.removed',
      { memberId: 'statement-author', removedBy: 'owner' });
    await runner.run(projection);
    const response = await get(`${path('bob')}/facts/detail-statement`);
    strictEqual(response.statusCode, 200);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ sources: [{ status: FactSample.Available,
      label: "a member's statement" }] });
    assert.notInclude(response.body, 'statement-author');
    assert.notInclude(response.body, 'private-statement-command');
    assert.notInclude(response.body, 'memberId');
    assert.notInclude(response.body, 'commandId');
  });

it('returns unavailable legacy metadata without decoding fact text', async function legacyQuarantine()
{
  await write('bob', 'person', 'detail-legacy', 'Legacy private text');
  await runner.run(projection);
  // Match the empty metadata kept for an older write whose ownership could not be checked.
  await storage.queue.query(`UPDATE memory_facts SET content_status='quarantined',
    revision=NULL, kind=NULL, pinned=NULL WHERE memory_id=$1`, ['detail-legacy']);
  const response = await get(`${path('bob')}/facts/detail-legacy`);
  strictEqual(response.statusCode, 200);
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ status: OutcomeSample.Unavailable, memoryId: 'detail-legacy',
    revision: null, reason: OutcomeSample.Quarantined });
  assert.notInclude(response.body, 'Legacy private text');
  const responseBodyFields = expect(response.json());
  responseBodyFields.not.toHaveProperty('fact');
});
