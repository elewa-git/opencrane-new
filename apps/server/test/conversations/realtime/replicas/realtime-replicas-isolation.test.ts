/** @file Keep browser sessions and private directory events within one installation. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, onTestFinished, type TestContext } from 'vitest';
import { WebSocket } from 'ws';

import { event } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { rebuildMemberProjection } from '@opencrane/projections/rebuild';
import type { RealtimeMessage } from '@opencrane/protocol-people-updates/types';

import { AccessRole, ActorId, SessionFrame, SharedEvent, WorkStatus } from '../../examples.ts';
import { MemberExample } from './support/examples.ts';
import {
  checkClosure, checkDelivery, checkReplicas,
} from './realtime-replicas-check.ts';
import type { Delivery } from './support/replicas.types.ts';
import {
  closeReplicas, replicasFixture, startReplica,
} from './support/realtime-replicas-fixture.ts';

type Fixture = Awaited<ReturnType<typeof replicasFixture>>;
type Connection = Awaited<ReturnType<Fixture['connect']>>;
const canary = 'fixture-only-sensitive-canary';
const noOrigin = '';

/** Build the response expected by a browser in a particular silo. */
function member(silo: string, id: string, position: number, generation = 0): RealtimeMessage
{
  const invited = position === 1;
  let role: typeof AccessRole.Admin | typeof AccessRole.Member = AccessRole.Member;
  if (id === ActorId.Alice && !invited)
    role = AccessRole.Admin;
  let displayName: string | null = `${silo} ${id}`;
  if (invited)
    displayName = null;
  return { version: 1, topic: MemberExample.Topic, type: MemberExample.Record, position, generation,
    member: { memberId: id, email: `${id}@${silo}.example.test`, displayName,
      role, status: invited ? MemberExample.Invited : MemberExample.Joined } };
}

/** Reject a browser session without leaking its cookie to the Server log. */
async function refusesUpgrade(fixture: Fixture, headers: Record<string, string>, status = 403)
{
  const connection = await fixture.connect(fixture.second, headers);
  await connection.waitClosed();
  const body = status === 401 ? MemberExample.Unauthenticated : MemberExample.Forbidden;
  const upgradeCheck = expect(connection.upgrade);
  upgradeCheck.toEqual({ status, body });
  const repliesCheck = expect(connection.replies);
  repliesCheck.toEqual([]);
  const sentCookie = headers['cookie'] ?? canary;
  const logs = fixture.second.stdout();
  assert.equal(logs.includes(sentCookie), false);
}

/** Try a cookie, browser origin and membership from a different organisation. */
async function refusesForeignBrowser(local: Fixture, foreign: Fixture, organisation: string)
{
  const foreignCookie = foreign.headers();
  foreignCookie['origin'] = local.headers()['origin'] ?? noOrigin;
  foreignCookie['authorization'] = `Bearer ${canary}`;
  await refusesUpgrade(local, foreignCookie, 401);
  const wrongOrigin = local.headers();
  wrongOrigin['origin'] = foreign.headers()['origin'] ?? noOrigin;
  await refusesUpgrade(local, wrongOrigin);
  const missingOrigin = local.headers();
  delete missingOrigin['origin'];
  await refusesUpgrade(local, missingOrigin);
  await refusesUpgrade(local, local.headers(organisation));
}

/** Leave a directory viewer connected while a conversation changes. */
async function unrelatedChat(fixture: Fixture, connection: Connection)
{
  const raw = event('unrelated', 'conversation-unrelated', SharedEvent.ConversationCreated);
  const saved = { ...raw, silo: 'silo-a', data: { conversationId: 'unrelated',
    assistantId: 'other', createdBy: 'other', mode: MemberExample.Chat } };
  assert.equal((await fixture.nats.store.append({ expectedSequence: 0, event: saved })).status,
    WorkStatus.Appended);
  await fixture.runner.run(members);
  await delay(1100);
  assert.equal(connection.socket.readyState, WebSocket.OPEN);
}

/** Check access after an outage and then revoke it while projections lag. */
async function survivingAccess(fixture: Fixture, connection: Connection)
{
  const accepted = connection.messages.length;
  await fixture.fga.pause();
  try {
    const existingCode = await connection.waitClosed();
    // Allow the existing read-error or access-poll outcome when both are active.
    const originalCloseCodes = expect([1011, 1013]);
    originalCloseCodes.toContain(existingCode);
    checkClosure(connection.messages.slice(accepted), existingCode, existingCode);
    const outage = await fixture.connect(fixture.second);
    outage.subscribe();
    const code = await outage.waitClosed();
    const resumedCloseCodes = expect([1011, 1013]);
    resumedCloseCodes.toContain(code);
    checkClosure(outage.messages, code, code);
  } finally {
    await fixture.fga.resume();
  }
  const recovered = await fixture.connect(fixture.second);
  recovered.subscribe();
  await recovered.waitFor(SessionFrame.Ready);
  const count = recovered.messages.length;
  await fixture.append(ActorId.Alice, MemberExample.Removed, {}, false);
  assert.equal((await fixture.authz.check(ActorId.Alice, AccessRole.Admin)).allowed, true);
  const rows = await fixture.dbs.queue.query(
    "SELECT role, status FROM members WHERE member_id = 'alice'");
  const rowsCheck = expect(rows.rows);
  rowsCheck.toEqual([{ role: AccessRole.Admin, status: MemberExample.Joined }]);
  const code = await recovered.waitClosed();
  checkClosure(recovered.messages.slice(count), code, 1008, SessionFrame.Refused);
  const refused = await fixture.connect(fixture.second);
  refused.subscribe(3, 0);
  checkClosure(refused.messages, await refused.waitClosed(), 1008, SessionFrame.Refused);
}

/** Resume on the other replica and require a fresh cursor after repair. */
async function checksRebuiltSilo(local: Fixture, foreign: Fixture, cursor: Delivery)
{
  // A position is a resume hint. With B's own session it can return only B's rows.
  const overlapping = await local.connect(local.second);
  overlapping.subscribe(cursor.position, cursor.generation);
  await overlapping.waitFor(SessionFrame.Ready);
  checkDelivery(overlapping.replies, [member('silo-b', 'carol', 4)]);
  const overlapCount = overlapping.messages.length;
  await local.dbs.queue.query("UPDATE members SET display_name = 'damaged'");
  const repaired = await rebuildMemberProjection(pgDb(local.dbs.queue), local.nats.reader,
    createLogger('isolation-repair'));
  assert.equal(repaired.changed, true);
  const resetCode = await overlapping.waitClosed();
  checkClosure(overlapping.messages.slice(overlapCount), resetCode, 1013, MemberExample.Reset, 1);
  checkDelivery(overlapping.replies, [member('silo-b', 'carol', 4)]);
  const stale = await local.connect(local.second);
  stale.subscribe(cursor.position, cursor.generation);
  checkClosure(stale.messages, await stale.waitClosed(), 1013, MemberExample.Reset, 1);
  const repliesCheck = expect(stale.replies);
  repliesCheck.toEqual([
    { version: 1, topic: MemberExample.Topic, type: MemberExample.Reset, position: 0, generation: 1 },
  ]);
  await refusesForeignBrowser(local, foreign, 'org-a');
  const rebuilt = await local.connect(local.second);
  rebuilt.subscribe(0, 1);
  await rebuilt.waitFor(SessionFrame.Ready);
  await local.second.stop();
  assert.equal(await rebuilt.waitClosed(), 1001);
  const rebuiltReplies = expect(rebuilt.replies);
  rebuiltReplies.toEqual([member('silo-b', ActorId.Alice, 1, 1),
    member('silo-b', ActorId.Alice, 2, 1), member('silo-b', ActorId.Bob, 3, 1),
    member('silo-b', 'carol', 4, 1),
    { version: 1, topic: MemberExample.Topic, type: SessionFrame.Ready, position: 4, generation: 1 },
  ]);
}

/** Keep two installations independent through reconnect and permission changes. */
async function isolatesReconnectAndRebuild(context: TestContext)
{
  const siloA = await replicasFixture({ silo: 'silo-a', organisation: 'org-a',
    origin: 'https://a.example.test' });
  const original = await siloA.connect(siloA.first);
  original.subscribe();
  await original.waitFor(SessionFrame.Ready);
  await siloA.append(ActorId.Bob);
  await original.waitFor(MemberExample.Record, 3);
  const cursor = original.messages.at(-1);
  const cursorCheck = expect(cursor);
  cursorCheck.toEqual({ type: MemberExample.Record, memberId: ActorId.Bob, position: 3, generation: 0 });
  if (!cursor)
    throw new Error('Missing cursor');
  await siloA.first.stop();
  assert.equal((await siloA.first.exited).code, 0);
  assert.equal(await original.waitClosed(), 1001);

  const siloB = await replicasFixture({ silo: 'silo-b', organisation: 'org-b',
    origin: 'https://b.example.test' });
  checkReplicas(siloA.second, siloB.second);
  assert.notEqual(siloA.authz.binding.storeId, siloB.authz.binding.storeId);
  assert.notEqual(siloA.dbs.queue.options.connectionString, siloB.dbs.queue.options.connectionString);
  assert.notEqual(siloA.nats.env().NATS_URL, siloB.nats.env().NATS_URL);
  await siloB.first.stop();
  await siloB.append(ActorId.Bob);
  await siloB.append('carol');
  await siloA.append('carol');
  const resumed = await siloA.connect(siloA.second);
  resumed.subscribe(cursor.position, cursor.generation);
  await resumed.waitFor(SessionFrame.Ready);
  await unrelatedChat(siloA, resumed);
  await siloA.append('dan');
  await resumed.waitFor(MemberExample.Record, 6);
  checkDelivery(original.replies,
    [member('silo-a', ActorId.Alice, 1), member('silo-a', ActorId.Alice, 2), member('silo-a',
      ActorId.Bob, 3)]);
  checkDelivery(resumed.replies, [member('silo-a', 'carol', 4), member('silo-a', 'dan', 6)]);
  await refusesForeignBrowser(siloB, siloA, 'org-a');
  await refusesForeignBrowser(siloA, siloB, 'org-b');

  await checksRebuiltSilo(siloB, siloA, cursor);
  await siloA.append('erin');
  await resumed.waitFor(MemberExample.Record, 7);
  await survivingAccess(siloA, resumed);
  checkDelivery(resumed.replies, [member('silo-a', 'carol', 4),
    member('silo-a', 'dan', 6), member('silo-a', 'erin', 7)]);
  for (const fixture of [siloA, siloB]) {
    for (const server of [fixture.first, fixture.second]) {
      const logs = server.stdout();
      assert.equal(logs.includes(canary), false);
    }
    const evidence = JSON.stringify(fixture.evidence);
    assert.equal(evidence.includes(canary), false);
    await context.annotate(evidence);
  }
}
it('keeps two silos and browser Origins separate through reconnect, rebuild and access loss',
  isolatesReconnectAndRebuild, 120_000);

/** Load test code only in the child process whose output is being checked. */
function childImport(source: string)
{
  return { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(source)}` };
}

/** Keep rejected credentials and startup logs out of the public error. */
async function sanitisesStartup()
{
  const settings = childImport(`process.stderr.write('${canary}'); throw Error('${canary}');`);
  await assert.rejects(startReplica(settings), new Error('Replica startup failed'));
  const invalidOrigin = { origin: canary };
  await assert.rejects(replicasFixture(invalidOrigin), new Error('Replica fixture setup failed'));
}
it('discards child output and setup errors containing a sensitive canary', sanitisesStartup, 60_000);

/** Retain the exit code while omitting potentially sensitive output. */
async function sanitisesShutdown()
{
  const settings = childImport(`process.stderr.write('${canary}');
    process.once('SIGTERM', () => process.exit(2));`);
  const server = await startReplica(settings);
  onTestFinished(server.stop);
  const failed = server.stop();
  const expected = { message: 'Replica shutdown failed',
    cause: { message: 'Server did not stop cleanly (exit code 2, signal none)' } };
  const rejection = expect(failed);
  const reason = rejection.rejects;
  await reason.toMatchObject(expected);
  assert.equal((await server.exited).code, 2);
}

it('sanitises child shutdown errors', sanitisesShutdown, 60_000);

/** Close every resource even if a previous close failed. */
async function keepsCleanupError()
{
  let cleaned = false;
  const original = new Error('Fixture database connection closed unexpectedly');

  /** Record whether cleanup reached the remaining resource. */
  function remainingResource()
  {
    cleaned = true;
    return Promise.resolve();
  }

  /** Fail once with the original connection error. */
  function failedResource(): Promise<void>
  {
    return Promise.reject(original);
  }
  const cleanup = [remainingResource, failedResource];
  const failure = closeReplicas(cleanup);
  const expected = { message: 'Replica fixture cleanup failed', errors: [original] };
  const rejection = expect(failure);
  const reason = rejection.rejects;
  await reason.toMatchObject(expected);
  assert.equal(cleaned, true);
}
it('keeps the original cleanup failure and releases the remaining resources', keepsCleanupError);
