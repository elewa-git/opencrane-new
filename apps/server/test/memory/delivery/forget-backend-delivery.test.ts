/** @file Verify native Forget writes, receipt recovery and release of private replies. */

import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import * as crypto from 'node:crypto';
import { readdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, onTestFinished, vi } from 'vitest';
import Fastify from 'fastify';
import { z } from 'zod';
import { Client } from 'pg';

import { losslessJson } from '@opencrane/events-json';
import {
  memoryForgottenEventSchema, memoryCleanupRecordedEventSchema,
} from '@opencrane/events-memory-records';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { history } from '@opencrane/event-store/event-history';
import { encodeSession } from '@opencrane/auth-sessions';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { computers } from '@opencrane/projections-computers';
import { groups } from '@opencrane/projections-people-groups';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import type { Db } from '@opencrane/projections/db';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { forgetTool } from '@opencrane/events-memory-catalogue';
import * as agentReceipts from '@opencrane/memory-changes/agent-change-receipt';
import { readAgentChange } from '@opencrane/memory-changes/agent-change-receipt';
import { MemoryRefused, scopeAccess, scopeFor } from '@opencrane/memory';
import { ScopePurpose } from '@opencrane/memory/permissions';
import { commandReference } from '@opencrane/memory-command-recovery/command-history';

import { registerMemoryCommands } from '../../../src/memory/commands-routes.ts';
import { memoryClock, startMemoryFixture } from '../../support/memory/timing/memory-clock.ts';
import { subscribePrivateOutput } from '../../../src/chat/live/private-output.ts';
import {
  recallBackend, scopeId, threadId,
} from '../../support/memory/delivery/recall-backend.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionFrame, WorkStatus, MessageField,
} from '../../conversations/examples.ts';
import { NativeTool } from '../tools/native-examples.ts';
import { ContextExample } from '../context/examples.ts';
import { DeliveryExample } from './examples.ts';

/** Record calls without replacing the network implementation. */
function createMockOptions()
{
  return { spy: true };
}
const mockOptions = vi.hoisted(createMockOptions);
vi.mock('node:net', mockOptions);

/** Keep the original file API available to tests that inspect key changes. */
async function filesystem()
{
  const original = await vi.importActual<typeof import('node:fs')>('node:fs');
  return { ...original };
}
vi.mock('node:fs', filesystem);

/** Preserve process behaviour while checking that a tool did not launch a new process. */
async function processes()
{
  const original = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  return { ...original };
}
vi.mock('node:child_process', processes);

/** Observe key generation without replacing cryptographic operations. */
async function cryptoModule()
{
  const original = await vi.importActual<typeof import('node:crypto')>('node:crypto');
  return { ...original };
}
vi.mock('node:crypto', cryptoModule);

const text = 'My favourite walking destination is the winter garden.';
const contentShape = { recallProof: z.string() };
const contentSchema = z.object(contentShape);
const resultShape = { structuredContent: contentSchema };
const resultSchema = z.object(resultShape);
const responseShape = { result: resultSchema };
const responseSchema = z.object(responseShape);
type Backend = Awaited<ReturnType<typeof recallBackend>>;
type NativeReply = Awaited<ReturnType<Backend['native']['call']>>;

/** Recall the target before submitting the exact revision to Forget. */
async function forgetFixture(missFirstDispatch = false)
{
  const test = await recallBackend(true);
  await test.write(DeliveryExample.Unloaded, 'A separate fact.');
  await test.setup.runner.run(test.projection);
  const start = test.start.bind(undefined, missFirstDispatch);
  const dispatch = await startMemoryFixture(start);
  const query = { scopeId, query: 'garden' };
  const response = await test.native.recall(threadId, query);
  const parsed = responseSchema.parse(response);
  const recallProof = parsed.result.structuredContent.recallProof;
  const args = { scopeId, commandId: DeliveryExample.ForgetCommandId, memoryId: 'garden',
    expectedRevision: 1,
    recallProof };
  return { ...test, args, dispatchAttempts: dispatch.dispatchAttempts,
    firstDispatchProgress: dispatch.firstProgress, retryDispatchProgress: dispatch.retryProgress };
}

/** Retry a missed delivery without submitting the change twice. */
async function retriesMissedTurnDelivery()
{
  const test = await forgetFixture(true);
  assert.ok(test.dispatchAttempts > 1);
  assert.equal(test.firstDispatchProgress?.connectionId, undefined);
  assert.equal(test.retryDispatchProgress?.connectionId, 1);
  await test.native.waitForTurnStarts(1);
  memoryClock();
  const store = test.setup.nats.store;
  const append = store.append.bind(store);
  const forgotten = Promise.withResolvers<void>();
  async function observeForget(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    if (result.status === WorkStatus.Appended && memoryForgottenEventSchema.safeParse(command.event).success) {
      forgotten.resolve();
    }
    return result;
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementation(observeForget);
  const pending = test.native.call(threadId, NativeTool.Forget, test.args);
  await forgotten.promise;
  const response = await pending;
  const rows = await tombstones(test);
  assert.equal(rows.length, 1);
  const saved = memoryForgottenEventSchema.parse(rows[0]!.event);
  const expected = expectedForgetResponse(saved);
  const responseCheck = expect(response);
  responseCheck.toEqual(expected);
}
it('retries a missed first turn dispatch before accepting the Forget receipt',
  retriesMissedTurnDelivery, 120_000);

/** Read saved removals independently of the acknowledgement. */
async function tombstones(test: Backend)
{
  const rows = await history(test.setup.nats.store, `scope-${scopeId}`, 'test');
  function isForget(row: typeof rows[number])
  {
    return row.event.type === DeliveryExample.Forgotten;
  }
  return rows.filter(isForget);
}

/** Construct the expected reply from the recorded removal. */
function expectedForgetResponse(saved: ReturnType<typeof memoryForgottenEventSchema.parse>)
{
  const receipt = { operation: NativeTool.Forget, outcome: DeliveryExample.Accepted, changeId: saved.id,
    memoryId: 'garden', revision: 2, scopeId, audience: { kind: NativeTool.Person, ownerId: ActorId.Alice },
    acceptedAt: saved.time, hidden: true, cleanupStatus: DeliveryExample.Pending };
  return { jsonrpc: '2.0', id: 1, result: { content: [], structuredContent: receipt } };
}

/** Control when the saved removal is acknowledged. */
async function acknowledgedForget(test: Awaited<ReturnType<typeof forgetFixture>>, expired: boolean)
{
  const clock = memoryClock();
  const store = test.setup.nats.store;
  const append = store.append.bind(store);
  const saved = Promise.withResolvers<number>();
  const release = Promise.withResolvers<void>();
  const acknowledged = Promise.withResolvers<void>();
  async function holdAcknowledgement(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    if (memoryForgottenEventSchema.safeParse(command.event).success) {
      assert.equal(result.status, WorkStatus.Appended);
      saved.resolve(command.deadline!);
      await release.promise;
      acknowledged.resolve();
    }
    return result;
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementation(holdAcknowledgement);
  const pending = test.native.call(threadId, NativeTool.Forget, test.args);
  function finishedBeforeSave(): never
  {
    throw new Error('Forget finished before saving the tombstone');
  }
  try {
    const deadline = await Promise.race([saved.promise, pending.then(finishedBeforeSave)]);
    assert.equal((await tombstones(test)).length, 1);
    if (expired) {
      // Let real time pass the original deadline while the saved reply is held.
      clock.resume();
      await delay(Math.max(0, deadline - performance.now()) + 50);
      assert.ok(performance.now() > deadline);
    } else {
      assert.ok(performance.now() < deadline);
    }
  } finally {
    release.resolve();
  }
  await acknowledged.promise;
  return pending;
}

/** Withdraw the loaded revision and invalidate the earlier read proof. */
async function forgetsLoadedTarget()
{
  const test = await forgetFixture();
  const response = await acknowledgedForget(test, false);
  const rows = await tombstones(test);
  assert.equal(rows.length, 1);
  const saved = memoryForgottenEventSchema.parse(rows[0]!.event);
  const expected = expectedForgetResponse(saved);
  const responseCheck = expect(response);
  responseCheck.toEqual(expected);
  const expectedData = { expectedRevision: 1, ownerId: ActorId.Alice };
  const dataCheck = expect(saved.data);
  dataCheck.toMatchObject(expectedData);
  const stringifyCheck = expect(JSON.stringify(rows));
  stringifyCheck.not.toContain(text);
  const claims = { silo: 'test', requester: ActorId.Alice, assistant: NativeTool.Assistant,
    computer: 'computer',
    generation: 1, conversation: ContextExample.ChatId, turn: test.turnId, thread: threadId };
  const conversation = await history(test.setup.nats.store, DeliveryExample.Conversation, 'test');
  const loaded = await prepareLoadedMemory(test.setup.nats.store, test.setup.binding, claims,
    conversation, performance.now() + 10_000);
  const authority = await authorityFence(test.setup.nats.store, performance.now(), []);
  await assert.rejects(loaded.confirm(authority));
  const ownScope = { scopeId };
  const stale = await test.native.recall(threadId, ownScope);
  const staleCheck = expect(stale);
  staleCheck.not.toHaveProperty('result.structuredContent');
  await test.setup.runner.run(test.projection);
  const other = await test.admit('other-chat', 'returned-native-2');
  await startMemoryFixture(other.start);
  const freshQuery = { scopeId, query: 'garden' };
  const found = await test.native.recall('returned-native-2', freshQuery);
  const empty = { result: { structuredContent: { facts: [] } } };
  const foundCheck = expect(found);
  foundCheck.toMatchObject(empty);
  const stringifyCheckAgain = expect(JSON.stringify(found));
  stringifyCheckAgain.not.toContain(text);
}
it('forgets the loaded target and refuses old input while a fresh turn sees no fact',
  forgetsLoadedTarget, 120_000);

/** Withhold a result that arrived after the allowed deadline. */
async function refusesLateAcknowledgement()
{
  const test = await forgetFixture();
  const response = await acknowledgedForget(test, true);
  const message = 'The tool did not confirm a result. It may have received the request. '
    + 'OpenCrane will not send it again.';
  const expected = { jsonrpc: '2.0', id: 1,
    result: { isError: true, content: [{ type: MessageField.Text, text: message }] } };
  const responseCheck = expect(response);
  responseCheck.toEqual(expected);
  assert.equal((await tombstones(test)).length, 1);
  const stringifyCheck = expect(JSON.stringify(response));
  stringifyCheck.not.toContain(text);
}
it('refuses a saved Forget acknowledgement after the real deadline',
  refusesLateAcknowledgement, 120_000);

/** Recover the earlier command even if the first reply was lost. */
async function recoversForgetReceipt(lost: boolean)
{
  const test = await forgetFixture();
  memoryClock();
  const append = test.setup.nats.store.append.bind(test.setup.nats.store);
  let attempts = 0;
  async function loseReply(command: Parameters<typeof append>[0])
  {
    const saved = await append(command);
    if (memoryForgottenEventSchema.safeParse(command.event).success) {
      attempts += 1;
      assert.equal(saved.status, WorkStatus.Appended);
      if (lost) {
        return { status: DeliveryExample.Unavailable, cause: new Error('Reply lost') };
      }
    }
    return saved;
  }
  const appendSpy = vi.spyOn(test.setup.nats.store, 'append');
  appendSpy.mockImplementation(loseReply);
  const response = await test.native.call(threadId, NativeTool.Forget, test.args);
  const outcome = lost ? DeliveryExample.Unconfirmed : DeliveryExample.Accepted;
  const expectedResponse = { result: { structuredContent: { outcome } } };
  const responseCheck = expect(response);
  responseCheck.toMatchObject(expectedResponse);
  const scope = { scopeId, scopeKind: NativeTool.Person, ownerId: ActorId.Alice };
  const files = readdirSync(test.memory.keyDirectory);
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  const status = await readAgentChange(test.memory, ActorId.Alice, scope, test.args.commandId);
  const rows = await tombstones(test);
  const saved = memoryForgottenEventSchema.parse(rows[0]!.event);
  const expectedStatus = { operation: NativeTool.Forget, outcome: DeliveryExample.Accepted,
    changeId: saved.id,
    memoryId: 'garden', revision: 2, scopeId, audience: { kind: NativeTool.Person, ownerId: ActorId.Alice },
    acceptedAt: saved.time, hidden: true, cleanupStatus: DeliveryExample.Pending };
  const statusCheck = expect(status);
  statusCheck.toEqual(expectedStatus);
  const repeated = await readAgentChange(test.memory, ActorId.Alice, scope, test.args.commandId);
  const repeatedCheck = expect(repeated);
  repeatedCheck.toEqual(status);
  const decryptsCheck = expect(decrypts);
  decryptsCheck.not.toHaveBeenCalled();
  decrypts.mockRestore();
  const readdirSyncCheck = expect(readdirSync(test.memory.keyDirectory));
  readdirSyncCheck.toEqual(files);
  const duplicate = await test.native.call(threadId, NativeTool.Forget, test.args);
  const duplicateCheck = expect(duplicate);
  duplicateCheck.not.toHaveProperty('result.structuredContent');
  const cleanup = { schemaVersion: 1, scopeId, scopeKind: NativeTool.Person, ownerId: ActorId.Alice,
    changeId: saved.id, outcome: WorkStatus.Completed };
  const event = { id: 'cleanup', commandId: 'cleanup', silo: 'test', subject: `scope-${scopeId}`,
    type: DeliveryExample.Cleaned, source: 'opencrane-worker', time: new Date().toISOString(),
    principal: { kind: MessageField.System, id: 'opencrane-worker' }, correlation: {}, data: cleanup };
  const completed = memoryCleanupRecordedEventSchema.parse(event);
  await test.setup.nats.seed([completed]);
  const finished = await readAgentChange(test.memory, ActorId.Alice, scope, test.args.commandId);
  const expectedFinished = { ...expectedStatus, cleanupStatus: DeliveryExample.Erased,
    forgottenAt: completed.time };
  const finishedCheck = expect(finished);
  finishedCheck.toEqual(expectedFinished);
  assert.equal(attempts, 1);
  assert.equal((await tombstones(test)).length, 1);
  const stringifyCheck = expect(JSON.stringify(status));
  stringifyCheck.not.toContain(text);
}
it.each([false, true])('recovers the exact Forget receipt without resending (lost=%s)',
  recoversForgetReceipt, 120_000);

/** Read a saved receipt through the same authenticated route as a browser. */
async function recoveryRoute(test: Backend)
{
  const app = Fastify();
  const config = testAuthConfig({ expectedOrgId: 'org-acme' });
  const member = { memberId: ActorId.Bob, email: 'bob@example.test', displayName: 'Bob',
    role: AccessRole.Member };
  const joined = await test.setup.append('member-bob', SharedEvent.MemberJoined, member);
  await test.setup.auth.handler.handle(joined, test.setup.db);
  const team = { teamId: 'sales', name: 'Sales', createdBy: ActorId.Alice };
  const created = await test.setup.append('team-sales', 'team.created', team);
  await test.setup.auth.handler.handle(created, test.setup.db);
  const membership = { teamId: 'sales', memberId: ActorId.Alice, addedBy: ActorId.Alice };
  const added = await test.setup.append('team-sales', 'team.member_added', membership);
  await test.setup.auth.handler.handle(added, test.setup.db);
  await test.setup.runner.initialise(groups);
  await test.setup.runner.initialise(computers);
  await test.setup.runner.run(groups);
  await test.setup.runner.run(computers);
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject);
  }
  const options = { ...test.memory, feed: { memberId } };
  registerMemoryCommands(app, config, options);
  await app.ready();
  async function closeRecovery()
  {
    await app.close();
  }
  onTestFinished(closeRecovery);
  function recover(requester: string, requestedScope = scopeId, commandId = DeliveryExample.ForgetCommandId)
  {
    const session = { sub: requester, orgId: 'org-acme', roles: [AccessRole.Member],
      authTime: 1790856000, exp: 2000000000 };
    const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
    const url = `/api/memory/${requestedScope}/agent-changes/${commandId}`;
    const request = { method: 'GET' as const, url, headers: { cookie } };
    return app.inject(request);
  }
  return recover;
}

const outcomes = z.enum([DeliveryExample.Accepted, DeliveryExample.Unconfirmed]);
const receiptFields = z.object({ outcome: outcomes });
const changeReceipt = receiptFields.catchall(z.json());
const refusedChange = z.strictObject({ status: z.literal(SessionFrame.Refused) });

const recoveryRefusals = [DeliveryExample.Removed, DeliveryExample.Foreign, DeliveryExample.Shared] as const;

/** Protect the receipt after membership, requester or scope changes. */
async function refusesRecovery(reason: typeof recoveryRefusals[number])
{
  const test = await forgetFixture();
  memoryClock();
  const response = await test.native.call(threadId, NativeTool.Forget, test.args);
  const responseCheck = expect(response);
  responseCheck.toHaveProperty('result.structuredContent.outcome', DeliveryExample.Accepted);
  const recover = await recoveryRoute(test);
  const control = await recover(ActorId.Alice);
  assert.equal(control.statusCode, 200, control.body);
  const jsonCheck = expect(changeReceipt.parse(control.json()));
  jsonCheck.toHaveProperty('outcome', DeliveryExample.Accepted);
  let requester: string = ActorId.Alice;
  let requestedScope = scopeId;
  if (reason === DeliveryExample.Removed) {
    const removal = { memberId: ActorId.Alice, removedBy: ActorId.Alice };
    await test.setup.append('member-alice', 'member.removed', removal);
  }
  if (reason === DeliveryExample.Foreign) {
    requester = ActorId.Bob;
  }
  if (reason === DeliveryExample.Shared) {
    requestedScope = memoryScopeId('test', NativeTool.Group, 'sales');
  }
  const before = await test.setup.nats.store.head();
  const files = readdirSync(test.memory.keyDirectory);
  const appends = vi.spyOn(test.setup.nats.store, 'append');
  appends.mockClear();
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  const keyBytes = vi.spyOn(crypto, 'randomBytes');
  const refused = await recover(requester, requestedScope);
  assert.equal(refused.statusCode, 404, refused.body);
  const jsonCheckAgain = expect(refusedChange.parse(refused.json()));
  jsonCheckAgain.toEqual({ status: SessionFrame.Refused });
  const bodyCheck = expect(refused.body);
  bodyCheck.not.toContain(text);
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await test.setup.nats.store.head(), before);
  const readdirSyncCheck = expect(readdirSync(test.memory.keyDirectory));
  readdirSyncCheck.toEqual(files);
  // Allow only the session cookie to be decrypted; never decrypt a memory value.
  assert.equal(decrypts.mock.calls.length, 1);
  const keyBytesCheck = expect(keyBytes);
  keyBytesCheck.not.toHaveBeenCalledWith(32);
}
it.each(recoveryRefusals)('refuses authenticated Forget recovery for %s access',
  refusesRecovery, 120_000);

const helperRefusals = ['foreign owner', DeliveryExample.GroupOwned] as const;

/** Check access again when recovery bypasses the HTTP route. */
async function refusesRecoveryHelper(reason: typeof helperRefusals[number])
{
  const test = await recallBackend(true);
  const ownScope = scopeFor('test', NativeTool.Person, ActorId.Alice);
  let refusedScope = scopeFor('test', NativeTool.Person, ActorId.Bob);
  if (reason === DeliveryExample.GroupOwned) {
    // Keep the owner equal to the requester so only the scope-kind check refuses it.
    refusedScope = scopeFor('test', NativeTool.Group, ActorId.Alice);
  }
  const commandId = 'helper-recovery';
  const base = { commandId, silo: 'test', type: DeliveryExample.Forgotten,
    source: 'opencrane-server', time: new Date().toISOString(),
    principal: { kind: DeliveryExample.Agent, id: ActorId.Alice }, correlation: {} };
  for (const scope of [ownScope, refusedScope]) {
    const data = { schemaVersion: 1, ...scope, memoryId: 'garden', revision: 2,
      expectedRevision: 1 };
    const proposed = { ...base, id: `forgotten-${scope.scopeId}`,
      subject: `scope-${scope.scopeId}`, data };
    const event = memoryForgottenEventSchema.parse(proposed);
    await test.setup.nats.seed([event]);
  }
  const control = await readAgentChange(test.memory, ActorId.Alice, ownScope, commandId);
  const expected = { operation: NativeTool.Forget, outcome: DeliveryExample.Accepted,
    changeId: `forgotten-${ownScope.scopeId}`, memoryId: 'garden', revision: 2,
    scopeId: ownScope.scopeId, audience: { kind: NativeTool.Person, ownerId: ActorId.Alice },
    acceptedAt: base.time, hidden: true, cleanupStatus: DeliveryExample.Pending };
  const controlCheck = expect(control);
  controlCheck.toEqual(expected);
  const before = await test.setup.nats.store.head();
  const files = readdirSync(test.memory.keyDirectory);
  const appends = vi.spyOn(test.setup.nats.store, 'append');
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  const keyBytes = vi.spyOn(crypto, 'randomBytes');
  const refused = readAgentChange(test.memory, ActorId.Alice, refusedScope, commandId);
  await assert.rejects(refused, MemoryRefused);
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await test.setup.nats.store.head(), before);
  const readdirSyncCheck = expect(readdirSync(test.memory.keyDirectory));
  readdirSyncCheck.toEqual(files);
  const decryptsCheck = expect(decrypts);
  decryptsCheck.not.toHaveBeenCalled();
  const keyBytesCheck = expect(keyBytes);
  keyBytesCheck.not.toHaveBeenCalled();
}
it.each(helperRefusals)('refuses the recovery helper for %s with a matching saved command',
  refusesRecoveryHelper, 120_000);

/** Verify the route refuses a foreign scope before reading any command. */
async function checksRecoveryRoutePermission()
{
  const test = await recallBackend(true);
  const recover = await recoveryRoute(test);
  const sharedScope = scopeFor('test', NativeTool.Group, 'sales');
  const access = await scopeAccess(
    test.memory, ActorId.Alice, sharedScope, ScopePurpose.DescribeRights,
  );
  const expectedAccess = { canRead: true, canWrite: true, canCorrect: false };
  const accessCheck = expect(access);
  accessCheck.toMatchObject(expectedAccess);
  // Let the helper succeed so its separate owner check cannot hide a missing route check.
  const helper = vi.spyOn(agentReceipts, 'readAgentChange');
  const unconfirmed = { outcome: DeliveryExample.Unconfirmed };
  helper.mockResolvedValue(unconfirmed);
  const control = await recover(ActorId.Alice);
  assert.equal(control.statusCode, 200, control.body);
  const jsonCheck = expect(changeReceipt.parse(control.json()));
  jsonCheck.toEqual(unconfirmed);
  const expectedOptions = { store: test.memory.store };
  const ownScope = scopeFor('test', NativeTool.Person, ActorId.Alice);
  const call = expect(helper);
  call.toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining(expectedOptions), ActorId.Alice, ownScope, DeliveryExample.ForgetCommandId);
  helper.mockClear();
  const before = await test.setup.nats.store.head();
  const files = readdirSync(test.memory.keyDirectory);
  const appends = vi.spyOn(test.setup.nats.store, 'append');
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  const keyBytes = vi.spyOn(crypto, 'randomBytes');
  const refused = await recover(ActorId.Alice, sharedScope.scopeId);
  assert.equal(refused.statusCode, 404, refused.body);
  const expectedRefusal = { status: SessionFrame.Refused };
  const jsonCheckAgain = expect(refusedChange.parse(refused.json()));
  jsonCheckAgain.toEqual(expectedRefusal);
  const helperCheck = expect(helper);
  helperCheck.not.toHaveBeenCalled();
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await test.setup.nats.store.head(), before);
  const readdirSyncCheck = expect(readdirSync(test.memory.keyDirectory));
  readdirSyncCheck.toEqual(files);
  assert.equal(decrypts.mock.calls.length, 1);
  const keyBytesCheck = expect(keyBytes);
  keyBytesCheck.not.toHaveBeenCalledWith(32);
}
it('checks canCorrect at the recovery route before calling the helper',
  checksRecoveryRoutePermission, 120_000);

/** Distinguish an assistant command from a member command with the same ID. */
async function isolatesRecoveryPrincipals()
{
  const test = await forgetFixture();
  memoryClock();
  const recover = await recoveryRoute(test);
  const data = { schemaVersion: 1, scopeId, scopeKind: NativeTool.Person, ownerId: ActorId.Alice,
    memoryId: 'collision-only', revision: 2, expectedRevision: 1 };
  const base = { commandId: test.args.commandId, silo: 'test', subject: `scope-${scopeId}`,
    type: DeliveryExample.Forgotten, source: 'opencrane-server', time: new Date().toISOString(),
    correlation: {}, data };
  const human = { ...base, id: 'human-collision', principal: { kind: MessageField.Human,
    id: ActorId.Alice } };
  const foreign = { ...base, id: 'agent-collision', principal: { kind: DeliveryExample.Agent,
    id: ActorId.Bob } };
  const events = [memoryForgottenEventSchema.parse(human), memoryForgottenEventSchema.parse(foreign)];
  await test.setup.nats.seed(events);
  const files = readdirSync(test.memory.keyDirectory);
  const before = await test.setup.nats.store.head();
  const appends = vi.spyOn(test.setup.nats.store, 'append');
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  const keyBytes = vi.spyOn(crypto, 'randomBytes');
  const absent = await recover(ActorId.Alice);
  assert.equal(absent.statusCode, 200, absent.body);
  const jsonCheck = expect(changeReceipt.parse(absent.json()));
  jsonCheck.toEqual({ outcome: DeliveryExample.Unconfirmed });
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await test.setup.nats.store.head(), before);
  const readdirSyncCheck = expect(readdirSync(test.memory.keyDirectory));
  readdirSyncCheck.toEqual(files);
  assert.equal(decrypts.mock.calls.length, 1);
  const keyBytesCheck = expect(keyBytes);
  keyBytesCheck.not.toHaveBeenCalledWith(32);
  keyBytes.mockRestore();
  decrypts.mockRestore();
  appends.mockRestore();
  const response = await test.native.call(threadId, NativeTool.Forget, test.args);
  const responseCheck = expect(response);
  responseCheck.toHaveProperty('result.structuredContent.outcome', DeliveryExample.Accepted);
  const rows = await tombstones(test);
  const saved = memoryForgottenEventSchema.parse(rows.at(-1)!.event);
  const afterSave = await test.setup.nats.store.head();
  const statusAppends = vi.spyOn(test.setup.nats.store, 'append');
  const statusDecrypts = vi.spyOn(crypto, 'createDecipheriv');
  const statusKeyBytes = vi.spyOn(crypto, 'randomBytes');
  const status = await recover(ActorId.Alice);
  const expected = { operation: NativeTool.Forget, outcome: DeliveryExample.Accepted, changeId: saved.id,
    memoryId: 'garden', revision: 2, scopeId, audience: { kind: NativeTool.Person, ownerId: ActorId.Alice },
    acceptedAt: saved.time, hidden: true, cleanupStatus: DeliveryExample.Pending };
  const jsonCheckAgain = expect(changeReceipt.parse(status.json()));
  jsonCheckAgain.toEqual(expected);
  const statusAppendsCheck = expect(statusAppends);
  statusAppendsCheck.not.toHaveBeenCalled();
  assert.equal(await test.setup.nats.store.head(), afterSave);
  const readdirSyncCheckAgain = expect(readdirSync(test.memory.keyDirectory));
  readdirSyncCheckAgain.toEqual(files);
  assert.equal(statusDecrypts.mock.calls.length, 1);
  const statusKeyBytesCheck = expect(statusKeyBytes);
  statusKeyBytesCheck.not.toHaveBeenCalledWith(32);
}
it('isolates authenticated recovery from human and other agent command id collisions',
  isolatesRecoveryPrincipals, 120_000);

const refusals = [NativeTool.Revision, DeliveryExample.Proof, DeliveryExample.Unloaded,
  DeliveryExample.WrongCollection,
  DeliveryExample.Review, NativeTool.Ask, NativeTool.Blocked, DeliveryExample.KeyReadiness,
    DeliveryExample.Caller, DeliveryExample.Generation, DeliveryExample.Thread,
  DeliveryExample.ForgedCaller, DeliveryExample.ForgedThread] as const;

/** Protect the target if the proof, grant or caller is stale. */
async function refusesForget(reason: typeof refusals[number])
{
  const test = await forgetFixture();
  const args = test.args;
  if (reason === NativeTool.Revision) {
    args.expectedRevision = 2;
  }
  if (reason === DeliveryExample.Proof) {
    args.recallProof = 'forged';
  }
  if (reason === DeliveryExample.Unloaded) {
    args.memoryId = DeliveryExample.Unloaded;
  }
  if (reason === DeliveryExample.WrongCollection) {
    args.scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Bob);
  }
  if (reason === DeliveryExample.KeyReadiness) {
    chmodSync(test.memory.keyDirectory, 0o755);
  }
  if (reason === DeliveryExample.Caller) {
    test.native.callers.remove(test.turnId);
  }
  if (reason === DeliveryExample.Generation) {
    const data = { assistantId: NativeTool.Assistant, computerId: 'computer',
      generation: 2, podUid: DeliveryExample.Replacement };
    await test.setup.append('computer-assistant', SharedEvent.ComputerReady, data);
  }
  if (reason === NativeTool.Ask || reason === NativeTool.Blocked) {
    const definition = JSON.stringify(forgetTool);
    const data = { serverId: DeliveryExample.Server, connectionId: 'server', toolName: NativeTool.Forget,
      toolRevision: losslessJson(definition).digest, mode: reason, setBy: ActorId.Alice };
    await test.setup.append(DeliveryExample.Catalogue, 'mcp.tool_mode_set', data);
  }
  if (reason === DeliveryExample.Review) {
    const policy = await readToolPolicy(test.setup.nats.store, 'test', DeliveryExample.Server);
    const data = { serverId: DeliveryExample.Server, catalogueDigest: policy.catalogue!.schemaDigest,
      connectionId: 'server', accountMode: NativeTool.NoAccount, policyRevision: policy.policyRevision,
      reviewedBy: ActorId.Alice, tools: [] };
    await test.setup.append(DeliveryExample.Catalogue, 'mcp.server_reviewed', data);
  }
  let thread = threadId;
  if (reason === DeliveryExample.Thread) {
    thread = 'returned-native-2';
    const other = await test.admit('other-chat', thread);
    await startMemoryFixture(other.start);
  }
  const identity: { caller?: string; threadId?: string } = {};
  if (reason === DeliveryExample.ForgedCaller) {
    identity.caller = 'forged';
  }
  if (reason === DeliveryExample.ForgedThread) {
    identity.threadId = 'forged';
  }
  const options = { callId: reason, identity };
  const response = await test.native.call(thread, NativeTool.Forget, args, options);
  await expectNoForget(test, response);
}
it.each(refusals)('refuses native Forget for %s', refusesForget, 120_000);

type Withdrawal = typeof withdrawals[number];

/** Change the selected turn or permission while the original call is waiting. */
async function saveWithdrawal(test: Backend, change: Withdrawal)
{
  if (change === DeliveryExample.Stop || change === DeliveryExample.Unrelated) {
    const turnId = change === DeliveryExample.Stop ? test.turnId : DeliveryExample.OtherTurn;
    const data = { conversationId: ContextExample.ChatId, turnId, requestedBy: ActorId.Alice };
    await test.setup.append(DeliveryExample.Conversation, 'agent.turn_stop_requested', data);
  }
  if (change === DeliveryExample.Replacement) {
    const data = { assistantId: NativeTool.Assistant, computerId: 'computer',
      generation: 2, podUid: DeliveryExample.Replacement };
    await test.setup.append('computer-assistant', SharedEvent.ComputerReady, data);
  }
  if (change === DeliveryExample.Closure) {
    const data = { conversationId: ContextExample.ChatId, closedBy: ActorId.Alice };
    await test.setup.append(DeliveryExample.Conversation, 'conversation.closed', data);
  }
  if (change === DeliveryExample.Removal) {
    const data = { memberId: ActorId.Alice, removedBy: ActorId.Alice };
    await test.setup.append('member-alice', 'member.removed', data);
  }
  if (change === DeliveryExample.KeyReadiness) {
    chmodSync(test.memory.keyDirectory, 0o755);
  }
  // Keep local withdrawal delayed so the saved change must refuse the write.
  assert.equal(test.native.callers.permits(test.turnId, test.turnId, threadId), true);
}

/** Require a refusal and verify no additional fact was hidden. */
async function expectNoForget(test: Backend, response: NativeReply)
{
  assert.equal((await tombstones(test)).length, 0);
  const responseCheck = expect(response);
  responseCheck.not.toHaveProperty('result.structuredContent');
  const stringifyCheck = expect(JSON.stringify(response));
  stringifyCheck.not.toContain(text);
}

/** Distinguish an unrelated change from withdrawal of the current caller. */
async function checkWithdrawal(test: Backend, change: Withdrawal, response: NativeReply)
{
  if (change === DeliveryExample.Unrelated) {
    assert.equal((await tombstones(test)).length, 1);
    const expected = { result: { structuredContent: { outcome: DeliveryExample.Accepted, revision: 2 } } };
    const responseCheck = expect(response);
    responseCheck.toMatchObject(expected);
  } else {
    await expectNoForget(test, response);
  }
}

const withdrawals = [DeliveryExample.Stop, DeliveryExample.Closure, DeliveryExample.Replacement,
  DeliveryExample.Removal, DeliveryExample.KeyReadiness, DeliveryExample.Unrelated] as const;

/** Change access while the database lock is held by another connection. */
async function withdrawsDuringLock(change: Withdrawal)
{
  const test = await forgetFixture();
  // Keep lock waiting from spending the deadline before the saved change is checked.
  memoryClock();
  const reference = commandReference('test', scopeId, ActorId.Alice, test.args.commandId,
    DeliveryExample.Agent);
  const lockName = `memory-command:${reference}`;
  const databaseLockName = `opencrane:projection:${lockName}`;
  const clientOptions = { connectionString: test.setup.databaseUrl };
  const client = new Client(clientOptions);
  await client.connect();
  const attempted = Promise.withResolvers<void>();
  const lock = test.memory.db.lock!.bind(test.memory.db);

  /** Observe when a write acquires the command lock. */
  async function trackedLock<Result>(name: string, work: (db: Db) => Promise<Result>,
    options?: Parameters<NonNullable<Db['lock']>>[2])
  {
    const pending = lock(name, work, options);
    if (name === lockName) {
      attempted.resolve();
    }
    return pending;
  }
  const lockSpy = vi.spyOn(test.memory.db, 'lock');
  lockSpy.mockImplementation(trackedLock);
  let pending: Promise<NativeReply> | undefined;

  /** Reject a reply that did not wait for the command lock. */
  function finishedBeforeLock()
  {
    throw new Error('Forget finished before trying the PostgreSQL lock');
  }
  try {
    await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [databaseLockName]);
    pending = test.native.call(threadId, NativeTool.Forget, test.args);
    await Promise.race([attempted.promise, pending.then(finishedBeforeLock)]);
    await saveWithdrawal(test, change);
    await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [databaseLockName]);
    await checkWithdrawal(test, change, await pending);
  } finally {
    await client.query('SELECT pg_advisory_unlock_all()');
    await client.end();
    await pending;
    lockSpy.mockRestore();
  }
}
it.each(withdrawals)('checks saved %s after waiting for the real database lock',
  withdrawsDuringLock, 120_000);

/** Change access immediately before the event would be saved. */
async function withdrawsAtAppend(change: Withdrawal)
{
  const test = await forgetFixture();
  // Reach the final append callback before the test clock can spend the deadline.
  memoryClock();
  const store = test.setup.nats.store;
  const append = store.append.bind(store);
  let changed = false;
  async function withdraw(command: Parameters<typeof append>[0])
  {
    if (memoryForgottenEventSchema.safeParse(command.event).success) {
      changed = true;
      await saveWithdrawal(test, change);
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementation(withdraw);
  const response = await test.native.call(threadId, NativeTool.Forget, test.args);
  assert.equal(changed, true);
  await checkWithdrawal(test, change, response);
}
it.each(withdrawals)('checks saved %s inside the final append callback',
  withdrawsAtAppend, 120_000);

const releaseChanges = [...withdrawals, DeliveryExample.Deadline] as const;

/** Recheck access before releasing the result of a saved change. */
async function withdrawsAfterSave(change: typeof releaseChanges[number])
{
  const test = await forgetFixture();
  // Keep each saved change within the receipt deadline unless this case advances time.
  const clock = memoryClock();
  const store = test.setup.nats.store;
  const append = store.append.bind(store);
  const saved = Promise.withResolvers<number>();
  const acknowledge = Promise.withResolvers<void>();

  /** Let the update finish before releasing its acknowledgement. */
  async function delayAcknowledgement(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    if (memoryForgottenEventSchema.safeParse(command.event).success) {
      assert.equal(result.status, WorkStatus.Appended);
      saved.resolve(command.deadline!);
      await acknowledge.promise;
    }
    return result;
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementation(delayAcknowledgement);
  const pending = test.native.call(threadId, NativeTool.Forget, test.args);
  function finishedBeforeSave(): never
  {
    throw new Error('Forget finished before saving the tombstone');
  }
  try {
    const deadline = await Promise.race([saved.promise, pending.then(finishedBeforeSave)]);
    assert.equal((await tombstones(test)).length, 1);
    if (change === DeliveryExample.Deadline) {
      clock.advance(deadline - performance.now() + 1);
      assert.ok(performance.now() > deadline);
    } else {
      await saveWithdrawal(test, change);
    }
    acknowledge.resolve();
    const response = await pending;
    assert.equal((await tombstones(test)).length, 1);
    if (change === DeliveryExample.Unrelated) {
      const expected = { result: { structuredContent: { outcome: DeliveryExample.Accepted, revision: 2 } } };
      const responseCheck = expect(response);
      responseCheck.toMatchObject(expected);
    } else {
      const message = 'The tool did not confirm a result. It may have received the request. '
        + 'OpenCrane will not send it again.';
      const expected = { jsonrpc: '2.0', id: 1,
        result: { isError: true, content: [{ type: MessageField.Text, text: message }] } };
      const responseCheck = expect(response);
      responseCheck.toEqual(expected);
    }
    const stringifyCheck = expect(JSON.stringify(response));
    stringifyCheck.not.toContain(text);
  } finally {
    acknowledge.resolve();
    await pending;
  }
}
it.each(releaseChanges)('checks %s before releasing a saved Forget receipt',
  withdrawsAfterSave, 120_000);

/** Withdraw key access while the saved change is being confirmed. */
async function keyReadinessDuringConfirmation(withdraw: boolean)
{
  const test = await forgetFixture();
  // Keep the race about key readiness rather than elapsed time on the shared host.
  memoryClock();
  const store = test.setup.nats.store;
  const append = store.append.bind(store);
  const readStream = store.readStream.bind(store);
  let saved = false;
  let held = false;
  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function observeSave(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    if (memoryForgottenEventSchema.safeParse(command.event).success) {
      assert.equal(result.status, WorkStatus.Appended);
      saved = true;
    }
    return result;
  }
  async function* holdConfirmation(...args: Parameters<typeof readStream>)
  {
    yield* readStream(...args);
    if (saved && !held && args[0] === DeliveryExample.Conversation) {
      assert.ok(args[1] !== undefined && args[1] > 1);
      held = true;
      reading.resolve();
      await release.promise;
    }
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementation(observeSave);
  const readStreamSpy = vi.spyOn(store, 'readStream');
  readStreamSpy.mockImplementation(holdConfirmation);
  const pending = test.native.call(threadId, NativeTool.Forget, test.args);
  function endedBeforeRead(): never
  {
    throw new Error('Forget finished before its post-save confirmation read');
  }
  try {
    await Promise.race([reading.promise, pending.then(endedBeforeRead)]);
    assert.equal((await tombstones(test)).length, 1);
    if (withdraw) {
      chmodSync(test.memory.keyDirectory, 0o755);
    }
    release.resolve();
    const response = await pending;
    if (withdraw) {
      const message = 'The tool did not confirm a result. It may have received the request. '
        + 'OpenCrane will not send it again.';
      const expected = { jsonrpc: '2.0', id: 1,
        result: { isError: true, content: [{ type: MessageField.Text, text: message }] } };
      const responseCheck = expect(response);
      responseCheck.toEqual(expected);
    } else {
      const responseCheck = expect(response);
      responseCheck.toHaveProperty('result.structuredContent.outcome', DeliveryExample.Accepted);
    }
    assert.equal((await tombstones(test)).length, 1);
    const stringifyCheck = expect(JSON.stringify(response));
    stringifyCheck.not.toContain(text);
  } finally {
    release.resolve();
    await pending;
  }
}
it.each([false, true])('checks key readiness withdrawn during post-save access reads: %s',
  keyReadinessDuringConfirmation, 120_000);

/** Suppress output that used facts withdrawn before the final reply. */
async function releasesOnlyCurrentOutput(forgotten: boolean)
{
  const test = await forgetFixture();
  function current()
  {
    return true;
  }
  function confirm()
  {
    return Promise.resolve(true);
  }
  const subscriber = { store: test.setup.nats.store, silo: 'test', memberId: ActorId.Alice,
    conversationId: ContextExample.ChatId, socket: test.link.socket, current, confirm };
  subscribePrivateOutput(subscriber);
  const send = vi.spyOn(test.link.socket, 'send');
  const facts = await readChatFacts(test.setup.nats.store, 'test', ContextExample.ChatId, test.turnId);
  const events = facts.memoryContext!.events.values();
  const recorded = events.next().value!;
  const evidence = memoryContextRecordedEventSchema.parse(JSON.parse(recorded)).data;
  const output = { type: DeliveryExample.PrivateReply, sequence: 2, previousSequence: 1,
    conversationId: ContextExample.ChatId, turnId: test.turnId, threadId, generation: 1,
    inputGeneration: evidence.inputGeneration, text };
  if (forgotten) {
    const response = await acknowledgedForget(test, false);
    const rows = await tombstones(test);
    const saved = memoryForgottenEventSchema.parse(rows[0]!.event);
    const responseCheck = expect(response);
    responseCheck.toEqual(expectedForgetResponse(saved));
  }
  const bytes = Buffer.from(JSON.stringify(output));
  test.link.socket.emit('message', bytes);
  async function ended()
  {
    const rows = await history(test.setup.nats.store, DeliveryExample.Conversation, 'test');
    function isCompletion(row: typeof rows[number])
    {
      return row.event.type === SharedEvent.OutputLost;
    }
    assert.equal(rows.some(isCompletion), true);
  }
  const waiting = { timeout: 5000 };
  await vi.waitFor(ended, waiting);
  await test.link.settled();
  const sent = JSON.stringify(send.mock.calls);
  assert.equal(sent.includes(text), !forgotten);
}
it.each([false, true])('releases generated output only while its loaded revision is current: %s',
  releasesOnlyCurrentOutput, 120_000);
