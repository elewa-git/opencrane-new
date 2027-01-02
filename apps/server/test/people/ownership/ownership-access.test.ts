import { expect, it, vi } from 'vitest';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { databases, openfga } from '@opencrane/authz-fixture';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import {
  activeMember, MemberAccessRefused, readActiveMember,
} from '@opencrane/people-access/member-authority';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { history } from '@opencrane/event-store/event-history';
import { pgDb } from '@opencrane/projections-database/postgres';
import { readEvents } from '@opencrane/projections/event-range';
import { roleCommand } from '@opencrane/people/roles';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';

async function fixture() {
  const nats = await natsFixture();
  const fga = await openfga();
  const dbs = await databases();
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding);
  const db = pgDb(dbs.queue);
  let count = 0;
  async function append(subject: string, type: string, data: unknown) {
    const record = { ...event(`access-${++count}`, subject, type), data };
    const expectedSequence = await nats.store.head(subject);
    const command = { event: record, expectedSequence };
    expect((await nats.store.append(command)).status).toBe('appended');
    return record;
  }
  for (const [memberId, role] of [
    ['alice', 'owner'], ['bob', 'member'], ['charlie', 'member'], ['david', 'member'],
  ]) {
    const data = { memberId, role, displayName: memberId,
      email: `${memberId}@example.test` };
    await append(`member-${memberId}`, 'member.joined', data);
  }
  const seed = { ownerIds: ['alice'] };
  await append('ownership-test', 'ownership.seeded', seed);
  for (const memberId of ['bob', 'charlie']) {
    const appointment = { memberId, transferredBy: 'alice', awaitingConfirmation: true };
    const request = await append('ownership-test', 'ownership.transferred', appointment);
    const confirmation = { memberId, appointmentId: request.id };
    await append(`member-${memberId}`, 'member.ownership_confirmed', confirmation);
    const stepDown = { memberId };
    await append('ownership-test', 'ownership.stepped_down', stepDown);
  }
  const group = { teamId: 'group', name: 'Group', createdBy: 'alice' };
  await append('team-group', 'team.created', group);
  const groupMember = { teamId: 'group', memberId: 'charlie', addedBy: 'alice' };
  await append('team-group', 'team.member_added', groupMember);
  const assistant = { assistantId: 'assistant', ownerId: 'group', kind: 'team',
    payingGroupId: 'group' };
  await append('assistant-assistant', 'assistant.created', assistant);
  const conversation = { conversationId: 'chat', createdBy: 'charlie', mode: 'agent_session',
    assistantId: 'assistant', payingGroupId: 'group' };
  await append('conversation-chat', 'conversation.created', conversation);
  const message = { conversationId: 'chat', authorId: 'charlie', authorKind: 'human',
    contentType: 'text', utterance: 'Saved conversation prose' };
  await append('conversation-chat', 'message.posted', message);
  const computer = { assistantId: 'assistant', computerId: 'computer', generation: 1 };
  await append('computer-assistant', 'computer.ready', computer);
  for await (const row of readEvents(nats.reader, 1, await nats.reader.head())) {
    if (auth.handler.eventTypes.includes(row.event.type)) {
      await auth.handler.handle(row.event, db);
    }
  }
  async function close() {
    vi.restoreAllMocks();
    await dbs.close();
    await fga.close();
    await nats.close();
  }
  return { nats, binding, db, append, close };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Operation = 'role' | 'turn';

/** Pin the permission names at the caller while OpenFGA still sees the old role. */
async function checksPermissionDuringPromotion()
{
  const context = await fixture();
  const { binding, nats } = context;
  const store = nats.store;
  try
  {
    await expect(readActiveMember(store, binding, 'alice', 'admin')).resolves.toBe('owner');
    await expect(readActiveMember(store, binding, 'charlie', 'admin')).resolves.toBe('admin');
    await expect(readActiveMember(store, binding, 'david')).resolves.toBe('member');
    const admin = { requiredRole: 'admin' as const };
    await expect(activeMember(store, binding, 'david', admin)).rejects.toThrow(MemberAccessRefused);

    const promotion = {
      memberId: 'david',
      previousRole: 'member',
      newRole: 'admin',
      changedBy: 'alice',
    };
    await context.append('member-david', 'member.role_changed', promotion);
    await expect(readActiveMember(store, binding, 'david', 'admin'))
      .rejects.toThrow(MemberAccessRefused);
    const member = { requiredRole: 'member' as const };
    await expect(activeMember(store, binding, 'david', member)).rejects.toThrow(AuthorityApplying);
  }
  finally
  {
    await context.close();
  }
}
it('keeps member and admin checks distinct while a promotion awaits permission',
  checksPermissionDuringPromotion);

async function membershipKeepsCallerDeadline() {
  const context = await fixture();
  const store = context.nats.store;
  try {
    const subjects = ['member-charlie', 'ownership-test'];
    const fresh = await authorityFence(store, performance.now(), subjects);
    const reads = vi.spyOn(store, 'readStream');
    const authority = { requiredRole: 'admin' as const, fresh };
    await activeMember(store, context.binding, 'charlie', authority);
    expect(reads).toHaveBeenCalled();
    for (const read of reads.mock.calls) {
      expect(read[2]).toBe(fresh.deadline);
    }
  } finally {
    await context.close();
  }
}
it('membership reads keep the caller’s unexpired write deadline', membershipKeepsCallerDeadline);

async function runOperation(context: Fixture, operation: Operation) {
  if (operation === 'role') {
    const input = { commandId: 'change-david', newRole: 'admin',
      expectedSequence: await context.nats.store.head('member-david') };
    function unusedMemberId() {
      return Promise.resolve(undefined);
    }
    const options = { silo: 'test', store: context.nats.store, binding: context.binding,
      db: context.db, feed: { memberId: unusedMemberId } };
    expect(await roleCommand(options, 'charlie', 'david', input))
      .toMatchObject({ status: 'recorded' });
    return;
  }
  const turnContext = { silo: 'test',
    binding: context.binding, assistantId: 'assistant', computerId: 'computer' };
  const messages = await history(context.nats.store, 'conversation-chat', 'test');
  const turnId = messages.at(-1)!.event.id;
  const input = { conversationId: 'chat', turnId, threadId: 'thread',
    status: 'started' as const, executionMode: 'restricted' as const };
  expect(await turnCommand(context.nats.store, turnContext, input))
    .toMatchObject({ requesterId: 'charlie', payingGroupId: 'group' });
}

async function unrelatedFormerSuccessor(operation: Operation) {
  const context = await fixture();
  const originalHead = context.nats.store.head.bind(context.nats.store);
  let changed = false;
  async function changeFormerSuccessor(subject?: string, deadline?: number) {
    if (subject === 'member-charlie' && !changed) {
      changed = true;
      const data = { memberId: 'bob', previousRole: 'admin', newRole: 'member',
        changedBy: 'alice' };
      await context.append('member-bob', 'member.role_changed', data);
    }
    return originalHead(subject, deadline);
  }
  vi.spyOn(context.nats.store, 'head').mockImplementation(changeFormerSuccessor);
  try {
    await runOperation(context, operation);
    expect(changed).toBe(true);
  } finally {
    await context.close();
  }
}
it.each(['role', 'turn'] as const)(
  'former successor activity does not refuse another member’s %s', unrelatedFormerSuccessor,
  120_000);

async function slowConfirmationHistory(operation: Operation) {
  const context = await fixture();
  const read = context.nats.store.readStream.bind(context.nats.store);
  const realNow = performance.now.bind(performance);
  let elapsed = 0;
  let delayedReads = 0;
  function now() {
    return realNow() + elapsed;
  }
  async function* slowOwnership(...args: Parameters<typeof read>) {
    if (args[0] === 'ownership-test') {
      elapsed += 2100;
      delayedReads++;
    }
    yield* read(...args);
  }
  vi.spyOn(performance, 'now').mockImplementation(now);
  vi.spyOn(context.nats.store, 'readStream').mockImplementation(slowOwnership);
  try {
    await runOperation(context, operation);
    expect(delayedReads).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
}
it.each(['role', 'turn'] as const)(
  'slow confirmation history leaves a fresh two-second window for a %s', slowConfirmationHistory,
  120_000);
