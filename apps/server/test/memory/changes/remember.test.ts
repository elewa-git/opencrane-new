import { notStrictEqual, strictEqual } from 'node:assert/strict';
import { access, copyFile, readFile, rm, writeFile } from 'node:fs/promises';

import { Pool } from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth-sessions';
import { grantStream } from '@opencrane/authz/members';
import { memoryWrittenEventSchema } from '@opencrane/events-memory-records';
import { reconcileCommands } from '@opencrane/memory-changes/recovery';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { groups } from '@opencrane/projections-people-groups';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { pgDb } from '@opencrane/projections-database/postgres';

import { journalFields } from '../../support/memory/http/journal.ts';
import { buildServer } from '../../../src/server.ts';
import {
  app, append, cleanup, config, directory, get, keys, memory, nats, nextNumber, path,
  projection, remember, runner, setup, storage, useApp, write, writeGrant,
} from '../../support/memory/http/server.ts';
import { directChatExample } from '../examples.ts';
import type { FactDependency, FactSource } from '../../support/memory/http/server.types.ts';
import {
  EventSample, FactSample, MemberSample, OutcomeSample, ReasonSample, Scenario, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

/** Restore the journal to the instant before Server sent its append. */
const preparedStage = 'prepared';

/** Give each case the same team and assistant grants when selected on its own. */
async function prepareWriteScopes()
{
  await setup();
  await append('team-write-sales', 'team.created',
    { teamId: 'write-sales', name: 'Writers', createdBy: 'owner' });
  await append('team-write-sales', 'team.member_added',
    { teamId: 'write-sales', memberId: 'bob', addedBy: 'owner' });
  for (const [assistantId, kind, ownerId] of [
    ['write-personal', 'personal', 'bob'], ['write-shared', 'team', 'write-sales'],
  ]) {
    await append(`assistant-${assistantId}`, 'assistant.created', { assistantId, kind, ownerId });
    const scopeId = memoryScopeId('acme', 'assistant_notes', assistantId!);
    await append(grantStream('memory_read', scopeId), 'grant.given', {
      resourceType: ScopeSample.MemoryRead, resourceId: scopeId, granteeKind: MemberSample.Member,
      granteeId: 'bob', grantedBy: 'owner',
    });
  }
  await runner.run(groups);
  await runner.run(computers);
  await writeGrant('write-shared');
}

beforeAll(prepareWriteScopes, 120_000);
afterAll(cleanup);

it('stores human facts with separate write rights and no administrative bypass', async function writes()
{
  strictEqual((await remember('bob', 'person', 'own-write')).statusCode, 200);
  strictEqual((await remember('write-sales', 'group', 'group-write')).statusCode, 200);
  strictEqual((await remember('write-personal', 'assistant_notes', 'read-only')).statusCode, 404);
  await writeGrant('write-personal');
  for (const assistant of ['write-personal', 'write-shared']) {
    strictEqual((await remember(assistant, 'assistant_notes', `notes-${assistant}`)).statusCode, 200);
  }
  for (const member of ['owner', 'admin']) {
    strictEqual((await remember('bob', 'person', `denied-${member}`, member)).statusCode, 404);
    strictEqual((await remember('write-shared', 'assistant_notes', `notes-denied-${member}`, member))
      .statusCode, 404);
  }
  await runner.run(projection);
});

it('refuses private sources, shared preferences, forged statements and controls', async function inputs()
{
  const privateSource = { sources: [{ conversationId: 'busy', messageId: 'private' }] };
  for (const [owner, kind] of [['write-sales', 'group'], ['write-shared', 'assistant_notes']] as const) {
    strictEqual((await remember(owner, kind, `private-${owner}`, 'bob', { extra: privateSource })).statusCode, 404);
    strictEqual((await remember(owner, kind, `preference-${owner}`, 'bob', { extra: { kind: FactSample.Preference } }))
      .statusCode, 422);
  }
  const forged = { sources: [{ memberId: 'owner', commandId: 'forged' }] };
  strictEqual((await remember('bob', 'person', 'forged', 'bob', { extra: forged })).statusCode, 404);
  for (const text of ['\u0001', '\u0000', '\r', 'x'.repeat(4097)]) {
    strictEqual((await remember('bob', 'person', `invalid-${nextNumber()}`, 'bob', { extra: { text } }))
      .statusCode, 422);
  }
});

it('converges identical concurrent commands and conflicts on changed input', async function duplicate()
{
  function send()
  {
    return remember('bob', 'person', 'concurrent');
  }
  const replies = await Promise.all([send(), send()]);
  function receipt(response: Awaited<ReturnType<typeof send>>)
  {
    return response.json<{ memoryId: string }>();
  }
  const receipts = replies.map(receipt);
  // A pending caller checks status instead of submitting another append.
  await runner.run(projection);
  const original = await get(`${path('bob')}/changes/concurrent`);
  const originalBodyShape = expect(original.json());
  originalBodyShape.toMatchObject({ outcome: OutcomeSample.Saved, revision: 1 });
  const saved = original.json<{ memoryId: string }>();
  for (let index = 0; index < receipts.length; index++) {
    const response = replies[index]!;
    if (response.statusCode === 503) {
      const resultValue = expect(receipts[index]);
      resultValue.toEqual({ status: OutcomeSample.Unavailable, reason: ReasonSample.MemoryBusy });
      strictEqual(response.headers['retry-after'], '1');
    } else {
      const resultShape = expect(receipts[index]);
      resultShape.toMatchObject({ memoryId: saved.memoryId });
    }
  }
  const sendReply = await send();
  const sendReplyBodyValue = expect(sendReply.json());
  sendReplyBodyValue.toEqual(original.json());
  strictEqual((await remember('bob', 'person', 'concurrent', 'bob', { extra: { pinned: true } })).statusCode, 409);
  const changed = await Promise.all([
    remember('bob', 'person', 'changed-race'),
    remember('bob', 'person', 'changed-race', 'bob', { extra: { text: 'Changed statement' } }),
  ]);
  function status(response: Awaited<ReturnType<typeof send>>)
  {
    return response.statusCode;
  }
  const statuses = changed.map(status);
  const statusesCheck = expect(statuses);
  statusesCheck.toContain(200);
  for (const status of statuses) {
    const expectedValuesCheck = expect([200, 409, 503]);
    expectedValuesCheck.toContain(status);
  }
  await runner.run(projection);
  strictEqual((await get(`${path('bob')}/changes/concurrent`, 'admin')).statusCode, 404);
  const readReply = await get(`${path('bob')}/changes/unseen`);
  const readReplyBodyShape = expect(readReply.json());
  readReplyBodyShape.toMatchObject({ outcome: OutcomeSample.Unknown });

});

it.each(['unavailable', 'conflict'] as const)(
  'reconciles the same key reference after append returns %s', async function lost(status)
  {
  const original = nats.store.append.bind(nats.store);
  async function lose(command: Parameters<typeof original>[0])
  {
    await original(command);
    if (status === OutcomeSample.Conflict) {
      return { status: OutcomeSample.Conflict };
    }
    return { status: OutcomeSample.Unavailable, cause: new Error('Reply lost') };
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(lose);
  let response: Awaited<ReturnType<typeof remember>>;
  try {
    response = await remember('bob', 'person', `lost-reply-${status}`);
    const outcome = status === OutcomeSample.Conflict ? OutcomeSample.Saved : OutcomeSample.Unknown;
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ outcome });
    const spyCallCount = expect(spy);
    spyCallCount.toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
  strictEqual((await get(`${path('bob')}/changes/lost-reply-${status}`)).statusCode, 503);
  await runner.run(projection);
  const checked = await get(`${path('bob')}/changes/lost-reply-${status}`);
  const checkedBodyShape = expect(checked.json());
  checkedBodyShape.toMatchObject({ outcome: OutcomeSample.Saved });
  const rememberReply = await remember('bob', 'person', `lost-reply-${status}`);
  const rememberReplyBodyValue = expect(rememberReply.json());
  rememberReplyBodyValue.toEqual(checked.json());

});

it('keeps keys while unavailable and reconciles unused keys after definite failure', async function failure()
{
  const unavailable = { status: OutcomeSample.Unavailable, cause: new Error('Unavailable') };
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockResolvedValue(unavailable);
  try {
    const response = await remember('bob', 'person', 'unavailable-write');
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ outcome: OutcomeSample.Unknown });
    const memoryId = response.json<{ memoryId: string }>().memoryId;
    const scopeId = memoryScopeId('acme', 'person', 'bob');
    const identity = { silo: 'acme', scopeId, scopeKind: ScopeSample.Person,
      ownerId: 'bob', memoryId, revision: 1 };
    const provisionResultPattern = expect(keys.provision(identity));
    provisionResultPattern.toMatch(/^key:/u);
    const rememberReply = await remember('bob', 'person', 'unavailable-write');
    const rememberReplyBodyShape = expect(rememberReply.json());
    rememberReplyBodyShape
      .toMatchObject({ outcome: OutcomeSample.Unknown });
    const spyCallCount = expect(spy);
    spyCallCount.toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
  const rejected = { status: OutcomeSample.Conflict };
  const failed = vi.spyOn(nats.store, 'append');
  failed.mockResolvedValue(rejected);
  let response: Awaited<ReturnType<typeof remember>>;
  try {
    response = await remember('bob', 'person', 'failed-write');
  }
  finally {
    failed.mockRestore();
  }
  const memoryId = response.json<{ memoryId: string }>().memoryId;
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  const identity = { silo: 'acme', scopeId, scopeKind: ScopeSample.Person,
    ownerId: 'bob', memoryId, revision: 1 };
  strictEqual(response.statusCode, 409);
  const provisionDeletedCheck = expect(function provisionDeleted()
  {
    keys.provision(identity);
  });
  provisionDeletedCheck.toThrow('destroyed');
});

it('refuses an unapplied write revoke', async function revokedWrite()
{
  const scopeId = memoryScopeId('acme', 'assistant_notes', 'write-shared');
  await append(grantStream('memory_write', scopeId), 'grant.revoked', {
    resourceType: ScopeSample.MemoryWrite, resourceId: scopeId, granteeKind: MemberSample.Member,
    granteeId: 'bob', revokedBy: 'owner',
  }, false);
  strictEqual((await remember('write-shared', 'assistant_notes', 'unapplied-revoke')).statusCode, 503);
});

it('loads long history before the write time limit and ignores chat activity', async function writeActivity()
{
  const original = nats.store.readStream.bind(nats.store);
  const originalHead = nats.store.head.bind(nats.store);
  async function activeHead(subject?: string, deadline?: number)
  {
    const position = await originalHead(subject, deadline);
    if (subject === undefined) {
      await append('conversation-busy', 'message.posted', { conversationId: 'busy',
        authorId: 'bob', authorKind: MemberSample.Human, utterance: 'Saved conversation prose',
        contentType: FactSample.Text });
    }
    return position;
  }
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(activeHead);
  let once = false;
  async function* delayed(subject: string, from?: number, deadline?: number)
  {
    if (subject.startsWith('scope-') && !once) {
      once = true;
      await new Promise<void>(function pause(resolve)
      {
        setTimeout(resolve, 2100);
      });
    }
    const subjectPattern = expect(subject);
    subjectPattern.not.toMatch(/^conversation-/u);
    yield* original(subject, from, deadline);
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(delayed);
  try {
    strictEqual((await remember('bob', 'person', 'long-history')).statusCode, 200);
  }
  finally {
    spy.mockRestore(); headSpy.mockRestore();
  }
  await runner.run(projection);
});

/** Leave a second write unconfirmed until a later event rules out its delayed append. */
async function interruptedWrite(commandId: string)
{
  const unavailable = { status: OutcomeSample.Unavailable, cause: new Error('Unavailable') };
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockResolvedValue(unavailable);
  try {
    const result = await remember('bob', 'person', commandId);
    const resultBodyShape = expect(result.json());
    resultBodyShape.toMatchObject({ outcome: OutcomeSample.Unknown });
    const { memoryId } = result.json<{ memoryId: string }>();
    const file = `${directory}/command-${memoryId}.json`;
    const raw = await readFile(file, 'utf8');
    const entry = journalFields.parse(JSON.parse(raw));
    entry.appendUntil = 0;
    await writeFile(file, JSON.stringify(entry));
  } finally {
    spy.mockRestore();
  }
  await write('bob', 'person', 'later-write-before-restart');
  await runner.run(projection);
}

it('reconciles a prepared key and its temporary copy after restart', async function restartCleanup()
{
  const interrupted = 'restart-unconfirmed';
  await interruptedWrite(interrupted);
  const unavailable = { status: OutcomeSample.Unavailable, cause: new Error('Unavailable') };
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockResolvedValue(unavailable);
  let response: Awaited<ReturnType<typeof remember>>;
  try {
    response = await remember('bob', 'person', 'restart-prepared');
  }
  finally {
    spy.mockRestore();
  }
  const memoryId = response.json<{ memoryId: string }>().memoryId;
  const journalPath = `${directory}/command-${memoryId}.json`;
  const raw = await readFile(journalPath, 'utf8');
  const entry = journalFields.parse(JSON.parse(raw));
  // Restore the disk state just before append was attempted, as after a process crash.
  entry.stage = preparedStage;
  await writeFile(journalPath, JSON.stringify(entry));
  const identity = { silo: 'acme', scopeId: memoryScopeId('acme', 'person', 'bob'),
    scopeKind: ScopeSample.Person, ownerId: 'bob', memoryId, revision: 1 };
  const keyReference = keys.provision(identity);
  const reference = keyReference.slice(4);
  await copyFile(`${directory}/${reference}`, `${directory}/${reference}-pending`);
  await app.close();
  useApp(buildServer(config, { memory }));
  async function resolvedFailure()
  {
    const readReply = await get(`${path('bob')}/changes/restart-prepared`);
    const readReplyBodyShape = expect(readReply.json());
    readReplyBodyShape
      .toMatchObject({ outcome: OutcomeSample.Failed });
  }
  await vi.waitFor(resolvedFailure, { timeout: 5000, interval: 100 });
  const deletedCheck = expect(function deleted()
  {
    keys.provision(identity);
  });
  deletedCheck.toThrow('destroyed');
  const accessReplyCheck = expect(access(`${directory}/${reference}-pending`));
  await accessReplyCheck.rejects.toThrow();
  const rememberReply = await remember('bob', 'person', interrupted);
  const rememberReplyBodyShape = expect(rememberReply.json());
  rememberReplyBodyShape
    .toMatchObject({ outcome: OutcomeSample.Failed });
});

it('conflicts when a reconciled command has different saved input', async function changedSaved()
{
  const original = nats.store.append.bind(nats.store);
  async function conflict(command: Parameters<typeof original>[0])
  {
    const record = memoryWrittenEventSchema.parse(command.event);
    if (!('schemaVersion' in record.data)) {
      throw new Error('Expected current memory');
    }
    const changedData = { ...record.data, pinned: true };
    const changedEvent = { ...record, data: changedData };
    const changedCommand = { ...command, event: changedEvent };
    await original(changedCommand);
    return { status: OutcomeSample.Conflict };
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(conflict);
  try {
    strictEqual((await remember('bob', 'person', 'different-saved-input')).statusCode, 409);
  } finally {
    spy.mockRestore();
  }
  await runner.run(projection);
});

it('checks write permission before content checks or taking a command lock', async function permissionFirst()
{
  const lock = vi.spyOn(memory.db, 'lock');
  const read = vi.spyOn(nats.store, 'readStream');
  const invalid = { kind: FactSample.Preference, dependsOn: [{
    scopeId: memoryScopeId('acme', 'group', 'write-sales'), memoryId: 'missing', revision: 1,
  }] };
  try {
    for (const owner of ['write-sales', 'unknown']) {
      const response = await remember(owner, 'group', `forbidden-${owner}`, 'admin', { extra: invalid });
      strictEqual(response.statusCode, 404);
      const responseBodyValue = expect(response.json());
      responseBodyValue.toEqual({ status: OutcomeSample.Refused });
    }
    const lockCalls = expect(lock);
    lockCalls.not.toHaveBeenCalled();
    for (const [subject] of read.mock.calls) {
      const subjectPattern = expect(subject);
      subjectPattern.not.toMatch(/^scope-/u);
    }
  } finally {
    lock.mockRestore();
    read.mockRestore();
  }
});

it.each(['other_scope', 'stale', 'destroyed', 'expired'] as const)(
  'refuses a %s dependency without appending', async function dependencyRefusal(kind)
  {
    const memoryId = `dependency-${kind}`;
    let expiresAt: string | null = null;
    if (kind === OutcomeSample.Expired) {
      expiresAt = '2029-01-01T00:00:00Z';
    }
    await write('bob', 'person', memoryId, undefined, { expiresAt });
    const scopeId = memoryScopeId('acme', 'person', 'bob');
    const identity = { silo: 'acme', scopeId, scopeKind: ScopeSample.Person,
      ownerId: 'bob', memoryId, revision: 1 };
    if (kind === FactSample.Destroyed) {
      keys.delete(identity);
    }
    if (kind === OutcomeSample.Expired) {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));

    }
    const dependency = { scopeId, memoryId, revision: 1 };
    if (kind === FactSample.DifferentTeam) {
      dependency.scopeId = memoryScopeId('acme', 'group', 'sales');
    }
    if (kind === FactSample.Stale) {
      dependency.revision = 2;
    }
    const spy = vi.spyOn(nats.store, 'append');
    try {
      const response = await remember('bob', 'person', `refuse-${kind}`, 'bob',
        { extra: { dependsOn: [dependency] } });
      strictEqual(response.statusCode, 409);
      const spyCalls = expect(spy);
      spyCalls.not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  });

it('refuses malformed deletion records when checking live dependencies', async function otherRows()
{
  const record = await write('bob', 'person', 'dependency-live');
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  const original = nats.store.readStream.bind(nats.store);
  async function* withOtherRow(subject: string, from?: number, deadline?: number)
  {
    if (subject === `scope-${scopeId}`) {
      yield { sequence: 0, event: { ...record, type: EventSample.MemoryForgotten, data: {} } };
    }
    yield* original(subject, from, deadline);
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(withOtherRow);
  try {
    const dependency = { scopeId, memoryId: 'dependency-live', revision: 1 };
    strictEqual((await remember('bob', 'person', 'dependency-other-row', 'bob',
      { extra: { dependsOn: [dependency] } })).statusCode, 503);
  } finally {
    spy.mockRestore();
  }
});

it('refuses past expiry and oversized commands', async function limitsBeforeKeys()
{
  strictEqual((await remember('bob', 'person', 'past-expiry', 'bob',
    { extra: { expiresAt: '2020-01-01T00:00:00Z' } })).statusCode, 422);
  const extra = { text: 'x'.repeat(17000) };
  strictEqual((await remember('bob', 'person', 'oversized-body', 'bob', { extra })).statusCode, 422);
});

it('checks the complete event size before creating a revision key', async function eventSize()
{
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  const dependsOn: FactDependency[] = [];
  for (let index = 0; index < 32; index++) {
    const digits = String(index);
    const memoryId = `${digits.padStart(2, '0')}_${'x'.repeat(197)}`;
    await write('bob', 'person', memoryId);
    dependsOn.push({ scopeId, memoryId, revision: 1 });
  }
  const sources: FactSource[] = [];
  const commandId = 'event-size_' + 'c'.repeat(180);
  for (let index = 0; index < 8; index++) sources.push({ memberId: 'bob', commandId });
  const tooLarge = { text: 'x'.repeat(4096), sources, dependsOn };
  strictEqual((await remember('bob', 'person', commandId, 'bob', { extra: tooLarge })).statusCode, 422);
  strictEqual((await remember('bob', 'person', commandId)).statusCode, 200);
});

it('refuses a wrong Origin before doing memory work', async function origin()
{
  const session = { sub: 'idp-bob', orgId: 'org-acme', roles: ['owner'],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: 'https://other.example.test' };
  const spy = vi.spyOn(nats.store, 'readStream');
  try {
    const response = await app.inject({ method: 'POST', url: `${path('bob')}/facts`,
      headers, payload: {} });
    strictEqual(response.statusCode, 403);
    const spyCalls = expect(spy);
    spyCalls.not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
});

it.each(['team', 'grant', 'assistant'] as const)(
  'refuses a %s change during the final write check', async function changedAuthority(kind)
  {
    const assistantId = `write-changing-${kind}`;
    await append('team-changing', 'team.created',
      { teamId: 'changing', name: 'Changing', createdBy: 'owner' });
    await append('team-changing', 'team.member_added',
      { teamId: 'changing', memberId: 'bob', addedBy: 'owner' });
    await append(`assistant-${assistantId}`, 'assistant.created',
      { assistantId, kind: ScopeSample.Team, ownerId: 'changing' });
    await writeGrant(assistantId);
    await runner.run(groups);
    await runner.run(computers);
    const scopeId = memoryScopeId('acme', 'assistant_notes', assistantId);
    const subject = { team: 'team-changing', grant: grantStream('memory_write', scopeId),
      assistant: `assistant-${assistantId}` }[kind];
    const original = nats.store.head.bind(nats.store);
    let checks = 0;
    async function move(target?: string, deadline?: number)
    {
      const position = await original(target, deadline);
      if (target === subject && ++checks === 1) {
        if (kind === ScopeSample.Team) {
          await append(subject, 'team.member_removed',
            { teamId: 'changing', memberId: 'bob', removedBy: 'owner' }, false);
        } else if (kind === ScopeSample.Assistant) {
          await append(subject, 'assistant.settings_changed', { assistantId, changedBy: 'owner',
            active: false, changedFields: ['active'] }, false);
        } else {
          await append(subject, 'grant.revoked', { resourceType: ScopeSample.MemoryWrite,
            resourceId: scopeId, granteeKind: MemberSample.Member, granteeId: 'bob', revokedBy: 'owner' }, false);
        }
        return original(target, deadline);
      }
      return position;
    }
    const spy = vi.spyOn(nats.store, 'head');
    spy.mockImplementation(move);
    try {
      strictEqual((await remember(assistantId, 'assistant_notes', `changed-${kind}`)).statusCode, 503);
    } finally {
      spy.mockRestore();
    }
  });

it('lets a notes writer check their command without a read grant', async function writerStatus()
{
  await append('assistant-write-only', 'assistant.created',
    { assistantId: 'write-only', kind: ScopeSample.Personal, ownerId: 'bob' });
  await writeGrant('write-only');
  await runner.run(computers);
  strictEqual((await remember('write-only', 'assistant_notes', 'write-only-command')).statusCode, 200);
  await runner.run(projection);
  strictEqual((await get(`${path('write-only', 'assistant_notes')}/facts`)).statusCode, 404);
  const readReply = await get(`${path('write-only', 'assistant_notes')}/changes/write-only-command`);
  const readReplyBodyShape = expect(readReply.json());
  readReplyBodyShape
    .toMatchObject({ outcome: OutcomeSample.Saved });
});

it('keeps no text or text hash in a journal and removes resolved records', async function journalPrivacy()
{
  const unavailable = { status: OutcomeSample.Unavailable, cause: new Error('Reply lost') };
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockResolvedValue(unavailable);
  let response: Awaited<ReturnType<typeof remember>>;
  try {
    response = await remember('bob', 'person', 'journal-private');
  }
  finally {
    spy.mockRestore();
  }
  const memoryId = response.json<{ memoryId: string }>().memoryId;
  const journalPath = `${directory}/command-${memoryId}.json`;
  const raw = await readFile(journalPath, 'utf8');
  const rawCheck = expect(raw);
  rawCheck.not.toContain('A human statement');
  const entry = journalFields.parse(JSON.parse(raw));
  const hash = await import('node:crypto');
  const input = { kind: FactSample.Fact, pinned: false, expiresAt: null,
    sources: [{ memberId: 'bob', commandId: 'journal-private' }], dependsOn: [],
    commandId: 'journal-private', text: 'A human statement' };
  const fingerprint = hash.createHash('sha256');
  fingerprint.update(JSON.stringify(input));
  const digest = fingerprint.digest('hex');
  notStrictEqual(entry.inputDigest, digest);
  await new Promise<void>(function appendWindow(resolve)
  {
    setTimeout(resolve, 2100);
  });
  await write('bob', 'person', 'journal-competing-write');
  await runner.run(projection);
  await reconcileCommands(memory);
  const readReply = await get(`${path('bob')}/changes/journal-private`);
  const readReplyBodyShape = expect(readReply.json());
  readReplyBodyShape
    .toMatchObject({ outcome: OutcomeSample.Failed });
  const accessReplyCheck = expect(access(journalPath));
  await accessReplyCheck.rejects.toThrow();
  const saved = await remember('bob', 'person', 'journal-saved');
  const savedId = saved.json<{ memoryId: string }>().memoryId;
  const accessReplyCheck2 = expect(access(`${directory}/command-${savedId}.json`));
  await accessReplyCheck2.rejects.toThrow();
});

it('starts despite damaged journals and a failed recovery read', async function bootRecovery()
{
  const badPath = `${directory}/command-${'f'.repeat(64)}.json`;
  await writeFile(badPath, '{damaged');
  await app.close();
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(brokenRead);
  async function* brokenRead(): AsyncGenerator<never>
  {
    await Promise.reject(new Error('NATS unavailable'));
    yield* [];
  }
  try {
    useApp(buildServer(config, { memory }));
    await app.ready();
  } finally {
    spy.mockRestore();
    await rm(badPath);
  }
});

it('accepts accessible personal chat messages and refuses missing or private messages',
  async function personalSources()
  {
    for (const [conversationId, participantIds] of [
      ['memory-source', ['bob', 'owner']], ['memory-private', ['owner', 'admin']],
    ] as const) {
      await append(`conversation-${conversationId}`, 'conversation.created',
        { conversationId, mode: directChatExample, participantIds, createdBy: participantIds[0] });
    }
    const posted = await append('conversation-memory-source', 'message.posted', {
      conversationId: 'memory-source', authorId: 'bob', authorKind: MemberSample.Human,
      utterance: 'Saved conversation prose', contentType: FactSample.Text,
    });
    await runner.run(conversations);
    const original = nats.store.readStream.bind(nats.store);
    async function* bounded(subject: string, from?: number, deadline?: number)
    {
      let rows = 0;
      for await (const row of original(subject, from, deadline)) {
        if (subject.startsWith('conversation-')) {
          const resultCheck = expect(++rows);
          resultCheck.toBeLessThanOrEqual(1);
        }
        yield row;
      }
    }
    const spy = vi.spyOn(nats.store, 'readStream');
    spy.mockImplementation(bounded);
    const lock = memory.db.lock!.bind(memory.db);
    let locked = false;
    async function trackedLock<T>(name: string, work: (db: import('@opencrane/projections/db').Db) => Promise<T>)
    {
      async function tracked(db: import('@opencrane/projections/db').Db)
      {
        locked = true;
        try {
          return await work(db);
        }
        finally {
          locked = false;
        }
      }
      return lock(name, tracked);
    }
    const lockSpy = vi.spyOn(memory.db, 'lock');
    lockSpy.mockImplementation(trackedLock);
    const query = memory.db.query.bind(memory.db);
    async function outsideLock<Parameter>(sql: string, values?: Parameter[])
    {
      if (sql.includes('conversation_feed')) {
        strictEqual(locked, false);
      }
      return query(sql, values);
    }
    const querySpy = vi.spyOn(memory.db, 'query');
    querySpy.mockImplementation(outsideLock);
    try {
      const accessible = { sources: [{ conversationId: 'memory-source', messageId: posted.id }] };
      strictEqual((await remember('bob', 'person', 'chat-source', 'bob', { extra: accessible })).statusCode, 200);
      const missing = { sources: [{ conversationId: 'memory-source', messageId: 'missing' }] };
      strictEqual((await remember('bob', 'person', 'missing-source', 'bob', { extra: missing })).statusCode, 404);
      const privateMessage = { sources: [{ conversationId: 'memory-private', messageId: 'private' }] };
      strictEqual((await remember('bob', 'person', 'private-source', 'bob', { extra: privateMessage })).statusCode, 404);
    } finally {
      spy.mockRestore(); lockSpy.mockRestore(); querySpy.mockRestore();
    }
  });

it('refuses a busy command lock promptly and keeps the database usable', async function busyLock()
{
  const crypto = await import('node:crypto');
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(['acme', 'human', 'bob', memoryScopeId('acme', 'person', 'bob'),
    'busy-command']));
  const reference = hash.digest('hex');
  const client = await storage.queue.connect();
  const name = `opencrane:projection:memory-command:${reference}`;
  await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [name]);
  let pending: ReturnType<typeof remember> | undefined;
  try {
    pending = remember('bob', 'person', 'busy-command');
    function timeout(): Promise<never>
    {
      return new Promise<never>(function wait(_resolve, reject)
      {
        setTimeout(function fail()
        {
          reject(new Error('Command waited for its lock'));
        }, 1500);
      });
    }
    const response = await Promise.race([pending, timeout()]);
    const expectedValuesCheck = expect([409, 503]);
    expectedValuesCheck.toContain(response.statusCode);
    const rowsSize = expect((await storage.queue.query('SELECT 1')).rows);
    rowsSize.toHaveLength(1);
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [name]);
    client.release();
    await pending;
  }
});

it('resolves an unknown saved command across restart without resending', async function unknownRestart()
{
  const original = nats.store.append.bind(nats.store);
  async function lostReply(command: Parameters<typeof original>[0])
  {
    await original(command);
    return { status: OutcomeSample.Unavailable, cause: new Error('Reply lost') };
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(lostReply);
  let response: Awaited<ReturnType<typeof remember>>;
  try {
    response = await remember('bob', 'person', 'unknown-restart');
  }
  finally {
    spy.mockRestore();
  }
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ outcome: OutcomeSample.Unknown });
  const memoryId = response.json<{ memoryId: string }>().memoryId;
  await app.close();
  await new Promise<void>(function appendWindow(resolve)
  {
    setTimeout(resolve, 2100);
  });
  useApp(buildServer(config, { memory }));
  await app.ready();
  await runner.run(projection);
  const appendSpy = vi.spyOn(nats.store, 'append');
  try {
    const readReply = await get(`${path('bob')}/changes/unknown-restart`);
    const readReplyBodyShape = expect(readReply.json());
    readReplyBodyShape
      .toMatchObject({ outcome: OutcomeSample.Saved, memoryId });
    const accessReplyCheck = expect(access(`${directory}/command-${memoryId}.json`));
    await accessReplyCheck.rejects.toThrow();
    const appendSpyCalls = expect(appendSpy);
    appendSpyCalls.not.toHaveBeenCalled();
  } finally {
    appendSpy.mockRestore();
  }
});

it.each(['status', 'retry', 'recovery'] as const)(
  'keeps a delayed append readable after %s checks an expired unknown command',
  async function delayedCommit(action)
  {
    const original = nats.store.append.bind(nats.store);
    let delayedCommand: Parameters<typeof original>[0] | undefined;
    function delay(command: Parameters<typeof original>[0])
    {
      delayedCommand = command;
      const result = { status: OutcomeSample.Unavailable, cause: new Error('Publish reply timed out') };
      return Promise.resolve(result);
    }
    const commandId = `delayed-${action}`;
    const spy = vi.spyOn(nats.store, 'append');
    spy.mockImplementation(delay);
    let response: Awaited<ReturnType<typeof remember>>;
    try {
      const extra = { text: `Delayed statement ${action}` };
      response = await remember('bob', 'person', commandId, 'bob', { extra });
    } finally {
      spy.mockRestore();
    }
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ outcome: OutcomeSample.Unknown });
    const memoryId = response.json<{ memoryId: string }>().memoryId;
    const journalPath = `${directory}/command-${memoryId}.json`;
    const raw = await readFile(journalPath, 'utf8');
    const entry = journalFields.parse(JSON.parse(raw));
    entry.appendUntil = 0;
    await writeFile(journalPath, JSON.stringify(entry));
    await runner.run(projection);
    if (action === Scenario.PollReceipt) {
      const readReply = await get(`${path('bob')}/changes/${commandId}`);
      const readReplyBodyShape = expect(readReply.json());
      readReplyBodyShape
        .toMatchObject({ outcome: OutcomeSample.Unknown });
    } else if (action === Scenario.Retry) {
      const extra = { text: `Delayed statement ${action}` };
      const rememberReply = await remember('bob', 'person', commandId, 'bob', { extra });
      const rememberReplyBodyShape = expect(rememberReply.json());
      rememberReplyBodyShape
        .toMatchObject({ outcome: OutcomeSample.Unknown });
    } else {
      await reconcileCommands(memory);
    }
    const delayedCommandCheck = expect(delayedCommand);
    delayedCommandCheck.toBeDefined();
    // Commit the publish already waiting at NATS, after the caller's timeout has elapsed.
    const { deadline: _deadline, ...serverCommand } = delayedCommand!;
    strictEqual((await original(serverCommand)).status, 'appended');
    await runner.run(projection);
    const readReply = await get(`${path('bob')}/changes/${commandId}`);
    const readReplyBodyShape = expect(readReply.json());
    readReplyBodyShape
      .toMatchObject({ outcome: OutcomeSample.Saved, memoryId });
    const listed = await get(`${path('bob')}/facts?q=Delayed%20statement%20${action}`);
    const listedBodyShape = expect(listed.json());
    listedBodyShape.toMatchObject({ facts: [
      { memoryId, text: `Delayed statement ${action}` },
    ] });
    const accessReplyCheck = expect(access(journalPath));
    await accessReplyCheck.rejects.toThrow();
  });

it('keeps database queries available during distinct slow scope reads', async function slowScopes()
{
  const assistants = ['pool-first', 'pool-second'];
  const scopes = new Set<string>();
  for (const assistantId of assistants) {
    await append(`assistant-${assistantId}`, 'assistant.created',
      { assistantId, kind: ScopeSample.Personal, ownerId: 'bob' });
    await writeGrant(assistantId);
    scopes.add(`scope-${memoryScopeId('acme', 'assistant_notes', assistantId)}`);
  }
  await runner.run(computers);
  const poolOptions = { ...storage.queue.options, max: 2, connectionTimeoutMillis: 300 };
  const pool = new Pool(poolOptions);
  const limitedMemory = { ...memory, db: pgDb(pool) };
  const previousApp = app;
  useApp(buildServer(config, { memory: limitedMemory }));
  await app.ready();
  const original = nats.store.readStream.bind(nats.store);
  const reads = new Map<string, number>();
  let delayed = 0;
  function noop()
  {}
  let notifyRead: () => void = noop;
  function notifyWhenRead(resolve: () => void)
  {
    notifyRead = resolve;
  }
  const readDelayed = new Promise<void>(notifyWhenRead);
  let releaseReads: () => void = noop;
  function releaseWhenFinished(resolve: () => void)
  {
    releaseReads = resolve;
  }
  const released = new Promise<void>(releaseWhenFinished);
  async function* slow(subject: string, from?: number, deadline = Infinity)
  {
    if (scopes.has(subject)) {
      const count = (reads.get(subject) ?? 0) + 1;
      reads.set(subject, count);
      if (count === 1) {
        delayed++;
        if (delayed === 1) {
          notifyRead();
        }
        let timer: ReturnType<typeof setTimeout> | undefined;
        function startDeadline(_resolve: (value: never) => void, reject: (error: Error) => void)
        {
          function fail()
          {
            reject(new Error('Scope read deadline elapsed'));
          }
          timer = setTimeout(fail, Math.max(0, deadline - performance.now()));
        }
        const expired = new Promise<never>(startDeadline);
        try {
          await Promise.race([released, expired]);
        } finally {
          clearTimeout(timer);
        }
      }
    }
    yield* original(subject, from, deadline);
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(slow);
  function send(assistantId: string)
  {
    return remember(assistantId, 'assistant_notes', `slow-${assistantId}`);
  }
  const requests = assistants.map(send);
  try {
    await readDelayed;
    const result = await pool.query('SELECT 1');
    const resultRowsSize = expect(result.rows);
    resultRowsSize.toHaveLength(1);
  } finally {
    releaseReads();
    await Promise.all(requests);
    spy.mockRestore();
    await app.close();
    useApp(previousApp);
    await pool.end();
  }
});

it.each(['status', 'retry', 'recovery'] as const)(
  'reports failure through %s only after another scope write and the append window',
  async function provenFailure(action)
  {
    const commandId = `proven-failure-${action}`;
    const unavailable = { status: OutcomeSample.Unavailable, cause: new Error('Reply lost') };
    const spy = vi.spyOn(nats.store, 'append');
    spy.mockResolvedValue(unavailable);
    let response: Awaited<ReturnType<typeof remember>>;
    try {
      response = await remember('bob', 'person', commandId);
    } finally {
      spy.mockRestore();
    }
    const memoryId = response.json<{ memoryId: string }>().memoryId;
    const journalPath = `${directory}/command-${memoryId}.json`;
    const raw = await readFile(journalPath, 'utf8');
    const entry = journalFields.parse(JSON.parse(raw));
    const entryExpectedSequenceValue = expect(entry.expectedSequence);
    entryExpectedSequenceValue.toEqual(expect.any(Number));
    entry.appendUntil = Date.now() + 60_000;
    await writeFile(journalPath, JSON.stringify(entry));
    await write('bob', 'person', `competing-${action}`);
    await runner.run(projection);
    async function check()
    {
      if (action === Scenario.PollReceipt) {
        return get(`${path('bob')}/changes/${commandId}`);
      }
      if (action === Scenario.Retry) {
        return remember('bob', 'person', commandId);
      }
      await reconcileCommands(memory);
      return get(`${path('bob')}/changes/${commandId}`);
    }
    const checkReply = await check();
    const checkReplyBodyShape = expect(checkReply.json());
    checkReplyBodyShape.toMatchObject({ outcome: OutcomeSample.Unknown });
    entry.appendUntil = 0;
    await writeFile(journalPath, JSON.stringify(entry));
    const checkReply2 = await check();
    const checkReplyBodyShape2 = expect(checkReply2.json());
    checkReplyBodyShape2.toMatchObject({ outcome: OutcomeSample.Failed, memoryId });
    const accessReplyCheck = expect(access(journalPath));
    await accessReplyCheck.rejects.toThrow();
    const appendSpy = vi.spyOn(nats.store, 'append');
    try {
      const rememberReply = await remember('bob', 'person', commandId);
      const rememberReplyBodyShape = expect(rememberReply.json());
      rememberReplyBodyShape
        .toMatchObject({ outcome: OutcomeSample.Failed, memoryId });
      const appendSpyCalls = expect(appendSpy);
      appendSpyCalls.not.toHaveBeenCalled();
    } finally {
      appendSpy.mockRestore();
    }
  });

it('keeps older unknown keys when their expected scope position was not recorded',
  async function olderUnknown()
  {
    const commandId = 'older-unknown';
    const unavailable = { status: OutcomeSample.Unavailable, cause: new Error('Reply lost') };
    const spy = vi.spyOn(nats.store, 'append');
    spy.mockResolvedValue(unavailable);
    let response: Awaited<ReturnType<typeof remember>>;
    try {
      response = await remember('bob', 'person', commandId);
    } finally {
      spy.mockRestore();
    }
    const memoryId = response.json<{ memoryId: string }>().memoryId;
    const journalPath = `${directory}/command-${memoryId}.json`;
    const raw = await readFile(journalPath, 'utf8');
    const entry = journalFields.parse(JSON.parse(raw));
    delete entry.expectedSequence;
    entry.appendUntil = 0;
    await writeFile(journalPath, JSON.stringify(entry));
    await write('bob', 'person', 'older-unknown-competitor');
    await runner.run(projection);
    await reconcileCommands(memory);
    const readReply = await get(`${path('bob')}/changes/${commandId}`);
    const readReplyBodyShape = expect(readReply.json());
    readReplyBodyShape
      .toMatchObject({ outcome: OutcomeSample.Unknown });
    const rememberReply = await remember('bob', 'person', commandId);
    const rememberReplyBodyShape = expect(rememberReply.json());
    rememberReplyBodyShape
      .toMatchObject({ outcome: OutcomeSample.Unknown, memoryId });
    const accessReplyCheck = expect(access(journalPath));
    await accessReplyCheck.resolves.toBeUndefined();
  });
