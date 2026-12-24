import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { createStore, memberAuthorisation, rebuildMembers } from '@opencrane/authz';
import { databases, openfga } from '@opencrane/authz/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { currentMembership, currentOwnershipMembership,
  seedOwnership } from '@opencrane/people';
import { history } from '@opencrane/event-store';
import { createLogger } from '@opencrane/observability';
import { members, pgDb, ProjectionRunner, readEvents } from '@opencrane/projections';

async function call(child: ChildProcess, operation: string, input?: unknown) {
  const reply = once(child, 'message');
  child.send({ operation, input });
  const result: unknown = (await reply)[0];
  return result;
}
async function coordinates(order: 'removal_first' | 'confirmation_first' | 'role_first' | 'role_last') {
  const nats = await natsFixture();
  const fga = await openfga();
  const dbs = await databases();
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding, nats.store);
  const db = pgDb(dbs.queue);
  const logger = createLogger('ownership-coordination', { level: 'silent' });
  const runner = new ProjectionRunner(db, nats.reader, logger);
  const children: ChildProcess[] = [];
  async function start() {
    const env = { ...process.env, ...nats.env(), TEST_BINDING: JSON.stringify(binding),
      TEST_DATABASE: String(dbs.queue.options.connectionString),
      TEST_DISPATCHER: JSON.stringify(nats.env('dispatcher')) };
    const child = fork(new URL('./support/ownership-process.ts', import.meta.url), [], { env });
    children.push(child);
    await once(child, 'message');
    return child;
  }
  async function append(subject: string, type: string, data: EventPayload) {
    const record = { ...event(`${type}-${subject}`, subject, type), data };
    const expectedSequence = await nats.store.head(subject);
    expect((await nats.store.append({ event: record, expectedSequence })).status).toBe('appended');
    return record;
  }
  async function project() {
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
      await append(`member-${memberId}`, 'member.joined', {
        memberId, role, displayName: memberId, email: `${memberId}@example.test`,
      });
    }
    await seedOwnership(nats.store, 'test');
    await project();
    let first = await start();
    const second = await start();
    const removed = { ...event('remove-bob', 'member-bob', 'member.removed'),
      data: { memberId: 'bob', removedBy: 'alice' } };
    expect(await call(second, 'prepare_removal', removed)).toEqual({ result: 'prepared' });
    const appointment = { action: 'transfer', successorId: 'bob', commandId: 'appoint-bob',
      expectedSequence: await nats.store.head('ownership-test') };
    expect(await call(first, 'command', appointment)).toMatchObject({ result: { status: 'appended' } });
    expect((await currentMembership(nats.store, 'test', 'bob')).role).toBe('member');
    await project();
    expect((await auth.check('bob', 'owner')).allowed).toBe(false);
    const stepDown = { action: 'step_down', commandId: 'down-alice',
      expectedSequence: await nats.store.head('ownership-test') };
    expect(await call(first, 'command', stepDown)).toEqual({ error: 'last_owner' });
    const rows = await history(nats.reader, 'ownership-test', 'test');
    const request = rows.at(-1)!.event;
    first.kill('SIGKILL');
    await once(first, 'exit');
    first = await start();
    const roleData = { memberId: 'bob', previousRole: 'member', newRole: 'admin', changedBy: 'alice' };
    if (order === 'role_first') {
      await append('member-bob', 'member.role_changed', roleData);
    }
    if (order === 'removal_first') {
      expect(await call(second, 'remove')).toMatchObject({ result: { status: 'appended' } });
      await call(first, 'confirm', request);
      expect(await call(first, 'command', stepDown)).toEqual({ error: 'last_owner' });
    } else {
      expect(await call(first, 'lost_confirmation', request)).toEqual({ result: 'confirmed' });
      expect(await call(second, 'remove')).toMatchObject({ result: { status: 'conflict' } });
      if (order === 'role_last') {
        const role = await append('member-bob', 'member.role_changed', roleData);
        await auth.handler.handle(role, db);
      }
      await project();
      expect((await auth.check('bob', 'owner')).allowed).toBe(true);
      expect(await call(first, 'command', stepDown)).toMatchObject({ result: { status: 'appended' } });
      expect(await call(second, 'remove')).toMatchObject({ result: { status: 'conflict' } });
    }
    await call(first, 'confirm', request);
    const memberRows = await history(nats.reader, 'member-bob', 'test');
    function isConfirmation(row: (typeof memberRows)[number]) {
      return row.event.type === 'member.ownership_confirmed';
    }
    expect(memberRows.filter(isConfirmation)).toHaveLength(order === 'removal_first' ? 0 : 1);
    await project();
    const expectedOwners = order === 'removal_first' ? ['alice'] : ['bob'];
    const ownership = await currentOwnershipMembership(nats.store, 'test', 'alice');
    expect([...ownership.owners]).toEqual(expectedOwners);
    const before = await db.query('SELECT * FROM members ORDER BY member_id');
    await runner.rebuild(members);
    expect((await db.query('SELECT * FROM members ORDER BY member_id')).rows).toEqual(before.rows);
    const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader, { verifyAgainst: binding });
    expect((await rebuilt.check(expectedOwners[0]!, 'owner')).allowed).toBe(true);
  } finally {
    for (const child of children) child.kill('SIGKILL');
    await dbs.close();
    await fga.close();
    await nats.close();
  }
}
it.each(['removal_first', 'confirmation_first', 'role_first', 'role_last'] as const)(
  'two server processes coordinate appointment, removal and step-down: %s', coordinates, 120_000);
