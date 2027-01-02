import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { expect, it } from 'vitest';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { modelGrantHandler } from '@opencrane/models-access/grants';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { history } from '@opencrane/event-store/event-history';
import { grantStream } from '@opencrane/authz/members';

const noSql = { query: () => Promise.reject(new Error('Unexpected SQL')) };
async function oldCreationPreservesRevocation(type: string) {
  const nats = await natsFixture();
  try {
    const memberId = type === 'silo.owner_bootstrapped' ? 'bootstrap-owner' : 'alice';
    const trigger: EventEnvelope = event('old-creation', `member-${memberId}`, type);
    let granteeId = memberId;
    let granteeKind = 'member';
    if (type === 'assistant.created') {
      trigger.subject = 'assistant-test';
      trigger.data = { assistantId: 'test', ownerId: memberId, kind: 'personal' };
      granteeId = 'test';
      granteeKind = 'assistant';
    }
    const subject = grantStream('model', 'gpt-6-luna');
    const revoked: EventEnvelope = event('later-revocation', subject, 'grant.revoked');
    revoked.data = { resourceType: 'model', resourceId: 'gpt-6-luna', granteeId,
      granteeKind, revokedBy: 'alice' };
    await nats.seed([trigger, revoked]);
    await modelGrantHandler(nats.store).handle(trigger, noSql);
    expect(await history(nats.store, subject, 'test')).toHaveLength(1);
  } finally {
    await nats.close();
  }
}
it.each(['member.joined', 'silo.owner_bootstrapped', 'assistant.created'])(
  'old %s does not replace a later model revocation', oldCreationPreservesRevocation);

async function removedMemberGetsNoGrant(type: string) {
  const nats = await natsFixture();
  try {
    const memberId = type === 'silo.owner_bootstrapped' ? 'bootstrap-owner' : 'alice';
    const trigger: EventEnvelope = event('old-member', `member-${memberId}`, type);
    await nats.seed([trigger, event('removed-member', trigger.subject, 'member.removed')]);
    await modelGrantHandler(nats.store).handle(trigger, noSql);
    expect(await history(nats.store, 'grant-*', 'test')).toEqual([]);
  } finally {
    await nats.close();
  }
}
it.each(['member.joined', 'silo.owner_bootstrapped'])(
  'old %s does not give models to a removed member', removedMemberGetsNoGrant);

async function removedAssistantOwnerGetsNoGrant() {
  const nats = await natsFixture();
  try {
    const joined = event('assistant-owner-join', 'member-alice', 'member.joined');
    const assistant: EventEnvelope = event('personal-assistant', 'assistant-personal', 'assistant.created');
    assistant.data = { assistantId: 'personal', ownerId: 'alice', kind: 'personal' };
    const removed = event('assistant-owner-removal', 'member-alice', 'member.removed');
    await nats.seed([joined, assistant, removed]);
    const handler = modelGrantHandler(nats.store);
    await handler.handle(assistant, noSql);
    expect(await history(nats.store, 'grant-*', 'test')).toEqual([]);
    await nats.seed([event('assistant-owner-rejoin', 'member-alice', 'member.joined')]);
    await handler.handle(assistant, noSql);
    const grants = await history(nats.store, 'grant-*', 'test');
    expect(grants.length).toBeGreaterThan(0);
    for (const row of grants) {
      expect(row.event.data).toMatchObject({ granteeKind: 'assistant', granteeId: 'personal' });
    }
  } finally {
    await nats.close();
  }
}
it('creates initial personal assistant grants only after its removed owner rejoins',
  removedAssistantOwnerGetsNoGrant);

type MemoryScenario = Awaited<ReturnType<typeof memoryScenario>>;

async function memoryScenario() {
  const nats = await natsFixture();
  const assistantId = personalAssistantId('test', 'alice');
  const joined: EventEnvelope = event('memory-member', 'member-alice', 'member.joined');
  joined.data = { memberId: 'alice', email: 'alice@example.test',
    displayName: 'Alice', role: 'member' };
  const assistant: EventEnvelope = event('memory-assistant',
    `assistant-${assistantId}`, 'assistant.created');
  assistant.data = { assistantId, ownerId: 'alice', kind: 'personal' };
  const completionExample = event('memory-onboarding', 'personal-alice', 'onboarding.completed');
  const completed = { ...completionExample, source: 'opencrane-ops',
    principal: { kind: 'system' as const, id: 'onboarding-completion' },
    data: { ...completionExample.data, memberId: 'alice' } };
  const handler = modelGrantHandler(nats.store);
  const subject = grantStream('memory_read', memoryScopeId('test', 'person', 'alice'));
  await nats.seed([joined]);
  return { nats, assistant, completed, handler, subject, assistantId };
}

async function memoryGrantees(setup: MemoryScenario) {
  const scopeId = memoryScopeId('test', 'person', 'alice');
  const writeSubject = grantStream('memory_write', scopeId);
  const readRows = await history(setup.nats.store, setup.subject, 'test');
  const rows = await history(setup.nats.store, writeSubject, 'test');
  expect(rows).toHaveLength(readRows.length);
  const grantees = [];
  for (const row of rows) grantees.push(row.event.data);
  return grantees;
}

async function laterPersonalAssistant() {
  const setup = await memoryScenario();
  try {
    await setup.nats.seed([setup.completed]);
    await setup.handler.handle(setup.completed, noSql);
    expect(await memoryGrantees(setup)).toMatchObject([
      { granteeKind: 'member', granteeId: 'alice' },
    ]);
    await setup.nats.seed([setup.assistant]);
    await setup.handler.handle(setup.assistant, noSql);
    expect(await memoryGrantees(setup)).toMatchObject([
      { granteeKind: 'member', granteeId: 'alice' },
      { granteeKind: 'assistant', granteeId: setup.assistantId },
    ]);
  } finally {
    await setup.nats.close();
  }
}
it('gives a later personal assistant only its completed owner’s Memory access',
  laterPersonalAssistant);

async function noMemoryBeforeCompletion() {
  const setup = await memoryScenario();
  try {
    await setup.nats.seed([setup.assistant]);
    await setup.handler.handle(setup.assistant, noSql);
    expect(await memoryGrantees(setup)).toEqual([]);
    expect(await history(setup.nats.store, grantStream('mcp_server', 'memory'), 'test'))
      .toEqual([]);
  } finally {
    await setup.nats.close();
  }
}
it('gives no Memory grants to an assistant whose owner has not completed onboarding',
  noMemoryBeforeCompletion);

async function keepsMemoryRefusal(change: string) {
  const setup = await memoryScenario();
  try {
    await setup.nats.seed([setup.assistant, setup.completed]);
    await setup.handler.handle(setup.assistant, noSql);
    await setup.handler.handle(setup.completed, noSql);
    let refusal: EventEnvelope;
    if (change === 'removed') {
      refusal = event('memory-removal', 'member-alice', 'member.removed');
    } else {
      refusal = event('memory-revocation', setup.subject, 'grant.revoked');
      refusal.data = { resourceType: 'memory_read',
        resourceId: memoryScopeId('test', 'person', 'alice'), granteeKind: 'assistant',
        granteeId: setup.assistantId, revokedBy: 'alice' };
    }
    await setup.nats.seed([refusal]);
    const before = await setup.nats.store.head();
    await setup.handler.handle(setup.completed, noSql);
    await setup.handler.handle(setup.assistant, noSql);
    expect(await setup.nats.store.head()).toBe(before);
  } finally {
    await setup.nats.close();
  }
}
it.each(['removed', 'revoked'])(
  'does not restore personal Memory after the member or grant is %s', keepsMemoryRefusal);
