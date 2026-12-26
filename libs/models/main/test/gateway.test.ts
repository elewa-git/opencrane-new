import { strictEqual } from 'node:assert/strict';
import codexFollowUp from './fixtures/codex-0.159.2-follow-up.json' with { type: 'json' };
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { setTimeout as delay } from 'node:timers/promises';

import { readFile, writeFile } from 'node:fs/promises';

import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { rebuildMembers } from '@opencrane/authz/rebuild';
import { grantStream } from '@opencrane/authz/members';
import { until } from '@opencrane/authz/testing';
import { auditTrail, readAudit } from '@opencrane/projections/audit';
import { conversations, readConversation } from '@opencrane/projections/conversations';

import { BudgetActor } from '../src/budgets/actor.ts';
import { budgets } from '../src/budgets/accounting/accounting.ts';
import { ingestUsage } from '../src/admission/gateway.ts';
import { readBudget } from '@opencrane/budgets-pages';
import { totals } from '@opencrane/budgets-replay/totals';
import { costCents, models } from '@opencrane/models-pricing';
import { restartPorts, startTestDecision } from './support/test-decision.ts';
import { envelope } from '@opencrane/event-store/model-event';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';

import { reviewCatalogue, catalogueEvidence, fixture, fga, toolEvidence, waitForModelGrants } from './fixture.ts';

let suiteFixture: Awaited<ReturnType<typeof fixture>>;
beforeAll(async () => {
  suiteFixture = await fixture(0, 0);
  await suiteFixture.slowDecisions();
}, 120_000);
afterAll(async () => {
  await suiteFixture?.close();
});

it('starts a gateway fixture from beforeAll and keeps its slow gateway alive', () => {
  expect(suiteFixture.gatewayHealthy()).toBe(true);
});

async function waitForJwtLogs(f: Awaited<ReturnType<typeof fixture>>, count: number) {
  await until(async () => {
    try {
      const lines = (await readFile(f.options.usageFile, 'utf8')).split('\n').slice(0, -1);
      return lines.filter(line => z.object({ reason: z.literal('jwt_failed') }).safeParse(JSON.parse(line) as unknown).success).length === count;
    } catch (error) {
      if (z.object({ code: z.literal('ENOENT') }).safeParse(error).success) return false;
      throw error;
    }
  });
}

it('admits a normal Sol turn under a four-cent cap with a 2,000-token output bound', async () => {
  const f = await fixture(4, 4, false, 'gpt-6.1-sol');
  try {
    const response = await f.call({}, { input: 'Say OK.', instructions: 'Be brief.'.repeat(450), max_output_tokens: 2000 });
    expect(response.status, response.text).toBe(200);
    expect(f.actor.state.reservations[0]?.amountCents).toBe(0);
    await f.settled();
    expect(f.actor.state.reservations[0]?.settledCents).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it.each([
  { input: 'x'.repeat(271_000), instructions: '', cents: 107 },
  { input: 'x'.repeat(271_000), instructions: 'x'.repeat(1000), cents: 107 },
  { input: 'x'.repeat(300_000), instructions: '', cents: 118 },
])('charges $cents cents at the reported context tier', async ({ input, instructions, cents }) => {
  const f = await fixture(2000, 20000, false, 'gpt-6.1-sol');
  try {
    // The scripted rendered prompt crosses 272k even when the request bytes do not.
    f.usage(input.length + instructions.length + 1500, 0, 2000);
    const reply = await f.call({}, { input, instructions, max_output_tokens: 2000 });
    expect(reply.status, reply.text).toBe(200);
    expect(f.actor.state.reservations[0]?.amountCents).toBe(0);
    await f.settled();
    expect(f.actor.state.reservations[0]?.settledCents).toBe(cents);
  } finally { await f.close(); }
}, 40_000);

it('refuses a request over the transport byte limit before dispatch', async () => {
  const f = await fixture(2000, 20000, false, 'gpt-6.1-sol');
  try {
    const reply = await f.call({}, { input: 'x'.repeat(1_048_577), max_output_tokens: 2000 });
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(f.actor.state.reservations).toHaveLength(0);
    expect(f.received()).toBe(0);
  } finally { await f.close(); }
}, 40_000);

it('admits an authorised call after unrelated audit and chat history grows', async () => {
  const f = await fixture();
  try {
    const before = await f.nats.store.head();
    for (let batch = 0; batch < 50; batch++) await f.nats.seed(Array.from({ length: 100 }, (_, index) => {
      const requestId = randomUUID();
      const event = index % 2 ? envelope('test', `conversation-${requestId}`, 'agent.message_delta', {
        conversationId: requestId, turnId: 'turn-other', messageId: 'message-other',
        utterance: 'Saved conversation prose', contentType: 'text',
      }) : envelope('test', `decision-${requestId}`, 'decision.recorded', {
        requestId, route: 'model', outcome: 'deny', reason: 'approval_required', contextDigest: '0'.repeat(64),
      });
      return event;
    }));
    expect(await f.nats.store.head()).toBe(before + 5000);
    expect((await f.call()).status).toBe(200);
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 60_000);

it('admits Codex tool results with item IDs so uploaded text reaches the model', async () => {
  const f = await fixture(2000, 20000, false, 'gpt-6.1-sol');
  const output = { type: 'function_call_output', id: 'output_read', call_id: 'call_read', output: 'Project code: Willow-47.' };
  try {
    expect((await f.call({}, { input: [
      { type: 'reasoning', id: 'rs_read', summary: [], content: null, encrypted_content: 'opaque-provider-state' },
      { type: 'message', role: 'assistant', phase: 'commentary', content: 'I will read the uploaded text.' },
      { type: 'function_call', id: 'fc_read', call_id: 'call_read', name: 'exec_command', arguments: '{"cmd":"cat /workspace/project.pdf.md"}' }, output,
    ] })).status).toBe(200);
    await f.settled();
    expect(f.received()).toBe(1);
    expect((await f.call({}, { input: [{ ...output, unexpected: true }] })).status).toBe(403);
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 60_000);

it('admits custom tool continuations while refusing unknown fields', async () => {
  const f = await fixture(2000, 20000, false, 'gpt-6.1-sol');
  const call = { type: 'custom_tool_call', id: 'custom_read', status: 'completed', call_id: 'call_read', name: 'exec', input: 'text(await tools.exec_command({cmd: "cat /workspace/project.pdf.md"}))' };
  const output = { type: 'custom_tool_call_output', id: 'output_read', call_id: 'call_read', output: 'Code mode host is disabled.' };
  try {
    expect((await f.call({}, { input: [call, output] })).status).toBe(200);
    await f.settled();
    expect(f.received()).toBe(1);
    for (const item of [call, output]) {
      expect((await f.call({}, { input: [{ ...item, unexpected: true }] })).status).toBe(403);
    }
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 60_000);

it('admits a tool continuation when independent history reads are slow', async () => {
  const f = await fixture();
  const readStream = f.nats.store.readStream.bind(f.nats.store);
  const slow = vi.spyOn(f.nats.store, 'readStream').mockImplementation(async function* (...args) {
    if (['computer-assistant', 'assistant-assistant', 'conversation-conversation'].includes(args[0])) await delay(450);
    yield* readStream(...args);
  });
  try {
    expect((await f.call({}, { input: [{ type: 'function_call_output', call_id: 'read', output: 'Project code: Willow-47.' }] })).status).toBe(200);
    expect(f.received()).toBe(1);
  } finally { slow.mockRestore(); await f.close(); }
}, 40_000);

it('fresh installation grants Phase 2 chat through reactions', async () => {
  const f = await fixture(20000, 20000, false, 'gpt-6.1-sol', false, 'reactions');
  try {
    expect((await f.call()).status).toBe(200);
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it('a new member and assistant receive Phase 2 chat grants after installation', async () => {
  const f = await fixture(20000, 20000, false, 'gpt-6.1-sol', false, 'reactions');
  try {
    await f.append('member-bob', 'member.joined', { memberId: 'bob', email: 'bob@example.test', displayName: 'Bob', role: 'member' });
    await f.append('assistant-bob-assistant', 'assistant.created', { assistantId: 'bob-assistant', ownerId: 'bob', kind: 'personal' });
    await f.append('computer-bob-assistant', 'computer.claimed', { assistantId: 'bob-assistant', computerId: 'bob', tokenId: 'token:bob', generation: 1 });
    await f.append('computer-bob-assistant', 'computer.ready', { assistantId: 'bob-assistant', computerId: 'bob', generation: 1, podUid: 'bob' });
    await f.append('conversation-bob', 'conversation.created', { conversationId: 'bob', assistantId: 'bob-assistant', createdBy: 'bob', mode: 'agent_session' });
    await f.append('computer-bob-assistant', 'computer.turn_started', { assistantId: 'bob-assistant', computerId: 'bob', conversationId: 'bob', turnId: 'bob', threadId: 'bob', requesterId: 'bob', task: 'chat_turn', payingGroupId: 'personal-default' });
    await waitForModelGrants(f.auth, 'bob', 'bob-assistant');
    const headers = {
      authorization: `Bearer ${await f.sign({ ...f.c, computer: 'bob', assistant: 'bob-assistant', jti: 'token:bob' }, 'agentgateway')}`,
      'x-turn-token': (await f.credentials.turn({ assistantId: 'bob-assistant', conversationId: 'bob', turnId: 'bob', requesterId: 'bob', threadId: 'bob', task: 'chat_turn', model: 'gpt-6.1-sol' })).value,
      'session-id': 'bob',
    };
    expect((await f.call(headers)).status).toBe(200);
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it.each(['daily', 'global', 'paying_group', 'assistant'] as const)('charges the full receipt and keeps the %s ceiling after recovery', async scope => {
  const f = await fixture(scope === 'daily' ? 2 : 2000, scope === 'global' ? 2 : 2000, false, 'gpt-6.1-sol');
  try {
    if (scope === 'paying_group' || scope === 'assistant') await f.actor.configure({ scope,
      scopeId: scope === 'paying_group' ? 'personal-default' : 'assistant', ceilingCents: 2, setBy: 'alice' });
    f.usage(300_000, 0, 128);
    expect((await f.call()).status).toBe(200);
    await f.settled();
    const r = f.actor.state.reservations[0]!;
    expect(r).toMatchObject({ amountCents: 0, settledCents: 115 });
    expect((await history(f.nats.store, `security-${r.id}`, 'test'))).toHaveLength(0);
    expect((await f.call()).status).toBe(402);
    expect(f.received()).toBe(1);
    await f.runtime.stop();
    const recovered = new BudgetActor(f.nats.store, 'test', f.actor.now);
    await recovered.start();
    await recovered.settleRecorded(r.id, `${r.id}:effect.observed`);
    await expect(recovered.beginCall(r.call)).rejects.toThrow('spending cap');
    expect(totals(recovered.state, f.actor.now())).toMatchObject({ todayCents: 115, monthCents: 115, reservedCents: 0 });
    expect((await history(f.nats.store, `security-${r.id}`, 'test'))).toHaveLength(0);
  } finally { await f.close(); }
}, 40_000);

it('upgrade then OpenFGA replay restores Phase 2 chat without duplicate grants', async () => {
  const f = await fixture(20000, 20000, false, 'gpt-6.1-sol', false, 'legacy');
  try {
    expect((await f.call()).status).toBe(403);
    await f.append(grantStream('model', 'gpt-6-luna'), 'grant.revoked', {
      resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice', revokedBy: 'alice',
    });
    const migrate = () => promisify(execFile)('npm', ['run', 'migrate:model-grants', '-w', 'apps/ops'], {
      env: { ...process.env, ...f.nats.env('command'), SILO_ID: 'test' }, timeout: 10_000,
    });
    await migrate();
    const head = await f.nats.store.head();
    await migrate();
    expect(await f.nats.store.head()).toBe(head);
    const rebuilt = await rebuildMembers(fga.apiUrl, 'test', f.nats.store);
    Object.assign(f.binding, rebuilt.binding);
    expect((await f.call({ 'x-turn-token': await f.sign({ ...f.t, model: 'gpt-6-luna' }, 'decision-service') },
      { model: 'gpt-6-luna' })).status).toBe(403);
    expect((await f.call()).status).toBe(200);
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it.each([
  { name: 'revocation after a delayed history read exceeds two seconds',
    pauseMs: 2200, revoke: true, expectedStatus: 503 },
  { name: 'revocation during a history read within the freshness budget',
    pauseMs: 20, revoke: true, expectedStatus: 403 },
  { name: 'a history read exceeds the freshness budget without a revocation',
    pauseMs: 2200, revoke: false, expectedStatus: 503 },
])('does not dispatch a running decision: $name', async ({ pauseMs, revoke, expectedStatus }) => {
  const f = await fixture();
  try {
    expect((await f.call()).status).toBe(200); await f.settled();
    await f.slowDecisions();
    let captured!: () => void, resume!: () => void;
    const capturing = new Promise<void>(resolve => { captured = resolve; });
    const resuming = new Promise<void>(resolve => { resume = resolve; });
    const readStream = f.nats.store.readStream.bind(f.nats.store);
    let paused = false;
    const slowHistory = vi.spyOn(f.nats.store, 'readStream').mockImplementation(async function* (...args) {
      if (paused || args[0] !== grantStream('model', 'gpt-6-luna')) { yield* readStream(...args); return; }
      paused = true;
      captured();
      await resuming;
      await delay(pauseMs);
      yield* readStream(...args);
    });
    try {
      // The decision's two-second budget starts with the call, so measure from there.
      const started = performance.now();
      const pending = f.call();
      const captureOrResponse = await Promise.race([
        capturing.then(() => undefined),
        pending,
      ]);
      if (captureOrResponse) {
        throw new Error(`Gateway returned ${captureOrResponse.status} before history was captured`);
      }
      if (revoke) await f.append(grantStream('model', 'gpt-6-luna'), 'grant.revoked', {
        resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice', revokedBy: 'alice',
      });
      resume();
      const response = await pending;
      if (pauseMs > 2000) expect(performance.now() - started).toBeGreaterThan(2000);
      expect(f.received()).toBe(1);
      expect(response.status).toBe(expectedStatus);
      expect(f.actor.state.reservations).toHaveLength(1);
    } finally { resume(); slowHistory.mockRestore(); }
  } finally { await f.close(); }
}, 40_000);

it.each([
  { type: 'agent.command_ran', payload: { commandDigest: 'a'.repeat(64), exitCode: 0 } },
  { type: 'agent.file_changed', payload: { path: 'notes/summary.md', changeType: 'created' } },
  { type: 'agent.reasoning_summarised', payload: { utterance: 'Saved reply' } },
  ...['agent.message_delta', 'agent.message_completed'].map(type => ({ type,
    payload: { messageId: 'message', utterance: 'Saved reply', contentType: 'text' } })),
])('admits a tool continuation when its $type report arrives during admission', async ({ type, payload }) => {
  const f = await fixture();
  const append = f.nats.store.append.bind(f.nats.store);
  const race = vi.spyOn(f.nats.store, 'append').mockImplementation(async command => {
    const result = await append(command);
    if (z.object({ type: z.literal('decision.recorded'), data: z.object({ outcome: z.literal('allow') }) }).safeParse(command.event).success) {
      await f.append('conversation-conversation', type, {
        conversationId: 'conversation', turnId: 'turn', ...payload,
      });
    }
    return result;
  });
  try { expect((await f.call()).status).toBe(200); expect(f.received()).toBe(1); }
  finally { race.mockRestore(); await f.close(); }
}, 40_000);

it.each([
  { type: 'conversation.closed', payload: { conversationId: 'conversation', closedBy: 'alice' } },
  { type: 'participant.removed', payload: { conversationId: 'conversation', participantId: 'alice', removedBy: 'alice' } },
  { type: 'agent.turn_stop_requested', payload: { conversationId: 'conversation', turnId: 'turn', requestedBy: 'alice' } },
])('refuses a continuation when $type arrives beside its command report', async ({ type, payload }) => {
  const f = await fixture();
  const append = f.nats.store.append.bind(f.nats.store);
  const race = vi.spyOn(f.nats.store, 'append').mockImplementation(async command => {
    const result = await append(command);
    if (z.object({ type: z.literal('decision.recorded'), data: z.object({ outcome: z.literal('allow') }) }).safeParse(command.event).success) {
      await f.append('conversation-conversation', 'agent.command_ran', {
        conversationId: 'conversation', turnId: 'turn', commandDigest: 'a'.repeat(64), exitCode: 0,
      });
      const subject = type === 'conversation.closed'
        ? 'participation-conversation' : 'conversation-conversation';
      await f.append(subject, type, payload);
    }
    return result;
  });
  try { expect((await f.call()).status).toBe(503); expect(f.received()).toBe(0); }
  finally { race.mockRestore(); await f.close(); }
}, 40_000);

it('refuses a grant revocation arriving while the command report is read', async () => {
  const f = await fixture();
  const append = f.nats.store.append.bind(f.nats.store);
  const readStream = f.nats.store.readStream.bind(f.nats.store);
  const race = vi.spyOn(f.nats.store, 'append').mockImplementation(async command => {
    const result = await append(command);
    if (z.object({ type: z.literal('decision.recorded'), data: z.object({ outcome: z.literal('allow') }) }).safeParse(command.event).success) {
      await f.append('conversation-conversation', 'agent.command_ran', {
        conversationId: 'conversation', turnId: 'turn', commandDigest: 'a'.repeat(64), exitCode: 0,
      });
    }
    return result;
  });
  const duringRead = vi.spyOn(f.nats.store, 'readStream').mockImplementation(async function* (...args) {
    yield* readStream(...args);
    if (args[0] === 'conversation-conversation' && (args[1] ?? 0) > 1) await f.append(grantStream('model', 'gpt-6-luna'), 'grant.revoked', {
      resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice', revokedBy: 'alice',
    });
  });
  try {
    expect((await f.call()).status).toBe(503);
    expect(f.received(), f.received() === 0 ? undefined : JSON.stringify(f.providerRequests(), null, 2)).toBe(0);
  }
  finally { race.mockRestore(); duringRead.mockRestore(); await f.close(); }
}, 40_000);

type GatewayFixture = Awaited<ReturnType<typeof fixture>>;
type Reservation = BudgetActor['state']['reservations'][number];

const modelResource = 'model';
const memberGrant = 'member';
const decisionRecorded = 'decision.recorded';
const approved = 'allow';
const settlementRecorded = 'budget.settled';
const undispatched = 'not_dispatched';

/** Revoke access just after recording the allow decision, then restore it for another attempt. */
async function revokeAfterAllow(setup: GatewayFixture)
{
  const append = setup.nats.store.append.bind(setup.nats.store);
  const decision = z.object({ type: z.literal(decisionRecorded) });
  const allowed = z.object({ outcome: z.literal(approved) });
  const grant = { resourceType: modelResource, resourceId: 'gpt-6-luna', granteeId: 'alice' } as const;
  const subject = grantStream(grant.resourceType, grant.resourceId);

  async function appendThenRevoke(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    if (typeof command.event === 'object' && command.event !== null && 'type' in command.event &&
        decision.safeParse(command.event).success && 'data' in command.event &&
        allowed.safeParse(command.event.data).success)
    {
      const withdrawal = { ...grant, revokedBy: 'alice' };
      const revoked = await setup.append(subject, 'grant.revoked', withdrawal);
      await setup.auth.handler.handle(revoked, setup.db);
    }
    return result;
  }

  const race = vi.spyOn(setup.nats.store, 'append');
  race.mockImplementation(appendThenRevoke);
  try {
    strictEqual((await setup.call()).status, 503);
  } finally {
    race.mockRestore();
  }
  const restoration = { ...grant, granteeKind: memberGrant, grantedBy: 'alice' } as const;
  const restored = await setup.append(subject, 'grant.given', restoration);
  await setup.auth.handler.handle(restored, setup.db);
}

function isSettled(reservation: Reservation)
{
  return reservation.settledCents !== undefined;
}

async function checkReleasedReservations(setup: GatewayFixture)
{
  strictEqual(setup.received(), 0);
  const entries = await history(setup.nats.store, 'budget-test', 'test');
  const settlements: StoredEvent['event']['data'][] = [];
  for (const entry of entries)
    if (entry.event.type === settlementRecorded)
      settlements.push(entry.event.data);
  const expected: StoredEvent['event']['data'][] = [];
  for (const { id } of setup.actor.state.reservations)
    expected.push({ reservationId: id, permitId: id, settledCents: 0, outcome: undispatched });
  const recorded = expect(settlements);
  recorded.toEqual(expected);
  setup.advance();
  await setup.actor.expire();
  const released = expect.soft(totals(setup.actor.state, setup.actor.now()));
  released.toMatchObject({ reservedCents: 0, todayCents: 0, monthCents: 0 });
  for (const reservation of setup.actor.state.reservations) {
    const effects = expect.soft(await history(setup.nats.store, `effect-${reservation.id}`, 'test'));
    effects.toEqual([]);
  }
}

async function releasesUndispatchedReservations()
{
  const setup = await fixture(50, 50);
  // Expiry crosses both UTC midnight and the month boundary.
  const now = setup.actor.now();
  setup.advance(Date.parse('2026-10-31T23:59:00Z') - now.getTime());
  let replacement: Awaited<ReturnType<typeof startTestDecision>> | undefined;
  try {
    for (let attempt = 0; attempt < 2; attempt++)
      await revokeAfterAllow(setup);
    await checkReleasedReservations(setup);
    await setup.decisionDown();
    const recovered = new BudgetActor(setup.nats.store, 'test', setup.actor.now);
    await recovered.start();
    const ports = restartPorts(setup.options.decisionUrl, setup.budgetUrl);
    replacement = await startTestDecision(recovered, setup.identity, setup.binding, ports);
    await recovered.expire();
    const limits = { dailyCeilingCents: 50, ceilingCents: 50 };
    const restored = expect.soft(totals(recovered.state, recovered.now()));
    restored.toEqual({ reservedCents: 0, todayCents: 0, monthCents: 0, ...limits });
    strictEqual((await setup.call()).status, 200);
    async function allSettled()
    {
      await ingestUsage(recovered, setup.options.usageFile);
      return recovered.state.reservations.every(isSettled);
    }
    await until(allSettled);
    strictEqual(setup.received(), 1);
    const charged = expect(totals(recovered.state, recovered.now()));
    charged.toMatchObject({ reservedCents: 0, todayCents: 1, monthCents: 1, ...limits });
    await setup.runner.rebuild(budgets);
    const replayed = expect(await readBudget(setup.db, 'test'));
    replayed.toEqual(recovered.state);
  } finally {
    await replacement?.close();
    await setup.close();
  }
}

it('releases undispatched reservations when authority is revoked after the allow audit',
  releasesUndispatchedReservations, 40_000);

it('refuses gpt-5.5 for a chat turn before reserving or reaching the provider', async () => {
  const f = await fixture(20000, 20000, false, 'gpt-6.1-sol');
  try {
    expect((await f.call({}, { model: 'gpt-5.5' })).status).toBe(403);
    expect(f.actor.state.reservations).toHaveLength(0);
    expect((await history(f.nats.store, 'budget-test', 'test')).map(r => r.event.type))
      .toEqual(['budget.ceiling_set', 'budget.period_started']);
    expect(f.received()).toBe(0);
    expect((await f.credentials.check(f.headers)).turn).toMatchObject({ task: 'chat_turn', model: 'gpt-6.1-sol' });
    expect((await f.call()).status).toBe(200); await f.settled();
  } finally { await f.close(); }
}, 40_000);
it('settles streamed gateway usage exactly, strips identity, rebuilds PostgreSQL, and rejects invalid calls before the provider', async () => {
  const f = await fixture();
  try {
    expect((await f.call()).status).toBe(200); await f.settled();
    expect(f.actor.state.reservations[0]?.settledCents).toBe(costCents('gpt-6-luna', 1000, 120));
    expect(totals(await readBudget(f.db, 'test')).reservedCents).toBe(0);
    const before = await readBudget(f.db, 'test'); await f.runner.rebuild(budgets); expect(await readBudget(f.db, 'test')).toEqual(before);
    expect(f.providerAuthHash()).toBe(createHash('sha256').update('Bearer stub-only-placeholder').digest('hex'));
    expect(f.providerHeaders()).not.toContain('x-turn-token'); expect(f.providerHeaders()).not.toContain('session-id');
    for (const bad of [{ 'session-id': 'other' }, { 'x-turn-token': 'forged' }, { authorization: 'Bearer forged' },
      { 'x-turn-token': await f.sign(f.t, 'decision-service', -1) }, { authorization: `Bearer ${await f.sign(f.c, 'agentgateway', -1)}` },
      { 'x-turn-token': await f.sign({ ...f.t, silo: 'other' }, 'decision-service') }]) expect((await f.call(bad)).status).toBeGreaterThanOrEqual(400);
    for (const patch of [{ model: 'other' }, { model: 'gpt-5-nano' }, { model: 'gpt-5-mini' }, { max_output_tokens: 0 }, { max_output_tokens: 15 }, { max_output_tokens: 2001 }, { max_output_tokens: null },
      { previous_response_id: 'old' }, { tools: [{ type: 'web_search' }] }, { service_tier: 'priority' }, { n: 2 },
      { input: [{ role: 'user', content: [{ type: 'input_image', image_url: 'https://example.test/a' }] }] }]) {
      expect((await f.call({}, patch)).status).toBe(403);
    }
    expect(f.received()).toBe(1);
    const duplicate = await fetch(`http://127.0.0.1:${f.options.port}/v1/responses`, { method: 'POST', headers: f.headers,
      body: '{"model":"gpt-6.1-sol","model":"gpt-6-luna","input":"OK","max_output_tokens":128,"stream":true}' });
    expect(duplicate.status).toBe(403); expect(f.received()).toBe(1);
    await fga.pause();
    try { expect((await f.call()).status).toBe(503); expect(f.received()).toBe(1); } finally { await fga.resume(); }
    const removed = await f.append('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'owner' });
    await f.db.transaction(tx => f.auth.handler.handle(removed, tx));
    expect((await f.call()).status).toBe(403); expect(f.received()).toBe(1);
    await f.decisionDown(); expect((await f.call()).status).toBe(503); expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);
it('uses lifecycle credentials and refuses expired, pre-resume and pre-loss grants before reserving', async () => {
  const f = await fixture();
  try {
    expect((await f.call()).status).toBe(200); await f.settled();
    const budgetBefore = await history(f.nats.store, 'budget-test', 'test');
    const refused = async (headers = f.headers) => {
      expect((await f.call(headers)).status).toBeGreaterThanOrEqual(400);
      expect(await history(f.nats.store, 'budget-test', 'test')).toEqual(budgetBefore);
      expect(f.received()).toBe(1);
    };
    f.credentialTime(-601);
    await refused(await f.issue());
    f.credentialTime(480); // Unexpired computer, expired turn.
    await refused(await f.issue());
    f.credentialTime(121);
    await f.append('computer-assistant', 'computer.suspended', { assistantId: 'assistant', computerId: 'computer' });
    await refused();
    await f.append('computer-assistant', 'computer.resumed', { assistantId: 'assistant', computerId: 'computer', generation: 1, tokenId: 'token:resumed' });
    await refused();
    await f.append('computer-assistant', 'computer.ready', { assistantId: 'assistant', computerId: 'computer', generation: 1, podUid: 'resumed' });
    const resumed = await f.issue(1, 'token:resumed');
    await refused({ ...resumed, authorization: f.headers.authorization });
    await refused({ ...resumed, 'x-turn-token': f.headers['x-turn-token'] });
    await f.append('computer-assistant', 'computer.lost', { assistantId: 'assistant', computerId: 'computer' });
    await refused(resumed);
    await f.append('computer-assistant', 'computer.claimed', { assistantId: 'assistant', computerId: 'computer', generation: 2, tokenId: 'token:replacement' });
    await refused(resumed);
    await f.append('computer-assistant', 'computer.ready', { assistantId: 'assistant', computerId: 'computer', generation: 2, podUid: 'replacement' });
    const replacement = await f.issue(2, 'token:replacement');
    await refused({ ...replacement, authorization: resumed.authorization });
    await refused({ ...replacement, 'x-turn-token': resumed['x-turn-token'] });
    await refused(await f.issue(1, 'token:replacement'));
    await refused(await f.issue(2, 'token:replacement', 'other-computer'));
    expect((await f.call(replacement)).status).toBe(200);
    expect(f.received()).toBe(2);
  } finally { await f.close(); }
}, 40_000);
it('accepts a re-observed Ready computer after a legacy resume without generation', async () => {
  const f = await fixture();
  try {
    await f.append('computer-assistant', 'computer.suspended', { assistantId: 'assistant', computerId: 'computer' });
    await f.append('computer-assistant', 'computer.resumed', { assistantId: 'assistant', computerId: 'computer', tokenId: 'token:legacy-resume' });
    await f.append('computer-assistant', 'computer.ready', { assistantId: 'assistant', computerId: 'computer', generation: 1, podUid: 'observed' });
    const current = await f.issue(1, 'token:legacy-resume');
    expect((await f.call(current)).status).toBe(200);
    expect((await f.call()).status).toBe(403);
    expect(f.actor.state.reservations).toHaveLength(1);
  } finally { await f.close(); }
}, 40_000);
it.each([{ computerId: 'old-computer', generation: 2 }, { computerId: 'computer', generation: 1 }, { computerId: 'computer' }])(
  'refuses readiness that does not match the current claim: %j', async ready => {
  const f = await fixture();
  try {
    await f.append('computer-assistant', 'computer.claimed', { assistantId: 'assistant', computerId: 'computer', generation: 2, tokenId: 'token:replacement' });
    await f.append('computer-assistant', 'computer.ready', { assistantId: 'assistant', ...ready });
    const headers = { authorization: `Bearer ${await f.sign({ ...f.c, generation: 2, jti: 'token:replacement' }, 'agentgateway')}`,
      'x-turn-token': await f.sign({ ...f.t, computerTokenId: 'token:replacement' }, 'decision-service') };
    expect((await f.call(headers)).status).toBe(403);
    expect((await history(f.nats.store, 'budget-test', 'test')).map(r => r.event.type)).toEqual(['budget.ceiling_set', 'budget.period_started']);
    expect(f.received()).toBe(0);
  } finally { await f.close(); }
}, 40_000);
it.each([[1, 2000], [2000, 1]])('refuses new calls after settling daily %i / monthly %i cents', async (daily, monthly) => {
  const f = await fixture(daily, monthly);
  try {
    await waitForModelGrants(f.auth, 'alice', 'assistant');
    f.usage(110_000, 0, 0);
    expect((await f.call()).status).toBe(200);
    await f.settled();
    for (let i = 0; i < 7; i++) {
      expect((await f.call()).status).toBe(402);
    }
    expect(f.received()).toBe(1);
    const period = daily === 1 ? 'daily' : 'monthly';
    expect((await f.call()).text).toContain(`Silo spending cap reached (${period})`);
    expect(f.actor.state.stops[0]?.reasons).toEqual([
      expect.objectContaining({ scope: 'global', kind: period, reason: 'limit_reached' }),
    ]);
    await f.runner.initialise(conversations); await f.runner.run(conversations);
    const feed = await readConversation(f.db, 'test', 'conversation');
    expect(feed.rows.filter(row => row.type === 'decision.recorded')).toHaveLength(8);
    for (const row of feed.rows.filter(row => row.type === 'decision.recorded')) expect(row.data).toEqual({ turnId: 'turn', reason: 'budget_exhausted' });
    await f.runner.rebuild(conversations);
    expect((await readConversation(f.db, 'test', 'conversation')).rows).toEqual(feed.rows);
  } finally { await f.close(); }
}, 40_000);
it('retains an in-flight reservation across gateway kill and actor recovery, recording uncertainty after timeout', async () => {
  const f = await fixture(25, 200);
  try {
    f.hold(); const call = f.call().catch(() => ({ status: 502 }));
    await until(() => f.received() === 1); await f.restart('SIGKILL'); await call;
    f.advance(); await f.actor.expire();
    const r = f.actor.state.reservations[0]!;
    expect((await history(f.nats.store, `effect-${r.id}`, 'test')).map(r => r.event.type)).toContain('effect.uncertain');
    const recovered = new BudgetActor(f.nats.store, 'test'); await recovered.start();
    expect(totals(recovered.state).reservedCents).toBe(0);
    expect((await f.call()).status).toBe(403); // The old actor cannot append after the replacement's fence.
    await f.runner.rebuild(budgets); expect(totals(await readBudget(f.db, 'test')).reservedCents).toBe(0);
  } finally { await f.close(); }
}, 40_000);
const retiredPriceTable = 'openai-2026-10-02-eur95';
const missingModel = 'unknown-model';
const failedUsage = 'error';
const uncertainEffect = 'effect.uncertain';
const observedEffect = 'effect.observed';
const missingTariff = 'unknown_tariff';

async function saveOldUsage(setup: GatewayFixture)
{
  const pending = [
    { id: randomUUID(), model: 'gpt-5-nano', amountCents: 50, expectedCents: 43 },
    { id: randomUUID(), model: missingModel, amountCents: 100, expectedCents: undefined },
    { id: randomUUID(), model: missingModel, amountCents: 100,
      expectedCents: undefined, outcome: failedUsage },
    { id: randomUUID(), model: 'gpt-5-mini', amountCents: 250, expectedCents: 214 },
  ];
  const lines: string[] = [];
  for (const row of pending) {
    const modelCall = {
      model: row.model, priceTableId: retiredPriceTable, computerId: 'computer',
      assistantId: 'assistant', requesterId: 'alice', conversationId: 'conversation',
      turnId: 'turn', threadId: 'thread', contextDigest: '0'.repeat(64),
    };
    const reservation = { reservationId: row.id, permitId: row.id, amountCents: row.amountCents,
      payingGroupId: 'test', assistantId: 'assistant', modelCall };
    await setup.append('budget-test', 'budget.reserved', reservation);
    const usage = 'outcome' in row ? { id: row.id, outcome: row.outcome } :
      { id: row.id, inputTokens: 1_000_000, outputTokens: 1_000_000 };
    lines.push(JSON.stringify(usage));
  }
  await writeFile(setup.options.usageFile, lines.join('\n') + '\n');
  return pending;
}

type OldUsage = Awaited<ReturnType<typeof saveOldUsage>>[number];

async function checkOldUsage(setup: GatewayFixture, recovered: BudgetActor, row: OldUsage)
{
  function sameReservation(reservation: Reservation)
  {
    return reservation.id === row.id;
  }
  const reservation = recovered.state.reservations.find(sameReservation);
  strictEqual(reservation?.settledCents, row.expectedCents);
  const effects = await history(setup.nats.store, `effect-${row.id}`, 'test');
  strictEqual(effects.length, 1);
  strictEqual(effects[0]?.event.type, row.expectedCents === undefined ? uncertainEffect : observedEffect);
  const details = expect(effects[0]?.event.data);
  if (row.expectedCents === undefined)
    details.toMatchObject({ reason: missingTariff });
  else
    details.toMatchObject({ costCents: row.expectedCents, usage: { priceTableId: retiredPriceTable } });
}

async function recoversOldTariffUsage()
{
  const setup = await fixture(20000, 20000, false, 'gpt-6.1-sol');
  let replacement: Awaited<ReturnType<typeof startTestDecision>> | undefined;
  try {
    const pending = await saveOldUsage(setup);
    await setup.decisionDown();
    const recovered = new BudgetActor(setup.nats.store, 'test');
    await recovered.start();
    const ports = restartPorts(setup.options.decisionUrl, setup.budgetUrl);
    replacement = await startTestDecision(recovered, setup.identity, setup.binding, ports);
    await ingestUsage(recovered, setup.options.usageFile);
    function knownChargesSettled()
    {
      for (const reservation of recovered.state.reservations)
        if (reservation.call.model !== missingModel && !isSettled(reservation))
          return false;
      return true;
    }
    await until(knownChargesSettled);
    for (const row of pending)
      await checkOldUsage(setup, recovered, row);
    strictEqual(totals(recovered.state).reservedCents, 0);
    for (const model of ['gpt-5-nano', 'gpt-5-mini']) {
      const token = await setup.sign({ ...setup.t, model }, 'decision-service');
      strictEqual((await setup.call({ 'x-turn-token': token }, { model })).status, 403);
    }
    strictEqual((await setup.call()).status, 200);
    async function latestSettled()
    {
      await ingestUsage(recovered, setup.options.usageFile);
      return recovered.state.reservations.at(-1)?.settledCents !== undefined;
    }
    await until(latestSettled);
    strictEqual(recovered.state.reservations.at(-1)?.settledCents, 1);
    const charged = expect(totals(recovered.state));
    charged.toMatchObject({ reservedCents: 0, todayCents: 257 });
    strictEqual(setup.received(), 1);
    await setup.runner.rebuild(budgets);
    const replayed = expect(await readBudget(setup.db, 'test'));
    replayed.toEqual(recovered.state);
  } finally {
    await replacement?.close();
    await setup.close();
  }
}

it('recovers old-tariff usage after an upgrade and continues past an unknown model',
  recoversOldTariffUsage, 40_000);
it('keeps the configured zero-ceiling stop when decision audits fail and callers retry', async () => {
  const f = await fixture(0, 0);
  const append = f.nats.store.append.bind(f.nats.store);
  const fault = vi.spyOn(f.nats.store, 'append').mockImplementation(command => {
    if (typeof command.event === 'object' && command.event !== null && 'type' in command.event && z.object({ type: z.literal('decision.recorded') }).safeParse(command.event).success) {
      return Promise.resolve({ status: 'unavailable', cause: new Error('Scripted decision audit outage') });
    }
    return append(command);
  });
  try {
    expect((await f.call()).status).toBe(503);
    expect((await f.call()).status).toBe(503);
    expect((await history(f.nats.store, 'budget-test', 'test')).map(r => r.event.type))
      .toEqual(['budget.ceiling_set', 'budget.period_started', 'budget.exhausted']);
    expect(f.actor.state.stops).toHaveLength(1);
    expect(f.actor.state.stoppedWork).toEqual([{ conversationId: 'conversation',
      turnId: 'turn', stopId: f.actor.state.stops[0]!.id }]);
    expect(await history(f.nats.store, 'security-test', 'test')).toEqual([]);
    expect(f.received()).toBe(0);
  } finally { fault.mockRestore(); await f.close(); }
}, 40_000);
it('does not duplicate exhaustion after its append succeeds but the acknowledgement is lost', async () => {
  const f = await fixture(1, 1);
  try {
    f.usage(110_000, 0, 0);
    expect((await f.call()).status).toBe(200);
    await f.settled();
    const append = f.nats.store.append.bind(f.nats.store);
    const fault = vi.spyOn(f.nats.store, 'append').mockImplementation(async command => {
      const result = await append(command);
      if (typeof command.event === 'object' && command.event !== null && 'type' in command.event && command.event.type === 'budget.exhausted') {
        return { status: 'unavailable', cause: new Error('Scripted lost acknowledgement') };
      }
      return result;
    });
    try { expect((await f.call()).status).toBe(503); } finally { fault.mockRestore(); }
    expect((await f.call()).status).toBe(402); // Recovery retains the saved spending cap.
    const recovered = new BudgetActor(f.nats.store, 'test'); await recovered.start();
    await expect(recovered.beginCall(f.actor.state.reservations[0]!.call)).rejects.toThrow('spending cap');
    expect((await history(f.nats.store, 'budget-test', 'test')).map(r => r.event.type))
      .toEqual(['budget.ceiling_set', 'budget.period_started', 'budget.reserved',
        'budget.call_dispatch_admitted', 'budget.settled', 'budget.exhausted', 'budget.period_started']);
    expect(await history(f.nats.store, 'security-test', 'test')).toEqual([]);
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);
it('settles once despite an unavailable security log and repeated delivery', async () => {
  const f = await fixture(2, 2, false, 'gpt-6.1-sol');
  try {
    await f.runtime.stop();
    f.usage(300_000, 0, 128);
    expect((await f.call()).status).toBe(200);
    const r = f.actor.state.reservations[0]!;
    const eventId = `${r.id}:effect.observed`;
    await until(async () => { await ingestUsage(f.actor, f.options.usageFile); return (await history(f.nats.store, `effect-${r.id}`, 'test')).length === 1; });
    const append = f.nats.store.append.bind(f.nats.store);
    const outage = vi.spyOn(f.nats.store, 'append').mockImplementation(command =>
      z.object({ type: z.literal('security.alert_raised') }).safeParse(command.event).success ? Promise.resolve({ status: 'unavailable', cause: new Error('Alert unavailable') }) : append(command));
    try {
      await f.actor.settleRecorded(r.id, eventId);
      expect(totals(f.actor.state, f.actor.now())).toMatchObject({ todayCents: 115, monthCents: 115, reservedCents: 0 });
      expect((await f.call()).status).toBe(402);
    } finally { outage.mockRestore(); }
    const recovered = new BudgetActor(f.nats.store, 'test', f.actor.now);
    await recovered.start();
    await recovered.settleRecorded(r.id, eventId);
    await recovered.settleRecorded(r.id, eventId);
    await expect(recovered.beginCall(r.call)).rejects.toThrow('spending cap');
    expect((await history(f.nats.store, 'budget-test', 'test')).filter(row => row.event.type === 'budget.settled')).toHaveLength(1);
    expect((await history(f.nats.store, `security-${r.id}`, 'test'))).toHaveLength(0);
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it('leaves money reserved on settlement failure and retries the recorded effect idempotently', async () => {
  const f = await fixture();
  try {
    await f.runtime.stop(); expect((await f.call()).status).toBe(200);
    await until(async () => { await ingestUsage(f.actor, f.options.usageFile); return (await history(f.nats.store, `effect-${f.actor.state.reservations[0]!.id}`, 'test')).length > 0; });
    expect(totals(f.actor.state).reservedCents).toBe(0);
    const r = f.actor.state.reservations[0]!;
    await expect(f.actor.settleRecorded(r.id, randomUUID())).rejects.toThrow('Effect not recorded');
    const effect = (await history(f.nats.store, `effect-${r.id}`, 'test'))[0]!.event;
    const replacement = new BudgetActor(f.nats.store, 'test'); await replacement.start();
    await expect(f.actor.settle(effect)).rejects.toThrow('lost its fence');
    expect(totals(f.actor.state).reservedCents).toBe(0);
    await replacement.settle(effect); await replacement.settle(effect);
    expect(totals(replacement.state).reservedCents).toBe(0);
    expect((await history(f.nats.store, 'budget-test', 'test')).filter(r => r.event.type === 'budget.settled')).toHaveLength(1);
  } finally { await f.close(); }
}, 40_000);
it.each([400, 401, 404, 429, 500])('releases an observed provider %i rejection without usage or consuming the cap', async status => {
  const f = await fixture(1, 1);
  try {
    f.reject(status);
    const reply = await f.call();
    expect(reply.status, reply.text).toBe(status);
    await f.settled();
    const r = f.actor.state.reservations[0]!;
    expect((await history(f.nats.store, `effect-${r.id}`, 'test')).map(r => ({ type: r.event.type, data: r.event.data })))
      .toEqual([{ type: 'effect.observed', data: { permitId: r.id, computerId: 'computer', tool: 'gpt-6-luna', destination: 'openai', costCents: 0, outcome: 'error' } }]);
    expect(totals(f.actor.state)).toMatchObject({ reservedCents: 0, todayCents: 0, monthCents: 0 });
    await f.actor.settleRecorded(r.id, `${r.id}:effect.observed`);
    expect((await history(f.nats.store, 'budget-test', 'test')).filter(r => r.event.type === 'budget.settled')).toHaveLength(1);
    f.reject(0); expect((await f.call()).status).toBe(200); await f.settled();
  } finally { await f.close(); }
}, 40_000);
it.each([408, 504, -1])('retains the reservation for an ambiguous provider outcome %i', async status => {
  const f = await fixture(1, 1);
  try {
    f.reject(status); expect((await f.call()).status).toBeGreaterThanOrEqual(400);
    await f.restart(); // Drain the gateway log writer before inspecting its observations.
    await ingestUsage(f.actor, f.options.usageFile);
    f.advance(); await f.actor.expire();
    const r = f.actor.state.reservations[0]!;
    expect((await history(f.nats.store, `effect-${r.id}`, 'test')).map(r => r.event.type)).toEqual(['effect.uncertain']);
    expect(totals(f.actor.state).reservedCents).toBe(0);
  } finally { await f.close(); }
}, 40_000);
it('rolls UTC periods without forgetting outstanding reservations', async () => {
  const f = await fixture(25, 250);
  try {
    expect((await f.call()).status).toBe(200); await f.settled();
    f.advance(32 * 86400_000);
    expect(totals(f.actor.state, f.actor.now())).toMatchObject({ todayCents: 0, monthCents: 0 });
    const call = f.actor.state.reservations[0]!.call;
    await f.actor.beginCall(call); f.advance(32 * 86400_000);
    expect(totals(f.actor.state, f.actor.now()).reservedCents).toBe(0);
    await expect(f.actor.beginCall(call)).resolves.toBeTypeOf('string');
    await f.runner.rebuild(budgets); expect(await readBudget(f.db, 'test')).toEqual(f.actor.state);
  } finally { await f.close(); }
}, 40_000);
it.runIf(process.env['MODELS_REAL_CALL'] === '1')('makes exactly three approved real OpenAI calls and records only tokens and cents', async () => {
  if (existsSync('.tools/models-real-attempts.json')) throw new Error('Paid calls already attempted; do not rerun');
  const f = await fixture(20000, 20000, true);
  const receipts: { model: string; status?: number }[] = [];
  try {
    for (const model of ['gpt-6-luna', 'gpt-6.1-sol', 'gpt-6-astra']) {
      // Record before sending; an interrupted attempt must never be silently retried.
      receipts.push({ model });
      await writeFile('.tools/models-real-attempts.json', JSON.stringify(receipts, null, 2));
      const reply = await f.call({ 'x-turn-token': await f.sign({ ...f.t, model }, 'decision-service') }, { model, max_output_tokens: 16, reasoning: { effort: 'low' }, service_tier: 'default' });
      receipts.at(-1)!.status = reply.status;
      await writeFile('.tools/models-real-attempts.json', JSON.stringify(receipts, null, 2));
      expect(reply.status).toBe(200);
      const finalSchema = z.object({ type: z.enum(['response.completed', 'response.incomplete']), response: z.object({
        model: z.string(), usage: z.object({ input_tokens: z.number(), output_tokens: z.number(),
          input_tokens_details: z.object({ cached_tokens: z.number().optional(), cache_write_tokens: z.number().optional() }).optional() }),
      }) });
      const final = reply.text.split('\n').filter(line => line.startsWith('data: {'))
        .map(line => finalSchema.safeParse(JSON.parse(line.slice(6)) as unknown)).find(result => result.success)?.data;
      if (!final) throw new Error('Provider usage missing');
      expect(final.response.model.startsWith(model)).toBe(true);
      await f.settled();
      const r = f.actor.state.reservations.at(-1)!;
      const effect = (await history(f.nats.store, `effect-${r.id}`, 'test'))[0]!.event;
      await writeFile('.tools/models-real-receipt.json', JSON.stringify(f.actor.state.reservations.map(r => ({
        model: r.call.model, costCents: r.settledCents,
      })), null, 2));
      await writeFile(`.tools/models-real-${model}.json`, JSON.stringify({ model, responseStatus: final.type, providerUsage: final.response.usage, usage: effect.data,
        costCents: r.settledCents }, null, 2));
    }
    expect(f.actor.state.reservations).toHaveLength(3);
  } finally { await f.close(); }
}, 120_000);
it('settles cached input reported by the real gateway at its discounted rate', async () => {
  const f = await fixture(10000, 20000);
  try {
    f.usage(100_000, 80_000, 1000);
    expect((await f.call({ 'x-turn-token': await f.sign({ ...f.t, model: 'gpt-6-astra' }, 'decision-service') }, { model: 'gpt-6-astra', input: 'x'.repeat(100_000), max_output_tokens: 1000 })).status).toBe(200);
    await f.settled();
    expect(f.actor.state.reservations[0]?.settledCents).toBe(32);
    f.usage(300_000, 100_000, 1000, 100_000);
    expect((await f.call({ 'x-turn-token': await f.sign({ ...f.t, model: 'gpt-6-astra' }, 'decision-service') }, { model: 'gpt-6-astra', input: 'x'.repeat(300_000), max_output_tokens: 1000 })).status).toBe(200);
    await f.settled();
    expect(f.actor.state.reservations[1]?.settledCents).toBe(454);
  } finally { await f.close(); }
}, 40_000);
it.each([[700, 20000], [20000, 700]])('admits Astra without assuming its cost with daily %i / monthly %i', async (daily, monthly) => {
  const f = await fixture(daily, monthly);
  try {
    expect((await f.call({ 'x-turn-token': await f.sign({ ...f.t, model: 'gpt-6-astra' }, 'decision-service') }, { model: 'gpt-6-astra', input: 'x'.repeat(300_000) })).status).toBe(200);
    await f.settled();
    expect(f.received()).toBe(1);
    expect(totals(f.actor.state, f.actor.now()).monthCents).toBe(2);
  } finally { await f.close(); }
}, 40_000);
it('accepts the native Codex text request shape while retaining the bounded Responses contract', async () => {
  const f = await fixture();
  try {
    expect((await f.call({}, { input: [{ type: 'message', id: null, role: 'user', content: [{ type: 'input_text', text: 'Say OK.' }] }],
      tool_choice: 'auto', parallel_tool_calls: true, reasoning: { summary: 'auto' }, include: ['reasoning.encrypted_content'],
      prompt_cache_key: 'thread', client_metadata: { 'x-codex-turn-metadata': '{}' } })).status).toBe(200);
    await f.settled(); expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it('admits every pinned model through the decision and gateway under the same caps', async () => {
  const f = await fixture(20000, 20000);
  try {
    for (const model of models.filter(row => !row.retired)) {
      expect((await f.call({ 'x-turn-token': await f.sign({ ...f.t, model: model.id }, 'decision-service') }, { model: model.id })).status).toBe(200);
      await f.settled();
    }
    expect(f.received()).toBe(11);
  } finally { await f.close(); }
}, 40_000);

it.each(['agent.turn_completed', 'agent.turn_failed'])('a forged computer restart after %s stays refused without a reservation', async type => {
  const f = await fixture();
  try {
    await f.append('conversation-conversation', type, { conversationId: 'conversation', turnId: 'turn', ...(type.endsWith('failed') ? { reason: 'bridge_interrupted' } : {}) });
    await f.append('computer-assistant', 'computer.turn_closed', { assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation', turnId: 'turn', threadId: 'thread', requesterId: 'alice', task: 'chat_turn', status: type.endsWith('failed') ? 'failed' : 'completed' });
    const rows = await history(f.nats.store, 'conversation-conversation', 'test');
    const event = { ...envelope('test', 'conversation-conversation', 'agent.turn_started', { conversationId: 'conversation', turnId: 'turn', assistantId: 'assistant' }), source: 'computer-bridge' };
    expect((await f.nats.store.append({ event, expectedSequence: rows.at(-1)!.sequence })).status).toBe('appended');
    expect((await f.call()).status).toBe(403);
    expect(f.actor.state.reservations).toHaveLength(0);
    expect(f.received()).toBe(0);
  } finally { await f.close(); }
}, 40_000);

it('refuses a valid signed grant installed under another actual Codex thread before reserving', async () => {
  const f = await fixture();
  try {
    const token = await f.sign({ ...f.t, thread: 'thread', task: 'chat_turn' }, 'decision-service');
    expect((await f.call({ 'x-turn-token': token, 'session-id': 'conversation' })).status).toBe(403);
    expect(f.actor.state.reservations).toHaveLength(0);
    expect((await f.call({ 'x-turn-token': token, 'session-id': 'thread' })).status).toBe(200);
    await f.settled();
  } finally { await f.close(); }
}, 40_000);

// Captured from the pinned computer's native gpt-6.1-sol text turn.
it('admits routed Sol tool declarations and settings while refusing malformed or unknown fields', async () => {
  const f = await fixture(2000, 20000, false, 'gpt-6.1-sol');
  const body = {
    input: [{ type: 'additional_tools', id: 'tools', role: 'developer', tools: [{
      type: 'namespace', name: 'functions', description: 'Computer tools', tools: [
        { type: 'custom', name: 'exec', description: 'Run code', format: { type: 'grammar', syntax: 'lark', definition: 'start: /.+/' } },
        { type: 'function', name: 'wait', strict: false, parameters: { type: 'object', properties: {} } },
      ],
    }] }, { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Reply with OK.' }] }],
    reasoning: { effort: 'low', context: 'all_turns' }, text: { verbosity: 'low' },
  };
  try {
    expect((await f.call({}, body)).status).toBe(200);
    await f.settled(); expect(f.received()).toBe(1);
    for (const invalid of [
      { ...body, text: { verbosity: 'unbounded' } },
      { ...body, reasoning: { effort: 'low', context: 'unknown' } },
      { ...body, input: [{ type: 'additional_tools', id: 'tools', role: 'developer', tools: [{ type: 'unknown' }] }] },
      { ...body, text: { verbosity: 'low', unknown: true } },
    ]) expect((await f.call({}, invalid)).status).toBe(403);
    expect(f.actor.state.reservations).toHaveLength(1); expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it('admits the native code-mode text-block result so a successful file read reaches the provider', async () => {
  const f = await fixture();
  const output = { type: 'custom_tool_call_output', id: 'ctco_read', call_id: 'call_read', output: [
    { type: 'input_text', text: 'Script completed\nWall time 0.2 seconds\nOutput:\n' },
    { type: 'input_text', text: '{"exit_code":0,"output":"Project code: Willow-47."}' },
  ] };
  try {
    expect((await f.call({}, { input: [output] })).status).toBe(200);
    await f.settled(); expect(f.received()).toBe(1);
    for (const invalid of [[{ type: 'input_image', image_url: 'https://hosted.invalid/image' }], [{ type: 'input_text', text: 'text', unknown: true }]]) {
      expect((await f.call({}, { input: [{ ...output, output: invalid }] })).status).toBe(403);
    }
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it('admits local custom tools at both Codex declaration locations, without hosted tools', async () => {
  const f = await fixture(2000, 20000, false, 'gpt-6.1-sol');
  const local = { type: 'custom', name: 'exec', description: 'Run code',
    format: { type: 'grammar', syntax: 'lark', definition: 'start: /.+/' } };
  const namespace = { type: 'namespace', name: 'functions', tools: [local] };
  try {
    for (const tools of [[local], [namespace]]) {
      expect((await f.call({}, { tools })).status).toBe(200);
      await f.settled();
    }
    for (const tools of [[{ type: 'web_search' }], [{ ...namespace, tools: [{ type: 'file_search', vector_store_ids: ['remote'] }] }], [{ ...local, unknown: true }]]) {
      expect((await f.call({}, { tools })).status).toBe(403);
      expect((await f.call({}, { input: [{ type: 'additional_tools', id: 'tools', role: 'developer', tools }] })).status).toBe(403);
    }
    expect((await f.call({}, { tools: [local], max_output_tokens: 2001 })).status).toBe(403);
    expect(f.received()).toBe(2);
  } finally { await f.close(); }
}, 40_000);

it('enforces reviewed tool modes at the real gateway, including the first automatic write', async () => {
  const f = await fixture();
  try {
    await f.append('mcp-fixture', 'mcp.server_registered', { serverId: 'fixture', kind: 'remote', locator: 'https://fixture.example.test/mcp', registeredBy: 'alice' });
    const writeTool = toolEvidence({ name: 'write', reviewed: true, costCents: 0 });
    const readReview = { action: 'Read records', consequence: 'Records are returned.',
      targetArgument: 'note', fields: ['note'], stepUp: false };
    const readTool = toolEvidence({ name: 'read', reviewed: true, readOnly: true,
      costCents: 0, review: readReview });
    const unpricedTool = toolEvidence({ name: 'unpriced', reviewed: true });
    const newTool = toolEvidence({ name: 'new', reviewed: false });
    const catalogue = catalogueEvidence([writeTool, readTool, unpricedTool, newTool]);
    await f.append('mcp-fixture', 'mcp.server_discovered', { serverId: 'fixture',
      connectionId: 'installed', accountMode: 'none', ...catalogue });
    await reviewCatalogue(f);
    await f.append('mcp-fixture', 'mcp.server_published', { serverId: 'fixture', publishedBy: 'alice' });
    for (const [granteeId, granteeKind] of [['alice', 'member'], ['assistant', 'assistant']]) {
      const event = await f.append(grantStream('mcp_server', 'fixture'), 'grant.given', { resourceType: 'mcp_server', resourceId: 'fixture', granteeId, granteeKind, grantedBy: 'alice' });
      await f.auth.handler.handle(event, f.db);
    }
    async function call(name: string, extra = {}, patch = {}) {
      const metadata = {
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientCapabilities': {},
        threadId: 'thread', callId: 'call_probe_1',
      };
      const params = { name, arguments: { note: 'secret-canary' }, _meta: metadata };
      const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params, ...patch };
      const headers = { ...f.headers, 'mcp-protocol-version': '2026-07-28',
        'mcp-method': 'tools/call', 'mcp-name': name, ...extra };
      const request = { method: 'POST', headers, body: JSON.stringify(body) };
      const response = await fetch(`http://127.0.0.1:${f.options.port}/mcp/fixture/installed`,
        request);
      return { status: response.status, text: await response.text() };
    }
    expect((await call('write')).status).toBe(403); expect(f.received()).toBe(0);
    async function mode(name: string, mode: string, revision?: string) {
      function hasName(tool: (typeof catalogue.tools)[number]) {
        return tool.name === name;
      }
      const currentTool = catalogue.tools.find(hasName);
      const toolRevision = revision ?? currentTool?.revision;
      const data = { serverId: 'fixture', connectionId: 'installed', toolName: name,
        toolRevision, mode, setBy: 'alice' };
      await f.append('mcp-fixture', 'mcp.tool_mode_set', data);
      await f.append('mcp-fixture', 'mcp.server_published', {
        serverId: 'fixture', publishedBy: 'alice' });
    }
    await mode('unpriced', 'allow');
    const unpriced = await call('unpriced');
    expect(unpriced.status).toBe(403); expect(unpriced.text).toContain('policy_block');
    await mode('write', 'allow');
    expect((await call('write')).status).toBe(200); expect(f.received()).toBe(1);
    await mode('read', 'ask', readTool.revision);
    const asked = await call('read');
    expect(asked.status).toBe(403); expect(asked.text).toContain('approval_requested');
    await mode('write', 'block');
    for (const name of ['write', 'new', 'unknown', '__proto__', 'constructor', 'toString']) expect((await call(name)).status).toBe(403);
    expect(f.received()).toBe(1);
    expect(f.providerHeaders()).not.toContain('authorization');
    expect(f.providerHeaders()).not.toContain('x-turn-token');
    await until(() => f.admitted.length === 1);
    await mode('write', 'allow');
    for (const extra of [{ authorization: '' }, { 'x-turn-token': '' }, { 'session-id': 'other' }, { 'mcp-method': 'tools/list' },
      { 'x-turn-token': await f.sign({ ...f.t, requester: 'bob' }, 'decision-service') },
      { 'x-turn-token': await f.sign({ ...f.t, conversation: 'other' }, 'decision-service') },
      { 'x-turn-token': await f.sign({ ...f.t, silo: 'other' }, 'decision-service') },
      { 'x-turn-token': await f.sign(f.t, 'decision-service', -1) },
      { authorization: `Bearer ${await f.sign({ ...f.c, generation: 2 }, 'agentgateway')}` }]) {
      expect((await call('write', extra)).status).toBeGreaterThanOrEqual(400);
      if (!('mcp-method' in extra)) expect((await f.call(extra)).status).toBeGreaterThanOrEqual(400);
    }
    for (const patch of [{ _meta: {} }, { method: 'Tools/Call' }, { method: 'resources/read' }]) {
      expect((await call('write', {}, patch)).status).toBe(403);
    }
    const mismatchedHeader = { 'mcp-name': 'read' };
    const mismatchedResponse = await call('write', mismatchedHeader);
    expect(mismatchedResponse.status).toBe(403);
    expect(f.received()).toBe(1);
    for (const [resourceType, resourceId, granteeId] of [['model', 'gpt-6-luna', 'alice'], ['model', 'gpt-6-luna', 'assistant'],
      ['mcp_server', 'fixture', 'alice'], ['mcp_server', 'fixture', 'assistant']]) {
      const start = performance.now();
      const revoke = await f.append(grantStream(resourceType!, resourceId!), 'grant.revoked', { resourceType, resourceId, granteeId, revokedBy: 'alice' });
      const invoke = resourceType === 'model' ? () => f.call() : () => call('write');
      expect((await invoke()).status).toBe(403); // Refuse while OpenFGA lags too.
      // The bound ends when access is refused, before projection work and another request.
      expect(performance.now() - start).toBeLessThan(2000);
      await f.auth.handler.handle(revoke, f.db);
      expect((await invoke()).status).toBe(403);
      expect(f.received()).toBe(1);
      const restore = await f.append(grantStream(resourceType!, resourceId!), 'grant.given', { resourceType, resourceId, granteeId,
        granteeKind: granteeId === 'alice' ? 'member' : 'assistant', grantedBy: 'alice' });
      await f.auth.handler.handle(restore, f.db);
    }
    await f.append('assistant-assistant', 'assistant.settings_changed', { assistantId: 'assistant', changedBy: 'alice', changedFields: ['active'], active: false });
    expect((await call('write')).status).toBe(403); expect((await f.call()).status).toBe(403);
    expect(f.received()).toBe(1);
    await f.append('assistant-assistant', 'assistant.settings_changed', { assistantId: 'assistant', changedBy: 'alice', changedFields: ['active'], active: true });
    await fga.pause();
    try { expect((await call('write')).status).toBe(503); } finally { await fga.resume(); }
    const events = [];
    for await (const row of f.nats.store.subscribe()) {
      if (row.event.type === 'decision.recorded') events.push(row.event.data);
      if (row.sequence === await f.nats.store.head()) break;
    }
    expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ outcome: 'allow', reason: 'policy_allow', callId: 'call_probe_1',
        requesterId: 'alice', assistantId: 'assistant' }),
      expect.objectContaining({ outcome: 'ask', reason: 'approval_requested', callId: 'call_probe_1' }),
      expect.objectContaining({ outcome: 'deny', reason: 'policy_block', callId: 'call_probe_1' })]));
    expect(JSON.stringify(events)).not.toContain('secret-canary');
    const append = f.nats.store.append.bind(f.nats.store);
    const fault = vi.spyOn(f.nats.store, 'append').mockImplementation(command => {
      if (z.object({ type: z.literal('decision.recorded') }).safeParse(command.event).success) return Promise.resolve({ status: 'unavailable', cause: new Error('Audit outage') });
      return append(command);
    });
    try {
      expect((await call('write')).status).toBe(503);
      expect((await f.call()).status).toBe(503); expect(f.received()).toBe(1);
    } finally { fault.mockRestore(); }
    await f.append('mcp-fixture', 'mcp.tools_changed', { serverId: 'fixture', previousSchemaDigest: 'a'.repeat(64), newSchemaDigest: 'd'.repeat(64) });
    expect((await call('write')).status).toBe(403); expect(f.received()).toBe(1);
    await f.append('mcp-fixture', 'mcp.server_published', { serverId: 'fixture', publishedBy: 'alice' });
    expect((await call('write')).status).toBe(403); expect(f.received()).toBe(1);
    const personalTool = toolEvidence({ name: 'write', reviewed: true });
    const personalCatalogue = catalogueEvidence([personalTool]);
    await f.append('mcp-fixture', 'mcp.server_discovered', { serverId: 'fixture',
      connectionId: 'installed', accountMode: 'personal', ...personalCatalogue });
    await f.append('mcp-fixture', 'mcp.server_published', {
      serverId: 'fixture', publishedBy: 'alice' });
    await mode('write', 'allow', personalTool.revision);
    expect((await call('write')).status).toBe(403); expect(f.received()).toBe(1); // No fabricated personal profile.
    await f.append('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'owner' });
    expect((await f.call()).status).toBe(403); expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

it('uses the current requester on a team assistant and refuses removed team membership before OpenFGA catches up', async () => {
  const f = await fixture(2000, 20000, false, 'gpt-6-luna', true);
  try {
    expect((await f.call()).status).toBe(200); await f.settled();
    const removed = await f.append('team-sales', 'team.member_removed', { teamId: 'sales', memberId: 'alice', removedBy: 'owner' });
    expect((await f.call()).status).toBe(403);
    await f.auth.handler.handle(removed, f.db);
    expect((await f.call()).status).toBe(403); expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

// P3-13: all ceilings share the existing actor and the real dispatch path.
it.each(['global', 'paying_group', 'assistant'] as const)('admits concurrent small calls under the %s ceiling and replays actual spend', async scope => {
  const f = await fixture(2000, 2000);
  try {
    await f.actor.configure({ scope, ...(scope === 'global' ? {} : { scopeId: scope === 'paying_group' ? 'personal-default' : 'assistant' }), ceilingCents: 1, setBy: 'alice' });
    const replies = await Promise.all(Array.from({ length: 2 }, () => f.call()));
    expect(replies.map(reply => reply.status)).toEqual([200, 200]);
    await f.settled();
    expect(f.actor.state.reservations).toHaveLength(2);
    expect(totals(f.actor.state, f.actor.now())).toMatchObject({ monthCents: 1, reservedCents: 0 });
    expect(f.actor.state.reservations[0]?.call.payingGroupId).toBe('personal-default');
    await f.runner.rebuild(budgets);
    expect(await readBudget(f.db, 'test')).toEqual(f.actor.state);
    expect(f.received()).toBe(2);
  } finally { await f.close(); }
}, 40_000);

it('resets at the exact UTC month boundary, attributes late usage to the original group and month', async () => {
  const f = await fixture(2000, 2000);
  try {
    await f.actor.configure({ scope: 'paying_group', scopeId: 'personal-default', ceilingCents: 1, setBy: 'alice' });
    f.advance(Date.parse('2026-10-31T23:59:59.999Z') - f.actor.now().getTime());
    await f.runtime.stop();
    const firstCall = await f.call();
    expect(firstCall.status, firstCall.text).toBe(200);
    const reservation = f.actor.state.reservations[0]!;
    f.advance(1);
    await f.actor.period();
    expect(totals(f.actor.state, f.actor.now())).toMatchObject({ monthCents: 0, reservedCents: 0 });
    const pending = await f.call();
    expect(pending.status, pending.text).toBe(200);
    await f.actor.effect(reservation.id, { inputTokens: 1000, outputTokens: 120 });
    await f.actor.settleRecorded(reservation.id, `${reservation.id}:effect.observed`);
    expect(totals(f.actor.state, f.actor.now())).toMatchObject({ monthCents: 0, reservedCents: 0 });
    const nextMonthCall = await f.call();
    expect(nextMonthCall.status, nextMonthCall.text).toBe(200);
    f.advance(); await f.actor.expire();
    expect(totals(f.actor.state, f.actor.now()).reservedCents).toBe(0);
    const recovered = new BudgetActor(f.nats.store, 'test', f.actor.now); await recovered.start();
    expect(recovered.state.reservations[0]?.call).toEqual(reservation.call);
    await f.runner.rebuild(budgets); expect(await readBudget(f.db, 'test')).toEqual(recovered.state);
    const periods = (await history(f.nats.store, 'budget-test', 'test')).filter(r => r.event.type === 'budget.period_started');
    expect(periods.at(-1)?.event.data).toEqual({ periodStart: '2026-11-01T00:00:00.000Z' });
    expect(f.received()).toBe(3);
  } finally { await f.close(); }
}, 40_000);

it('fixes multiplicity at one and gives a clear reason for absent, fractional, conflicting and unsupported bounds before dispatch', async () => {
  const f = await fixture();
  try {
    expect((await f.call({}, { n: 1 })).status).toBe(200); await f.settled();
    for (const patch of [{ n: 0 }, { n: 1.5 }, { n: 2 }, { max_output_tokens: undefined }, { max_output_tokens: -1 },
      { max_output_tokens: 0 }, { max_output_tokens: 1.5 }, { max_output_tokens: Number.MAX_SAFE_INTEGER + 1 },
      { max_tokens: 128 }, { input_tokens: 1 }, { tools: [{ type: 'web_search' }] }]) {
      const refused = await f.call({}, patch);
      expect(refused.status).toBe(403); expect(refused.text).toContain('output bound');
    }
    expect(f.received()).toBe(1); expect(f.actor.state.reservations).toHaveLength(1);
  } finally { await f.close(); }
}, 40_000);

it('resets daily totals at UTC midnight while keeping the old turn stopped', async () => {
  const f = await fixture(1, 2000);
  try {
    f.usage(110_000, 0, 0);
    f.advance(Date.parse('2026-10-03T23:59:59.999Z') - f.actor.now().getTime());
    expect((await f.call()).status).toBe(200); await f.settled();
    expect((await f.call()).status).toBe(402);
    f.advance(1); await f.actor.period();
    expect(totals(f.actor.state, f.actor.now())).toMatchObject({ todayCents: 0, monthCents: 2 });
    await f.runtime.stop();
    expect((await f.call()).status).toBe(402);
    f.advance(86400_000); await f.actor.expire();
    expect((await f.call()).status).toBe(402);
    expect(totals(f.actor.state, f.actor.now())).toMatchObject({ todayCents: 0, monthCents: 2, reservedCents: 0 });
    await f.runner.rebuild(budgets); expect(await readBudget(f.db, 'test')).toEqual(f.actor.state);
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);


it('explains a real model call by ids and rebuilds the same decision, outcome and charge', async () => {
  const f = await fixture();
  try {
    await f.runner.initialise(auditTrail);
    expect((await f.call({}, { input: 'private-audit-canary', instructions: 'bearer-audit-canary' })).status).toBe(200);
    await f.settled();
    await until(() => f.admitted.length === 1);
    await f.runner.run(auditTrail);
    const before = await readAudit(f.db, 'test', { conversationId: 'conversation', requesterId: 'alice' });
    expect(before.rows).toHaveLength(1);
    expect(before.rows[0]).toMatchObject({ requestId: f.admitted[0], conversationId: 'conversation', turnId: 'turn',
      decision: 'allow', outcome: 'success', reservedCents: 0, settledCents: 1,
      permitId: f.actor.state.reservations[0]?.id });
    expect(before.rows[0]?.records.map(r => r.type)).toEqual(expect.arrayContaining([
      'decision.recorded', 'budget.reserved', 'effect.observed', 'budget.settled']));
    expect(JSON.stringify(before)).not.toContain('audit-canary');
    await ingestUsage(f.actor, f.options.usageFile);
    await f.runner.rebuild(auditTrail);
    expect(await readAudit(f.db, 'test', { conversationId: 'conversation', requesterId: 'alice' })).toEqual(before);
    expect(f.received()).toBe(1);
    expect(f.actor.state.reservations).toHaveLength(1);
  } finally { await f.close(); }
}, 40_000);

it('keeps forged JWT failures distinct from a caller-selected request through ingestion and replay', async () => {
  const f = await fixture();
  try {
    await f.runner.initialise(auditTrail);
    expect((await f.call()).status).toBe(200);
    await f.settled();
    await until(() => f.admitted.length === 1);
    const requestId = f.admitted[0]!;
    await f.runner.run(auditTrail);
    const request = await readAudit(f.db, 'test', { requestId });
    for (let i = 0; i < 2; i++) {
      expect((await f.call({ authorization: 'Bearer forged-secret-canary', 'x-audit-id': requestId,
        'x-request-id': requestId }, { input: 'private-secret-canary' })).status).toBe(401);
    }
    await waitForJwtLogs(f, 2);
    await f.restart();
    const evidence = z.array(z.object({ id: z.uuid(), reason: z.string().optional() }))
      .parse((await readFile(f.options.usageFile, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown))
      .filter(row => row.reason === 'jwt_failed');
    expect(evidence).toHaveLength(2);
    expect(new Set(evidence.map(row => row.id)).size).toBe(2);
    expect(evidence.map(row => row.id)).not.toContain(requestId);
    await ingestUsage(f.actor, f.options.usageFile);
    await f.runner.run(auditTrail);
    expect(await readAudit(f.db, 'test', { requestId })).toEqual(request);
    const before = await readAudit(f.db, 'test');
    for (const row of evidence) {
      const failure = before.rows.filter(entry => entry.requestId === row.id);
      expect(failure).toHaveLength(1);
      expect(failure[0]).toMatchObject({ decision: 'not_recorded', outcome: 'error' });
      expect(failure[0]?.requesterId).toBeUndefined();
      expect(failure[0]?.records).toHaveLength(1);
    }
    await ingestUsage(f.actor, f.options.usageFile);
    await f.runner.rebuild(auditTrail);
    expect(await readAudit(f.db, 'test')).toEqual(before);
    expect(await readFile(f.options.usageFile, 'utf8')).not.toContain('secret-canary');
  } finally { await f.close(); }
}, 40_000);

it('keeps the trusted decision id on authenticated refusals through gateway ingestion and replay', async () => {
  const f = await fixture();
  const forged = randomUUID();
  try {
    await f.runner.initialise(auditTrail);
    const requestIds: string[] = [];
    for (let i = 0; i < 2; i++) {
      const response = await f.call({ 'x-audit-id': forged, 'x-request-id': forged }, { max_output_tokens: 0 });
      expect(response.status).toBe(403);
      const { requestId } = z.object({ requestId: z.uuid() }).parse(JSON.parse(response.text));
      requestIds.push(requestId);
      expect(requestId).not.toBe(forged);
    }
    expect(new Set(requestIds).size).toBe(2);
    await until(async () => existsSync(f.options.usageFile) &&
      (await readFile(f.options.usageFile, 'utf8')).split('\n').filter(line => line.includes('"reason":"dispatch_denied"')).length === 2);
    await f.restart();
    const evidence = z.array(z.object({ id: z.uuid(), outcome: z.literal('error'), reason: z.literal('dispatch_denied') }))
      .parse((await readFile(f.options.usageFile, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown));
    expect(evidence.map(row => row.id)).toEqual(requestIds);
    await ingestUsage(f.actor, f.options.usageFile);
    await f.runner.run(auditTrail);
    const before = await readAudit(f.db, 'test', { conversationId: 'conversation', requesterId: 'alice' });
    expect(before.rows).toHaveLength(2);
    for (const row of before.rows) {
      expect(requestIds).toContain(row.requestId);
      expect(row).toMatchObject({ decision: 'deny', outcome: 'not_dispatched' });
      expect(row.records.map(record => record.type)).toEqual(['decision.recorded', 'gateway.observation_recorded']);
    }
    expect(f.received()).toBe(0);
    await ingestUsage(f.actor, f.options.usageFile);
    await f.runner.rebuild(auditTrail);
    expect(await readAudit(f.db, 'test', { conversationId: 'conversation', requesterId: 'alice' })).toEqual(before);
  } finally { await f.close(); }
}, 40_000);

it('retains safe JWT correlation, denies an audit outage and alerts once for unmatched gateway effects', async () => {
  const f = await fixture();
  const correlation = randomUUID(), unmatched = randomUUID();
  try {
    await f.runner.initialise(auditTrail);
    expect((await f.call({ authorization: 'Bearer forged-secret-canary', 'x-audit-id': correlation }, { input: 'private-secret-canary' })).status).toBe(401);
    await waitForJwtLogs(f, 1);
    await f.restart();
    const evidence = z.object({ id: z.uuid(), reason: z.literal('jwt_failed') }).parse(JSON.parse((await readFile(f.options.usageFile, 'utf8')).trim()));
    expect(evidence.id).not.toBe(correlation);
    await ingestUsage(f.actor, f.options.usageFile);
    const failure = await history(f.nats.store, `gateway-${evidence.id}`, 'test');
    expect(failure[0]?.event.data).toEqual({ requestId: evidence.id, outcome: 'error', reason: 'jwt_failed' });
    expect(JSON.stringify(failure)).not.toContain('requesterId');
    await f.actor.effect(unmatched, { inputTokens: 1, outputTokens: 1 });
    await f.actor.effect(unmatched, { inputTokens: 1, outputTokens: 1 });
    const alerts = await history(f.nats.store, `security-${unmatched}`, 'test');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.event.type).toBe('security.alert_raised');
    expect(alerts[0]?.event.data).toMatchObject({ reason: 'effect_without_permit' });
    const append = f.nats.store.append.bind(f.nats.store);
    const fault = vi.spyOn(f.nats.store, 'append').mockImplementation(command =>
      z.object({ type: z.literal('decision.recorded') }).safeParse(command.event).success ? Promise.resolve({ status: 'unavailable', cause: new Error('secret-error-canary') }) : append(command));
    try { expect((await f.call()).status).toBe(503); } finally { fault.mockRestore(); }
    expect(f.received()).toBe(0);
    const unaudited = f.actor.state.reservations.at(-1)!;
    await f.actor.effect(unaudited.id, { inputTokens: 1, outputTokens: 1 });
    expect((await history(f.nats.store, `security-${unaudited.id}`, 'test'))[0]?.event.data).toMatchObject({ reason: 'effect_without_permit' });
    expect(unaudited.settledCents).toBe(0);
    await f.runner.run(auditTrail);
    const rows = await readAudit(f.db, 'test');
    expect(rows.rows.some(row => row.outcome === 'success')).toBe(false);
    expect(JSON.stringify(rows)).not.toContain('secret-canary');
    expect(await readFile(f.options.usageFile, 'utf8')).not.toContain('secret-canary');
  } finally { await f.close(); }
}, 40_000);

it('keeps an admitted model call uncertain when the recording upstream loses its reply', async () => {
  const f = await fixture();
  try {
    await f.runner.initialise(auditTrail);
    f.reject(-1);
    expect((await f.call()).status).toBeGreaterThanOrEqual(400);
    f.advance(); await f.actor.expire();
    await f.runner.run(auditTrail);
    const trail = await readAudit(f.db, 'test', { conversationId: 'conversation', requesterId: 'alice' });
    expect(trail.rows[0]).toMatchObject({ decision: 'allow', outcome: 'unknown', reservedCents: 0 });
    expect(trail.rows[0]?.settledCents).toBeUndefined();
    expect(trail.rows[0]?.records.map(r => r.type)).toContain('effect.uncertain');
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}, 40_000);

async function refusesSuspensionDuringCredentialRead() {
  const setup = await fixture();
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let suspended = false;
  async function* suspendAfterRead(...args: Parameters<typeof originalRead>) {
    yield* originalRead(...args);
    if (args[0] === 'computer-assistant' && !suspended) {
      suspended = true;
      await setup.append('computer-assistant', 'computer.suspended', {
        assistantId: 'assistant', computerId: 'computer',
      });
    }
  }
  const race = vi.spyOn(setup.nats.store, 'readStream').mockImplementation(suspendAfterRead);
  try {
    expect((await setup.call()).status).toBe(403);
    expect(setup.received()).toBe(0);
  } finally {
    race.mockRestore();
    await setup.close();
  }
}
it('refuses suspension during event-backed credential validation',
  refusesSuspensionDuringCredentialRead, 40_000);

async function fencesDistinctPayingGroupAfterAudit() {
  const setup = await fixture(2000, 20000, false, 'gpt-6-luna', true, 'manual', 'finance');
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  try {
    await setup.append('team-finance', 'team.created', {
      teamId: 'finance', name: 'Finance', createdBy: 'alice',
    });
    await setup.append('team-finance', 'team.member_added', {
      teamId: 'finance', memberId: 'alice', addedBy: 'alice',
    });
    await setup.append('conversation-finance', 'conversation.created', {
      conversationId: 'finance', assistantId: 'assistant', createdBy: 'alice',
      mode: 'agent_session', payingGroupId: 'finance',
    });

    await setup.append('computer-assistant', 'computer.turn_started', {
      assistantId: 'assistant', computerId: 'computer', conversationId: 'finance',
      turnId: 'finance-turn', threadId: 'finance-thread', requesterId: 'alice',
      task: 'chat_turn', payingGroupId: 'finance',
    });
    const claims = { ...setup.t, conversation: 'finance',
      turn: 'finance-turn', thread: 'finance-thread' };
    const token = await setup.sign(claims, 'decision-service');
    async function removeAfterAudit(command: Parameters<typeof originalAppend>[0]) {
      const result = await originalAppend(command);
      const allowAudit = z.object({
        type: z.literal('decision.recorded'), data: z.object({ outcome: z.literal('allow') }),
      });
      if (allowAudit.safeParse(command.event).success) {
        await setup.append('team-finance', 'team.member_removed', {
          teamId: 'finance', memberId: 'alice', removedBy: 'admin',
        });
      }
      return result;
    }
    const race = vi.spyOn(setup.nats.store, 'append').mockImplementation(removeAfterAudit);
    try {
      const headers = { 'x-turn-token': token, 'session-id': 'finance-thread' };
      expect((await setup.call(headers)).status).toBe(503);
      expect(setup.received()).toBe(0);
      expect(setup.actor.state.reservations[0]?.call.payingGroupId).toBe('finance');
      expect(setup.actor.state.reservations[0]?.settledCents).toBe(0);
    } finally {
      race.mockRestore();
    }
  } finally {
    await setup.close();
  }
}
it('fences a selected paying group distinct from the assistant owner through the final allow audit',
  fencesDistinctPayingGroupAfterAudit, 40_000);

async function admitsCapturedFollowUp() {
  const setup = await fixture(2000, 20000, false, 'gpt-6.1-sol');
  try {
    const request = { ...codexFollowUp, model: 'gpt-6.1-sol', max_output_tokens: 128 };
    const response = await setup.call({}, request);
    expect(response.status, response.text).toBe(200);
    expect(setup.received()).toBe(1);
    const functionCall = request.input.find(isFunctionCall);
    const functionOutput = request.input.find(isFunctionOutput);
    if (!functionCall || !functionOutput) throw new Error('Captured continuation missing');
    const invalidItems = [
      { ...functionCall, unexpected: true },
      { ...functionOutput, unexpected: true },
      { ...functionCall, namespace: 'x'.repeat(201) },
      { ...functionOutput, output: [{ type: 'input_text', text: 'saved', unexpected: true }] },
    ];
    for (const item of invalidItems) {
      const invalidRequest = { ...request, input: [item] };
      const refused = await setup.call({}, invalidRequest);
      expect(refused.status, refused.text).toBe(403);
    }
    expect(setup.received()).toBe(1);
    expect(setup.actor.state.reservations).toHaveLength(1);
  } finally {
    await setup.close();
  }
}
it('admits the full captured Codex follow-up after an MCP tool result', admitsCapturedFollowUp);

function isFunctionCall(item: (typeof codexFollowUp.input)[number]) {
  return item.type === 'function_call';
}
function isFunctionOutput(item: (typeof codexFollowUp.input)[number]) {
  return item.type === 'function_call_output';
}

async function protectsDecisionMarker() {
  const f = await fixture();
  try {
    await f.append('mcp-fixture', 'mcp.server_registered', { serverId: 'fixture', kind: 'remote',
      locator: 'https://fixture.example.test/mcp', registeredBy: 'alice' });
    const review = { action: 'Write local data', consequence: 'The local data changes.',
      targetArgument: 'target', fields: ['target'], stepUp: false };
    const tool = toolEvidence({ name: 'write', reviewed: true, costCents: 0, review });
    const catalogue = catalogueEvidence([tool]);
    await f.append('mcp-fixture', 'mcp.server_discovered', { serverId: 'fixture',
      connectionId: 'installed', accountMode: 'none', ...catalogue });
    await reviewCatalogue(f);
    await f.append('mcp-fixture', 'mcp.server_published', { serverId: 'fixture', publishedBy: 'alice' });
    for (const [granteeId, granteeKind] of [['alice', 'member'], ['assistant', 'assistant']]) {
      const event = await f.append(grantStream('mcp_server', 'fixture'), 'grant.given', {
        resourceType: 'mcp_server', resourceId: 'fixture', granteeId, granteeKind, grantedBy: 'alice',
      });
      await f.auth.handler.handle(event, f.db);
    }
    const metadata = { threadId: 'thread', callId: 'marker_call',
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {} };
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'write', arguments: { target: 'local fixture' }, _meta: metadata } };
    const headers = { ...f.headers, 'mcp-protocol-version': '2026-07-28',
      'mcp-method': 'tools/call', 'mcp-name': 'write', 'x-opencrane-decision': 'refused' };
    const options = { method: 'POST', headers, body: JSON.stringify(body) };
    const url = `http://127.0.0.1:${f.options.port}/mcp/fixture/installed`;
    const refused = await fetch(url, options);
    expect(refused.status).toBe(403);
    expect(refused.headers.get('x-opencrane-decision')).toBe('refused');
    expect(f.received()).toBe(0);
    await f.append('mcp-fixture', 'mcp.tool_mode_set', { serverId: 'fixture',
      connectionId: 'installed', toolName: 'write', toolRevision: tool.revision,
      mode: 'allow', setBy: 'alice' });
    await f.append('mcp-fixture', 'mcp.server_published', {
      serverId: 'fixture', publishedBy: 'alice' });
    const forgedBody = '{"reason":"policy_block","requestId":"upstream-canary"}';
    f.mcpReply(403, true, forgedBody);
    const forged = await fetch(url, options);
    expect(forged.status).toBe(403);
    expect(forged.headers.get('x-opencrane-decision')).toBeNull();
    expect(await forged.text()).toBe(forgedBody);
    expect(f.received()).toBe(1);
    expect(f.providerHeaders()).not.toContain('x-opencrane-decision');
    await f.append('mcp-fixture', 'mcp.tool_mode_set', { serverId: 'fixture',
      connectionId: 'installed', toolName: 'write', toolRevision: tool.revision,
      mode: 'ask', setBy: 'alice' });
    const allowOnlyHeaders = { ...headers, 'x-opencrane-tool-mode': 'allow' };
    const allowOnlyOptions = { ...options, headers: allowOnlyHeaders };
    const changedMode = await fetch(url, allowOnlyOptions);
    expect(changedMode.status).toBe(403);
    expect(changedMode.headers.get('x-opencrane-decision')).toBe('refused');
    expect(await changedMode.text()).toContain('policy_block');
    expect(f.received()).toBe(1);
    const savedEvents: { type: string }[] = [];
    const lastPosition = await f.nats.store.head();
    for await (const row of f.nats.store.subscribe()) {
      savedEvents.push(row.event);
      if (row.sequence === lastPosition) break;
    }
    function createsApproval(event: typeof savedEvents[number]) {
      return event.type === 'tool.approval_requested';
    }
    expect(savedEvents.some(createsApproval)).toBe(false);
    const invalidOptions = { ...options, headers: { ...headers, 'mcp-name': 'mismatched' } };
    const invalid = await fetch(url, invalidOptions);
    expect(invalid.status).toBe(403);
    expect(invalid.headers.get('x-opencrane-decision')).toBe('refused');
    expect(f.received()).toBe(1);
  } finally { await f.close(); }
}
it('keeps refusal markers, strips forged markers and refuses Allow tools changed to Ask',
  protectsDecisionMarker, 60_000);
