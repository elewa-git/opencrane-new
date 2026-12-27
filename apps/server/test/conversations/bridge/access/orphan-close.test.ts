import { expect, it, vi } from 'vitest';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import { conversations } from '@opencrane/projections-conversations-feed';
import { history } from '@opencrane/event-store/event-history';
import * as models from '@opencrane/people-access/member-authority';
import { directFixture } from '../../../support/conversations/sessions/direct-fixture.ts';

type Fixture = Awaited<ReturnType<typeof directFixture>>;

function close(fixture: Fixture, memberId: string, id = 'orphan-close') {
  const request = { method: 'POST' as const, url: '/api/conversations/direct/close',
    headers: fixture.headers(memberId), payload: { id } };
  return fixture.app.inject(request);
}

async function removeCreator(fixture: Fixture) {
  const data = { memberId: 'alice', removedBy: 'carol' };
  await fixture.append('member-alice', 'member.removed', data, false);
}

async function orphanClose(role: string) {
  const fixture = await directFixture();
  try {
    await fixture.create('group');
    if (role === 'admin') {
      const data = { memberId: 'carol', previousRole: 'owner', newRole: 'admin', changedBy: 'alice' };
      await fixture.append('member-carol', 'member.role_changed', data);
    }
    expect((await close(fixture, 'carol')).statusCode).toBe(403);
    await removeCreator(fixture);
    expect((await close(fixture, 'bob')).statusCode).toBe(403);
    const response = await close(fixture, 'carol');
    expect(response.statusCode).toBe(200);
    expect(Object.keys(response.json<Record<string, unknown>>()).sort()).toEqual(['sequence', 'status']);
    expect((await close(fixture, 'carol')).json()).toEqual(response.json());
    const content = await fixture.app.inject({ url: '/api/conversations/direct/messages',
      headers: fixture.headers('carol') });
    expect(content.statusCode).toBe(403);
    const list = await fixture.app.inject({ url: '/api/conversations',
      headers: fixture.headers('carol') });
    expect(chatListSchema.parse(list.json()).rows).toHaveLength(0);
    const saved = await history(fixture.nats.store, 'conversation-direct', 'test');
    const closes = saved.filter(isClose);
    expect(closes).toHaveLength(1);
    expect(closes[0]?.event.data).toEqual({ conversationId: 'direct', closedBy: 'carol' });
  } finally {
    await fixture.close();
  }
}

function isClose(row: Awaited<ReturnType<typeof history>>[number]) {
  return row.event.type === 'conversation.closed';
}

it.each(['owner', 'admin'])('lets an %s close an orphan group without content access',
  orphanClose, 120_000);

async function participantAdminClose() {
  const fixture = await directFixture();
  try {
    await fixture.create('group');
    const data = { memberId: 'bob', previousRole: 'member', newRole: 'admin', changedBy: 'carol' };
    await fixture.append('member-bob', 'member.role_changed', data);
    await removeCreator(fixture);
    await fixture.runner.run(conversations);
    const response = await fixture.app.inject({ url: '/api/conversations',
      headers: fixture.headers('bob') });
    expect(chatListSchema.parse(response.json()).rows[0]?.canClose).toBe(true);
    expect((await close(fixture, 'bob')).statusCode).toBe(200);
  } finally {
    await fixture.close();
  }
}
it('offers the existing close review to an authorised Admin participant',
  participantAdminClose, 120_000);

async function refusesOtherModes(mode: string) {
  const fixture = await directFixture();
  try {
    if (mode === 'agent_session') {
      const data = { conversationId: 'direct', mode, createdBy: 'alice',
        assistantId: 'assistant' };
      await fixture.append('conversation-direct', 'conversation.created', data);
    } else {
      await fixture.create(mode);
    }
    await removeCreator(fixture);
    expect((await close(fixture, 'carol')).statusCode).toBe(403);
    const unknown = { method: 'POST' as const, url: '/api/conversations/missing/close',
      headers: fixture.headers('carol'), payload: { id: 'missing-close' } };
    expect((await fixture.app.inject(unknown)).statusCode).toBe(403);
  } finally {
    await fixture.close();
  }
}
it.each(['direct', 'agent_session'])('refuses an Admin bypass for %s and missing chats',
  refusesOtherModes, 120_000);

async function savedDemotionRefuses() {
  const fixture = await directFixture();
  try {
    await fixture.create('group');
    await removeCreator(fixture);
    const data = { memberId: 'carol', previousRole: 'owner', newRole: 'member', changedBy: 'alice' };
    await fixture.append('member-carol', 'member.role_changed', data, false);
    expect((await close(fixture, 'carol')).statusCode).toBe(403);
  } finally {
    await fixture.close();
  }
}
it('refuses a saved demotion before permissions catch up', savedDemotionRefuses, 120_000);

async function membershipRace(target: string) {
  const fixture = await directFixture();
  try {
    await fixture.create('group');
    await removeCreator(fixture);
    const originalHead = fixture.nats.store.head.bind(fixture.nats.store);
    let creatorReads = 0;
    async function changeBeforeConfirmation(subject?: string, deadline?: number) {
      if (subject === 'member-alice') {
        creatorReads++;
        if (creatorReads === 2) {
          if (target === 'creator') {
            const data = { memberId: 'alice', role: 'member', displayName: 'Alice',
              email: 'alice@example.test' };
            await fixture.append('member-alice', 'member.joined', data, false);
          } else {
            const data = { memberId: 'carol', removedBy: 'alice' };
            await fixture.append('member-carol', 'member.removed', data, false);
          }
        }
      }
      return originalHead(subject, deadline);
    }
    vi.spyOn(fixture.nats.store, 'head').mockImplementation(changeBeforeConfirmation);
    const response = await close(fixture, 'carol');
    expect([403, 409]).toContain(response.statusCode);
    const saved = await history(fixture.nats.store, 'conversation-direct', 'test');
    expect(saved.filter(isClose)).toHaveLength(0);
  } finally {
    vi.restoreAllMocks();
    await fixture.close();
  }
}
it.each(['creator', 'caller'])('refuses a %s membership change during close',
  membershipRace, 120_000);

async function participantCannotClose(activeCreator: boolean) {
  const fixture = await directFixture();
  try {
    await fixture.create('group');
    if (activeCreator) {
      const data = { memberId: 'bob', previousRole: 'member', newRole: 'admin',
        changedBy: 'carol' };
      await fixture.append('member-bob', 'member.role_changed', data);
    } else {
      await removeCreator(fixture);
    }
    await fixture.runner.run(conversations);
    const request = { url: '/api/conversations', headers: fixture.headers('bob') };
    const response = await fixture.app.inject(request);
    expect(response.statusCode).toBe(200);
    const body = chatListSchema.parse(response.json());
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]?.conversationId).toBe('direct');
    expect(body.rows[0]?.canClose).toBe(false);
  } finally {
    await fixture.close();
  }
}
it('does not offer an Admin Close while the creator is active',
  participantCannotClose.bind(undefined, true), 120_000);
it('does not offer an ordinary participant Close after creator removal',
  participantCannotClose.bind(undefined, false), 120_000);

async function creatorRejoinsBeforeSnapshot() {
  const fixture = await directFixture();
  try {
    await fixture.create('group');
    await removeCreator(fixture);
    const originalHead = fixture.nats.store.head.bind(fixture.nats.store);
    let rejoined = false;
    async function rejoinAtSnapshot(subject?: string, deadline?: number) {
      // Rejoin after the inactive membership read, before the short check takes its snapshot.
      if (subject === undefined && !rejoined) {
        rejoined = true;
        const data = { memberId: 'alice', role: 'member', displayName: 'Alice',
          email: 'alice@example.test' };
        await fixture.append('member-alice', 'member.joined', data, false);
      }
      return originalHead(subject, deadline);
    }
    const headSpy = vi.spyOn(fixture.nats.store, 'head');
    headSpy.mockImplementation(rejoinAtSnapshot);
    const response = await close(fixture, 'carol');
    expect(rejoined).toBe(true);
    expect(response.statusCode).toBe(403);
    const saved = await history(fixture.nats.store, 'conversation-direct', 'test');
    const closes = saved.filter(isClose);
    expect(closes).toHaveLength(0);
  } finally {
    vi.restoreAllMocks();
    await fixture.close();
  }
}
it('refuses a creator rejoining before the authority snapshot',
  creatorRejoinsBeforeSnapshot, 120_000);

async function creatorRejoinsAfterActiveMember() {
  const fixture = await directFixture();
  try {
    await fixture.create('group');
    await removeCreator(fixture);
    const originalActiveMember = models.activeMember;
    let rejoined = false;
    async function rejoinAfterMemberCheck(...args: Parameters<typeof models.activeMember>) {
      await originalActiveMember(...args);
      // Change access after activeMember has finished its own final check.
      rejoined = true;
      const data = { memberId: 'alice', role: 'member', displayName: 'Alice',
        email: 'alice@example.test' };
      await fixture.append('member-alice', 'member.joined', data, false);
    }
    const activeMemberSpy = vi.spyOn(models, 'activeMember');
    activeMemberSpy.mockImplementation(rejoinAfterMemberCheck);
    const response = await close(fixture, 'carol');
    expect(rejoined).toBe(true);
    expect(response.statusCode).toBe(409);
    const saved = await history(fixture.nats.store, 'conversation-direct', 'test');
    const closes = saved.filter(isClose);
    expect(closes).toHaveLength(0);
  } finally {
    vi.restoreAllMocks();
    await fixture.close();
  }
}
it('refuses a creator rejoining after activeMember finishes',
  creatorRejoinsAfterActiveMember, 120_000);
