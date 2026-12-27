import { afterEach, expect, it, vi } from 'vitest';
import { memberAuthorisation } from '@opencrane/authz/members';
import { createChatGptGrantsFromFile } from '@opencrane/models-chatgpt-link';
import { modelForTask } from '@opencrane/models-routing';
import type { ChatGptResponses } from '@opencrane/models-chatgpt-link/responses.types';
import { totals } from '@opencrane/budgets-replay/totals';
import { readModelEvents } from '@opencrane/models-requests-fixture/private-chat';
import { ChatConflict } from '@opencrane/conversations-writes';
import { BudgetAdmissionRejected } from '@opencrane/conversations-admission-authority';
import { privatePlanChats, privatePlanMessages } from '../../support/models/private-plan-chats.ts';

const usePlan = { useChatGptPlan: true };
const unknownOffer = { ...usePlan, chatGptPlanOfferId: '0'.repeat(64) };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('offers only a tested personal plan at the cap without renewing or sending on a read', async () => {
  const { actor, alice, bob, context, send, connect, refresh, responses,
    reachLimit, testPlan } = await privatePlanMessages();
  const initial = await actor.store.head();
  const linked = await context(bob);
  expect(linked['assistantId']).toBe(bob.assistantId);
  expect(linked['chatGptPlan']).toBeUndefined();
  expect(linked['chatGptTrial']).toMatchObject({ email: 'fixture@example.com', organisationLimitReached: false });
  expect(linked['personalChatIssue']).toBeUndefined();
  expect(await actor.store.head()).toBe(initial);
  expect(refresh).not.toHaveBeenCalled();
  expect(responses).not.toHaveBeenCalled();
  await testPlan();
  await reachLimit();
  const next = await send(alice, 'second');
  expect((await next.authorise()).status).toBe(402);
  const before = await actor.store.head();
  refresh.mockClear();
  responses.mockClear();
  const blocked = await context(alice);
  expect(blocked['personalChatIssue']).toBe('spending');
  expect(blocked['chatGptPlan']).toBeUndefined();
  expect(blocked['chatGptTrial']).toBeUndefined();
  const eligible = await context(bob);
  expect(eligible['chatGptTrial']).toBeUndefined();
  expect(eligible['chatGptPlan']).toMatchObject({ email: 'fixture@example.com', organisationLimitReached: true });
  expect(eligible['personalChatIssue']).toBeUndefined();
  expect(eligible).not.toHaveProperty('chatGptPlanRef');
  expect(await actor.store.head()).toBe(before);
  expect(refresh).not.toHaveBeenCalled();
  expect(responses).not.toHaveBeenCalled();
  await connect();
  const replacement = await context(bob);
  expect(replacement['chatGptPlan']).toBeUndefined();
  expect(replacement['chatGptTrial']).toMatchObject({ email: 'fixture@example.com', organisationLimitReached: true });
  expect(replacement['personalChatIssue']).toBeUndefined();
});

it('offers a plan only after the first successful test turn and saves the next private reply', async () => {
  const { actor, bob, send, context, reachLimit, refresh, responses, choosePlan } = await privatePlanMessages();
  expect((await context(bob))['chatGptPlan']).toBeUndefined();
  const trial = await send(bob, 'trial', await choosePlan(bob));
  expect(refresh).not.toHaveBeenCalled();
  expect(responses).not.toHaveBeenCalled();
  const answer = await trial.respond();
  expect(answer.status).toBe(200);
  expect(answer.headers['x-opencrane-payer']).toBe('chatgpt');
  await trial.complete(answer.body);
  await reachLimit();
  const before = totals(actor.state, actor.now());
  expect(before.monthCents).toBe(19);
  const eligible = await context(bob);
  expect(eligible['chatGptPlan']).toMatchObject({ email: 'fixture@example.com', organisationLimitReached: true });
  const next = await send(bob, 'follow-up', await choosePlan(bob));
  expect(refresh).toHaveBeenCalledOnce();
  expect(responses).toHaveBeenCalledOnce();
  expect((await next.authorise()).status).toBe(403);
  const reply = await next.respond();
  expect(reply.status).toBe(200);
  expect(reply.headers['x-opencrane-payer']).toBe('chatgpt');
  const history = await next.complete(reply.body);
  expect(history).toContainEqual(expect.objectContaining({
    turnId: 'follow-up', text: 'Hello from your computer.',
  }));
  expect(responses).toHaveBeenCalledTimes(2);
  expect(totals(actor.state, actor.now())).toEqual(before);
});

it.each([
  [429, 'subscription_sharing_usage_limit_exceeded', 'usage_limit', 403],
  [429, 'rate_limit_exceeded', 'rate_limited', 403],
  [503, 'subscription_sharing_usage_unavailable', 'usage_unavailable', 403],
  [503, 'subscription_sharing_usage_limit_exceeded', 'uncertain', 409],
] as const)('reports only the refused follow-up to the current plan owner for %s %s',
  async (status, code, reason, expectedStatus) => {
    const { actor, alice, bob, testPlan, send, context, connect, refresh, responses, choosePlan } =
      await privatePlanMessages();
    await testPlan();
    const turnId = 'follow-up';
    const next = await send(bob, turnId, await choosePlan(bob));
    const error = { code, message: 'Provider detail', retry_after: 120 };
    responses.mockResolvedValueOnce(Response.json({ error }, { status }));
    const failed = await next.respond();
    expect(failed.status).toBe(expectedStatus);
    expect(JSON.parse(failed.body)).toMatchObject({ status: reason });
    expect((await next.authorise()).status).toBe(403);
    const before = await actor.store.head();
    const refused = await context(bob);
    expect(refused['chatGptPlan']).toMatchObject({
      email: 'fixture@example.com', organisationLimitReached: false,
      refusal: { conversationId: bob.conversationId, turnId, reason },
    });
    expect((await context(alice))['chatGptPlan']).toBeUndefined();
    expect(await actor.store.head()).toBe(before);
    expect(responses).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledOnce();
    expect(actor.state.dispatches).toHaveLength(2);
    expect(actor.state.reservations).toEqual([]);
    expect(totals(actor.state, actor.now()).monthCents).toBe(0);
    await connect();
    const replacement = await context(bob);
    expect(replacement['chatGptPlan']).toBeUndefined();
    expect(replacement['chatGptTrial']).toMatchObject({
      email: 'fixture@example.com', organisationLimitReached: false,
    });
  });

it.each([
  { turn: 'first trial', offer: 'chatGptTrial', calls: 1 },
  { turn: 'personal follow-up', offer: 'chatGptPlan', calls: 2 },
] as const)('reports a lost $turn only to its sender without replay or company payment', async test => {
  const { actor, alice, bob, testPlan, send, context, refresh, responses, choosePlan } =
    await privatePlanMessages({ managedOnly: true, managedModel: 'gpt-6-luna' });
  if (test.offer === 'chatGptPlan') await testPlan();
  const turnId = 'lost';
  const next = await send(bob, turnId, await choosePlan(bob));
  responses.mockRejectedValueOnce(new Error('Connection lost after dispatch'));
  const lost = await next.viaGateway();
  expect(lost.status).toBe(409);
  expect(lost.headers['x-opencrane-payer']).toBe('chatgpt');
  expect(JSON.parse(lost.body)).toEqual({ status: 'uncertain' });
  expect((await next.viaGateway()).status).toBe(403);
  expect((await next.authorise()).status).toBe(403);
  const history = await next.fail();
  expect(history.at(-1)).toEqual({ conversationId: bob.conversationId, turnId, reason: 'model_error' });

  const before = await actor.store.head();
  const failed = await context(bob);
  const account = { email: 'fixture@example.com', organisationLimitReached: false };
  if (test.offer === 'chatGptTrial') expect(failed['chatGptPlan']).toBeUndefined();
  expect(failed[test.offer]).toMatchObject({
    ...account,
    refusal: { conversationId: bob.conversationId, turnId, reason: 'uncertain' },
  });
  expect((await context(alice))[test.offer]).toBeUndefined();
  expect(await actor.store.head()).toBe(before);
  expect(responses).toHaveBeenCalledTimes(test.calls);
  expect(refresh).toHaveBeenCalledOnce();
  expect(actor.state.dispatches).toHaveLength(test.calls);
  expect(actor.state.reservations).toEqual([]);
  expect(totals(actor.state, actor.now()).monthCents).toBe(0);

  const fresh = await send(bob, 'deliberate-new-send', await choosePlan(bob));
  const reply = await fresh.viaGateway();
  expect(reply.status).toBe(200);
  expect(reply.headers['x-opencrane-payer']).toBe('chatgpt');
  await fresh.complete(reply.body);
  const confirmed = await context(bob);
  expect(confirmed['chatGptTrial']).toBeUndefined();
  expect(confirmed['chatGptPlan']).toMatchObject(account);
  expect(responses).toHaveBeenCalledTimes(test.calls + 1);
  expect(actor.state.reservations).toEqual([]);
});

it('refuses a tested plan disconnected between opening private chat and sending', async () => {
  const { actor, bob, context, testPlan, disconnect, post, refresh, responses, choosePlan } =
    await privatePlanMessages();
  await testPlan();
  const choice = await choosePlan(bob);
  const offered = await context(bob);
  expect(offered['chatGptPlan']).toMatchObject({ email: 'fixture@example.com', organisationLimitReached: false });
  refresh.mockClear();
  responses.mockClear();
  expect(await disconnect()).toEqual({ status: 'ready' });
  const before = await actor.store.head();
  const refused = await post(bob, 'disconnected', choice);
  expect(refused.statusCode).toBe(403);
  expect(refused.json()).toEqual({ status: 'refused', reason: 'personal_plan_refused' });
  const current = await context(bob);
  expect(current['chatGptPlan']).toBeUndefined();
  expect(current['chatGptTrial']).toBeUndefined();
  expect(await actor.store.head()).toBe(before);
  expect(refresh).not.toHaveBeenCalled();
  expect(responses).not.toHaveBeenCalled();
  expect(actor.state.dispatches).toMatchObject([{ modelCall: { turnId: 'trial' } }]);
  expect(actor.state.reservations).toEqual([]);
  expect(totals(actor.state, actor.now()).monthCents).toBe(0);
});

it('keeps a failed first trial unverified and refuses a paid retry on the same service', async () => {
  const { actor, bob, send, context, responses, refresh, connect, choosePlan } = await privatePlanMessages();
  const trial = await send(bob, 'limited', await choosePlan(bob));
  const limit = { error: { code: 'subscription_sharing_usage_limit_exceeded' } };
  responses.mockResolvedValueOnce(Response.json(limit, { status: 429 }));
  const failed = await trial.respond();
  expect(failed.status).toBe(403);
  expect(JSON.parse(failed.body)).toMatchObject({ status: 'usage_limit' });
  const setup = await context(bob);
  expect(setup['chatGptPlan']).toBeUndefined();
  expect(setup['chatGptTrial']).toMatchObject({
    refusal: { conversationId: bob.conversationId, turnId: 'limited', reason: 'usage_limit' },
  });
  expect((await trial.authorise()).status).toBe(403);
  expect((await trial.respond()).status).toBe(403);
  await connect();
  expect((await context(bob))['chatGptTrial']).toMatchObject({
    email: 'fixture@example.com', organisationLimitReached: false,
  });
  expect(responses).toHaveBeenCalledOnce();
  expect(refresh).toHaveBeenCalledOnce();
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toHaveLength(1);
  expect(totals(actor.state, actor.now()).monthCents).toBe(0);
});

it.each(['chatGptPlan', 'chatGptTrial'] as const)(
  'refuses a selected %s replaced by a new sign-in before posting a message', async kind => {
    const { actor, bob, context, testPlan, connect, post, send, refresh, responses } =
      await privatePlanMessages();
    if (kind === 'chatGptPlan') await testPlan();
    const original = (await context(bob))[kind];
    if (!original) throw new Error('Missing original offer');
    await connect();
    const replacement = (await context(bob)).chatGptTrial;
    if (!replacement) throw new Error('Missing replacement trial');
    expect(replacement.email).toBe(original.email);
    refresh.mockClear();
    responses.mockClear();
    const before = await actor.store.head();
    const spending = totals(actor.state, actor.now());
    const dispatches = actor.state.dispatches.length;
    const fields = { ...usePlan, chatGptPlanOfferId: original.offerId };
    const refused = await post(bob, 'stale-selection', fields);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ status: 'refused', reason: 'personal_plan_refused' });
    expect(original.offerId).toMatch(/^[0-9a-f]{64}$/u);
    expect(replacement.offerId).not.toBe(original.offerId);
    expect(await actor.store.head()).toBe(before);
    expect(refresh).not.toHaveBeenCalled();
    expect(responses).not.toHaveBeenCalled();
    expect(actor.state.dispatches).toHaveLength(dispatches);
    expect(actor.state.reservations).toEqual([]);
    expect(totals(actor.state, actor.now())).toEqual(spending);

    const choice = { ...usePlan, chatGptPlanOfferId: replacement.offerId };
    const trial = await send(bob, 'replacement-trial', choice);
    const reply = await trial.viaGateway();
    expect(reply.status).toBe(200);
    expect(reply.headers['x-opencrane-payer']).toBe('chatgpt');
    await trial.complete(reply.body);
    expect(responses).toHaveBeenCalledOnce();
    expect(actor.state.reservations).toEqual([]);
    expect(totals(actor.state, actor.now())).toEqual(spending);
  });

it('requires a tested plan choice when an earlier trial offer is no longer shown', async () => {
  const { actor, bob, choosePlan, testPlan, post, responses } = await privatePlanMessages();
  const trial = await choosePlan(bob);
  await testPlan();
  const tested = await choosePlan(bob);
  expect(tested.chatGptPlanOfferId).not.toBe(trial.chatGptPlanOfferId);
  const before = await actor.store.head();
  const refused = await post(bob, 'earlier-trial', trial);
  expect(refused.statusCode).toBe(403);
  expect(refused.json()).toEqual({ status: 'refused', reason: 'personal_plan_refused' });
  expect(await actor.store.head()).toBe(before);
  expect(responses).toHaveBeenCalledOnce();
});

it('keeps model permission and administrative stops ahead of private plan availability', async () => {
  const { actor, bob, context, testPlan, permissions, exchange } = await privatePlanMessages();
  await testPlan();
  const ready = await context(bob);
  expect(ready['chatGptPlan']).toMatchObject({ email: 'fixture@example.com', organisationLimitReached: false });
  exchange.mockClear();
  permissions.mockResolvedValueOnce({ allowed: false, status: 'ok' });
  const denied = await context(bob);
  expect(denied['personalChatIssue']).toBe('model_access');
  expect(denied['chatGptPlan']).toBeUndefined();
  expect(denied['chatGptTrial']).toBeUndefined();
  await actor.configure({ scope: 'global', ceilingCents: 0, setBy: 'admin' });
  const stopped = await context(bob);
  expect(stopped['personalChatIssue']).toBe('spending');
  expect(stopped['chatGptPlan']).toBeUndefined();
  expect(stopped['chatGptTrial']).toBeUndefined();
  expect(exchange).not.toHaveBeenCalled();
});

it.each([
  { route: 'legacy', options: {} },
  { route: 'managed', options: { managedOnly: true, managedModel: 'gpt-6.1-sol' } },
])('answers a member at the monthly cap and refuses the next $route paid turn', async ({ options }) => {
  const { actor, alice, bob, select, send, exchange, reachLimit, choosePlan } = await privatePlanMessages(options);
  const reservation = await reachLimit();
  const before = totals(actor.state, actor.now());
  expect(before.monthCents).toBe(19);

  const choice = await choosePlan(bob);
  exchange.mockClear();
  const personal = await send(bob, 'personal', choice);
  const reply = await personal.viaGateway();
  expect(reply.status).toBe(200);
  expect(reply.headers['x-opencrane-payer']).toBe('chatgpt');
  expect(reply.headers['x-reservation-id']).toBeUndefined();
  expect(readModelEvents(reply.body)).toContainEqual({
    type: 'response.output_text.delta', delta: 'Hello from your computer.',
  });
  const history = await personal.complete(reply.body);
  expect(history).toContainEqual(expect.objectContaining({ text: 'Hello from your computer.' }));
  expect(JSON.stringify(history)).not.toContain(await select(bob, 'personal'));
  const next = await send(alice, 'second');
  expect((await next.viaGateway()).status).toBe(402);
  expect(exchange.mock.calls.length).toBe(1);
  expect(actor.state.reservations).toMatchObject([{ id: reservation, call: { requesterId: 'alice' } }]);
  expect(actor.state.dispatches).toMatchObject([
    { reservationId: reservation, modelCall: { requesterId: 'alice', turnId: 'first' } },
    { modelCall: { requesterId: 'bob', turnId: 'personal', model: 'chatgpt-plan',
      payingGroupId: 'sales' } },
  ]);
  expect(totals(actor.state, actor.now())).toEqual(before);
});

it('keeps linking separate from personal replies without a Responses provider', async () => {
  const setup = await privatePlanMessages({ linkOnly: true });
  const { actor, bob, context, post, send, refresh, responses } = setup;
  const before = await actor.store.head();
  const linked = await context(bob);
  expect(linked['chatGptPlan']).toBeUndefined();
  expect(linked['chatGptTrial']).toBeUndefined();
  const disabled = await post(bob, 'disabled', unknownOffer);
  expect(disabled.statusCode).toBe(503);
  expect(await actor.store.head()).toBe(before);
  const ordinary = await send(bob, 'ordinary');
  expect((await ordinary.respond()).status).toBe(404);
  expect((await ordinary.authorise()).status).toBe(200);
  expect(refresh).not.toHaveBeenCalled();
  expect(responses).not.toHaveBeenCalled();
});

it('never saves a paid message for an unavailable personal choice', async () => {
  const { actor, alice, bob, post, exchange, refresh, responses, choosePlan } = await privatePlanMessages();
  const choice = await choosePlan(bob);
  exchange.mockClear();
  const before = await actor.store.head();
  const missing = await post(alice, 'missing', unknownOffer);
  expect(missing.statusCode).toBe(403);
  expect(missing.json()).toEqual({ status: 'refused', reason: 'personal_plan_refused' });
  exchange.mockRejectedValueOnce(new Error('Service offline'));
  const offline = await post(bob, 'offline', choice);
  expect(offline.statusCode).toBe(503);
  expect(offline.json()).toEqual({ status: 'unavailable', reason: 'personal_plan_unavailable' });
  exchange.mockResolvedValueOnce(Response.json({ status: 'connected' }));
  expect((await post(bob, 'status', choice)).statusCode).toBe(503);
  expect(await actor.store.head()).toBe(before);
  expect(exchange.mock.calls.length).toBe(3);
  expect(refresh.mock.calls.length).toBe(0);
  expect(responses.mock.calls.length).toBe(0);
});

it('signs the exact offer, conversation, message and model before saving the choice', async () => {
  const { actor, bob, post, exchange, confirm, choosePlan } = await privatePlanMessages();
  const before = await actor.store.head();
  const choice = await choosePlan(bob);
  exchange.mockClear();
  const command = { action: 'confirm', conversationId: bob.conversationId,
    turnId: 'signed', model: modelForTask('chat_turn'), offerId: choice.chatGptPlanOfferId };
  function changeOffer(init: RequestInit) {
    return confirm({ ...init, body: JSON.stringify({ ...command, offerId: '0'.repeat(64) }) });
  }
  exchange.mockImplementationOnce(changeOffer);
  expect((await post(bob, 'signed', choice)).statusCode).toBe(403);
  const body = exchange.mock.calls[0]?.[0].body;
  if (typeof body !== 'string') throw new Error('Missing plan confirmation command');
  expect(JSON.parse(body)).toEqual(command);
  expect(await actor.store.head()).toBe(before);
});

it('rejects a client reference and checks chat access before confirming a plan', async () => {
  const { actor, alice, bob, post, exchange, select } = await privatePlanMessages();
  const before = await actor.store.head();
  const chatGptPlanRef = await select(bob, 'copied');
  const malformed = [{ chatGptPlanRef }, { ...usePlan, chatGptPlanRef },
    { useChatGptPlan: false }, { chatGptPlanOfferId: '0'.repeat(64) }];
  for (const fields of malformed) {
    expect((await post(bob, 'copied', fields)).statusCode).toBe(400);
  }
  const legacy = await post(bob, 'legacy', usePlan);
  expect(legacy.statusCode).toBe(403);
  expect(legacy.json()).toEqual({ status: 'refused', reason: 'personal_plan_refused' });
  const other = { ...alice, conversationId: bob.conversationId };
  expect((await post(other, 'denied', unknownOffer)).statusCode).toBe(403);
  expect(exchange.mock.calls.length).toBe(0);
  expect(await actor.store.head()).toBe(before);
});

it('shows fresh private usage on either offer and keeps the choice when usage is unavailable', async () => {
  const now = Math.floor(Date.now() / 1000);
  const window = { windowDurationMins: 300, usedPercent: 100, resetsAt: now + 100 };
  const usage = { checkedAt: now, windows: [window] };
  async function configure(environment: NodeJS.ProcessEnv, responses?: ChatGptResponses) {
    const file = environment['CHATGPT_LINK_CONFIG_FILE']!;
    const limits = { rateLimits: { primary: window } };
    const chatGptGrants = await createChatGptGrantsFromFile(file, undefined, responses,
      account => ({ ...account, checkedAt: now, limits }));
    return { chatGptGrants };
  }
  const { bob, alice, context, exchange, testPlan } = await privatePlanMessages({ configure });
  expect((await context(bob)).chatGptTrial?.usage).toEqual(usage);
  await testPlan();
  expect((await context(bob)).chatGptPlan?.usage).toEqual(usage);
  const plan = { offerId: '1'.repeat(64), tested: false };
  for (const snapshot of [undefined, { ...usage, checkedAt: now - 300 }, { ...usage, subject: 'private' }]) {
    exchange.mockResolvedValueOnce(Response.json({ plan: { ...plan, usage: snapshot } }));
    const result = await context(bob);
    expect(result.chatGptTrial?.offerId).toBe(plan.offerId);
    expect(result.chatGptTrial).not.toHaveProperty('usage');
  }
  const other = await context(alice);
  expect(other.chatGptTrial).toBeUndefined();
  expect(other.chatGptPlan).toBeUndefined();
});

it('keeps the tested personal choice separate from a different managed chat model', async () => {
  const managedModel = 'gpt-6-luna';
  const { actor, bob, context, send, testPlan, refresh, responses, choosePlan } =
    await privatePlanMessages({ managedOnly: true, managedModel });
  const account = { email: 'fixture@example.com', organisationLimitReached: false,
    personalModel: modelForTask('chat_turn'), organisationModel: managedModel };
  const linked = await context(bob);
  expect(linked['personalChatIssue']).toBeUndefined();
  expect(linked['chatGptTrial']).toMatchObject(account);
  expect(linked['chatGptPlan']).toBeUndefined();
  expect(refresh).not.toHaveBeenCalled();
  await testPlan();
  expect((await context(bob))['chatGptPlan']).toMatchObject(account);

  const personal = await send(bob, 'personal', await choosePlan(bob));
  expect((await personal.authorise()).status).toBe(403);
  const answer = await personal.respond();
  expect(answer.status).toBe(200);
  expect(answer.headers['x-opencrane-payer']).toBe('chatgpt');
  expect(answer.headers['x-provider-key']).toBeUndefined();
  expect(answer.headers['x-reservation-id']).toBeUndefined();
  const history = await personal.complete(answer.body);
  expect(history).toContainEqual(expect.objectContaining({
    turnId: 'personal', text: 'Hello from your computer.',
  }));
  expect(actor.state.reservations).toEqual([]);
  expect(totals(actor.state, actor.now()).monthCents).toBe(0);

  const company = await send(bob, 'company');
  expect((await company.respond()).status).toBe(403);
  const paid = await company.authorise();
  expect(paid.status).toBe(200);
  expect(paid.headers['x-opencrane-payer']).toBeUndefined();
  expect(actor.state.reservations).toMatchObject([{
    id: paid.headers['x-reservation-id'],
    call: { requesterId: 'bob', turnId: 'company', providerId: 'primary', model: managedModel },
  }]);
  expect(responses).toHaveBeenCalledTimes(2);
});

it.each(['person', 'assistant'])('keeps company chat available when the %s lacks the personal model grant',
  async denied => {
    const managedModel = 'gpt-6-luna';
    const { actor, bob, context, send, post, testPlan, exchange, permissions, responses, choosePlan } =
      await privatePlanMessages({ managedOnly: true, managedModel });
    await testPlan();
    const queued = await send(bob, 'queued', await choosePlan(bob));
    function companyOnly(kind: string, _id: string, _resource: string, model: string) {
      const allowed = kind !== denied || model === managedModel;
      return Promise.resolve({ status: 'ok' as const, allowed });
    }
    permissions.mockImplementation(companyOnly);
    exchange.mockClear();
    const before = await actor.store.head();
    const setup = await context(bob);
    expect(setup['personalChatIssue']).toBeUndefined();
    expect(setup['chatGptPlan']).toBeUndefined();
    expect(setup['chatGptTrial']).toBeUndefined();
    const refusal = await post(bob, 'refused', unknownOffer);
    expect(refusal.statusCode).toBe(403);
    expect(refusal.json()).toEqual({ status: 'refused', reason: 'personal_plan_refused' });
    expect(await actor.store.head()).toBe(before);
    expect(exchange).not.toHaveBeenCalled();
    expect((await queued.respond()).status).toBe(403);
    expect(responses).toHaveBeenCalledOnce();
    expect(actor.state.reservations).toEqual([]);
    const company = await send(bob, 'company');
    expect((await company.authorise()).status).toBe(200);
  });

it('respects an administrator pause after a private turn starts and before renewal', async () => {
  const { actor, bob, context, post, send, pauseChat, refresh, responses, choosePlan } =
    await privatePlanMessages({ managedOnly: true, managedModel: 'gpt-6-luna' });
  const queued = await send(bob, 'queued', await choosePlan(bob));
  pauseChat();
  expect((await context(bob))['personalChatIssue']).toBe('provider');
  expect((await post(bob, 'paused', unknownOffer)).statusCode).toBe(403);
  expect((await queued.respond()).status).toBe(403);
  expect((await queued.authorise()).status).toBe(403);
  expect(refresh).not.toHaveBeenCalled();
  expect(responses).not.toHaveBeenCalled();
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
});

it('keeps managed-only installations closed to personal sends before switch-on', async () => {
  const { actor, bob, post, context, exchange } = await privatePlanMessages({ managedOnly: true });
  const setup = await context(bob);
  expect(setup['personalChatIssue']).toBe('provider');
  expect(setup['chatGptPlan']).toBeUndefined();
  expect(setup['chatGptTrial']).toBeUndefined();
  const before = await actor.store.head();
  expect((await post(bob, 'managed', unknownOffer)).statusCode).toBe(403);
  expect(await actor.store.head()).toBe(before);
  expect((await post(bob, 'ordinary')).statusCode).toBe(200);
  expect(exchange.mock.calls.length).toBe(0);
});

it('rechecks posting permission after Models confirms the plan', async () => {
  const { actor, bob, binding, post, exchange, confirm, choosePlan } = await privatePlanMessages();
  const before = await actor.store.head();
  const choice = await choosePlan(bob);
  exchange.mockClear();
  const access = memberAuthorisation(binding);
  async function withdraw(init: RequestInit) {
    const reply = await confirm(init);
    vi.spyOn(access, 'conversation').mockResolvedValue({ allowed: false, status: 'ok' });
    return reply;
  }
  exchange.mockImplementationOnce(withdraw);
  expect((await post(bob, 'withdrawn', choice)).statusCode).toBe(403);
  expect(exchange.mock.calls.length).toBe(1);
  expect(await actor.store.head()).toBe(before);
});

it('returns the same receipt only while the signed-in member keeps the same payer and consent', async () => {
  const { actor, bob, post, connect, refresh, responses, choosePlan } = await privatePlanMessages();
  const choice = await choosePlan(bob);
  const first = await post(bob, 'same', choice);
  expect(first.statusCode).toBe(200);
  const saved = await actor.store.head();
  const again = await post(bob, 'same', choice);
  expect(again.json()).toEqual(first.json());
  expect((await post(bob, 'same')).statusCode).toBe(409);
  await connect();
  expect((await post(bob, 'same', choice)).statusCode).toBe(403);
  const replacement = await choosePlan(bob);
  expect((await post(bob, 'same', replacement)).statusCode).toBe(409);
  expect(await actor.store.head()).toBe(saved);
  expect(refresh.mock.calls.length).toBe(0);
  expect(responses.mock.calls.length).toBe(0);
});

it('refuses a queued turn after reconnection without renewing the replacement or charging the organisation',
  async () => {
    const { actor, bob, select, send, connect, refresh, responses } = await privatePlanChats();
    const selected = await select(bob, 'waiting');
    const queued = await send(bob, 'waiting', selected);
    await connect();
    const resumed = await send(bob, 'waiting', selected);
    const reply = await resumed.respond();
    expect(reply.status).toBe(403);
    expect(JSON.parse(reply.body)).toEqual({ status: 'stale' });
    expect((await queued.authorise()).status).toBe(403);
    expect(actor.state.reservations).toEqual([]);
    expect(actor.state.dispatches).toEqual([]);
    expect(responses.mock.calls.length).toBe(0);
    expect(refresh.mock.calls.length).toBe(0);
  });

it('signs only the route choice on initial and renewed passes for the same model', async () => {
  const { actor, bob, send, select, responses } = await privatePlanChats();
  const selected = await select(bob, 'personal');
  const initial = await send(bob, 'personal', selected);
  const renewed = await send(bob, 'personal', selected);
  expect(initial.route).toEqual({ personal: true, hasReference: false });
  expect(renewed.route).toEqual(initial.route);
  const reply = await renewed.respond();
  expect(reply.status).toBe(200);
  await renewed.complete(reply.body);
  const company = await send(bob, 'company');
  expect(company.route).toEqual({ personal: undefined, hasReference: false });
  expect((await company.respond()).status).toBe(403);
  expect(responses).toHaveBeenCalledOnce();
  expect(actor.state.reservations).toEqual([]);
});

it('keeps the saved payer on retry and refuses a paid request before personal dispatch', async () => {
  const { actor, bob, select, send } = await privatePlanChats();
  const selected = await select(bob, 'pinned');
  const turn = await send(bob, 'pinned', selected);
  await expect(send(bob, 'pinned')).rejects.toThrow(ChatConflict);
  expect((await turn.authorise()).status).toBe(403);
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
});

it('refuses a saved reference copied to a different message', async () => {
  const { actor, bob, select, send, refresh, responses } = await privatePlanChats();
  const selected = await select(bob, 'original');
  const other = await send(bob, 'different', selected);
  expect((await other.respond()).status).toBe(403);
  expect((await other.authorise()).status).toBe(403);
  expect(refresh.mock.calls.length).toBe(0);
  expect(responses.mock.calls.length).toBe(0);
  expect(actor.state.dispatches).toEqual([]);
  expect(actor.state.reservations).toEqual([]);
});

it('respects model access withdrawal before renewing a saved personal turn', async () => {
  const { actor, bob, select, send, permissions, refresh, responses } = await privatePlanChats();
  const selected = await select(bob, 'access');
  const turn = await send(bob, 'access', selected);
  permissions.mockResolvedValue({ allowed: false, status: 'ok' });
  expect((await turn.respond()).status).toBe(403);
  expect(refresh.mock.calls.length).toBe(0);
  expect(responses.mock.calls.length).toBe(0);
  expect(actor.state.dispatches).toEqual([]);
  expect(actor.state.reservations).toEqual([]);
});

it('keeps an administrative stop in force for a personal turn', async () => {
  const { actor, bob, select, send, responses } = await privatePlanChats();
  const selected = await select(bob, 'stopped');
  await actor.configure({ scope: 'global', ceilingCents: 0, setBy: 'admin' });
  await expect(send(bob, 'stopped', selected)).rejects.toThrow(BudgetAdmissionRejected);
  expect(responses.mock.calls.length).toBe(0);
  expect(actor.state.dispatches).toEqual([]);
});
