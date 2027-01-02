import { assert } from 'vitest';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { chooseModel, fixturePlanOfferId, fixtureTrialOfferId, mountWelcomeWorkspace,
  sendAfterDisconnect, sendPlanTrial } from '../../../../../../test/support/onboarding/welcome-workspace';
import { typeWorkspaceMessage } from '../../../../../../test/support/conversations/workspace-message';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';

const wire = {
  posted: 'message.posted',
  turnComplete: 'agent.turn_completed',
  messageComplete: 'agent.message_completed',
  turnFailed: 'agent.turn_failed',
  modelError: 'model_error',
  limit: 'usage_limit',
  uncertain: 'uncertain',
  session: 'agent_session',
  team: 'team',
  member: 'member',
} as const;

function clickButton(root: HTMLElement, selector: string): void
{
  const button = root.querySelector<HTMLButtonElement>(selector);
  button?.click();
}

async function checksInitialSetup(): Promise<void>
{
  const account = { email: 'fixture@example.com', organisationLimitReached: true,
    offerId: fixtureTrialOfferId };
  const context: Partial<ChatContext> = { chatGptTrial: account };
  const screen = await mountWelcomeWorkspace(context);
  const { fixture, root, sent, receive, setup } = screen;
  try {
    const chat = fixture.debugElement.injector.get(ChatSessionStore);
    function loaded()
    {
      assert.strictEqual(chat.loading(), false);
    }
    await vi.waitFor(loaded);
    screen.completeWelcome();
    fixture.detectChanges();
    const trial = root.querySelector<HTMLOptionElement>('#test-chatgpt-plan');
    assert.include(trial?.textContent, 'Test my ChatGPT plan');
    assert.notInclude(root.textContent, account.email);
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.strictEqual(chat.canSend('Paid message'), false);
    chooseModel(root, 'test');
    fixture.detectChanges();
    assert.include(root.textContent, 'Your next message will test your ChatGPT plan');
    typeWorkspaceMessage(screen, 'Say hello.');
    assert.deepEqual(sent, []);
    clickButton(root, 'button.send');
    await fixture.whenStable();
    fixture.detectChanges();
    const id = sent[0]!.id;
    assert.deepEqual(sent, [{ id, text: 'Say hello.', useChatGptPlan: true,
      chatGptPlanOfferId: fixtureTrialOfferId }]);
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.lengthOf(setup.mock.calls, 1);
    const time = '2026-12-14T08:00:00Z';
    receive({ id: 'other', time, position: 1, type: wire.posted,
      data: { text: 'Previous question', authorId: 'me' } });
    receive({ id: 'earlier', time, position: 2, type: wire.turnComplete, data: { turnId: 'other' } });
    receive({ id, time, position: 3, type: wire.posted, data: { text: 'Say hello.', authorId: 'me' } });
    receive({ id: 'answer', time, position: 4, type: wire.messageComplete,
      data: { turnId: id, text: 'Hello from your computer.' } });
    await fixture.whenStable();
    fixture.detectChanges();
    assert.include(root.textContent, 'Hello from your computer.');
    assert.lengthOf(setup.mock.calls, 1);
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.strictEqual(chat.canSend('Follow-up'), false);
    delete context['chatGptTrial'];
    context['chatGptPlan'] = { ...account, offerId: fixturePlanOfferId };
    const end = { id: 'done', time, position: 5, type: wire.turnComplete, data: { turnId: id } };
    receive(end);
    await screen.waitForSetup();
    assert.lengthOf(setup.mock.calls, 2);
    assert.strictEqual(root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected, false);
    assert.strictEqual(chat.canSend('Follow-up'), false);
    receive(end);
    await fixture.whenStable();
    assert.lengthOf(setup.mock.calls, 2);
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('checks setup once when the private test finishes and requires a fresh choice',
  checksInitialSetup);

async function sendPlanFollowUp()
{
  const account = { email: 'fixture@example.com', organisationLimitReached: false,
    offerId: fixturePlanOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptPlan: account });
  const { fixture, root, sent, receive } = screen;
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  function loaded()
  {
    assert.strictEqual(chat.loading(), false);
  }
  await vi.waitFor(loaded);
  screen.completeWelcome();
  fixture.detectChanges();
  chooseModel(root, 'plan');
  const text = 'Keep my follow-up';
  typeWorkspaceMessage(screen, text);
  clickButton(root, 'button.send');
  await fixture.whenStable();
  fixture.detectChanges();
  const turnId = sent[0]!.id;
  assert.deepEqual(sent, [{ id: turnId, text, useChatGptPlan: true,
    chatGptPlanOfferId: fixturePlanOfferId }]);
  const time = '2026-12-14T08:00:00Z';
  receive({ id: turnId, time, position: 1, type: wire.posted, data: { text, authorId: 'me' } });
  const failed = { id: 'end', time, position: 2, type: wire.turnFailed,
    data: { turnId, reason: wire.modelError } };
  const refusal: PlanRefusal = { conversationId: 'chat', turnId, reason: wire.limit };
  const context = { memberId: 'me', assistantId: 'assistant', chatGptPlan: { ...account, refusal } };
  return { ...screen, chat, text, failed, context, refusal };
}

async function refreshesAfterReset(): Promise<void>
{
  const { fixture, root, sent, receive, setup, waitForSetup, failed, context, chat, text } =
    await sendPlanFollowUp();
  try {
    const now = Math.floor(Date.now() / 1000);
    function reading(checkedAt: number, usedPercent: number)
    {
      const windows = [{ usedPercent, windowDurationMins: 300, resetsAt: now + 600 }];
      const usage = { checkedAt, windows, manualResets: { availableCount: 1, expiresAt: [] } };
      return Response.json({ ...context, chatGptPlan: { ...context.chatGptPlan, usage } });
    }
    setup.mockResolvedValueOnce(reading(now - 10, 100));
    receive(failed);
    await waitForSetup();
    assert.include(root.textContent, 'Use reset in ChatGPT');
    setup.mockResolvedValueOnce(reading(now, 5));
    await chat.assignment.recheck();
    fixture.detectChanges();
    assert.include(root.textContent, '95% remaining');
    assert.notInclude(root.textContent, 'Use reset in ChatGPT');
    assert.notInclude(root.textContent, 'Plan limit reached');
    assert.isNull(root.querySelector('.switch-organisation'));
    assert.strictEqual(chat.drafts.text(), text);
    assert.strictEqual(chat.assignment.payment(), 'plan');
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('shows fresh allowance after a reset without sending the restored draft',
  refreshesAfterReset);

type PlanRefusal = {
  conversationId: string;
  turnId: string;
  reason: typeof failedFollowUps[number][0];
};

const identityFields = ['turnId', 'conversationId'] as const;
const failedFollowUps = [
  [wire.limit, 'You reached a ChatGPT plan limit.'],
  ['rate_limited', 'ChatGPT is temporarily limiting requests. Try again later.'],
  ['usage_unavailable', 'ChatGPT could not check your plan usage. Try again later.'],
  [wire.uncertain, 'We couldn’t confirm a reply. ChatGPT may have processed your message.'],
] as const;

async function restoresAfterRefusal(reason: typeof failedFollowUps[number][0], message: string): Promise<void>
{
  const { fixture, root, sent, receive, setup, waitForSetup, text, failed, context, refusal } =
    await sendPlanFollowUp();
  try {
    refusal.reason = reason;
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    const status = root.querySelector('.personal-payer [role="status"]');
    assert.strictEqual(status?.textContent?.trim(), message);
    const links = root.querySelectorAll('.personal-payer a[href="https://chatgpt.com/settings/usage"]');
    assert.lengthOf(links, 1);
    assert.strictEqual(links[0]?.textContent?.trim(), 'Manage usage');
    assert.strictEqual(root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected, true);
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('#message')?.value, text);
    receive({ ...failed, id: 'repeated', position: 3 });
    await fixture.whenStable();
    assert.lengthOf(setup.mock.calls, 2);
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it.each(failedFollowUps)('restores text and keeps the payer after %s',
  restoresAfterRefusal);

async function retainsLaterEdits(reason: typeof failedFollowUps[number][0], message: string): Promise<void>
{
  const screen = await sendPlanFollowUp();
  const { fixture, root, sent, receive, setup, waitForSetup, failed, context, refusal } = screen;
  try {
    refusal.reason = reason;
    const field = typeWorkspaceMessage(screen, 'My newer draft');
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    assert.strictEqual(field.value, 'My newer draft');
    assert.include(root.textContent, message);
    assert.lengthOf(sent, 1);
    clickButton(root, 'button.send');
    await fixture.whenStable();
    fixture.detectChanges();
    assert.lengthOf(sent, 2);
    assert.deepInclude(sent[1], { text: 'My newer draft', useChatGptPlan: true });
    assert.notStrictEqual(sent[1]?.id, sent[0]?.id);
    const status = root.querySelector('.personal-payer [role="status"]');
    assert.strictEqual(status?.textContent?.trim(), 'Using ChatGPT plan');
    assert.notInclude(root.textContent, message);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it.each(failedFollowUps)('keeps newer edits after %s and waits for a new send',
  retainsLaterEdits);

async function rejectsDifferentRefusal(field: typeof identityFields[number]): Promise<void>
{
  const { fixture, root, sent, receive, setup, waitForSetup, failed, context, refusal } =
    await sendPlanFollowUp();
  try {
    refusal[field] = 'different';
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    assert.notInclude(root.textContent, 'You reached a ChatGPT plan limit.');
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('#message')?.value, '');
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it.each(identityFields)('ignores a refusal with a different %s',
  rejectsDifferentRefusal);

async function replacesPlan(): Promise<void>
{
  const { fixture, root, chat, sent, receive, setup, waitForSetup, failed } = await sendPlanFollowUp();
  try {
    const chatGptTrial = { organisationLimitReached: false, offerId: fixtureTrialOfferId };
    setup.mockResolvedValueOnce(Response.json({ memberId: 'me', assistantId: 'assistant', chatGptTrial }));
    receive(failed);
    await waitForSetup();
    assert.isOk(root.querySelector('#test-chatgpt-plan'));
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.notInclude(root.textContent, 'You reached a ChatGPT plan limit.');
    assert.strictEqual(chat.canSend('Another question'), false);
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('checks a replacement account afresh instead of carrying over the old plan choice',
  replacesPlan);

const lostAccessCases = [
  { reason: wire.limit, member: 'me', history: 403, send: sendPlanFollowUp },
  { reason: wire.uncertain, member: 'another', history: 200, send: sendPlanFollowUp },
  { reason: wire.uncertain, member: 'me', history: 403, send: lostTrial },
  { reason: wire.uncertain, member: 'another', history: 200, send: lostTrial },
] as const;

async function clearsChangedMember(test: typeof lostAccessCases[number]): Promise<void>
{
  const screen = await test.send();
  const { fixture, chat, sent, receive, setup, setHistoryStatus, waitForSetup, failed, context } = screen;
  try {
    screen.refusal.reason = test.reason;
    context.memberId = test.member;
    setHistoryStatus(test.history);
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    assert.strictEqual(chat.denied(), true);
    assert.strictEqual(chat.drafts.text(), '');
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it.each(lostAccessCases)('clears private data after $send with member $member and history $history',
  clearsChangedMember);

async function rechecksPlan(): Promise<void>
{
  const { fixture, root, sent, receive, setup, waitForSetup, failed, context, text } =
    await sendPlanFollowUp();
  try {
    const unavailable = { memberId: 'me', assistantId: 'assistant', personalChatIssue: 'unavailable' };
    setup.mockResolvedValueOnce(Response.json(unavailable));
    receive(failed);
    await waitForSetup();
    assert.isNull(root.querySelector('#message'));
    setup.mockResolvedValueOnce(Response.json(context));
    clickButton(root, 'oc-chat-setup button');
    await waitForSetup();
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('#message')?.value, text);
    assert.include(root.textContent, 'You reached a ChatGPT plan limit.');
    assert.lengthOf(setup.mock.calls, 3);
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('recovers once after the plan check was unavailable and the member checks again',
  rechecksPlan);

async function keepsManualChoice(): Promise<void>
{
  const { fixture, root, chat, sent, receive, setup, end, eligible, waitForSetup } = await sendPlanTrial();
  try {
    receive(end);
    await waitForSetup();
    assert.lengthOf(setup.mock.calls, 2);
    receive({ ...end, id: 'repeated', position: 3 });
    await fixture.whenStable();
    assert.lengthOf(setup.mock.calls, 2);
    assert.strictEqual(chat.canSend('Follow-up'), false);
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    setup.mockResolvedValueOnce(Response.json(eligible));
    clickButton(root, '#check-chatgpt-plan');
    await fixture.whenStable();
    fixture.detectChanges();
    assert.strictEqual(root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected, false);
    assert.lengthOf(setup.mock.calls, 3);
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps an unconfirmed result manual even if the completion is repeated',
  keepsManualChoice);

async function ignoresLateTrial(): Promise<void>
{
  const { fixture, root, chat, sent, receive, setup, end, eligible, waitForSetup } = await sendPlanTrial();
  try {
    const reply = deferredReply();
    setup.mockReturnValueOnce(reply.promise);
    receive(end);
    fixture.detectChanges();
    assert.lengthOf(setup.mock.calls, 2);
    chat.newSession();
    reply.release(Response.json(eligible));
    await waitForSetup();
    assert.strictEqual(chat.selected(), '');
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.strictEqual(root.querySelector<HTMLOptionElement>('#test-chatgpt-plan')?.disabled, false);
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('ignores a late trial result after leaving the conversation',
  ignoresLateTrial);

async function clearsAfterIdentityChange(): Promise<void>
{
  const { fixture, root, chat, sent, receive, setup, end, eligible, waitForSetup } = await sendPlanTrial();
  try {
    chat.drafts.edit('Private follow-up');
    setup.mockResolvedValueOnce(Response.json({ ...eligible, memberId: 'someone-else' }));
    receive(end);
    await waitForSetup();
    assert.strictEqual(chat.denied(), true);
    assert.strictEqual(chat.drafts.text(), '');
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('clears private data when the trial check returns a different member',
  clearsAfterIdentityChange);

/** Give the composer the saved failure and the separate result of the private plan check. */
async function lostTrial()
{
  const screen = await sendPlanTrial();
  const { turnId } = screen.end.data;
  const failed = { ...screen.end, type: wire.turnFailed, data: { turnId, reason: wire.modelError } };
  const refusal: PlanRefusal = { conversationId: 'chat', turnId, reason: wire.uncertain };
  const chatGptTrial = { organisationLimitReached: true, refusal, offerId: fixtureTrialOfferId };
  const context = { memberId: 'me', assistantId: 'assistant', chatGptTrial };
  return { ...screen, failed, context, refusal };
}

async function recoversLostTrial(): Promise<void>
{
  const { fixture, root, chat, sent, receive, setup, failed, context, waitForSetup } = await lostTrial();
  try {
    const text = 'Test my plan';
    assert.deepEqual(sent, [{ id: failed.data.turnId, text, useChatGptPlan: true,
      chatGptPlanOfferId: fixtureTrialOfferId }]);
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('#message')?.value, '');
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('#message')?.value, text);
    assert.include(root.textContent, 'ChatGPT may have processed your message.');
    assert.include(root.textContent, 'Plan access is unconfirmed.');
    const draft = root.querySelector<HTMLTextAreaElement>('#message')!;
    assert.strictEqual(draft.disabled, true);
    assert.strictEqual(draft.classList.contains('show-draft'), true);
    assert.isNull(root.querySelector('button.send'));
    assert.include(root.textContent, 'Reply incomplete');
    assert.notInclude(root.textContent, 'Reply failed');
    assert.notInclude(root.textContent, 'Your organisation pays');
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.strictEqual(chat.canSend(text), false);
    receive({ ...failed, id: 'repeated', position: 3 });
    await fixture.whenStable();
    assert.lengthOf(setup.mock.calls, 2);
    assert.lengthOf(sent, 1);
    chooseModel(root, 'test');
    fixture.detectChanges();
    assert.notInclude(root.textContent, 'ChatGPT may have processed your message.');
    assert.lengthOf(sent, 1);
    clickButton(root, 'button.send');
    await fixture.whenStable();
    assert.lengthOf(sent, 2);
    assert.deepInclude(sent[1], { text, useChatGptPlan: true });
    assert.notStrictEqual(sent[1]?.id, failed.data.turnId);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('recovers a lost first trial at the company limit without qualifying or repeating it',
  recoversLostTrial);

async function distinguishesLostReply(): Promise<void>
{
  const screen = await lostTrial();
  const { fixture, root, receive, setup, failed, context, refusal, waitForSetup, sent } = screen;
  try {
    refusal.reason = wire.limit;
    const field = typeWorkspaceMessage(screen, 'A newer draft');
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    assert.strictEqual(field.value, 'A newer draft');
    assert.strictEqual(field.classList.contains('show-draft'), true);
    assert.strictEqual(field.disabled, true);
    assert.include(root.textContent, 'You reached a ChatGPT plan limit.');
    assert.notInclude(root.textContent, 'ChatGPT may have processed your message.');
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps newer text and distinguishes a limited trial from a lost reply',
  distinguishesLostReply);

async function preservesTrialPayer(): Promise<void>
{
  const screen = await lostTrial();
  const { fixture, root, chat, sent, receive, setup, failed, context, eligible, waitForSetup } = screen;
  try {
    context.chatGptTrial.organisationLimitReached = false;
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    assert.strictEqual(chat.canSend('Test my plan'), false);
    eligible.chatGptPlan.organisationLimitReached = false;
    setup.mockResolvedValueOnce(Response.json(eligible));
    clickButton(root, '#check-chatgpt-plan');
    await waitForSetup();
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('#message')?.value, 'Test my plan');
    assert.strictEqual(root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected, false);
    assert.strictEqual(chat.canSend('Test my plan'), false);
    assert.notInclude(root.textContent, 'Your organisation pays');
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('does not switch a recovered trial to company payment when another test succeeds',
  preservesTrialPayer);

async function ignoresDifferentTrial(field: typeof identityFields[number]): Promise<void>
{
  const screen = await lostTrial();
  const { fixture, root, sent, setup, context, receive, failed, refusal, waitForSetup } = screen;
  try {
    refusal[field] = 'different';
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('#message')?.value, '');
    assert.notInclude(root.textContent, 'ChatGPT may have processed your message.');
    assert.notInclude(root.textContent, 'Your draft is still here.');
    assert.isOk(root.querySelector('#check-chatgpt-plan'));
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it.each(identityFields)('keeps a trial unconfirmed for a different %s',
  ignoresDifferentTrial);

async function retainsFailedTrial(): Promise<void>
{
  const { fixture, root, chat, sent, receive, setup, end } = await sendPlanTrial();
  try {
    receive({ ...end, type: wire.turnFailed });
    await fixture.whenStable();
    fixture.detectChanges();
    assert.isUndefined(chat.active());
    assert.lengthOf(setup.mock.calls, 1);
    assert.isOk(root.querySelector('#check-chatgpt-plan'));
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('leaves a failed trial for manual recovery',
  retainsFailedTrial);

async function survivesTrialOutage(): Promise<void>
{
  const chatGptTrial = { organisationLimitReached: false, offerId: fixtureTrialOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptTrial });
  const { fixture, root, sent } = screen;
  try {
    const chat = fixture.debugElement.injector.get(ChatSessionStore);
    function loaded()
    {
      assert.strictEqual(chat.loading(), false);
    }
    await vi.waitFor(loaded);
    screen.completeWelcome();
    screen.interruptPlan();
    fixture.detectChanges();
    assert.include(root.textContent, 'Your organisation pays');
    const field = typeWorkspaceMessage(screen, 'Test this message');
    chooseModel(root, 'test');
    assert.strictEqual(await chat.send(field.value), false);
    fixture.detectChanges();
    assert.strictEqual(field.value, 'Test this message');
    assert.lengthOf(sent, 1);
    assert.deepInclude(sent[0], { text: field.value, useChatGptPlan: true });
    assert.strictEqual(await chat.send(field.value), true);
    assert.deepEqual(sent[1], sent[0]);
    chat.newSession();
    await chat.select('chat');
    const time = '2026-12-14T08:00:00Z';
    const turnId = sent[0]!.id;
    screen.receive({ id: turnId, time, position: 1, type: wire.posted,
      data: { text: 'Test this message', authorId: 'me' } });
    screen.receive({ id: 'end', time, position: 2, type: wire.turnComplete, data: { turnId } });
    await fixture.whenStable();
    fixture.detectChanges();
    assert.lengthOf(screen.setup.mock.calls, 1);
    assert.isUndefined(chat.active());
    assert.strictEqual(chat.canSend('Follow-up'), false);
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    const another = root.querySelector<HTMLOptionElement>('#test-chatgpt-plan');
    assert.isOk(another);
    chooseModel(root, 'test');
    fixture.detectChanges();
    assert.strictEqual(chat.canSend('A new test'), true);
    assert.include(root.textContent, 'Your next message will test your ChatGPT plan');
    assert.lengthOf(sent, 2);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps a test through an outage and requires a fresh request when the plan remains unconfirmed',
  survivesTrialOutage);

async function requiresPlanChoice(): Promise<void>
{
  const chatGptPlan = { email: 'fixture@example.com', organisationLimitReached: true,
    offerId: fixturePlanOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptPlan });
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSessionStore);
    function loaded()
    {
      assert.strictEqual(chat.loading(), false);
    }
    await vi.waitFor(loaded);
    screen.fixture.detectChanges();
    assert.include(screen.root.textContent, 'Organisation limit reached');
    assert.notInclude(screen.root.textContent, chatGptPlan.email);
    assert.strictEqual(await chat.send('Hello'), false);
    assert.lengthOf(screen.sent, 0);
    const choice = screen.root.querySelector<HTMLSelectElement>('#chat-model-choice');
    assert.strictEqual(choice?.value, 'organisation');
    chooseModel(screen.root, 'plan');
    screen.fixture.detectChanges();
    assert.include(screen.root.textContent, 'Using ChatGPT plan');
    assert.isOk(screen.root.querySelector('a[href="https://chatgpt.com/settings/usage"]'));
    assert.isOk(screen.root.querySelector('#message'));
    assert.lengthOf(screen.sent, 0);
    chat.drafts.edit('Hello');
    chat.newSession();
    screen.fixture.detectChanges();
    assert.strictEqual(chat.canSend('A different draft'), false);
    await chat.select('chat');
    screen.fixture.detectChanges();
    assert.strictEqual(chat.drafts.text(), 'Hello');
    assert.strictEqual(screen.root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected, true);
    screen.completeWelcome();
    assert.strictEqual(await chat.send('Hello'), true);
    const id = screen.sent[0]?.id;
    assert.isOk(id);
    assert.deepEqual(screen.sent, [{ id, text: 'Hello', useChatGptPlan: true,
      chatGptPlanOfferId: fixturePlanOfferId }]);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('requires a choice at the organisation limit and sends the originally selected offer',
  requiresPlanChoice);

async function restoresAfterReconnect(): Promise<void>
{
  const { fixture, root, sent, chat, account, context, text } = await sendAfterDisconnect();
  try {
    assert.lengthOf(sent, 1);
    assert.deepInclude(sent[0], { text, useChatGptPlan: true });
    assert.strictEqual(chat.drafts.text(), text);
    assert.strictEqual(chat.selected(), 'chat');
    assert.strictEqual(chat.queued(), false);
    assert.strictEqual(chat.canSend(text), false);
    assert.notInclude(root.textContent, account.email);
    assert.notInclude(root.textContent, 'Your organisation pays');
    const reconnect = root.querySelector<HTMLAnchorElement>('.personal-payer a[href="/account"]');
    assert.include(reconnect?.textContent, 'Reconnect');
    assert.strictEqual(reconnect?.target, '_blank');
    context['chatGptTrial'] = { ...account, offerId: fixtureTrialOfferId };
    clickButton(root, '#check-chatgpt-plan');
    await fixture.whenStable();
    fixture.detectChanges();
    assert.strictEqual(chat.canSend(text), false);
    chooseModel(root, 'test');
    fixture.detectChanges();
    assert.strictEqual(chat.canSend(text), true);
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('#message')?.value, text);
    assert.lengthOf(sent, 1);
    clickButton(root, 'button.send');
    await fixture.whenStable();
    assert.lengthOf(sent, 2);
    assert.deepInclude(sent[1], { text, useChatGptPlan: true });
    assert.notStrictEqual(sent[1]?.id, sent[0]?.id);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps the private draft after disconnect and waits for a new choice after reconnection',
  restoresAfterReconnect);

async function checksReplacementAccount(): Promise<void>
{
  const screen = await sendAfterDisconnect(200, 'me', true, true);
  const { fixture, root, sent, chat, account, text } = screen;
  try {
    assert.lengthOf(sent, 1);
    assert.deepInclude(sent[0], { text, useChatGptPlan: true,
      chatGptPlanOfferId: fixturePlanOfferId });
    assert.strictEqual(chat.drafts.text(), text);
    assert.strictEqual(chat.canSend(text), false);
    assert.strictEqual(chat.queued(), false);
    assert.notInclude(root.textContent, account.email);
    const trial = root.querySelector<HTMLOptionElement>('#test-chatgpt-plan');
    assert.strictEqual(trial?.disabled, false);
    assert.isNull(root.querySelector('#use-chatgpt-plan'));
    assert.lengthOf(sent, 1);
    chooseModel(root, 'test');
    fixture.detectChanges();
    assert.strictEqual(chat.canSend(text), true);
    assert.lengthOf(sent, 1);
    assert.strictEqual(await chat.send(text), true);
    assert.lengthOf(sent, 2);
    assert.deepInclude(sent[1], { text, useChatGptPlan: true,
      chatGptPlanOfferId: fixtureTrialOfferId });
    assert.notStrictEqual(sent[1]?.id, sent[0]?.id);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('requires a new trial choice for a replacement sign-in with the same email',
  checksReplacementAccount);

const refusalCases = [
  { status: 401, member: 'me' },
  { status: 403, member: 'me' },
  { status: 200, member: 'someone-else' },
] as const;

async function refusesAfterAccessChange(test: typeof refusalCases[number]): Promise<void>
{
  const { fixture, root, sent, chat, account } = await sendAfterDisconnect(test.status, test.member);
  try {
    assert.lengthOf(sent, 1);
    assert.include(root.textContent, 'You no longer have access');
    assert.notInclude(root.textContent, 'Reconnect ChatGPT');
    assert.notInclude(root.textContent, account.email);
    assert.strictEqual(chat.drafts.text(), '');
    assert.strictEqual(chat.drafts.submitted(), '');
    assert.deepEqual(chat.conversations(), []);
    assert.strictEqual(chat.queued(), false);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it.each(refusalCases)('clears private state after a plan refusal with history $status and member $member',
  refusesAfterAccessChange);

async function offersReconnect(): Promise<void>
{
  const screen = await sendAfterDisconnect(503, 'me', true);
  const { fixture, root, sent, chat, text } = screen;
  try {
    assert.notInclude(root.textContent, 'Reconnect ChatGPT');
    assert.strictEqual(chat.canSend(text), false);
    screen.setHistoryStatus(200);
    clickButton(root, 'oc-chat-setup button');
    await fixture.whenStable();
    fixture.detectChanges();
    assert.include(root.textContent, 'Reconnect ChatGPT');
    assert.notInclude(root.textContent, 'Use organisation budget');
    assert.strictEqual(chat.drafts.text(), text);
    assert.strictEqual(chat.canSend(text), false);
    assert.lengthOf(sent, 1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('offers reconnection at the spending limit only after confirming chat access',
  offersReconnect);

async function retriesOriginalCommand(): Promise<void>
{
  const chatGptPlan = { email: 'fixture@example.com', organisationLimitReached: false,
    offerId: fixturePlanOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptPlan });
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSessionStore);
    function loaded()
    {
      assert.strictEqual(chat.loading(), false);
    }
    await vi.waitFor(loaded);
    screen.fixture.detectChanges();
    assert.include(screen.root.textContent, 'Your organisation pays');
    const choice = screen.root.querySelector<HTMLSelectElement>('#chat-model-choice');
    chooseModel(screen.root, 'plan');
    screen.completeWelcome();
    screen.interruptPlan();
    chat.drafts.edit('My question');
    assert.strictEqual(await chat.send('My question'), false);
    screen.fixture.detectChanges();
    assert.lengthOf(screen.sent, 1);
    assert.deepInclude(screen.sent[0], { useChatGptPlan: true, text: 'My question' });
    assert.strictEqual(chat.drafts.text(), 'My question');
    assert.strictEqual(choice?.disabled, true);
    assert.strictEqual(await chat.send('My question'), true);
    assert.lengthOf(screen.sent, 2);
    assert.deepEqual(screen.sent[1], screen.sent[0]);
    const row = chat.conversations()[0];
    if (row?.mode !== wire.session)
      throw new Error('Missing conversation');
    chat.newSession();
    chat.sessions.showSessions([{ ...row, assistantKind: wire.team, conversationId: 'shared' }]);
    await chat.select('shared');
    screen.fixture.detectChanges();
    assert.isNull(screen.root.querySelector('#use-chatgpt-plan'));
    assert.notInclude(screen.root.textContent, chatGptPlan.email);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps the chosen payer and message id on a manual retry after a plan outage',
  retriesOriginalCommand);

async function personalSetup()
{
  const context: Partial<ChatContext> = { personalChatIssue: 'welcome', role: wire.member };
  const screen = await mountWelcomeWorkspace(context);
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSessionStore);
    function loaded()
    {
      assert.strictEqual(chat.loading(), false);
      screen.fixture.detectChanges();
    }
    await vi.waitFor(loaded);
    assert.isOk(screen.root.querySelector('a[href="/welcome"]'));
    assert.strictEqual(chat.canSend('Hello'), false);
    chat.newSession();
    screen.fixture.detectChanges();
    assert.isNull(screen.root.querySelector('.starter'));
    assert.isNull(screen.root.querySelector('#attach-toggle'));
    assert.isOk(screen.root.querySelector('a[href="/workspace/direct"]'));
    assert.strictEqual(await chat.send('Hello'), false);
    assert.lengthOf(screen.sent, 0);
    context.personalChatIssue = 'provider';
    const retry = screen.root.querySelector<HTMLButtonElement>('oc-chat-setup button');
    retry?.click();
    await screen.fixture.whenStable();
    screen.fixture.detectChanges();
    assert.include(screen.root.textContent, 'your admin');
    assert.isNull(screen.root.querySelector('a[href="/org/models"]'));
    assert.isNull(screen.root.querySelector('a[href="/welcome"]'));
    Reflect.deleteProperty(context, 'personalChatIssue');
    clickButton(screen.root, 'oc-chat-setup button');
    await screen.fixture.whenStable();
    screen.fixture.detectChanges();
    assert.strictEqual(chat.canSend('Hello'), true);
    assert.isOk(screen.root.querySelector('.starter'));
    assert.strictEqual(document.activeElement?.id, 'message');
    assert.lengthOf(screen.sent, 0);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}

it('explains skipped setup before Send or upload, then rechecks without posting', personalSetup);

async function retainsUnsentDraft()
{
  const context: Partial<ChatContext> = {};
  const screen = await mountWelcomeWorkspace(context);
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSessionStore);
    function ready()
    {
      assert.strictEqual(chat.loading(), false);
      screen.fixture.detectChanges();
    }
    await vi.waitFor(ready);
    chat.newSession();
    screen.fixture.detectChanges();
    const message = 'Help me prepare for Monday';
    typeWorkspaceMessage(screen, message);

    context.personalChatIssue = 'provider';
    await chat.assignment.recheck();
    screen.fixture.detectChanges();
    assert.isNull(screen.root.querySelector('#message'));
    const retry = screen.root.querySelector<HTMLButtonElement>('oc-chat-setup button');
    if (!retry)
      throw new Error('Missing chat setup check');

    delete context.personalChatIssue;
    retry.click();
    await screen.fixture.whenStable();
    screen.fixture.detectChanges();
    const restored = screen.root.querySelector<HTMLTextAreaElement>('#message');
    assert.strictEqual(restored?.value, message);
    assert.lengthOf(screen.sent, 0);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps a draft without sending it while an admin restores the model', retainsUnsentDraft);

async function teamOnly()
{
  const screen = await mountWelcomeWorkspace({ personalChatIssue: 'unassigned', assistantId: null });
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSessionStore);
    function loaded()
    {
      assert.strictEqual(chat.loading(), false);
    }
    await vi.waitFor(loaded);
    chat.newSession();
    screen.fixture.componentInstance['view'].resized(1100);
    screen.fixture.detectChanges();
    assert.include(screen.root.textContent, 'set up for team conversations');
    assert.notInclude(screen.root.textContent, 'Setting up your assistant');
    assert.isOk(screen.root.querySelector('a[href="/workspace/shared"]'));
    const colleague = screen.root.querySelector('oc-chat-setup a[href="/workspace/direct"]');
    assert.include(colleague?.textContent, 'Message a colleague');
    assert.strictEqual(chat.canSend('Hello'), false);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps the invitation without an assistant distinct from pending assignment', teamOnly);

async function readOnlyTeam()
{
  const screen = await mountWelcomeWorkspace({ personalChatIssue: 'read_only' });
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSessionStore);
    function loaded()
    {
      assert.strictEqual(chat.loading(), false);
      assert.strictEqual(chat.selected(), 'chat');
    }
    await vi.waitFor(loaded);
    const row = chat.conversations()[0]!;
    if (row.mode !== wire.session)
      throw new Error('Expected an assistant session');
    chat.sessions.showSessions([{ ...row, assistantKind: wire.team, payingGroupId: 'sales-group' }]);
    screen.fixture.detectChanges();
    assert.strictEqual(chat.teamSession(), true);
    assert.strictEqual(chat.setupIssue(), 'read_only');
    assert.strictEqual(chat.canSend('Hello'), false);
    assert.isNull(screen.root.querySelector('#message'));
    const requiresWelcome = 'welcome';
    chat.assignment.apply({
      memberId: 'me', assistantId: 'assistant', personalChatIssue: requiresWelcome,
    });
    screen.fixture.detectChanges();
    assert.isUndefined(chat.setupIssue());
    assert.strictEqual(chat.canSend('Hello'), true);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('checks workspace restrictions in shared sessions without requiring personal setup', readOnlyTeam);
