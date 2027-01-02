import { afterEach, expect, it, vi } from 'vitest';
import { grantStream } from '@opencrane/authz/members';
import { computerSummary, readComputerControl } from '@opencrane/auth-computers/summary';
import { auditTrail, readAudit } from '@opencrane/projections-audit-history';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import { requestControl } from '@opencrane/computers-control/request';
import { startRequesterWriter, renewRequesterWriter, returnRequesterWriter, requesterWriterSlot }
  from '@opencrane/computers-control/writer';
import { writerProxyInstanceId } from '@opencrane/computers-control-leases/session';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { viewAccess } from '@opencrane/computers-viewing/access';
import { viewFixture } from '../../support/viewing/view-fixture.ts';

let fixture: Awaited<ReturnType<typeof viewFixture>>;
function noDesktop(): Promise<never> {
  return Promise.reject(new Error('No writer is available'));
}
async function cleanup() {
  vi.restoreAllMocks();
  await fixture?.close();
}
afterEach(cleanup);
async function setup() {
  fixture = await viewFixture(noDesktop);
  await fixture.append('conversation-chat', 'message.posted', {
    conversationId: 'chat', authorId: 'alice', authorKind: 'human',
    utterance: 'Saved conversation prose', contentType: 'text',
  });
  await fixture.append(grantStream('shared_desktop', 'desktop'), 'grant.given', {
    resourceType: 'shared_desktop', resourceId: 'desktop', granteeId: 'alice',
    granteeKind: 'member', grantedBy: 'owner',
  }, true);
  await fixture.append('budget-test', 'budget.ceiling_set', {
    scope: 'global', ceilingCents: 20000, dailyCeilingCents: 20000,
    setBy: 'alice', defaultPayingGroupId: 'personal',
  });
  const rows = [];
  for await (const row of fixture.nats.store.readStream('conversation-chat')) rows.push(row);
  const requesterEventId = rows.at(-1)!.event.id;
  const options = { ...fixture, store: fixture.nats.store, silo: 'test' };
  const input = { commandId: 'control-one', conversationId: 'chat', requesterEventId,
    generation: 1 };
  return { options, input };
}
async function keepsIntentAndReplay() {
  const { options, input } = await setup();
  const first = await requestControl(options, 'alice', input);
  expect(first.phase).toBe('requested');
  expect(await requestControl(options, 'alice', input)).toEqual(first);
  await expect(requestControl(options, 'alice', { ...input, commandId: 'second-tab' }))
    .rejects.toThrow('Control conflict');
  const context = { silo: 'test', assistantId: 'assistant', computerId: 'desktop' };
  const start = { conversationId: 'chat', turnId: input.requesterEventId,
    threadId: 'thread', status: 'started' as const };
  await expect(turnCommand(options.store, context, start)).rejects.toThrow('Computer control');
  expect(await viewAccess(options, 'alice', 'chat')).toMatchObject({ computerId: 'desktop' });
  const rebuilt = computerSummary.empty();
  for await (const row of options.store.readStream('computer-assistant')) {
    computerSummary.add(rebuilt, row);
  }
  expect(rebuilt.lifecycle?.event.type).toBe('computer.ready');
  expect(rebuilt.control).toEqual(first);
  await fixture.runner.initialise(auditTrail);
  await fixture.runner.run(auditTrail);
  const audit = await readAudit(fixture.db, 'test');
  function isIntent(row: typeof audit.rows[number]) {
    return row.records[0]?.type === 'takeover.requested';
  }
  const intent = audit.rows.find(isIntent);
  expect(intent?.records[0]).toMatchObject({
    computerId: 'desktop', generation: 1, takeoverId: 'control-one',
    affectedTurnCount: 0,
  });
  expect(typeof intent?.records[0]?.recordedAt).toBe('string');
  await fixture.runner.rebuild(auditTrail);
  expect(await readAudit(fixture.db, 'test')).toEqual(audit);
}
async function rechecksSavedCreationPosition() {
  const { options, input } = await setup();
  const control = await requestControl(options, 'alice', input);
  expect(control.phase).toBe('requested');
  expect(control.requesterId).toBe('alice');
  expect(control.conversationId).toBe('chat');
}
it('rechecks the saved creation position before granting a requester control lease',
  rechecksSavedCreationPosition);
it('keeps one intent, replayable status and audit, and independently authorised viewing',
  keepsIntentAndReplay, 30_000);
async function refusesAnotherRequester() {
  const { options, input } = await setup();
  await fixture.append('participation-chat', 'participant.added', {
    conversationId: 'chat', participantId: 'bob', addedBy: 'alice',
  }, true);
  expect(await readComputerControl(options.store, 'test', 'assistant')).toBeUndefined();
  await expect(requestControl(options, 'bob', input)).rejects.toThrow('Requester only');
  expect(await readComputerControl(options.store, 'test', 'assistant')).toBeUndefined();
}
it('refuses Bob because Alice requested the work, without another control intent',
  refusesAnotherRequester, 30_000);
async function racesIntent(other: 'intent' | 'turn') {
  const { options, input } = await setup();
  await fixture.append('conversation-other', 'conversation.created', {
    conversationId: 'other', assistantId: 'assistant', createdBy: 'alice', mode: 'agent_session',
  }, true);
  const message = await fixture.append('conversation-other', 'message.posted', {
    conversationId: 'other', authorId: 'alice', authorKind: 'human',
    utterance: 'Saved conversation prose', contentType: 'text',
  });
  const append = options.store.append.bind(options.store);
  const both = Promise.withResolvers<void>();
  let arrivals = 0;
  async function appendTogether(command: AppendCommand) {
    arrivals++;
    if (arrivals === 2) both.resolve();
    await both.promise;
    return append(command);
  }
  vi.spyOn(options.store, 'append').mockImplementation(appendTogether);
  const second = { ...input, conversationId: 'other', commandId: 'control-two',
    requesterEventId: message.id };
  const context = { silo: 'test', assistantId: 'assistant', computerId: 'desktop' };
  const turn = { conversationId: 'other', turnId: message.id, threadId: 'other-thread',
    status: 'started' as const };
  const competing = other === 'intent' ? requestControl(options, 'alice', second)
    : turnCommand(options.store, context, turn);
  const results = await Promise.allSettled([requestControl(options, 'alice', input), competing]);
  const fulfilled = results.filter(isFulfilled);
  expect(fulfilled).toHaveLength(1);
  if (other === 'turn') {
    vi.restoreAllMocks();
    const control = await readComputerControl(options.store, 'test', 'assistant');
    if (!control) {
      const retry = { ...input, commandId: 'after-turn' };
      const saved = await requestControl(options, 'alice', retry);
      expect(saved.affectedTurnIds).toEqual([message.id]);
    }
  }
}
function isFulfilled(result: PromiseSettledResult<unknown>) {
  return result.status === 'fulfilled';
}
it.each(['intent', 'turn'] as const)('lets only one append succeed when intent races %s',
  racesIntent, 30_000);
async function refusesRemovedMember(reinvite: boolean) {
  const { options, input } = await setup();
  await fixture.append('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'owner' });
  if (reinvite) {
    await fixture.append('member-alice', 'member.invited', {
      memberId: 'alice', invitationId: 'new-invite', email: 'a@example.test',
      role: 'member', invitedBy: 'owner',
    });
  }
  await expect(requestControl(options, 'alice', input)).rejects.toThrow();
  expect(await readComputerControl(options.store, 'test', 'assistant')).toBeUndefined();
}
it.each([false, true])('refuses saved removal while IAM still allows access, reinvite=%s',
  refusesRemovedMember, 30_000);

async function startedLease() {
  const { options, input } = await setup();
  await requestControl(options, 'alice', input);
  const proof = { assistantId: 'assistant', computerId: 'desktop', generation: 1,
    podUid: 'fixture', takeoverId: input.commandId, affectedTurnIds: [],
    bridgeEpoch: 'bridge', supervisorEpoch: 'supervisor' };
  await fixture.append('computer-assistant', 'takeover.pausing', { ...proof,
    executionProof: 'exited', quietProof: 'unavailable' });
  await fixture.append('computer-assistant', 'takeover.paused', { ...proof,
    quietProof: 'complete' });
  const lease = { ...proof, commandId: 'lease-start', conversationId: 'chat',
    requesterId: 'alice', requesterEventId: input.requesterEventId,
    leaseId: input.commandId, writerSessionId: 'socket',
    proxyInstanceId: writerProxyInstanceId,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    originalExpiresAt: new Date(Date.now() + 120_000).toISOString() };
  const { affectedTurnIds: _affected, bridgeEpoch: _bridge,
    supervisorEpoch: _supervisor, ...command } = lease;
  expect((await startRequesterWriter(options, 'alice', command)).phase).toBe('started');
  return { options, command };
}
async function writerAfterQuietProof(changed: 'member' | 'request') {
  const { options, command } = await startedLease();
  if (changed === 'member') {
    await fixture.append('member-alice', 'member.removed', {
      memberId: 'alice', removedBy: 'owner' });
  } else {
    await fixture.append('conversation-chat', 'message.posted', {
      conversationId: 'chat', authorId: 'alice', authorKind: 'human',
      utterance: 'Saved conversation prose', contentType: 'text',
    });
  }
  const slot = requesterWriterSlot(options, 'alice', command);
  expect(await slot.claim()).toBe(false);
}
it.each(['member', 'request'] as const)(
  'refuses a writer after a newer %s change', writerAfterQuietProof, 30_000);

async function renewAndReturnRequesterLease() {
  const { options, command } = await startedLease();
  const slot = requesterWriterSlot(options, 'alice', command);
  expect(await slot.claim()).toBe(true);
  const renewal = { ...command, commandId: 'renew-command',
    expiresAt: new Date(Date.now() + 90_000).toISOString() };
  expect((await renewRequesterWriter(options, 'alice', renewal)).phase).toBe('renewed');
  const { proxyInstanceId: _proxy, expiresAt: _expiry,
    originalExpiresAt: _original, ...returnFields } = command;
  const returned = { ...returnFields, commandId: 'return-command' };
  expect((await returnRequesterWriter(options, 'alice', returned)).phase).toBe('returning');
  expect(slot.allows(command.leaseId, command.writerSessionId)).toBe(false);
}
it('renews and returns the current requester lease through checked server commands',
  renewAndReturnRequesterLease, 30_000);
