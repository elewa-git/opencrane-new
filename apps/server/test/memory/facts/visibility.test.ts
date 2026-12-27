import { strictEqual } from 'node:assert/strict';

import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';
import { computers } from '@opencrane/projections-computers';
import { groups } from '@opencrane/projections-people-groups';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';

import { checkInvoicePages, readBoundedFactPage } from '../../support/memory/facts/memory-search.ts';
import {
  append, auth, cleanup, config, get, memory, nats, notes, path, projection, runner, setup,
  storage, write,
} from '../../support/memory/http/server.ts';
import {
  FactSample, MemberSample, OutcomeSample, ReasonSample, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setup, 120_000);
afterAll(cleanup);

it('offers own, group and assistant scopes with separate read and write rights', async function scopes()
{
  const response = await get('/api/memory/scopes?groupId=sales&assistantId=shared');
  strictEqual(response.statusCode, 200);
  strictEqual(response.headers['cache-control'], 'no-store');
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ scopes: [
    { scopeKind: ScopeSample.Person, ownerId: 'bob', canRead: true, canWrite: true },
    { scopeKind: ScopeSample.Group, ownerId: 'sales', canRead: true, canWrite: true },
    { scopeKind: ScopeSample.AssistantNotes, ownerId: 'shared', canRead: true, canWrite: false },
  ], limits: { textBytes: 4096, pageFacts: 20, pageBytes: 16384 } });
});

it.each([
  ['bob', 'bob', 'person', 'own', 200],
  ['owner', 'bob', 'person', 'own', 404],
  ['admin', 'bob', 'person', 'own', 404],
  ['bob', 'sales', 'group', 'shared', 200],
  ['owner', 'sales', 'group', 'shared', 404],
  ['bob', 'personal', 'assistant_notes', 'note', 200],
  ['bob', 'shared', 'assistant_notes', 'note', 200],
  ['admin', 'shared', 'assistant_notes', 'note', 404],
] as const)('checks %s reading %s %s', async function matrix(member, owner, kind, id, status)
{
  const response = await get(`${path(owner, kind)}/facts`, member);
  strictEqual(response.statusCode, status);
  strictEqual(response.headers['cache-control'], 'no-store');
  if (status === 404) {
    const responseBodyValue = expect(response.json());
    responseBodyValue.toEqual({ status: OutcomeSample.Refused });
  }
  else {
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ facts: [
    { memoryId: id, text: 'Deliveries café 東京', kind: FactSample.Fact, revision: 1 },
  ] });
  }
});

it('uses one refusal for unknown, foreign and forbidden ids', async function refusedIds()
{
  const urls = [`${path('owner')}/facts`,
    `/api/memory/${memoryScopeId('foreign', 'person', 'bob')}/facts`,
    `/api/memory/${'a'.repeat(64)}/facts`];
  for (const url of urls) {
    const response = await get(url);
    strictEqual(response.statusCode, 404);
    const responseBodyValue = expect(response.json());
    responseBodyValue.toEqual({ status: OutcomeSample.Refused });
  }
  strictEqual((await get(`${path('bob')}/facts`, 'bob', 'foreign')).statusCode, 404);
});

it('ranks a whole invoice number before longer pinned matches in the requested scope', async function search()
{
  await append('member-invoice-reader', 'member.joined', {
    memberId: 'invoice-reader', role: MemberSample.Member, email: 'invoice@example.test', displayName: 'Reader',
  });
  await write('invoice-reader', 'person', 'a-prefix', 'inv-121');
  await write('invoice-reader', 'person', 'exact', 'Accounts approved invoice INV-12.');
  await write('invoice-reader', 'person', 'z-pin', 'Invoice INV-120 covers 12 boxes.', { pinned: true });
  await write('invoice-reader', 'person', 'z-extended', 'Invoice INV-12-001 covers 12 boxes.', { pinned: true });
  await write('owner', 'person', 'private-invoice', 'INV-12', { pinned: true });
  await write('sales', 'group', 'group-invoice', 'INV-12', { pinned: true });
  await write('invoice-reader', 'person', 'foreign-invoice', 'INV-12', { pinned: true, silo: 'foreign' });
  await runner.run(projection);
  await checkInvoicePages(memory, config.cookieSecret, get);
  const readReply = await get(`${path('bob')}/facts?q=${encodeURIComponent('café 東京')}`);
  const readReplyBodyShape = expect(readReply
    .json());
  readReplyBodyShape.toMatchObject({ returnedCount: 1 });
  for (const query of ['x'.repeat(257), 'a b c d e f g h i', '!!!']) {
    strictEqual((await get(`${path('bob')}/facts?q=${encodeURIComponent(query)}`)).statusCode, 422);
  }
});

it.each([
  ['hindi', 'मेरी पसंदीदा भाषा हिन्दी', 'मेरी पसंदीदा भाषा हिन्दी'],
  ['accent_saved', 'Cafe\u0301 maison', 'Café maison'],
  ['accent_query', 'Café jardin', 'Cafe\u0301 jardin'],
  ['japanese', '東京 配送', '東京 配送'],
  ['latin', 'Morning delivery instructions', 'Morning delivery instructions'],
])('finds whole Unicode words for %s', async function unicodeWords(id, text, query)
{
  await write('bob', 'person', id, text);
  await runner.run(projection);
  const response = await get(`${path('bob')}/facts?q=${encodeURIComponent(query)}`);
  strictEqual(response.statusCode, 200);
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ facts: [{ memoryId: id }], returnedCount: 1 });
  const saved = await storage.queue.query<{ search_text: string }>(
    'SELECT search_text FROM memory_facts WHERE memory_id=$1', [id]);
  strictEqual(saved.rows[0]?.search_text, text.normalize('NFC'));
});

it('returns an unavailable placeholder for one fact that exceeds a page', async function oversize()
{
  await write('bob', 'person', 'oversize', 'Oversize marker');
  await write('bob', 'person', 'oversize_after', 'Oversize marker after');
  await runner.run(projection);
  await storage.queue.query('UPDATE memory_facts SET search_text=$1 WHERE memory_id=$2',
    ['\u0001'.repeat(4096), 'oversize']);
  const response = await get(`${path('bob')}/facts?q=oversize`);
  strictEqual(response.statusCode, 200);
  const byteLengthResultCheck = expect(Buffer.byteLength(response.body));
  byteLengthResultCheck.toBeLessThanOrEqual(16384);
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ facts: [
    { memoryId: 'oversize', revision: 1, reason: ReasonSample.PageLimit },
    { memoryId: 'oversize_after', text: 'Oversize marker after' },
  ], returnedCount: 2, nextCursor: null });
  const resultFields = expect(response.json<{ facts: object[] }>().facts[0]);
  resultFields.not.toHaveProperty('text');
});

it('caps whole pages and binds cursors to identity, query, scope and rebuilt content',
  async function paging()
  {
    for (let index = 0; index < 22; index++) {
      await write('bob', 'person', `large_${index}`, 'é'.repeat(1800));
      await write('sales', 'group', `small_${index}`, 'Small statement');
    }
    await runner.run(projection);
    const first = await get(`${path('bob')}/facts`);
    strictEqual(first.statusCode, 200);
    const byteLengthResultCheck = expect(Buffer.byteLength(first.body));
    byteLengthResultCheck.toBeLessThanOrEqual(16384);
    const page = first.json<{ facts: { text: string }[]; nextCursor: string }>();
    const lengthCheck = expect(page.facts.length);
    lengthCheck.toBeLessThanOrEqual(20);
    const pageNextCursorPresent = expect(page.nextCursor);
    pageNextCursorPresent.toBeTruthy();
    const cursor = encodeURIComponent(page.nextCursor);
    strictEqual((await get(`${path('bob')}/facts?cursor=${cursor}`)).statusCode, 200);
    strictEqual((await get(`${path('bob')}/facts?cursor=${cursor}&q=café`)).statusCode, 409);
    strictEqual((await get(`${path('sales', 'group')}/facts?cursor=${cursor}`)).statusCode, 409);
    strictEqual((await get(`${path('bob')}/facts?cursor=${cursor}`, 'admin')).statusCode, 404);
    strictEqual((await get(`${path('bob')}/facts?cursor=${cursor}x`)).statusCode, 409);
    await append('team-sales', 'team.member_added',
      { teamId: 'sales', memberId: 'owner', addedBy: 'owner' });
    const readReply = await get(`${path('sales', 'group')}/facts`);
    const groupPage = readReply.json<{
      returnedCount: number; nextCursor: string }>();
    strictEqual(groupPage.returnedCount, 20);
    const groupCursor = encodeURIComponent(groupPage.nextCursor);
    strictEqual((await get(`${path('sales', 'group')}/facts?cursor=${groupCursor}`, 'owner'))
      .statusCode, 409);
    await write('bob', 'person', 'new');
    await runner.run(projection);
    strictEqual((await get(`${path('bob')}/facts?cursor=${cursor}`)).statusCode, 409);
    const readReply2 = await get(`${path('bob')}/facts`);
    const beforeRebuild = readReply2.json<{ nextCursor: string }>();
    await runner.rebuild(projection);
    const oldCursor = encodeURIComponent(beforeRebuild.nextCursor);
    strictEqual((await get(`${path('bob')}/facts?cursor=${oldCursor}`)).statusCode, 409);
  });

it('returns unavailable until the projection has caught up', async function lag()
{
  await write('bob', 'person', 'lag');
  strictEqual((await get(`${path('bob')}/facts`)).statusCode, 503);
  const scopes = await get('/api/memory/scopes');
  strictEqual(scopes.statusCode, 503);
  const scopesBodyValue = expect(scopes.json());
  scopesBodyValue.toEqual({ status: OutcomeSample.Unavailable, reason: ReasonSample.MemoryUnavailable });
  await runner.run(projection);
  strictEqual((await get(`${path('bob')}/facts`)).statusCode, 200);
});

it('lists an empty group and refuses notes without a recorded read grant', async function empty()
{
  await append('team-empty', 'team.created',
    { teamId: 'empty', name: 'Empty', createdBy: 'owner' });
  await append('team-empty', 'team.member_added',
    { teamId: 'empty', memberId: 'bob', addedBy: 'owner' });
  await append('assistant-ungranted', 'assistant.created',
    { assistantId: 'ungranted', kind: ScopeSample.Personal, ownerId: 'bob' });
  await runner.run(groups);
  await runner.run(computers);
  const readReply = await get(`${path('empty', 'group')}/facts`);
  const readReplyBodyShape = expect(readReply.json());
  readReplyBodyShape
    .toMatchObject({ facts: [], returnedCount: 0, nextCursor: null });
  strictEqual((await get(`${path('ungranted', 'assistant_notes')}/facts`)).statusCode, 404);
});

it('keeps reads open during long-chat and memory activity without a write fence', async function activity()
{
  const message = { conversationId: 'busy', authorId: 'bob', authorKind: MemberSample.Human,
    utterance: 'Saved conversation prose', contentType: FactSample.Text };
  for (let index = 0; index < 100; index++) {
    await append('conversation-busy', 'message.posted', message);
  }
  const original = nats.store.head.bind(nats.store);
  const originalRead = nats.store.readStream.bind(nats.store);
  let readStarted: () => void;
  const started = new Promise<void>(function ready(resolve)
  {
    readStarted = resolve;
  });
  let delayed = false;
  async function head(subject?: string, deadline?: number)
  {
    const position = await original(subject, deadline);
    if (subject?.startsWith('scope-') && !delayed) {
      delayed = true;
      readStarted();
      await new Promise<void>(function wait(resolve)
      {
        setTimeout(resolve, 2100);
      });
    }
    return position;
  }
  function read(subject: string, from?: number, deadline?: number)
  {
    const subjectPattern = expect(subject);
    subjectPattern.not.toMatch(/^conversation-/u);
    return originalRead(subject, from, deadline);
  }
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(head);
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(read);
  try {
    const response = get(`${path('bob')}/facts`);
    await started;
    await append('conversation-busy', 'message.posted', message);
    await write('bob', 'person', 'during-read');
    await runner.run(projection);
    strictEqual((await response).statusCode, 200);
  } finally {
    headSpy.mockRestore();
    readSpy.mockRestore();
  }
});

it('binds a cursor to its requester when both people can read the group',
  async function cursorRequester()
  {
    await append('team-sales', 'team.member_added',
      { teamId: 'sales', memberId: 'owner', addedBy: 'owner' });
    for (let index = 0; index < 21; index++) {
      await write('sales', 'group', `requester_${index}`, 'Requester marker');
    }
    for (const target of [projection, groups, computers]) await runner.run(target);
    const first = await get(`${path('sales', 'group')}/facts?q=requester`);
    const cursor = first.json<{ nextCursor: string }>().nextCursor;
    const cursorPresent = expect(cursor);
    cursorPresent.toBeTruthy();
    const url = `${path('sales', 'group')}/facts?q=requester&cursor=${encodeURIComponent(cursor)}`;
    strictEqual((await get(url, 'owner')).statusCode, 409);
  });

it('reads team-kind memory grants and refuses an applied revoke', async function teamGrant()
{
  const current = await notes('team-grant', 'team', 'sales');
  const url = `${path('team-grant', 'assistant_notes')}/facts`;
  const readReply = await get(url);
  const readReplyBodyShape = expect(readReply.json());
  readReplyBodyShape.toMatchObject({ facts: [{ memoryId: 'note' }] });
  await append(grantStream('memory_read', current.scopeId), 'grant.revoked', {
    resourceType: ScopeSample.MemoryRead, resourceId: current.scopeId,
    granteeKind: ScopeSample.Team, granteeId: 'sales', revokedBy: 'owner',
  });
  const stalePermission = { allowed: true, status: OutcomeSample.Ok };
  const spy = vi.spyOn(auth, 'use');
  spy.mockResolvedValue(stalePermission);
  try {
    strictEqual((await get(url)).statusCode, 404);
  } finally {
    spy.mockRestore();
  }
});

it.each(['refused', 'unavailable'] as const)('handles actsFor %s',
  async function acting(status)
  {
    await notes(`acting-${status}`);
    const result = { allowed: false, status: OutcomeSample.Ok };
    const unavailable = { allowed: false as const, status: OutcomeSample.Unavailable,
      error: new Error('Permissions unavailable') };
    const response = status === OutcomeSample.Refused ? result : unavailable;
    const spy = vi.spyOn(auth, 'actsFor');
    spy.mockResolvedValue(response);
    try {
      const expected = status === OutcomeSample.Refused ? 404 : 503;
      strictEqual((await get(`${path(`acting-${status}`, 'assistant_notes')}/facts`))
        .statusCode, expected);
    } finally {
      spy.mockRestore();
    }
  });

it('waits for an unapplied assistant creation', async function assistantApplying()
{
  const current = await notes('assistant-applying');
  const original = auth.applied.bind(auth);
  function applied(eventId: string)
  {
    if (eventId === current.created.id) {
      return Promise.resolve(false);
    }
    return original(eventId);
  }
  const spy = vi.spyOn(auth, 'applied');
  spy.mockImplementation(applied);
  try {
    strictEqual((await get(`${path('assistant-applying', 'assistant_notes')}/facts`))
      .statusCode, 503);
  } finally {
    spy.mockRestore();
  }
});

it('excludes expired, destroyed and quarantined content', async function excluded()
{
  for (const id of ['filter_live', 'filter_expired', 'filter_destroyed', 'filter_quarantined']) {
    await write('bob', 'person', id, 'Filtering marker');
  }
  await runner.run(projection);
  await storage.queue.query("UPDATE memory_facts SET expires_at=$1, expires_at_ms=$3 WHERE memory_id=$2",
    ['2020-01-01T00:00:00Z', 'filter_expired', Date.UTC(2020, 0, 1)]);
  await storage.queue.query("UPDATE memory_facts SET content_status='unavailable' WHERE memory_id=$1",
    ['filter_destroyed']);
  await storage.queue.query("UPDATE memory_facts SET content_status='quarantined' WHERE memory_id=$1",
    ['filter_quarantined']);
  const response = await get(`${path('bob')}/facts?q=filtering`);
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ facts: [{ memoryId: 'filter_live' }], returnedCount: 1 });
});

it('refuses a rebuild that starts during the content query', async function rebuilding()
{
  const original = memory.db.query.bind(memory.db);
  async function query<Parameter>(sql: string, values?: Parameter[])
  {
    if (sql.includes('FROM memory_facts') && sql.includes('ORDER BY pinned')) {
      await runner.rebuild(projection);
    }
    return original(sql, values);
  }
  const spy = vi.spyOn(memory.db, 'query');
  spy.mockImplementation(query);
  try {
    strictEqual((await get(`${path('bob')}/facts`)).statusCode, 503);
  } finally {
    spy.mockRestore();
  }
});

it('refuses a rebuild after the content query', async function rebuiltAfterQuery()
{
  const original = memory.db.query.bind(memory.db);
  async function query<Parameter>(sql: string, values?: Parameter[])
  {
    const result = await original(sql, values);
    if (sql.includes('FROM memory_facts') && sql.includes('ORDER BY pinned')) {
      await runner.rebuild(projection);
    }
    return result;
  }
  const spy = vi.spyOn(memory.db, 'query');
  spy.mockImplementation(query);
  try {
    strictEqual((await get(`${path('bob')}/facts`)).statusCode, 503);
  } finally {
    spy.mockRestore();
  }
});

it('refuses mismatched silo bindings and missing member bindings', async function bindings()
{
  const silo = memory.silo;
  const memberId = memory.feed.memberId;
  try {
    memory.silo = 'other';
    strictEqual((await get('/api/memory/scopes')).statusCode, 404);
    memory.silo = silo;
    function absentMember()
    {
      return Promise.resolve(undefined);
    }
    memory.feed.memberId = absentMember;
    strictEqual((await get('/api/memory/scopes')).statusCode, 404);
  } finally {
    memory.silo = silo;
    memory.feed.memberId = memberId;
  }
});

it('refuses notes without saved grants even when OpenFGA allows use', async function absentGrant()
{
  await append('assistant-without-grant', 'assistant.created',
    { assistantId: 'without-grant', kind: ScopeSample.Personal, ownerId: 'bob' });
  await runner.run(computers);
  const stalePermission = { allowed: true, status: OutcomeSample.Ok };
  const spy = vi.spyOn(auth, 'use');
  spy.mockResolvedValue(stalePermission);
  try {
    const response = await get(`${path('without-grant', 'assistant_notes')}/facts`);
    strictEqual(response.statusCode, 404);
    const responseBodyValue = expect(response.json());
    responseBodyValue.toEqual({ status: OutcomeSample.Refused });
  } finally {
    spy.mockRestore();
  }
});

it('skips stored ids outside the memory format with uniform refusals', async function storedIds()
{
  await storage.queue.query("UPDATE groups SET group_id='bad.id' WHERE group_id='sales'");
  await storage.queue.query("UPDATE computers SET assistant_id='bad.id' WHERE assistant_id='shared'");
  try {
    const scopes = ['owner', 'nobody'];
    for (const owner of scopes) {
      const response = await get(`${path(owner)}/facts`);
      strictEqual(response.statusCode, 404);
      const responseBodyValue = expect(response.json());
      responseBodyValue.toEqual({ status: OutcomeSample.Refused });
    }
    const unknown = await get(`/api/memory/${'a'.repeat(64)}/facts`);
    strictEqual(unknown.statusCode, 404);
    const unknownBodyValue = expect(unknown.json());
    unknownBodyValue.toEqual({ status: OutcomeSample.Refused });
  } finally {
    await storage.queue.query("UPDATE groups SET group_id='sales' WHERE group_id='bad.id'");
    await storage.queue.query("UPDATE computers SET assistant_id='shared' WHERE assistant_id='bad.id'");
  }
});

it('reports setup read-table lag for a new empty group or assistant', async function setupLag()
{
  await append('team-late', 'team.created',
    { teamId: 'late', name: 'Late group', createdBy: 'owner' });
  await append('team-late', 'team.member_added',
    { teamId: 'late', memberId: 'bob', addedBy: 'owner' });
  await append('assistant-late', 'assistant.created',
    { assistantId: 'late', kind: ScopeSample.Personal, ownerId: 'bob' });
  const scopeId = memoryScopeId('acme', 'assistant_notes', 'late');
  await append(grantStream('memory_read', scopeId), 'grant.given', {
    resourceType: ScopeSample.MemoryRead, resourceId: scopeId,
    granteeKind: MemberSample.Member, granteeId: 'bob', grantedBy: 'owner',
  });
  for (const kind of ['group', 'assistant_notes'] as const) {
    strictEqual((await get(`${path('late', kind)}/facts`)).statusCode, 503);
  }
  for (const target of [groups, computers]) await runner.run(target);
  for (const kind of ['group', 'assistant_notes'] as const) {
    const response = await get(`${path('late', kind)}/facts`);
    strictEqual(response.statusCode, 200);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ facts: [], returnedCount: 0 });
  }
});

it('ignores unapplied grants and revokes for unrelated people and groups', async function unrelated()
{
  const current = await notes('unrelated');
  await append('team-other', 'team.created',
    { teamId: 'other', name: 'Other group', createdBy: 'owner' });
  await runner.run(groups);
  for (const [granteeKind, granteeId] of [['member', 'admin'], ['team', 'other'],
    ['assistant', 'another-assistant']]) {
    const grant = { resourceType: ScopeSample.MemoryRead, resourceId: current.scopeId,
      granteeKind, granteeId, grantedBy: 'owner' };
    await append(grantStream('memory_read', current.scopeId), 'grant.given', grant, false);
    strictEqual((await get(`${path('unrelated', 'assistant_notes')}/facts`)).statusCode, 200);
    const revoke = { resourceType: ScopeSample.MemoryRead, resourceId: current.scopeId,
      granteeKind, granteeId, revokedBy: 'owner' };
    await append(grantStream('memory_read', current.scopeId), 'grant.revoked', revoke, false);
    strictEqual((await get(`${path('unrelated', 'assistant_notes')}/facts`)).statusCode, 200);
  }
});

it.each(['member', 'team', 'assistant'] as const)('waits for a relevant %s grant',
  async function relevant(kind)
  {
    const current = await notes(`relevant-${kind}`);
    const granteeIds = { member: 'bob', team: 'sales', assistant: `relevant-${kind}` };
    await append(grantStream('memory_read', current.scopeId), 'grant.given', {
      resourceType: ScopeSample.MemoryRead, resourceId: current.scopeId,
      granteeKind: kind, granteeId: granteeIds[kind], grantedBy: 'owner',
    }, false);
    strictEqual((await get(`${path(`relevant-${kind}`, 'assistant_notes')}/facts`)).statusCode, 503);
  });

it('keeps grant kinds separate when their ids match', async function sameIds()
{
  const current = await notes('same-ids', 'team', 'sales');
  await append(grantStream('memory_read', current.scopeId), 'grant.given', {
    resourceType: ScopeSample.MemoryRead, resourceId: current.scopeId,
    granteeKind: ScopeSample.Assistant, granteeId: 'sales', grantedBy: 'owner',
  });
  await append(grantStream('memory_read', current.scopeId), 'grant.revoked', {
    resourceType: ScopeSample.MemoryRead, resourceId: current.scopeId,
    granteeKind: ScopeSample.Assistant, granteeId: 'sales', revokedBy: 'owner',
  });
  strictEqual((await get(`${path('same-ids', 'assistant_notes')}/facts`)).statusCode, 200);
});

it('checks each saved grant once per request and checks again on the next request',
  async function receiptCache()
  {
    const current = await notes('receipt-cache');
    const original = nats.store.readStream.bind(nats.store);
    async function* read(subject: string, from?: number, deadline?: number)
    {
      for await (const row of original(subject, from, deadline)) {
        yield row;
        if (row.event.id === current.granted.id) {
          yield row;
        }
      }
    }
    const readSpy = vi.spyOn(nats.store, 'readStream');
    readSpy.mockImplementation(read);
    const appliedSpy = vi.spyOn(auth, 'applied');
    function isGrantCheck(call: [string])
    {
      return call[0] === current.granted.id;
    }
    try {
      const url = `${path('receipt-cache', 'assistant_notes')}/facts`;
      strictEqual((await get(url)).statusCode, 200);
      const filterResultSize = expect(appliedSpy.mock.calls.filter(isGrantCheck));
      filterResultSize.toHaveLength(1);
      strictEqual((await get(url)).statusCode, 200);
      const filterResultSize2 = expect(appliedSpy.mock.calls.filter(isGrantCheck));
      filterResultSize2.toHaveLength(2);
    } finally {
      readSpy.mockRestore();
      appliedSpy.mockRestore();
    }
  });

it('reuses applied membership checks across scopes only within one request',
  async function membershipCache()
  {
    await notes('membership-cache', 'team', 'sales');
    const appliedSpy = vi.spyOn(auth, 'applied');
    try {
      const url = '/api/memory/scopes?groupId=sales&assistantId=membership-cache';
      const response = await get(url);
      strictEqual(response.statusCode, 200);
      const responseBodyShape = expect(response.json());
      responseBodyShape.toMatchObject({ scopes: [
        { scopeKind: ScopeSample.Person }, { scopeKind: ScopeSample.Group },
        { scopeKind: ScopeSample.AssistantNotes, canRead: true },
      ] });
      const seen = new Set<string>();
      for (const [eventId] of appliedSpy.mock.calls) {
        strictEqual(seen.has(eventId), false, eventId);
        seen.add(eventId);
      }
      appliedSpy.mockResolvedValue(false);
      strictEqual((await get(url)).statusCode, 503);
    } finally {
      appliedSpy.mockRestore();
    }
  });

it('treats equal expiry instants with different timestamp text as expired',
  async function equalExpiry()
  {
    await write('bob', 'person', 'equal_expiry', 'Equal expiry marker', { expiresAt: '2026-10-09T11:00:00.000999999Z' });
    await runner.run(projection);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-10-09T11:00:00.000Z'));
      const response = await get(`${path('bob')}/facts?q=equal`);
      strictEqual(response.statusCode, 200);
      const responseBodyShape = expect(response.json());
      responseBodyShape.toMatchObject({ facts: [], returnedCount: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

it('compares expiry as an instant and keeps the first page time', async function expiryPages()
{
  for (let index = 0; index < 23; index++) {
    let expiry: string | null = null;
    if (index === 0 || index === 21) {
      expiry = '2026-10-09T12:00:00Z';
    }
    if (index === 1) {
      expiry = '2026-10-09T12:00:02.000Z';
    }
    const digits = String(index);
    const id = `expiry_${digits.padStart(2, '0')}`;
    await write('bob', 'person', id, 'Expiry marker', { expiresAt: expiry });
  }
  await runner.run(projection);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2026-10-09T11:59:59Z'));
    const first = await readBoundedFactPage(memory.db, get, `${path('bob')}/facts?q=expiry`);
    strictEqual(first.statusCode, 200);
    const cursor = first.json<{ nextCursor: string }>().nextCursor;
    const firstBodyShape = expect(first.json());
    firstBodyShape.toMatchObject({ returnedCount: 20 });
    vi.setSystemTime(new Date('2026-10-09T12:00:01Z'));
    const second = await get(`${path('bob')}/facts?q=expiry&cursor=${encodeURIComponent(cursor)}`);
    const secondBodyShape = expect(second.json());
    secondBodyShape.toMatchObject({ facts: [
      { memoryId: 'expiry_20' }, { memoryId: 'expiry_21' }, { memoryId: 'expiry_22' },
    ], returnedCount: 3, nextCursor: null });
    const latest = await get(`${path('bob')}/facts?q=expiry`);
    const nextCursorCheck = expect(latest.json<{ nextCursor: string | null }>().nextCursor);
    nextCursorCheck.toBeTypeOf('string');
    strictEqual(latest.json<{ facts: { memoryId: string }[] }>().facts[0]?.memoryId, 'expiry_01');
    vi.setSystemTime(new Date('2026-10-09T12:00:02Z'));
    const atExpiry = await get(`${path('bob')}/facts?q=expiry`);
    strictEqual(atExpiry.json<{ facts: { memoryId: string }[] }>().facts[0]?.memoryId, 'expiry_02');
  } finally {
    vi.useRealTimers();
  }
});

it('refuses grants for outsiders, inactive assistants and unapplied revocations', async function revoke()
{
  const scopeId = memoryScopeId('acme', 'assistant_notes', 'shared');
  await append(grantStream('memory_read', scopeId), 'grant.given', {
    resourceType: ScopeSample.MemoryRead, resourceId: scopeId, granteeKind: MemberSample.Member,
    granteeId: 'admin', grantedBy: 'owner',
  });
  strictEqual((await get(`${path('shared', 'assistant_notes')}/facts`, 'admin')).statusCode, 404);
  await append('assistant-personal', 'assistant.settings_changed', {
    assistantId: 'personal', changedBy: 'owner', active: false, changedFields: ['active'],
  }, false);
  strictEqual((await get(`${path('personal', 'assistant_notes')}/facts`)).statusCode, 404);
  await append(grantStream('memory_read', scopeId), 'grant.revoked', {
    resourceType: ScopeSample.MemoryRead, resourceId: scopeId, granteeId: 'bob', revokedBy: 'owner',
  }, false);
  strictEqual((await get(`${path('shared', 'assistant_notes')}/facts`)).statusCode, 503);
  await append('team-sales', 'team.member_removed',
    { teamId: 'sales', memberId: 'bob', removedBy: 'owner' }, false);
  strictEqual((await get(`${path('sales', 'group')}/facts`)).statusCode, 404);
});
