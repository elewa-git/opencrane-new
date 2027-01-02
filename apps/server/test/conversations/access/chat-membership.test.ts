import { systemClock } from '@opencrane/event-store-nats-connection/clock';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/nats-broker-fixture';
import { expect, it } from 'vitest';
import { chatMembership } from '@opencrane/conversations-participation/membership';
import { ChatRefused, isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { ParticipationRefused } from '@opencrane/conversations-participation/refusals';
import { ownConversation } from '@opencrane/files-submission/commands';
import { FileRefusal } from '@opencrane/files/refusals';

function recognisesChatRefusals()
{
  const refused = new ChatRefused('No access');
  const ended = new ParticipationRefused('No access');
  const unavailable = new Error('No access');
  const chatRefused = isChatRefused(refused);
  const participationRefused = isChatRefused(ended);
  const serviceRefused = isChatRefused(unavailable);
  expect(chatRefused).toBe(true);
  expect(participationRefused).toBe(true);
  expect(serviceRefused).toBe(false);
}
it('distinguishes refusals from service errors with the same message', recognisesChatRefusals);

function membershipStore(rows: StoredEvent[], failure?: Error) {
  async function* readStream(subject: string) {
    await Promise.resolve();
    if (!subject.startsWith('member-')) return;
    if (failure) throw failure;
    yield* rows;
  }
  const store = { readStream, clock: systemClock } satisfies Pick<EventStore, 'readStream' | 'clock'>;
  return store;
}

async function refusesInitialInactiveMembership() {
  const invited = { sequence: 1,
    event: event('invited', 'member-alice', 'member.invited') };
  const absent = membershipStore([]);
  const pending = membershipStore([invited]);
  expect(await chatMembership(absent, 'test', 'alice')).toBe(false);
  expect(await chatMembership(pending, 'test', 'alice')).toBe(false);
}
it('keeps absent and invited members inactive', refusesInitialInactiveMembership);

async function refusesAnotherMemberId() {
  const joined = { sequence: 1,
    event: event('joined', 'member-alice', 'member.joined') };
  joined.event.data.memberId = 'bob';
  const store = membershipStore([joined]);
  await expect(chatMembership(store, 'test', 'alice'))
    .rejects.toThrow('Membership history changed');
}
it('refuses a member id that differs from its subject', refusesAnotherMemberId);

async function translatesForeignMembership() {
  const joined = { sequence: 1,
    event: { ...event('joined', 'member-alice', 'member.joined'), silo: 'other' } };
  const store = membershipStore([joined]);
  const reading = chatMembership(store, 'test', 'alice');
  await expect(reading).rejects.toBeInstanceOf(ParticipationRefused);
  await expect(reading).rejects.toThrow('Active silo membership required');
}
it('refuses a foreign silo without revealing membership', translatesForeignMembership);

async function translatesMembershipRefusalForFiles() {
  const joined = { sequence: 1,
    event: { ...event('joined', 'member-alice', 'member.joined'), silo: 'other' } };
  const store = membershipStore([joined]);
  const reading = ownConversation(store, 'test', 'chat', 'alice');
  await expect(reading).rejects.toBeInstanceOf(FileRefusal);
  await expect(reading).rejects.toMatchObject({ kind: 'conversation_refused', statusCode: 403 });
}
it('translates a membership refusal into the file refusal', translatesMembershipRefusalForFiles);

async function preservesOtherMembershipErrors() {
  const unavailable = new Error('Member stream unavailable');
  const store = membershipStore([], unavailable);
  const reading = ownConversation(store, 'test', 'chat', 'alice');
  await expect(reading).rejects.toBe(unavailable);
}
it('preserves membership storage errors for file access', preservesOtherMembershipErrors);
