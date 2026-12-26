import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { databases, openfga } from '@opencrane/authz/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemberRole } from '@opencrane/events-people-membership';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { currentMembership, currentOwnershipMembership,
  seedOwnership } from '@opencrane/people/ownership/state';
import { history } from '@opencrane/event-store/event-history';
import { createLogger } from '@opencrane/observability';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner, readEvents } from '@opencrane/projections/runner';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { OwnershipAction } from '@opencrane/protocol-people-ownership';
import type { OwnershipCommand } from '@opencrane/protocol-people-ownership/types';

import { MemberRecord, MemberReply } from '../wire/membership.ts';

/** Choose which competing event reaches the member stream first. */
const Order = {
  RemovalFirst: 'removal_first',
  ConfirmationFirst: 'confirmation_first',
  RoleFirst: 'role_first',
  RoleLast: 'role_last',
} as const;

const conflict = 'conflict';
const appendResults = [MemberReply.Appended, conflict] as const;
const appendStatus = z.enum(appendResults);
const receipt = z.object({ status: appendStatus });
const savedReceipt = receipt.catchall(messageJsonSchema);
const acknowledgements = ['prepared', 'confirmed'] as const;
const acknowledged = z.enum(acknowledgements);
const completed = z.union([savedReceipt, acknowledged]);
const workerReply = z.union([
  z.strictObject({ result: completed }),
  z.strictObject({ error: z.string() }),
]);

/** Listen before sending so a fast worker cannot reply before the parent is ready. */
async function readReply(child: ChildProcess)
{
  return workerReply.parse((await once(child, 'message'))[0]);
}

/** Pass a command or an existing event to the second process without rebuilding its fields. */
async function call(
  child: ChildProcess, operation: string, input?: OwnershipCommand | EventEnvelope,
)
{
  const reply = readReply(child);
  child.send({ operation, input });
  return reply;
}
async function coordinates(order: typeof Order[keyof typeof Order])
{
  const nats = await natsFixture();
  const fga = await openfga();
  const dbs = await databases();
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding, nats.store);
  const db = pgDb(dbs.queue);
  const logger = createLogger('ownership-coordination', { level: 'silent' });
  const runner = new ProjectionRunner(db, nats.reader, logger);
  const children: ChildProcess[] = [];
  async function start()
  {
    const env = { ...process.env, ...nats.env(), TEST_BINDING: JSON.stringify(binding),
      TEST_DATABASE: String(dbs.queue.options.connectionString),
      TEST_DISPATCHER: JSON.stringify(nats.env('dispatcher')) };
    const child = fork(new URL('./support/ownership-process.ts', import.meta.url), [], { env });
    children.push(child);
    await once(child, 'message');
    return child;
  }
  async function append(subject: string, type: string, data: EventPayload)
  {
    const record = { ...event(`${type}-${subject}`, subject, type), data };
    const expectedSequence = await nats.store.head(subject);
    const appendStatus = expect((await nats.store.append({ event: record, expectedSequence })).status);
    appendStatus.toBe(MemberReply.Appended);
    return record;
  }
  async function project()
  {
    for await (const row of readEvents(nats.reader, 1, await nats.reader.head())) {
      if (auth.handler.eventTypes.includes(row.event.type)) {
        await auth.handler.handle(row.event, db);
      }
    }
    await runner.run(members);
  }
  try {
    await runner.initialise(members);
    for (const [memberId, role] of [['alice', 'owner'], ['bob', 'member']]) {
      await append(`member-${memberId}`, MemberRecord.Joined, {
        memberId, role, displayName: memberId, email: `${memberId}@example.test`,
      });
    }
    await seedOwnership(nats.store, 'test');
    await project();
    let first = await start();
    const second = await start();
    const removed = { ...event('remove-bob', 'member-bob', MemberRecord.Removed),
      data: { memberId: 'bob', removedBy: 'alice' } };
    const prepared = expect(await call(second, 'prepare_removal', removed));
    prepared.toEqual({ result: 'prepared' });
    const appointment = { action: OwnershipAction.Transfer, successorId: 'bob', commandId: 'appoint-bob',
      expectedSequence: await nats.store.head('ownership-test') };
    const savedAppointment = expect(await call(first, 'command', appointment));
    savedAppointment.toMatchObject({ result: { status: MemberReply.Appended } });
    const originalRole = expect((await currentMembership(nats.store, 'test', 'bob')).role);
    originalRole.toBe('member');
    await project();
    const accessBeforeConfirmation = expect((await auth.check('bob', 'owner')).allowed);
    accessBeforeConfirmation.toBe(false);
    const stepDown = { action: OwnershipAction.StepDown, commandId: 'down-alice',
      expectedSequence: await nats.store.head('ownership-test') };
    const prematureStepDown = expect(await call(first, 'command', stepDown));
    prematureStepDown.toEqual({ error: 'last_owner' });
    const rows = await history(nats.reader, 'ownership-test', 'test');
    const request = rows.at(-1)!.event;
    first.kill('SIGKILL');
    await once(first, 'exit');
    first = await start();
    const roleData = { memberId: 'bob', previousRole: MemberRole.Member, newRole: MemberRole.Admin, changedBy: 'alice' };
    if (order === Order.RoleFirst) {
      await append('member-bob', MemberRecord.RoleChanged, roleData);
    }
    if (order === Order.RemovalFirst) {
      const removal = expect(await call(second, 'remove'));
      removal.toMatchObject({ result: { status: MemberReply.Appended } });
      await call(first, 'confirm', request);
      const blockedStepDown = expect(await call(first, 'command', stepDown));
      blockedStepDown.toEqual({ error: 'last_owner' });
    } else {
      const recoveredConfirmation = expect(await call(first, 'lost_confirmation', request));
      recoveredConfirmation.toEqual({ result: 'confirmed' });
      const staleRemoval = expect(await call(second, 'remove'));
      staleRemoval.toMatchObject({ result: { status: conflict } });
      if (order === Order.RoleLast) {
        const role = await append('member-bob', MemberRecord.RoleChanged, roleData);
        await auth.handler.handle(role, db);
      }
      await project();
      const accessAfterConfirmation = expect((await auth.check('bob', 'owner')).allowed);
      accessAfterConfirmation.toBe(true);
      const releasedRole = expect(await call(first, 'command', stepDown));
      releasedRole.toMatchObject({ result: { status: MemberReply.Appended } });
      const repeatedRemoval = expect(await call(second, 'remove'));
      repeatedRemoval.toMatchObject({ result: { status: conflict } });
    }
    await call(first, 'confirm', request);
    const memberRows = await history(nats.reader, 'member-bob', 'test');
    function isConfirmation(row: (typeof memberRows)[number])
    {
      return row.event.type === OwnershipEventType.Confirmed;
    }
    const confirmationCount = expect(memberRows.filter(isConfirmation));
    confirmationCount.toHaveLength(order === Order.RemovalFirst ? 0 : 1);
    await project();
    const expectedOwners = order === Order.RemovalFirst ? ['alice'] : ['bob'];
    const ownership = await currentOwnershipMembership(nats.store, 'test', 'alice');
    const activeOwners = expect([...ownership.owners]);
    activeOwners.toEqual(expectedOwners);
    const before = await db.query('SELECT * FROM members ORDER BY member_id');
    await runner.rebuild(members);
    const rebuiltMembers = expect((await db.query('SELECT * FROM members ORDER BY member_id')).rows);
    rebuiltMembers.toEqual(before.rows);
    const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader, { verifyAgainst: binding });
    const rebuiltAccess = expect((await rebuilt.check(expectedOwners[0]!, 'owner')).allowed);
    rebuiltAccess.toBe(true);
  } finally {
    for (const child of children) child.kill('SIGKILL');
    await dbs.close();
    await fga.close();
    await nats.close();
  }
}
const orders = Object.values(Order);
it.each(orders)(
  'two server processes coordinate appointment, removal and step-down: %s', coordinates, 120_000);
