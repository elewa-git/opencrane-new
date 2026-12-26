import { afterAll, assert, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { grantStream } from '@opencrane/authz/members';
import { event } from '@opencrane/event-store/testing';
import { memoryWrittenEventSchema } from '@opencrane/events/memory';
import { computers } from '@opencrane/projections/computers';
import { groups } from '@opencrane/projections/groups';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { memoryProjection } from '@opencrane/projections/memory';
import { pgDb } from '@opencrane/projections/postgres';

import {
  app, append, cleanup, config, get, memory, nats, path, projection, runner, setup, storage,
  write,
} from '../../support/memory/http/server.ts';
import { bindingInput, directChatExample, ordinaryMemberExample } from '../examples.ts';
import { holdMaintenanceRead, trackMaintenanceQueries } from '../maintenance-queries.ts';
import type { MaintenanceReference, QueryLimit } from '../../support/memory/http/server.types.ts';
import {
  EventSample, FactSample, MemberSample, OutcomeSample, ReasonSample, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setupAudiences, 120_000);
afterAll(cleanup);

it('requires explicit nightly cost acceptance and the consenting member themselves', explicitBinding);

it('checks assistant audience and paying group membership without changing facts', bindingMatrix);

it('returns the original binding receipt and conflicts on changed or stale commands', originalBinding);

it('rebuilds binding status without any key, model, tool, computer or scheduler port', replayBinding);

it('requires both note grants and keeps the real assistant audience', noteBinding);

it('checks the original command after an accepted append loses its reply', lostBindingReply);

it('refuses nightly enablement after assistant deactivation alone',
  refusesDeactivatedBindingAssistant);

it('refuses nightly enablement after payer membership removal alone', refusesRemovedBindingPayer);

it('allows disable after payer or assistant loss and refuses renewed enablement', disableLostAuthority);

it('refuses binding events that claim another member or another scope', invalidBindingEvent);

it('shows blocked and missed history to authorised scope readers', nightlyHistory, 90_000);

it('pages safe maintenance receipts and opens only an original saved run',
  pagedMaintenanceHistory, 90_000);

it('checks group and notes readers after a slow maintenance load',
  maintenanceReadAccess, 90_000);

function bind(scopePath: string, payload: object, memberId: string = EventSample.Dreamer) {
  const session = { sub: `idp-${memberId}`, orgId: 'org-acme', roles: ['owner'],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { origin: new URL(config.redirectUri).origin,
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const url = `${scopePath}/maintenance/binding`;
  const request = { method: 'POST' as const, url, headers, payload };
  return app.inject(request);
}

/** Make the consenting member and the two assistants available to each selected case. */
async function setupAudiences()
{
  await setup();
  await append('member-dreamer', 'member.joined', { memberId: 'dreamer', role: MemberSample.Member,
    email: 'dreamer@example.test', displayName: 'Dreamer' });
  await append('team-dream-sales', 'team.created',
    { teamId: 'dream-sales', name: 'Dream Sales', createdBy: 'owner' });
  await append('team-dream-sales', 'team.member_added',
    { teamId: 'dream-sales', memberId: 'dreamer', addedBy: 'owner' });
  await append('assistant-dream-personal', 'assistant.created',
    { assistantId: 'dream-personal', kind: ScopeSample.Personal, ownerId: 'dreamer' });
  await append('assistant-dream-shared', 'assistant.created',
    { assistantId: 'dream-shared', kind: ScopeSample.Team, ownerId: 'dream-sales' });
  for (const target of [projection, groups, computers]) {
    await runner.run(target);
  }
}

async function explicitBinding() {
  const position = await nats.store.head();
  const empty = await get(`${path('dreamer')}/maintenance`, 'dreamer');
  expect(empty.json()).toMatchObject({ status: ReasonSample.NotConfigured, binding: null,
    dispatch: 'disabled', nextAt: null });
  const missingAcceptance = { ...bindingInput, acceptedCapCents: undefined };
  expect((await bind(path('dreamer'), missingAcceptance)).statusCode).toBe(422);
  expect((await bind(path('dreamer'), bindingInput, 'admin')).statusCode).toBe(404);
  expect((await bind(path('owner'), bindingInput)).statusCode).toBe(404);
  expect(await nats.store.head()).toBe(position);
}

async function bindingMatrix() {
  const refused = [
    { ...bindingInput, payingGroupId: 'missing' },
    { ...bindingInput, assistantId: 'missing' },
    { ...bindingInput, assistantId: 'dream-personal', commandId: 'wrong-group' },
  ] as const;
  const position = await nats.store.head();
  expect((await bind(path('dreamer'), refused[0])).statusCode).toBe(404);
  expect((await bind(path('dreamer'), refused[1])).statusCode).toBe(404);
  expect((await bind(path('dream-sales', 'group'), refused[2])).statusCode).toBe(404);
  expect((await bind(path('dream-personal', 'assistant_notes'), bindingInput)).statusCode).toBe(404);
  expect(await nats.store.head()).toBe(position);
  await saveBindings();
}

/** Create each binding or read its original receipt when another check already created it. */
async function saveBindings()
{
  const saved = await bind(path('dreamer'), bindingInput);
  expect(saved.statusCode).toBe(200);
  expect(saved.json()).toMatchObject({ outcome: OutcomeSample.Saved, binding: {
    memberId: 'dreamer', assistantId: 'dream-personal', payingGroupId: 'dream-sales',
    acceptedCapCents: 100, enabled: true, revision: 1 }, dispatch: 'disabled' });
  const shared = { ...bindingInput, commandId: 'bind-group', assistantId: 'dream-shared' };
  expect((await bind(path('dream-sales', 'group'), shared)).statusCode).toBe(200);
}

async function originalBinding() {
  await saveBindings();
  const position = await nats.store.head();
  expect((await bind(path('dreamer'), bindingInput)).statusCode).toBe(200);
  const changed = { ...bindingInput, enabled: false };
  expect((await bind(path('dreamer'), changed)).statusCode).toBe(409);
  const stale = { ...bindingInput, commandId: 'stale-binding' };
  expect((await bind(path('dreamer'), stale)).statusCode).toBe(409);
  expect(await nats.store.head()).toBe(position);
  await runner.run(projection);
  const receipt = await get(`${path('dreamer')}/changes/bind-own`, 'dreamer');
  expect(receipt.statusCode).toBe(200);
  expect(receipt.json()).toMatchObject({ outcome: OutcomeSample.Saved, binding: { revision: 1 } });
  const status = await get(`${path('dreamer')}/maintenance`, 'dreamer');
  expect(status.statusCode).toBe(200);
  expect(status.headers['cache-control']).toBe('no-store');
  expect(status.json()).toMatchObject({ status: OutcomeSample.Clean, dispatch: 'disabled',
    nextAt: null, waitingCount: 0, binding: { memberId: 'dreamer', revision: 1 } });
  const written = await write('dreamer', 'person', 'dream-fact');
  await runner.run(projection);
  const dirty = await get(`${path('dreamer')}/maintenance`, 'dreamer');
  const dirtyStatus = dirty.json<{ status: string; waitingCount: number; nextAt: string }>();
  expect(dirtyStatus).toMatchObject({ status: ReasonSample.QualificationBlocked, waitingCount: 1 });
  expect(dirtyStatus.nextAt).toMatch(/T02:00:00\.000Z$/u);
  const factPosition = await nats.store.head(written.subject);
  const selectedAt = new Date().toISOString();
  const date = selectedAt.slice(0, 10);
  const reviewed = { scopeId: memoryScopeId('acme', 'person', 'dreamer'),
    nightId: 'd'.repeat(64), batchKey: 'e'.repeat(64), inputRevision: 'f'.repeat(64),
    date, bindingRevision: 1, memberId: 'dreamer', acceptedCapCents: 100,
    intendedAt: `${date}T02:00:00.000Z`, selectedAt, action: OutcomeSample.NoChanges, reason: null,
    reviewedPosition: factPosition,
    inputRefs: [{ memoryId: 'dream-fact', revision: 1, expiresAt: null,
      position: factPosition }] };
  await append(written.subject, 'memory.maintenance_recorded', reviewed);
  await runner.run(projection);
  const cleanAgain = await get(`${path('dreamer')}/maintenance`, 'dreamer');
  expect(cleanAgain.json()).toMatchObject({ status: OutcomeSample.Clean, waitingCount: 0, nextAt: null });
  await append(written.subject, 'memory.written', written.data);
  const expiredPin = await write('dreamer', 'person', 'expired-nightly-pin',
    'A pinned fact', { pinned: true, expiresAt: '2026-10-12T01:59:00.000Z' });
  const savedPin = memoryWrittenEventSchema.parse(expiredPin);
  const repeatedPin = { ...savedPin.data, expiresAt: null };
  await append(expiredPin.subject, 'memory.written', repeatedPin);
  await runner.run(projection);
  const repeatedStatus = await get(`${path('dreamer')}/maintenance`, 'dreamer');
  expect(repeatedStatus.statusCode).toBe(200);
  expect(repeatedStatus.json()).toMatchObject({ status: OutcomeSample.Clean, waitingCount: 0, nextAt: null });
  expect((await get(`${path('dreamer')}/maintenance`, 'admin')).statusCode).toBe(404);
  expect((await get(`${path('dream-sales', 'group')}/maintenance`, 'admin')).statusCode).toBe(404);
}

async function nightlyHistory() {
  const scopeId = memoryScopeId('acme', 'person', 'dreamer');
  const outcomes = [
    ['refused', 'qualification_blocked', '2026-10-12'],
    ['missed', 'window_missed', '2026-10-13'],
  ] as const;
  for (const [action, reason, date] of outcomes) {
    const intendedAt = `${date}T02:00:00.000Z`;
    const compactDate = date.replaceAll('-', '');
    const nightId = compactDate.padEnd(64, 'a');
    const data = { scopeId, nightId,
      batchKey: 'b'.repeat(64), inputRevision: 'c'.repeat(64), date,
      bindingRevision: 1, memberId: 'dreamer', acceptedCapCents: 100,
      intendedAt, selectedAt: intendedAt, action, reason, inputRefs: [] };
    await append(`scope-${scopeId}`, 'memory.maintenance_recorded', data);
  }
  await runner.run(projection);
  const maintenancePath = `${path('dreamer')}/maintenance`;
  const response = await get(maintenancePath, 'dreamer');
  expect(response.statusCode).toBe(200);
  const expectedHistory = { history: [
    { action: OutcomeSample.Missed, reason: ReasonSample.WindowMissed },
    { action: OutcomeSample.Refused, reason: ReasonSample.QualificationBlocked },
    { action: OutcomeSample.NoChanges, reason: null },
  ] };
  const historyReply = z.object({ history: z.array(z.json()) }).catchall(z.json());
  const original = historyReply.parse(response.json());
  expect(original).toMatchObject(expectedHistory);
  const membership = { teamId: 'dream-sales', memberId: 'admin', addedBy: 'owner' };
  await append('team-dream-sales', 'team.member_added', membership);
  await runner.run(projection);
  const shared = path('dream-sales', 'group');
  const facts = await get(`${shared}/facts`, 'admin');
  expect(facts.statusCode).toBe(200);
  const sharedMaintenance = await get(`${shared}/maintenance`, 'admin');
  expect(sharedMaintenance.statusCode).toBe(200);
  expect(sharedMaintenance.json()).toMatchObject({ history: [] });
  const position = await nats.store.head();
  await runner.rebuild(projection);
  await runner.rebuild(projection);
  const rebuilt = await get(maintenancePath, 'dreamer');
  const rebuiltHistory = historyReply.parse(rebuilt.json());
  expect(rebuiltHistory).toEqual(original);
  const after = await nats.store.head();
  expect(after).toBe(position);
  const denied = await get(maintenancePath, 'admin');
  expect(denied.statusCode).toBe(404);
}

/** Give each maintenance case its own reader so a removal cannot affect another case. */
async function createMaintenanceTeam(memberId: string, teamId: string)
{
  const membership = {
    memberId, role: ordinaryMemberExample, email: `${memberId}@example.test`, displayName: 'Pager',
  };
  await append(`member-${memberId}`, 'member.joined', membership);
  const team = { teamId, name: teamId, createdBy: 'owner' };
  const subject = `team-${teamId}`;
  await append(subject, 'team.created', team);
  const join = { teamId, memberId, addedBy: 'owner' };
  await append(subject, 'team.member_added', join);
}

async function pagedMaintenanceHistory() {
  const scopeId = memoryScopeId('acme', 'person', 'pager');
  const maintenancePath = `${path('pager')}/maintenance`;
  await createMaintenanceTeam('pager', 'pager-sales');
  await append('assistant-pager-personal', 'assistant.created',
    { assistantId: 'pager-personal', kind: ScopeSample.Personal, ownerId: 'pager' });
  for (const target of [groups, computers]) {
    await runner.run(target);
  }
  const pagerBinding = { ...bindingInput, commandId: 'bind-pager',
    assistantId: 'pager-personal', payingGroupId: 'pager-sales' };
  expect((await bind(path('pager'), pagerBinding, 'pager')).statusCode).toBe(200);
  for (let day = 1; day <= 23; day++) {
    const date = `2026-09-${String(day).padStart(2, '0')}`;
    const nightId = String(day).padStart(64, '0');
    const inputRefs = day === 23
      ? [{ memoryId: 'private-source', revision: 1, expiresAt: null, position: 1 }]
      : [];
    await append(`scope-${scopeId}`, 'memory.maintenance_recorded', {
      scopeId, nightId, batchKey: 'b'.repeat(64), inputRevision: 'c'.repeat(64),
      date, bindingRevision: 1, memberId: 'pager', acceptedCapCents: 100,
      intendedAt: `${date}T02:00:00.000Z`, selectedAt: `${date}T02:01:00.000Z`,
      action: OutcomeSample.Missed, reason: ReasonSample.WindowMissed, inputRefs,
    });
  }
  await runner.run(projection);
  const maintenanceSql: string[] = [];
  const maintenanceQueries: string[] = [];
  const missingDeadlines: string[] = [];
  const originalQuery = memory.db.query.bind(memory.db);
  async function recordMaintenanceSql<Parameter>(
    sql: string, values?: Parameter[], options?: QueryLimit) {
    maintenanceQueries.push(sql);
    if (options?.deadline === undefined) {
      missingDeadlines.push(sql);
    }
    if (sql.includes('memory_maintenance_runs')) {
      maintenanceSql.push(sql);
    }
    return originalQuery(sql, values, options);
  }
  const querySpy = vi.spyOn(memory.db, 'query').mockImplementation(recordMaintenanceSql);
  const first = await get(maintenancePath, 'pager');
  querySpy.mockRestore();
  expect(first.statusCode).toBe(200);
  expect(maintenanceSql).not.toHaveLength(0);
  expect(missingDeadlines).toEqual([]);
  for (const table of ['projection_checkpoints', 'memory_maintenance_bindings',
    'memory_maintenance_runs', 'memory_maintenance_reviews', 'memory_facts',
    'memory_changes']) {
    expect(maintenanceQueries.some(function queryUsesTable(sql) {
      return sql.includes(table);
    })).toBe(true);
  }
  for (const sql of maintenanceSql) {
    expect(sql).toMatch(/LIMIT (1|21)/u);
  }
  function pagesRun(sql: string) {
    return sql.includes('LIMIT 21');
  }
  expect(maintenanceSql.some(pagesRun)).toBe(true);
  const page = first.json<{ history: { runId: string; action: string }[];
    nextCursor: string | null }>();
  expect(page.history).toHaveLength(20);
  expect(page.nextCursor).toEqual(expect.any(String));
  expect(first.body).not.toContain('nightId');
  expect(first.body).not.toContain('inputRefs');
  expect(first.body).not.toContain('private-source');
  const second = await get(`${maintenancePath}?cursor=${page.nextCursor}`, 'pager');
  expect(second.statusCode).toBe(200);
  const later = second.json<typeof page>();
  expect(later.history.length).toBeGreaterThan(0);
  function runReference(run: MaintenanceReference) {
    return run.runId;
  }
  const references = [...page.history, ...later.history].map(runReference);
  expect(references).toHaveLength(23);
  expect(new Set(references).size).toBe(references.length);
  expect(later.nextCursor).toBeNull();
  expect(page.history[0]!.action).toBe('missed');
  expect((await get(`${path('pager-sales', 'group')}/maintenance?cursor=${page.nextCursor}`,
    'pager')).statusCode).toBe(409);
  expect((await get(`${maintenancePath}?cursor=${page.nextCursor}`, 'pager',
    'other-org')).statusCode).toBe(404);
  maintenanceSql.length = 0;
  const detailSpy = vi.spyOn(memory.db, 'query').mockImplementation(recordMaintenanceSql);
  const detail = await get(`${maintenancePath}/${page.history[0]!.runId}`, 'pager');
  detailSpy.mockRestore();
  expect(detail.statusCode).toBe(200);
  expect(missingDeadlines).toEqual([]);
  expect(maintenanceSql).toHaveLength(1);
  expect(maintenanceSql[0]).toMatch(/position\s*=\s*\$5/u);
  expect(maintenanceSql[0]).toMatch(/LIMIT 1/u);
  expect(detail.json()).toMatchObject({ runId: page.history[0]!.runId,
    action: OutcomeSample.Missed, money: { status: OutcomeSample.Unavailable } });
  const times = z.object({ intendedAt: z.iso.datetime(), selectedAt: z.iso.datetime(),
    observedAt: z.iso.datetime() }).parse(detail.json());
  expect(times.intendedAt).toBe('2026-09-23T02:00:00.000Z');
  expect(detail.body).not.toContain('nightId');
  expect(detail.body).not.toContain('inputRefs');
  expect(detail.body).not.toContain('private-source');
  const query = memory.db.query.bind(memory.db);
  async function blockedDetail<Parameter>(
    sql: string, values?: Parameter[], options?: QueryLimit) {
    if (sql.includes('AND position=$5')) {
      return query('SELECT pg_sleep(5)', [], options);
    }
    return query(sql, values, options);
  }
  const blockedDetailQuery = vi.spyOn(memory.db, 'query').mockImplementation(blockedDetail);
  try {
    const startedAt = performance.now();
    const unavailable = await get(`${maintenancePath}/${page.history[0]!.runId}`, 'pager');
    const elapsedMs = performance.now() - startedAt;
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain('pg_sleep');
    expect(elapsedMs).toBeLessThan(3_000);
  } finally {
    blockedDetailQuery.mockRestore();
  }
  expect((await get(`${maintenancePath}/forged`, 'pager')).statusCode).toBe(404);
  expect((await get(`${maintenancePath}/${'f'.repeat(64)}`, 'pager')).statusCode).toBe(404);
  expect((await get(`${path('pager-sales', 'group')}/maintenance/${page.history[0]!.runId}`,
    'pager')).statusCode).toBe(404);
  expect((await get(`${maintenancePath}/${page.history[0]!.runId}`, 'admin')).statusCode).toBe(404);
  expect((await get(`${maintenancePath}/${page.history[0]!.runId}`, 'pager',
    'other-org')).statusCode).toBe(404);
  await runner.rebuild(projection);
  const rebuilt = await get(maintenancePath, 'pager');
  const rebuiltPage = rebuilt.json<typeof page>();
  expect(rebuiltPage.history).toEqual(page.history);
  expect((await get(`${maintenancePath}?cursor=${page.nextCursor}`, 'pager'))
    .statusCode).toBe(409);
}

async function maintenanceReadAccess()
{
  const readerId = 'maintenance-reader';
  const teamId = 'maintenance-team';
  await createMaintenanceTeam(readerId, teamId);
  await runner.run(groups);
  const groupScopeId = memoryScopeId('acme', 'group', teamId);
  const notesScopeId = memoryScopeId('acme', 'assistant_notes', 'pager-shared');
  await append('assistant-pager-shared', 'assistant.created',
    { assistantId: 'pager-shared', kind: ScopeSample.Team, ownerId: teamId });
  await append(grantStream('memory_read', notesScopeId), 'grant.given', {
    resourceType: ScopeSample.MemoryRead, resourceId: notesScopeId,
    granteeKind: MemberSample.Member, granteeId: readerId, grantedBy: 'owner',
  });
  await runner.run(computers);
  for (const [scopeId, scopeKind] of [
    [groupScopeId, 'group'], [notesScopeId, 'assistant_notes'],
  ] as const) {
    await append(`scope-${scopeId}`, 'memory.maintenance_recorded', {
      scopeId, scopeKind, nightId: 'a'.repeat(64), batchKey: 'b'.repeat(64),
      inputRevision: 'c'.repeat(64), date: '2026-10-20', bindingRevision: 1,
      memberId: readerId, acceptedCapCents: 100,
      intendedAt: '2026-10-20T02:00:00.000Z',
      selectedAt: '2026-10-20T02:01:00.000Z',
      action: OutcomeSample.Missed, reason: ReasonSample.WindowMissed, inputRefs: [],
    });
  }
  await runner.run(projection);
  const groupPath = `${path(teamId, 'group')}/maintenance`;
  const notesPath = `${path('pager-shared', 'assistant_notes')}/maintenance`;
  const queries = trackMaintenanceQueries(memory.db);
  try {
    const groupStatus = await get(groupPath, readerId);
    expect(groupStatus.statusCode).toBe(200);
    queries.checkDeadlines();
  } finally {
    queries.restore();
  }
  const permittedNotes = await get(notesPath, readerId);
  assert.strictEqual(permittedNotes.statusCode, 200);
  expect((await get(groupPath, 'admin')).statusCode).toBe(404);
  expect((await get(notesPath, 'admin')).statusCode).toBe(404);
  const unknownGroup = `${path('missing-group', 'group')}/maintenance`;
  const unknownNotes = `${path('missing-notes', 'assistant_notes')}/maintenance`;
  for (const [privatePath, unknownPath] of [
    [groupPath, unknownGroup], [notesPath, unknownNotes],
  ]) {
    const privatePage = await get(`${privatePath}?extra=1`, 'admin');
    const unknownPage = await get(`${unknownPath}?extra=1`, 'admin');
    expect(privatePage.statusCode).toBe(404);
    expect(privatePage.body).toBe(unknownPage.body);
    const runId = 'a'.repeat(64);
    const privateDetail = await get(`${privatePath}/${runId}?extra=1`, 'admin');
    const unknownDetail = await get(`${unknownPath}/${runId}?extra=1`, 'admin');
    expect(privateDetail.statusCode).toBe(404);
    expect(privateDetail.body).toBe(unknownDetail.body);
  }
  await append('conversation-pager-chat', 'conversation.created', {
    conversationId: 'pager-chat', createdBy: readerId, mode: directChatExample,
    participantIds: [readerId, 'owner'],
  });
  await append('conversation-pager-chat', 'message.posted', {
    conversationId: 'pager-chat', authorId: readerId, authorKind: MemberSample.Human,
    utterance: 'Saved conversation prose', contentType: FactSample.Text,
  });
  const afterChat = await get(groupPath, readerId);
  assert.strictEqual(afterChat.statusCode, 200);

  const load = holdMaintenanceRead(memory.db);
  try {
    const pending = get(groupPath, readerId);
    await load.started;
    await append(`team-${teamId}`, 'team.member_removed',
      { teamId, memberId: readerId, removedBy: 'owner' });
    load.release();
    expect((await pending).statusCode).toBe(404);
  } finally {
    load.release();
    load.restore();
  }
  const revokedNotes = await get(notesPath, readerId);
  assert.strictEqual(revokedNotes.statusCode, 404);
  const personal = `${path(readerId)}/maintenance`;
  const pendingRun = { scopeId: memoryScopeId('acme', 'person', readerId),
    nightId: 'd'.repeat(64), batchKey: 'e'.repeat(64), inputRevision: 'f'.repeat(64),
    date: '2026-10-21', bindingRevision: 1, memberId: readerId, acceptedCapCents: 100,
    intendedAt: '2026-10-21T02:00:00.000Z', selectedAt: '2026-10-21T02:01:00.000Z',
    action: OutcomeSample.Missed, reason: ReasonSample.WindowMissed, inputRefs: [] };
  await append(`scope-${pendingRun.scopeId}`, 'memory.maintenance_recorded', pendingRun);
  const beforeReplay = await get(personal, readerId);
  assert.strictEqual(beforeReplay.statusCode, 503);
  await runner.run(projection);
  const afterReplay = await get(personal, readerId);
  assert.strictEqual(afterReplay.statusCode, 200);
  const query = memory.db.query.bind(memory.db);
  async function timeout<Parameter>(sql: string, values?: Parameter[]) {
    if (sql.includes('SELECT run.event_id')) {
      throw new Error('Private database timeout');
    }
    return query(sql, values);
  }
  const outage = vi.spyOn(memory.db, 'query').mockImplementation(timeout);
  try {
    const unavailable = await get(personal, readerId);
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain('Private database timeout');
  } finally {
    outage.mockRestore();
  }
  async function blockedRead<Parameter>(
    sql: string, values?: Parameter[], options?: QueryLimit) {
    if (sql.includes('memory_maintenance_runs')) {
      return query('SELECT pg_sleep(5)', [], options);
    }
    return query(sql, values, options);
  }
  const blocked = vi.spyOn(memory.db, 'query').mockImplementation(blockedRead);
  try {
    const startedAt = performance.now();
    const unavailable = await get(personal, readerId);
    const elapsedMs = performance.now() - startedAt;
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain('pg_sleep');
    expect(elapsedMs).toBeLessThan(3_000);
  } finally {
    blocked.mockRestore();
  }
}

async function replayBinding() {
  await saveBindings();
  await runner.run(projection);
  const before = await get(`${path('dreamer')}/maintenance`, 'dreamer');
  expect(before.statusCode).toBe(200);
  function absentKeys() {
    return null;
  }
  const metadataProjection = memoryProjection({ decrypt: absentKeys });
  const database = pgDb(storage.queue);
  const rowsBefore = await database.query(
    'SELECT * FROM memory_maintenance_bindings ORDER BY scope_id');
  await runner.rebuild(metadataProjection);
  const after = await get(`${path('dreamer')}/maintenance`, 'dreamer');
  expect(after.statusCode).toBe(200);
  expect(after.json()).toEqual(before.json());
  const rowsAfter = await database.query(
    'SELECT * FROM memory_maintenance_bindings ORDER BY scope_id');
  expect(rowsAfter.rows).toEqual(rowsBefore.rows);
  // Restore the shared fact tables for the rest of this file's existing tests.
  await runner.rebuild(projection);
}

async function noteBinding() {
  const scopeId = memoryScopeId('acme', 'assistant_notes', 'dream-shared');
  const input = { ...bindingInput, assistantId: 'dream-shared', commandId: 'bind-notes' };
  for (const resourceType of ['memory_read', 'memory_write']) {
    await append(grantStream(resourceType, scopeId), 'grant.given', {
      resourceType, resourceId: scopeId, granteeKind: MemberSample.Member, granteeId: 'dreamer',
      grantedBy: 'owner' });
  }
  expect((await bind(path('dream-shared', 'assistant_notes'), input)).statusCode).toBe(200);
  const wrongAssistant = { ...input, commandId: 'wrong-note-assistant',
    assistantId: 'dream-personal', expectedRevision: 1 };
  expect((await bind(path('dream-shared', 'assistant_notes'), wrongAssistant)).statusCode).toBe(404);
  await append(grantStream('memory_read', scopeId), 'grant.revoked', {
    resourceType: ScopeSample.MemoryRead, resourceId: scopeId, granteeKind: MemberSample.Member,
    granteeId: 'dreamer', revokedBy: 'owner' });
  const noRead = { ...input, commandId: 'notes-no-read', expectedRevision: 1 };
  expect((await bind(path('dream-shared', 'assistant_notes'), noRead)).statusCode).toBe(404);
}

async function lostBindingReply() {
  const input = { ...bindingInput, commandId: 'bind-lost-reply', expectedRevision: 1 };
  const originalAppend = nats.store.append.bind(nats.store);
  async function loseReply(command: Parameters<typeof nats.store.append>[0]): Promise<never> {
    await originalAppend(command);
    throw new Error('Lost reply');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(loseReply);
  try {
    const response = await bind(path('dreamer'), input);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ outcome: OutcomeSample.Unknown, dispatch: 'disabled' });
  } finally {
    appendSpy.mockRestore();
  }
  await runner.run(projection);
  const receipt = await get(`${path('dreamer')}/changes/bind-lost-reply`, 'dreamer');
  expect(receipt.json()).toMatchObject({ outcome: OutcomeSample.Saved, binding: { revision: 2 } });
  const position = await nats.store.head();
  expect((await bind(path('dreamer'), input)).statusCode).toBe(200);
  expect(await nats.store.head()).toBe(position);
}

async function refusesDeactivatedBindingAssistant() {
  const original = { ...bindingInput, commandId: 'bind-lost-reply', expectedRevision: 1 };
  expect((await bind(path('dreamer'), original)).statusCode).toBe(200);
  await append('assistant-dream-personal', 'assistant.settings_changed', {
    assistantId: 'dream-personal', changedBy: 'owner', active: false, changedFields: ['active'] });
  try {
    const position = await nats.store.head();
    const input = { ...bindingInput, commandId: 'inactive-assistant', expectedRevision: 2 };
    expect((await bind(path('dreamer'), input)).statusCode).toBe(404);
    expect(await nats.store.head()).toBe(position);
  } finally {
    await append('assistant-dream-personal', 'assistant.settings_changed', {
      assistantId: 'dream-personal', changedBy: 'owner', active: true, changedFields: ['active'] });
  }
  expect((await bind(path('dreamer'), original)).statusCode).toBe(200);
}

async function refusesRemovedBindingPayer() {
  const original = { ...bindingInput, commandId: 'bind-lost-reply', expectedRevision: 1 };
  expect((await bind(path('dreamer'), original)).statusCode).toBe(200);
  await append('team-dream-sales', 'team.member_removed',
    { teamId: 'dream-sales', memberId: 'dreamer', removedBy: 'owner' });
  try {
    const position = await nats.store.head();
    const input = { ...bindingInput, commandId: 'removed-payer', expectedRevision: 2 };
    expect((await bind(path('dreamer'), input)).statusCode).toBe(404);
    expect(await nats.store.head()).toBe(position);
  } finally {
    await append('team-dream-sales', 'team.member_added',
      { teamId: 'dream-sales', memberId: 'dreamer', addedBy: 'owner' });
  }
  expect((await bind(path('dreamer'), original)).statusCode).toBe(200);
}

async function disableLostAuthority() {
  await append('team-dream-sales', 'team.member_removed',
    { teamId: 'dream-sales', memberId: 'dreamer', removedBy: 'owner' });
  await append('assistant-dream-personal', 'assistant.settings_changed', {
    assistantId: 'dream-personal', changedBy: 'owner', active: false, changedFields: ['active'] });
  const disable = { ...bindingInput, commandId: 'disable-dream',
    expectedRevision: 2, enabled: false };
  expect((await bind(path('dreamer'), disable)).statusCode).toBe(200);
  await runner.run(projection);
  const status = await get(`${path('dreamer')}/maintenance`, 'dreamer');
  expect(status.json()).toMatchObject({ status: OutcomeSample.Disabled, binding: { revision: 3 } });
  const enable = { ...bindingInput, commandId: 'enable-again', expectedRevision: 3 };
  const position = await nats.store.head();
  expect((await bind(path('dreamer'), enable)).statusCode).toBe(404);
  expect(await nats.store.head()).toBe(position);
}

async function invalidBindingEvent() {
  const scopeId = memoryScopeId('acme', 'person', 'dreamer');
  const data = { scopeId, scopeKind: ScopeSample.Person, ownerId: 'dreamer', memberId: 'admin',
    assistantId: 'dream-personal', payingGroupId: 'dream-sales', enabled: true,
    acceptedCapCents: 100, revision: 4 };
  const record = { ...event('bad-binding', `scope-${scopeId}`, 'memory.maintenance_bound'),
    source: 'opencrane-server', silo: 'acme', data, commandId: 'bad-binding',
    principal: { kind: MemberSample.Human, id: 'admin' } };
  const position = await nats.store.head();
  const command = { event: record, expectedSequence: await nats.store.head(record.subject),
    historyChecked: true as const };
  expect(await nats.store.append(command)).toMatchObject({
    status: OutcomeSample.Rejected, reason: ReasonSample.InvalidEvent });
  const wrongScope = { ...record, subject: 'scope-wrong',
    principal: { kind: MemberSample.Human, id: 'dreamer' },
    data: { ...data, memberId: 'dreamer' } };
  const wrongCommand = { event: wrongScope, expectedSequence: 0 };
  expect(await nats.store.append(wrongCommand)).toMatchObject({
    status: OutcomeSample.Rejected, reason: ReasonSample.InvalidEvent });
  expect(await nats.store.head()).toBe(position);
}
