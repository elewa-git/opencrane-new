import { expect, it } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { systemClock } from '@opencrane/event-store-nats-connection/clock';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/nats-broker-fixture';
import { currentAdmission, currentMembership, ownershipSubject } from '@opencrane/people-ownership/state';

const member = 'member-bob';
const ownership = ownershipSubject('test');

function fixture() {
  const rows: StoredEvent[] = [];
  const starts: [string, number][] = [];
  function add(type: string, data: EventPayload) {
    const subject = type.startsWith('ownership.') ? ownership : member;
    const sequence = rows.length + 1;
    const saved = event('event-' + sequence, subject, type);
    rows.push({ sequence, event: { ...saved, data } });
    return saved.id;
  }
  async function* readStream(subject: string, from = 1) {
    starts.push([subject, from]);
    await Promise.resolve();
    for (const row of rows) {
      if (row.sequence >= from && row.event.subject === subject) yield row;
    }
  }
  const store = { clock: systemClock, readStream };
  const admission = add('member.joined', { memberId: 'bob', role: 'member' });
  add('ownership.seeded', { ownerIds: ['alice'] });
  return { store, add, starts, admission };
}

async function compareRoles() {
  const { store, add, admission } = fixture();
  async function check(role: string) {
    const original = await currentMembership(store, 'test', 'bob');
    const current = await currentAdmission(store, 'test', 'bob', performance.now() + 2000);
    expect(current.role).toBe(original.role);
    expect(current.role).toBe(role);
    expect(current.joined?.event.id).toBe(admission);
  }
  await check('member');
  const appointmentId = add('ownership.transferred', {
    memberId: 'bob', transferredBy: 'alice', awaitingConfirmation: true,
  });
  await check('member');
  add('member.ownership_confirmed', { memberId: 'bob', appointmentId });
  await check('owner');
  add('member.role_changed', { memberId: 'bob', newRole: 'member' });
  await check('owner');
  add('ownership.stepped_down', { memberId: 'bob' });
  await check('admin');
  add('member.removed', { memberId: 'bob' });
  await check('');
}

async function readChangesOnly() {
  const { store, add, starts } = fixture();
  for (let index = 0; index < 1500; index++) {
    add('member.role_changed', { memberId: 'bob', newRole: 'member' });
    add('ownership.transferred', { memberId: 'owner-' + index, transferredBy: 'alice' });
  }
  const deadline = performance.now() + 10_000;
  const first = await currentAdmission(store, 'test', 'bob', deadline);
  expect(first.role).toBe('member');
  starts.length = 0;
  const second = await currentAdmission(store, 'test', 'bob', deadline);
  expect(second).toEqual(first);
  expect(starts).toEqual([[member, 3002], [ownership, 3003]]);
  add('member.removed', { memberId: 'bob' });
  const freshId = add('member.joined', { memberId: 'bob', role: 'admin' });
  const changed = await currentAdmission(store, 'test', 'bob', deadline);
  expect(changed.joined?.event.id).toBe(freshId);
  expect(changed.role).toBe('admin');
}

it('preserves the ownership and admission rules as each event arrives', compareRoles);
it('only reads the tail of long histories and returns the latest admission', readChangesOnly);
