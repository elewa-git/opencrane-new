/** @file Resume a directory feed on a different Server process and check current access. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, type TestContext } from 'vitest';
import { WebSocket } from 'ws';

import { until } from '@opencrane/authz/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { event } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { rebuildMemberProjection } from '@opencrane/projections/rebuild';

import { AccessRole, ActorId, SessionFrame, SharedEvent, WorkStatus } from '../../examples.ts';
import { MemberExample } from './support/examples.ts';
import { checkClosure, checkDelivery } from './realtime-replicas-check.ts';
import type { Delivery } from './support/replicas.types.ts';
import { replicasFixture } from './support/realtime-replicas-fixture.ts';

/** Resume from a saved cursor while new changes arrive during the read. */
async function reconnectsAcrossProcesses(context: TestContext)
{
  const fixture = await replicasFixture();
  const { first, second, connect, append, dbs, runner, nats } = fixture;
  const original = await connect(first);
  original.subscribe();
  await original.waitFor(SessionFrame.Ready);
  const before = await append(ActorId.Bob);
  await original.waitFor(MemberExample.Record, before.position);
  const cursor = original.messages.at(-1);
  if (!cursor)
    throw new Error('Missing accepted cursor');
  await first.stop();
  assert.equal((await first.exited).code, 0);
  assert.equal(await original.waitClosed(), 1001);
  const disconnected = await append('carol');
  const resumed = await connect(second);
  const transaction = await dbs.queue.connect();
  let during: Delivery;
  try {
    await transaction.query('BEGIN');
    await transaction.query('LOCK TABLE member_changes IN ACCESS EXCLUSIVE MODE');
    resumed.subscribe(cursor.position, cursor.generation);

    /** Wait until the second reader is blocked on the test transaction. */
    async function waitingForHistory()
    {
      const result = await dbs.queue.query(`SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
        AND query LIKE 'SELECT%member_changes%'`);
      return result.rowCount !== 0;
    }
    await until(waitingForHistory, 5000);
    during = await append('dan', SharedEvent.MemberJoined, {}, false);
  } finally {
    await transaction.query('ROLLBACK');
    transaction.release();
  }
  await runner.run(members);
  await resumed.waitFor(MemberExample.Record, during.position);
  await resumed.waitFor(SessionFrame.Ready);
  const unrelated = event('unrelated-chat', 'conversation-unrelated', SharedEvent.ConversationCreated);
  const conversation = { ...unrelated, data: { conversationId: 'unrelated',
    assistantId: 'other', createdBy: 'other', mode: MemberExample.Chat } };
  const saved = await nats.store.append({ expectedSequence: 0, event: conversation });
  assert.equal(saved.status, WorkStatus.Appended);
  await runner.run(members);
  // Cross several permission polls after unrelated conversation activity.
  await delay(1100);
  assert.equal(resumed.socket.readyState, WebSocket.OPEN);
  const after = await append('erin');
  await resumed.waitFor(MemberExample.Record, after.position);
  await second.stop();
  assert.equal(await resumed.waitClosed(), 1001);
  checkDelivery([...original.messages, ...resumed.messages],
    [...fixture.initial, before, disconnected, during, after]);
  checkDelivery(resumed.messages, [disconnected, during, after]);
  await context.annotate(JSON.stringify(fixture.evidence));
}
it('resumes on another process through stopped, reconnecting and live delivery',
  reconnectsAcrossProcesses, 90_000);

/** Recheck the saved membership when SQL and OpenFGA still grant access. */
async function refusesSavedRevocation(change: typeof MemberExample.Removed | typeof SharedEvent.MemberRoleChanged,
  context: TestContext)
{
  const { first, second, connect, append, authz, dbs, evidence } = await replicasFixture();
  const original = await connect(first);
  original.subscribe();
  await original.waitFor(SessionFrame.Ready);
  const cursor = original.messages.at(-1);
  if (!cursor)
    throw new Error('Missing accepted cursor');
  await first.stop();
  let data: EventPayload = {};
  if (change === SharedEvent.MemberRoleChanged) {
    data = { previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: ActorId.Owner };
  }
  await append(ActorId.Alice, change, data, false);
  assert.equal((await authz.check(ActorId.Alice, AccessRole.Admin)).allowed, true);
  const sql = await dbs.queue.query("SELECT role, status FROM members WHERE member_id = 'alice'");
  const rowsCheck = expect(sql.rows);
  rowsCheck.toEqual([{ role: AccessRole.Admin, status: MemberExample.Joined }]);
  const resumed = await connect(second);
  resumed.subscribe(cursor.position, cursor.generation);
  const code = await resumed.waitClosed();
  checkClosure(resumed.messages, code, 1008, SessionFrame.Refused);
  await context.annotate(JSON.stringify(evidence));
}
it.for([MemberExample.Removed, SharedEvent.MemberRoleChanged] as const)(
  'refuses saved %s on the second process while SQL and OpenFGA lag',
  { timeout: 90_000 }, refusesSavedRevocation);

/** Stop the current feed and refuse reconnect when access cannot be verified. */
async function failsClosedDuringOutage(context: TestContext)
{
  const { first, second, connect, fga, evidence } = await replicasFixture();
  const original = await connect(first);
  original.subscribe();
  await original.waitFor(SessionFrame.Ready);
  const accepted = original.messages.length;
  await fga.pause();
  try {
    const originalCode = await original.waitClosed();
    // Allow either existing close path when a feed read races the access poll.
    const originalCloseCodes = expect([1011, 1013]);
    originalCloseCodes.toContain(originalCode);
    checkClosure(original.messages.slice(accepted), originalCode, originalCode);
    const resumed = await connect(second);
    resumed.subscribe();
    // Initial dependency errors use 1011; the access watchdog uses 1013.
    const code = await resumed.waitClosed();
    const resumedCloseCodes = expect([1011, 1013]);
    resumedCloseCodes.toContain(code);
    checkClosure(resumed.messages, code, code);
  } finally {
    await fga.resume();
  }
  await context.annotate(JSON.stringify(evidence));
}
it('closes and refuses across processes when real OpenFGA stops answering',
  failsClosedDuringOutage, 90_000);

/** Require a replay from zero after the projection is repaired. */
async function resetsStaleGeneration(context: TestContext)
{
  const { first, second, connect, dbs, nats, evidence } = await replicasFixture();
  const original = await connect(first);
  original.subscribe();
  await original.waitFor(SessionFrame.Ready);
  const cursor = original.messages.at(-1);
  if (!cursor)
    throw new Error('Missing accepted cursor');
  await first.stop();
  // Damage only a disposable projection to exercise the existing repair/reset path.
  await dbs.queue.query("UPDATE members SET display_name = 'Wrong' WHERE member_id = 'alice'");
  const repaired = await rebuildMemberProjection(pgDb(dbs.queue), nats.reader,
    createLogger('replica-repair'));
  assert.equal(repaired.changed, true);
  const stale = await connect(second);
  stale.subscribe(cursor.position, cursor.generation);
  const code = await stale.waitClosed();
  checkClosure(stale.messages, code, 1013, MemberExample.Reset);
  const responseCheck = expect(stale.messages[0]);
  responseCheck.toMatchObject({ position: 0, generation: cursor.generation + 1 });
  const fresh = await connect(second);
  fresh.subscribe(0, cursor.generation + 1);
  await fresh.waitFor(SessionFrame.Ready);
  const expected: Delivery[] = [];
  for (const memberId of [ActorId.Alice, ActorId.Alice]) {
    expected.push({ type: MemberExample.Record, memberId,
      position: expected.length + 1, generation: cursor.generation + 1 });
  }
  await second.stop();
  await fresh.waitClosed();
  checkDelivery(fresh.messages, expected);
  await context.annotate(JSON.stringify(evidence));
}
it('resets a stale generation on the second process and reloads corrected history',
  resetsStaleGeneration, 90_000);
