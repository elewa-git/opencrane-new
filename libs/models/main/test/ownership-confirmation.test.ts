import type { EventPayload } from '@opencrane/events-definitions/types';
import { expect, it, vi } from 'vitest';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { ownershipConfirmationHandler } from '@opencrane/people/ownership/confirmation';
import { history } from '@opencrane/event-store/event-history';

async function fixture() {
  const nats = await natsFixture();
  let count = 0;
  async function append(subject: string, type: string, data: EventPayload) {
    const record = { ...event(`confirmation-${++count}`, subject, type), data };
    const expectedSequence = await nats.store.head(subject);
    const command = { event: record, expectedSequence };
    expect((await nats.store.append(command)).status).toBe('appended');
    return record;
  }
  for (const [memberId, role] of [['alice', 'owner'], ['bob', 'member'], ['charlie', 'member']]) {
    const data = { memberId, role, displayName: memberId,
      email: `${memberId}@example.test` };
    await append(`member-${memberId}`, 'member.joined', data);
  }
  const seed = { ownerIds: ['alice'] };
  await append('ownership-test', 'ownership.seeded', seed);
  const appointment = { memberId: 'bob', transferredBy: 'alice', awaitingConfirmation: true };
  const request = await append('ownership-test', 'ownership.transferred', appointment);
  const noSql = { query: unusedQuery };
  function unusedQuery(): Promise<never> {
    throw new Error('Confirmation must not use SQL');
  }
  const handler = ownershipConfirmationHandler(nats.store);
  return { nats, request, handler, noSql };
}

async function removalJustBeforeAppend() {
  const context = await fixture();
  const original = context.nats.store.append.bind(context.nats.store);
  let removed = false;
  async function removeBeforeConfirmation(command: Parameters<typeof original>[0]) {
    removed = true;
    const removal = { ...event('remove-before-confirm', 'member-bob', 'member.removed'),
      data: { memberId: 'bob', removedBy: 'alice' } };
    const expectedSequence = await context.nats.store.head('member-bob');
    const removalCommand = { event: removal, expectedSequence };
    expect((await original(removalCommand)).status).toBe('appended');
    return original(command);
  }
  const spy = vi.spyOn(context.nats.store, 'append').mockImplementationOnce(removeBeforeConfirmation);
  try {
    await expect(context.handler.handle(context.request, context.noSql))
      .rejects.toThrow('Ownership confirmation will retry');
    expect(removed).toBe(true);
    const rows = await history(context.nats.store, 'member-bob', 'test');
    expect(rows.at(-1)?.event.type).toBe('member.removed');
    expect(rows).toHaveLength(2);
  } finally {
    spy.mockRestore();
    await context.nats.close();
  }
}
it('refuses confirmation when removal arrives after the final check and before append',
  removalJustBeforeAppend);

async function ownershipChangeBeforeFinalCheck() {
  const context = await fixture();
  const store = context.nats.store;
  const originalHead = store.head.bind(store);
  const originalAppend = store.append.bind(store);
  const memberRows = await history(store, 'member-bob', 'test');
  const ownershipRows = await history(store, 'ownership-test', 'test');
  const change = { ...event('change-before-final-check', 'ownership-test',
    'ownership.transferred'),
    data: { memberId: 'charlie', transferredBy: 'alice', awaitingConfirmation: true } };
  let ownershipChanged = false;
  async function changeAfterInitialPositionRead(...args: Parameters<typeof originalHead>) {
    const position = await originalHead(...args);
    if (args[0] === 'ownership-test' && !ownershipChanged) {
      // Return the saved position to let the initial comparison pass. Only the
      // final freshness check can see the appointment appended after this read.
      const command = { event: change, expectedSequence: position };
      const result = await originalAppend(command);
      expect(result.status).toBe('appended');
      ownershipChanged = true;
    }
    return position;
  }
  const reader = vi.spyOn(store, 'head').mockImplementation(changeAfterInitialPositionRead);
  const writer = vi.spyOn(store, 'append');
  try {
    await expect(context.handler.handle(context.request, context.noSql))
      .rejects.toThrow('Authority changed');
    expect(ownershipChanged).toBe(true);
    expect(writer).not.toHaveBeenCalled();
    const savedMemberRows = await history(store, 'member-bob', 'test');
    const savedOwnershipRows = await history(store, 'ownership-test', 'test');
    expect(savedMemberRows).toEqual(memberRows);
    const expectedOwnershipEvents = [];
    for (const row of ownershipRows) {
      expectedOwnershipEvents.push(row.event);
    }
    expectedOwnershipEvents.push(change);
    const savedOwnershipEvents = [];
    for (const row of savedOwnershipRows) {
      savedOwnershipEvents.push(row.event);
    }
    expect(savedOwnershipEvents).toEqual(expectedOwnershipEvents);
  } finally {
    reader.mockRestore();
    writer.mockRestore();
    await context.nats.close();
  }
}
it('refuses confirmation before append when ownership changes after the initial position check',
  ownershipChangeBeforeFinalCheck);

async function invalidRequest(kind: 'absent' | 'successor' | 'owner') {
  const context = await fixture();
  const request = { ...context.request };
  if (kind === 'absent') {
    request.id = 'absent-request';
  } else {
    const memberId = kind === 'successor' ? 'charlie' : 'bob';
    const transferredBy = kind === 'owner' ? 'charlie' : 'alice';
    request.data = { memberId, transferredBy, awaitingConfirmation: true };
  }
  const writer = vi.spyOn(context.nats.store, 'append');
  try {
    await expect(context.handler.handle(request, context.noSql))
      .rejects.toThrow('Confirmation requires a saved appointment');
    expect(writer).not.toHaveBeenCalled();
  } finally {
    writer.mockRestore();
    await context.nats.close();
  }
}
it.each(['absent', 'successor', 'owner'] as const)(
  'refuses an appointment with an %s request or mismatched person', invalidRequest);
