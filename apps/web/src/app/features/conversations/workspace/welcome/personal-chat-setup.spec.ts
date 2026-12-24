import type { ChatContext } from '@opencrane/protocol';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { chooseModel, fixturePlanOfferId, fixtureTrialOfferId, mountWelcomeWorkspace,
  sendAfterDisconnect, sendPlanTrial } from '../../../../../../test/support/welcome-workspace';
import { typeWorkspaceMessage } from '../../../../../../test/support/workspace-message';
import { ChatSession } from '../../../../../../state/conversations/chat-session';

it('checks setup once when the private test finishes and requires a fresh choice', async () => {
  const account = { email: 'fixture@example.com', organisationLimitReached: true,
    offerId: fixtureTrialOfferId };
  const context: Partial<ChatContext> = { chatGptTrial: account };
  const screen = await mountWelcomeWorkspace(context);
  const { fixture, root, sent, receive, setup } = screen;
  try {
    const chat = fixture.debugElement.injector.get(ChatSession);
    function loaded() {
      expect(chat.loading()).toBe(false);
    }
    await vi.waitFor(loaded);
    screen.completeWelcome();
    fixture.detectChanges();
    const trial = root.querySelector<HTMLOptionElement>('#test-chatgpt-plan');
    expect(trial?.textContent).toContain('Test my ChatGPT plan');
    expect(root.textContent).not.toContain(account.email);
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(chat.canSend('Paid message')).toBe(false);
    chooseModel(root, 'test');
    fixture.detectChanges();
    expect(root.textContent).toContain('Your next message will test your ChatGPT plan');
    typeWorkspaceMessage(screen, 'Say hello.');
    expect(sent).toEqual([]);
    root.querySelector<HTMLButtonElement>('button.send')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const id = sent[0]!.id;
    expect(sent).toEqual([{ id, text: 'Say hello.', useChatGptPlan: true,
      chatGptPlanOfferId: fixtureTrialOfferId }]);
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(setup).toHaveBeenCalledOnce();
    const time = '2026-12-14T08:00:00Z';
    receive({ id: 'other', time, position: 1, type: 'message.posted',
      data: { text: 'Previous question', authorId: 'me' } });
    receive({ id: 'earlier', time, position: 2, type: 'agent.turn_completed', data: { turnId: 'other' } });
    receive({ id, time, position: 3, type: 'message.posted', data: { text: 'Say hello.', authorId: 'me' } });
    receive({ id: 'answer', time, position: 4, type: 'agent.message_completed',
      data: { turnId: id, text: 'Hello from your computer.' } });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.textContent).toContain('Hello from your computer.');
    expect(setup).toHaveBeenCalledOnce();
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(chat.canSend('Follow-up')).toBe(false);
    delete context['chatGptTrial'];
    context['chatGptPlan'] = { ...account, offerId: fixturePlanOfferId };
    const end = { id: 'done', time, position: 5, type: 'agent.turn_completed', data: { turnId: id } };
    receive(end);
    await screen.waitForSetup();
    expect(setup).toHaveBeenCalledTimes(2);
    expect(root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected).toBe(false);
    expect(chat.canSend('Follow-up')).toBe(false);
    receive(end);
    await fixture.whenStable();
    expect(setup).toHaveBeenCalledTimes(2);
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

async function sendPlanFollowUp() {
  const account = { email: 'fixture@example.com', organisationLimitReached: false,
    offerId: fixturePlanOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptPlan: account });
  const { fixture, root, sent, receive } = screen;
  const chat = fixture.debugElement.injector.get(ChatSession);
  function loaded() {
    expect(chat.loading()).toBe(false);
  }
  await vi.waitFor(loaded);
  screen.completeWelcome();
  fixture.detectChanges();
  chooseModel(root, 'plan');
  const text = 'Keep my follow-up';
  typeWorkspaceMessage(screen, text);
  root.querySelector<HTMLButtonElement>('button.send')?.click();
  await fixture.whenStable();
  fixture.detectChanges();
  const turnId = sent[0]!.id;
  expect(sent).toEqual([{ id: turnId, text, useChatGptPlan: true,
    chatGptPlanOfferId: fixturePlanOfferId }]);
  const time = '2026-12-14T08:00:00Z';
  receive({ id: turnId, time, position: 1, type: 'message.posted', data: { text, authorId: 'me' } });
  const failed = { id: 'end', time, position: 2, type: 'agent.turn_failed',
    data: { turnId, reason: 'model_error' } };
  const refusal = { conversationId: 'chat', turnId, reason: 'usage_limit' };
  const context = { memberId: 'me', assistantId: 'assistant', chatGptPlan: { ...account, refusal } };
  return { ...screen, chat, text, failed, context, refusal };
}

it('shows fresh allowance after a reset without sending the restored draft', async () => {
  const { fixture, root, sent, receive, setup, waitForSetup, failed, context, chat, text } =
    await sendPlanFollowUp();
  try {
    const now = Math.floor(Date.now() / 1000);
    function reading(checkedAt: number, usedPercent: number) {
      const windows = [{ usedPercent, windowDurationMins: 300, resetsAt: now + 600 }];
      const usage = { checkedAt, windows, manualResets: { availableCount: 1, expiresAt: [] } };
      return Response.json({ ...context, chatGptPlan: { ...context.chatGptPlan, usage } });
    }
    setup.mockResolvedValueOnce(reading(now - 10, 100));
    receive(failed);
    await waitForSetup();
    expect(root.textContent).toContain('Use reset in ChatGPT');
    setup.mockResolvedValueOnce(reading(now, 5));
    await chat.assignment.recheck();
    fixture.detectChanges();
    expect(root.textContent).toContain('95% remaining');
    expect(root.textContent).not.toContain('Use reset in ChatGPT');
    expect(root.textContent).not.toContain('Plan limit reached');
    expect(root.querySelector('.switch-organisation')).toBeNull();
    expect(chat.drafts.text()).toBe(text);
    expect(chat.assignment.payment()).toBe('plan');
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

const failedFollowUps = [
  ['usage_limit', 'You reached a ChatGPT plan limit.'],
  ['rate_limited', 'ChatGPT is temporarily limiting requests. Try again later.'],
  ['usage_unavailable', 'ChatGPT could not check your plan usage. Try again later.'],
  ['uncertain', 'We couldn’t confirm a reply. ChatGPT may have processed your message.'],
] as const;

it.each(failedFollowUps)('restores text and keeps the payer after %s', async (reason, message) => {
  const { fixture, root, sent, receive, setup, waitForSetup, text, failed, context, refusal } =
    await sendPlanFollowUp();
  try {
    refusal.reason = reason;
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    const status = root.querySelector('.personal-payer [role="status"]');
    expect(status?.textContent?.trim()).toBe(message);
    const links = root.querySelectorAll('.personal-payer a[href="https://chatgpt.com/settings/usage"]');
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent?.trim()).toBe('Manage usage');
    expect(root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected).toBe(true);
    expect(root.querySelector<HTMLTextAreaElement>('#message')?.value).toBe(text);
    receive({ ...failed, id: 'repeated', position: 3 });
    await fixture.whenStable();
    expect(setup).toHaveBeenCalledTimes(2);
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it.each(failedFollowUps)('keeps newer edits after %s and waits for a new send', async (reason, message) => {
  const screen = await sendPlanFollowUp();
  const { fixture, root, sent, receive, setup, waitForSetup, failed, context, refusal } = screen;
  try {
    refusal.reason = reason;
    const field = typeWorkspaceMessage(screen, 'My newer draft');
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    expect(field.value).toBe('My newer draft');
    expect(root.textContent).toContain(message);
    expect(sent).toHaveLength(1);
    root.querySelector<HTMLButtonElement>('button.send')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ text: 'My newer draft', useChatGptPlan: true });
    expect(sent[1]?.id).not.toBe(sent[0]?.id);
    const status = root.querySelector('.personal-payer [role="status"]');
    expect(status?.textContent?.trim()).toBe('Using ChatGPT plan');
    expect(root.textContent).not.toContain(message);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it.each(['turnId', 'conversationId'] as const)('ignores a refusal with a different %s', async field => {
  const { fixture, root, sent, receive, setup, waitForSetup, failed, context, refusal } =
    await sendPlanFollowUp();
  try {
    refusal[field] = 'different';
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    expect(root.textContent).not.toContain('You reached a ChatGPT plan limit.');
    expect(root.querySelector<HTMLTextAreaElement>('#message')?.value).toBe('');
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('checks a replacement account afresh instead of carrying over the old plan choice', async () => {
  const { fixture, root, chat, sent, receive, setup, waitForSetup, failed } = await sendPlanFollowUp();
  try {
    const chatGptTrial = { organisationLimitReached: false, offerId: fixtureTrialOfferId };
    setup.mockResolvedValueOnce(Response.json({ memberId: 'me', assistantId: 'assistant', chatGptTrial }));
    receive(failed);
    await waitForSetup();
    expect(root.querySelector('#test-chatgpt-plan')).toBeTruthy();
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(root.textContent).not.toContain('You reached a ChatGPT plan limit.');
    expect(chat.canSend('Another question')).toBe(false);
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it.each([
  { reason: 'usage_limit', member: 'me', history: 403, send: sendPlanFollowUp },
  { reason: 'uncertain', member: 'another', history: 200, send: sendPlanFollowUp },
  { reason: 'uncertain', member: 'me', history: 403, send: lostTrial },
  { reason: 'uncertain', member: 'another', history: 200, send: lostTrial },
])('clears private data after $send with member $member and history $history', async test => {
  const screen = await test.send();
  const { fixture, chat, sent, receive, setup, setHistoryStatus, waitForSetup, failed, context } = screen;
  try {
    screen.refusal.reason = test.reason;
    context.memberId = test.member;
    setHistoryStatus(test.history);
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    expect(chat.denied()).toBe(true);
    expect(chat.drafts.text()).toBe('');
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('recovers once after the plan check was unavailable and the member checks again', async () => {
  const { fixture, root, sent, receive, setup, waitForSetup, failed, context, text } =
    await sendPlanFollowUp();
  try {
    const unavailable = { memberId: 'me', assistantId: 'assistant', personalChatIssue: 'unavailable' };
    setup.mockResolvedValueOnce(Response.json(unavailable));
    receive(failed);
    await waitForSetup();
    expect(root.querySelector('#message')).toBeNull();
    setup.mockResolvedValueOnce(Response.json(context));
    root.querySelector<HTMLButtonElement>('oc-chat-setup button')?.click();
    await waitForSetup();
    expect(root.querySelector<HTMLTextAreaElement>('#message')?.value).toBe(text);
    expect(root.textContent).toContain('You reached a ChatGPT plan limit.');
    expect(setup).toHaveBeenCalledTimes(3);
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('keeps an unconfirmed result manual even if the completion is repeated', async () => {
  const { fixture, root, chat, sent, receive, setup, end, eligible, waitForSetup } = await sendPlanTrial();
  try {
    receive(end);
    await waitForSetup();
    expect(setup).toHaveBeenCalledTimes(2);
    receive({ ...end, id: 'repeated', position: 3 });
    await fixture.whenStable();
    expect(setup).toHaveBeenCalledTimes(2);
    expect(chat.canSend('Follow-up')).toBe(false);
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    setup.mockResolvedValueOnce(Response.json(eligible));
    root.querySelector<HTMLButtonElement>('#check-chatgpt-plan')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected).toBe(false);
    expect(setup).toHaveBeenCalledTimes(3);
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('ignores a late trial result after leaving the conversation', async () => {
  const { fixture, root, chat, sent, receive, setup, end, eligible, waitForSetup } = await sendPlanTrial();
  try {
    const reply = deferredReply();
    setup.mockReturnValueOnce(reply.promise);
    receive(end);
    fixture.detectChanges();
    expect(setup).toHaveBeenCalledTimes(2);
    chat.newSession();
    reply.release(Response.json(eligible));
    await waitForSetup();
    expect(chat.selected()).toBe('');
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(root.querySelector<HTMLOptionElement>('#test-chatgpt-plan')?.disabled).toBe(false);
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('clears private data when the trial check returns a different member', async () => {
  const { fixture, root, chat, sent, receive, setup, end, eligible, waitForSetup } = await sendPlanTrial();
  try {
    chat.drafts.text.set('Private follow-up');
    setup.mockResolvedValueOnce(Response.json({ ...eligible, memberId: 'someone-else' }));
    receive(end);
    await waitForSetup();
    expect(chat.denied()).toBe(true);
    expect(chat.drafts.text()).toBe('');
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

/** Give the composer the saved failure and the separate result of the private plan check. */
async function lostTrial() {
  const screen = await sendPlanTrial();
  const { turnId } = screen.end.data;
  const failed = { ...screen.end, type: 'agent.turn_failed', data: { turnId, reason: 'model_error' } };
  const refusal = { conversationId: 'chat', turnId, reason: 'uncertain' };
  const chatGptTrial = { organisationLimitReached: true, refusal, offerId: fixtureTrialOfferId };
  const context = { memberId: 'me', assistantId: 'assistant', chatGptTrial };
  return { ...screen, failed, context, refusal };
}

it('recovers a lost first trial at the company limit without qualifying or repeating it', async () => {
  const { fixture, root, chat, sent, receive, setup, failed, context, waitForSetup } = await lostTrial();
  try {
    const text = 'Test my plan';
    expect(sent).toEqual([{ id: failed.data.turnId, text, useChatGptPlan: true,
      chatGptPlanOfferId: fixtureTrialOfferId }]);
    expect(root.querySelector<HTMLTextAreaElement>('#message')?.value).toBe('');
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    expect(root.querySelector<HTMLTextAreaElement>('#message')?.value).toBe(text);
    expect(root.textContent).toContain('ChatGPT may have processed your message.');
    expect(root.textContent).toContain('Plan access is unconfirmed.');
    const draft = root.querySelector<HTMLTextAreaElement>('#message')!;
    expect(draft.disabled).toBe(true);
    expect(draft.classList.contains('show-draft')).toBe(true);
    expect(root.querySelector('button.send')).toBeNull();
    expect(root.textContent).toContain('Reply incomplete');
    expect(root.textContent).not.toContain('Reply failed');
    expect(root.textContent).not.toContain('Your organisation pays');
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(chat.canSend(text)).toBe(false);
    receive({ ...failed, id: 'repeated', position: 3 });
    await fixture.whenStable();
    expect(setup).toHaveBeenCalledTimes(2);
    expect(sent).toHaveLength(1);
    chooseModel(root, 'test');
    fixture.detectChanges();
    expect(root.textContent).not.toContain('ChatGPT may have processed your message.');
    expect(sent).toHaveLength(1);
    root.querySelector<HTMLButtonElement>('button.send')?.click();
    await fixture.whenStable();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ text, useChatGptPlan: true });
    expect(sent[1]?.id).not.toBe(failed.data.turnId);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('keeps newer text and distinguishes a limited trial from a lost reply', async () => {
  const screen = await lostTrial();
  const { fixture, root, receive, setup, failed, context, refusal, waitForSetup, sent } = screen;
  try {
    refusal.reason = 'usage_limit';
    const field = typeWorkspaceMessage(screen, 'A newer draft');
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    expect(field.value).toBe('A newer draft');
    expect(field.classList.contains('show-draft')).toBe(true);
    expect(field.disabled).toBe(true);
    expect(root.textContent).toContain('You reached a ChatGPT plan limit.');
    expect(root.textContent).not.toContain('ChatGPT may have processed your message.');
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('does not switch a recovered trial to company payment when another test succeeds', async () => {
  const screen = await lostTrial();
  const { fixture, root, chat, sent, receive, setup, failed, context, eligible, waitForSetup } = screen;
  try {
    context.chatGptTrial.organisationLimitReached = false;
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    expect(chat.canSend('Test my plan')).toBe(false);
    eligible.chatGptPlan.organisationLimitReached = false;
    setup.mockResolvedValueOnce(Response.json(eligible));
    root.querySelector<HTMLButtonElement>('#check-chatgpt-plan')?.click();
    await waitForSetup();
    expect(root.querySelector<HTMLTextAreaElement>('#message')?.value).toBe('Test my plan');
    expect(root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected).toBe(false);
    expect(chat.canSend('Test my plan')).toBe(false);
    expect(root.textContent).not.toContain('Your organisation pays');
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it.each(['turnId', 'conversationId'] as const)('keeps a trial unconfirmed for a different %s', async field => {
  const screen = await lostTrial();
  const { fixture, root, sent, setup, context, receive, failed, refusal, waitForSetup } = screen;
  try {
    refusal[field] = 'different';
    setup.mockResolvedValueOnce(Response.json(context));
    receive(failed);
    await waitForSetup();
    expect(root.querySelector<HTMLTextAreaElement>('#message')?.value).toBe('');
    expect(root.textContent).not.toContain('ChatGPT may have processed your message.');
    expect(root.textContent).not.toContain('Your draft is still here.');
    expect(root.querySelector('#check-chatgpt-plan')).toBeTruthy();
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('leaves a failed trial for manual recovery', async () => {
  const { fixture, root, chat, sent, receive, setup, end } = await sendPlanTrial();
  try {
    receive({ ...end, type: 'agent.turn_failed' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(chat.active()).toBeUndefined();
    expect(setup).toHaveBeenCalledOnce();
    expect(root.querySelector('#check-chatgpt-plan')).toBeTruthy();
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('keeps a test through an outage and requires a fresh request when the plan remains unconfirmed', async () => {
  const chatGptTrial = { organisationLimitReached: false, offerId: fixtureTrialOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptTrial });
  const { fixture, root, sent } = screen;
  try {
    const chat = fixture.debugElement.injector.get(ChatSession);
    function loaded() {
      expect(chat.loading()).toBe(false);
    }
    await vi.waitFor(loaded);
    screen.completeWelcome();
    screen.interruptPlan();
    fixture.detectChanges();
    expect(root.textContent).toContain('Your organisation pays');
    const field = typeWorkspaceMessage(screen, 'Test this message');
    chooseModel(root, 'test');
    expect(await chat.send(field.value)).toBe(false);
    fixture.detectChanges();
    expect(field.value).toBe('Test this message');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ text: field.value, useChatGptPlan: true });
    expect(await chat.send(field.value)).toBe(true);
    expect(sent[1]).toEqual(sent[0]);
    chat.newSession();
    await chat.select('chat');
    const time = '2026-12-14T08:00:00Z';
    const turnId = sent[0]!.id;
    screen.receive({ id: turnId, time, position: 1, type: 'message.posted',
      data: { text: 'Test this message', authorId: 'me' } });
    screen.receive({ id: 'end', time, position: 2, type: 'agent.turn_completed', data: { turnId } });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(screen.setup).toHaveBeenCalledOnce();
    expect(chat.active()).toBeUndefined();
    expect(chat.canSend('Follow-up')).toBe(false);
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    const another = root.querySelector<HTMLOptionElement>('#test-chatgpt-plan');
    expect(another).toBeTruthy();
    chooseModel(root, 'test');
    fixture.detectChanges();
    expect(chat.canSend('A new test')).toBe(true);
    expect(root.textContent).toContain('Your next message will test your ChatGPT plan');
    expect(sent).toHaveLength(2);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('requires a choice at the organisation limit and sends the originally selected offer', async () => {
  const chatGptPlan = { email: 'fixture@example.com', organisationLimitReached: true,
    offerId: fixturePlanOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptPlan });
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSession);
    function loaded() {
      expect(chat.loading()).toBe(false);
    }
    await vi.waitFor(loaded);
    screen.fixture.detectChanges();
    expect(screen.root.textContent).toContain('Organisation limit reached');
    expect(screen.root.textContent).not.toContain(chatGptPlan.email);
    expect(await chat.send('Hello')).toBe(false);
    expect(screen.sent).toHaveLength(0);
    const choice = screen.root.querySelector<HTMLSelectElement>('#chat-model-choice');
    expect(choice?.value).toBe('organisation');
    chooseModel(screen.root, 'plan');
    screen.fixture.detectChanges();
    expect(screen.root.textContent).toContain('Using ChatGPT plan');
    expect(screen.root.querySelector('a[href="https://chatgpt.com/settings/usage"]')).toBeTruthy();
    expect(screen.root.querySelector('#message')).toBeTruthy();
    expect(screen.sent).toHaveLength(0);
    chat.drafts.text.set('Hello');
    chat.newSession();
    screen.fixture.detectChanges();
    expect(chat.canSend('A different draft')).toBe(false);
    await chat.select('chat');
    screen.fixture.detectChanges();
    expect(chat.drafts.text()).toBe('Hello');
    expect(screen.root.querySelector<HTMLOptionElement>('#use-chatgpt-plan')?.selected).toBe(true);
    screen.completeWelcome();
    expect(await chat.send('Hello')).toBe(true);
    const id = screen.sent[0]?.id;
    expect(id).toBeTruthy();
    expect(screen.sent).toEqual([{ id, text: 'Hello', useChatGptPlan: true,
      chatGptPlanOfferId: fixturePlanOfferId }]);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('keeps the private draft after disconnect and waits for a new choice after reconnection', async () => {
  const { fixture, root, sent, chat, account, context, text } = await sendAfterDisconnect();
  try {
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ text, useChatGptPlan: true });
    expect(chat.drafts.text()).toBe(text);
    expect(chat.selected()).toBe('chat');
    expect(chat.queued()).toBe(false);
    expect(chat.canSend(text)).toBe(false);
    expect(root.textContent).not.toContain(account.email);
    expect(root.textContent).not.toContain('Your organisation pays');
    const reconnect = root.querySelector<HTMLAnchorElement>('.personal-payer a[href="/account"]');
    expect(reconnect?.textContent).toContain('Reconnect');
    expect(reconnect?.target).toBe('_blank');
    context['chatGptTrial'] = { ...account, offerId: fixtureTrialOfferId };
    root.querySelector<HTMLButtonElement>('#check-chatgpt-plan')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(chat.canSend(text)).toBe(false);
    chooseModel(root, 'test');
    fixture.detectChanges();
    expect(chat.canSend(text)).toBe(true);
    expect(root.querySelector<HTMLTextAreaElement>('#message')?.value).toBe(text);
    expect(sent).toHaveLength(1);
    root.querySelector<HTMLButtonElement>('button.send')?.click();
    await fixture.whenStable();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ text, useChatGptPlan: true });
    expect(sent[1]?.id).not.toBe(sent[0]?.id);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('requires a new trial choice for a replacement sign-in with the same email', async () => {
  const screen = await sendAfterDisconnect(200, 'me', true, true);
  const { fixture, root, sent, chat, account, text } = screen;
  try {
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ text, useChatGptPlan: true,
      chatGptPlanOfferId: fixturePlanOfferId });
    expect(chat.drafts.text()).toBe(text);
    expect(chat.canSend(text)).toBe(false);
    expect(chat.queued()).toBe(false);
    expect(root.textContent).not.toContain(account.email);
    const trial = root.querySelector<HTMLOptionElement>('#test-chatgpt-plan');
    expect(trial?.disabled).toBe(false);
    expect(root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(sent).toHaveLength(1);
    chooseModel(root, 'test');
    fixture.detectChanges();
    expect(chat.canSend(text)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(await chat.send(text)).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ text, useChatGptPlan: true,
      chatGptPlanOfferId: fixtureTrialOfferId });
    expect(sent[1]?.id).not.toBe(sent[0]?.id);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it.each([
  { status: 401, member: 'me' },
  { status: 403, member: 'me' },
  { status: 200, member: 'someone-else' },
])('clears private state after a plan refusal with history $status and member $member', async test => {
  const { fixture, root, sent, chat, account } = await sendAfterDisconnect(test.status, test.member);
  try {
    expect(sent).toHaveLength(1);
    expect(root.textContent).toContain('You no longer have access');
    expect(root.textContent).not.toContain('Reconnect ChatGPT');
    expect(root.textContent).not.toContain(account.email);
    expect(chat.drafts.text()).toBe('');
    expect(chat.drafts.submitted()).toBe('');
    expect(chat.conversations()).toEqual([]);
    expect(chat.queued()).toBe(false);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('offers reconnection at the spending limit only after confirming chat access', async () => {
  const screen = await sendAfterDisconnect(503, 'me', true);
  const { fixture, root, sent, chat, text } = screen;
  try {
    expect(root.textContent).not.toContain('Reconnect ChatGPT');
    expect(chat.canSend(text)).toBe(false);
    screen.setHistoryStatus(200);
    root.querySelector<HTMLButtonElement>('oc-chat-setup button')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.textContent).toContain('Reconnect ChatGPT');
    expect(root.textContent).not.toContain('Use organisation budget');
    expect(chat.drafts.text()).toBe(text);
    expect(chat.canSend(text)).toBe(false);
    expect(sent).toHaveLength(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});

it('keeps the chosen payer and message id on a manual retry after a plan outage', async () => {
  const chatGptPlan = { email: 'fixture@example.com', organisationLimitReached: false,
    offerId: fixturePlanOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptPlan });
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSession);
    function loaded() {
      expect(chat.loading()).toBe(false);
    }
    await vi.waitFor(loaded);
    screen.fixture.detectChanges();
    expect(screen.root.textContent).toContain('Your organisation pays');
    const choice = screen.root.querySelector<HTMLSelectElement>('#chat-model-choice');
    chooseModel(screen.root, 'plan');
    screen.completeWelcome();
    screen.interruptPlan();
    chat.drafts.text.set('My question');
    expect(await chat.send('My question')).toBe(false);
    screen.fixture.detectChanges();
    expect(screen.sent).toHaveLength(1);
    expect(screen.sent[0]).toMatchObject({ useChatGptPlan: true, text: 'My question' });
    expect(chat.drafts.text()).toBe('My question');
    expect(choice?.disabled).toBe(true);
    expect(await chat.send('My question')).toBe(true);
    expect(screen.sent).toHaveLength(2);
    expect(screen.sent[1]).toEqual(screen.sent[0]);
    const row = chat.conversations()[0];
    if (row?.mode !== 'agent_session') throw new Error('Missing conversation');
    chat.newSession();
    chat.conversations.set([{ ...row, assistantKind: 'team', conversationId: 'shared' }]);
    await chat.select('shared');
    screen.fixture.detectChanges();
    expect(screen.root.querySelector('#use-chatgpt-plan')).toBeNull();
    expect(screen.root.textContent).not.toContain(chatGptPlan.email);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
});

async function personalSetup() {
  const context: Partial<ChatContext> = { personalChatIssue: 'welcome', role: 'member' };
  const screen = await mountWelcomeWorkspace(context);
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSession);
    function loaded() {
      expect(chat.loading()).toBe(false);
      screen.fixture.detectChanges();
    }
    await vi.waitFor(loaded);
    expect(screen.root.querySelector('a[href="/welcome"]')).toBeTruthy();
    expect(chat.canSend('Hello')).toBe(false);
    chat.newSession();
    screen.fixture.detectChanges();
    expect(screen.root.querySelector('.starter')).toBeNull();
    expect(screen.root.querySelector('#attach-toggle')).toBeNull();
    expect(screen.root.querySelector('a[href="/workspace/direct"]')).toBeTruthy();
    expect(await chat.send('Hello')).toBe(false);
    expect(screen.sent).toHaveLength(0);
    context.personalChatIssue = 'provider';
    const retry = screen.root.querySelector<HTMLButtonElement>('oc-chat-setup button');
    retry?.click();
    await screen.fixture.whenStable();
    screen.fixture.detectChanges();
    expect(screen.root.textContent).toContain('your admin');
    expect(screen.root.querySelector('a[href="/org/models"]')).toBeNull();
    expect(screen.root.querySelector('a[href="/welcome"]')).toBeNull();
    Reflect.deleteProperty(context, 'personalChatIssue');
    screen.root.querySelector<HTMLButtonElement>('oc-chat-setup button')?.click();
    await screen.fixture.whenStable();
    screen.fixture.detectChanges();
    expect(chat.canSend('Hello')).toBe(true);
    expect(screen.root.querySelector('.starter')).toBeTruthy();
    expect(document.activeElement?.id).toBe('message');
    expect(screen.sent).toHaveLength(0);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}

it('explains skipped setup before Send or upload, then rechecks without posting', personalSetup);

async function retainsUnsentDraft() {
  const context: Partial<ChatContext> = {};
  const screen = await mountWelcomeWorkspace(context);
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSession);
    function ready() {
      expect(chat.loading()).toBe(false);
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
    expect(screen.root.querySelector('#message')).toBeNull();
    const retry = screen.root.querySelector<HTMLButtonElement>('oc-chat-setup button');
    if (!retry) throw new Error('Missing chat setup check');

    delete context.personalChatIssue;
    retry.click();
    await screen.fixture.whenStable();
    screen.fixture.detectChanges();
    const restored = screen.root.querySelector<HTMLTextAreaElement>('#message');
    expect(restored?.value).toBe(message);
    expect(screen.sent).toHaveLength(0);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps a draft without sending it while an admin restores the model', retainsUnsentDraft);

async function teamOnly() {
  const screen = await mountWelcomeWorkspace({ personalChatIssue: 'unassigned', assistantId: null });
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSession);
    function loaded() {
      expect(chat.loading()).toBe(false);
    }
    await vi.waitFor(loaded);
    chat.newSession();
    screen.fixture.componentInstance['view'].resized(1100);
    screen.fixture.detectChanges();
    expect(screen.root.textContent).toContain('set up for team conversations');
    expect(screen.root.textContent).not.toContain('Setting up your assistant');
    expect(screen.root.querySelector('a[href="/workspace/shared"]')).toBeTruthy();
    const colleague = screen.root.querySelector('oc-chat-setup a[href="/workspace/direct"]');
    expect(colleague?.textContent).toContain('Message a colleague');
    expect(chat.canSend('Hello')).toBe(false);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps the invitation without an assistant distinct from pending assignment', teamOnly);

async function readOnlyTeam() {
  const screen = await mountWelcomeWorkspace({ personalChatIssue: 'read_only' });
  try {
    const chat = screen.fixture.debugElement.injector.get(ChatSession);
    function loaded() {
      expect(chat.loading()).toBe(false);
      expect(chat.selected()).toBe('chat');
    }
    await vi.waitFor(loaded);
    const row = chat.conversations()[0]!;
    if (row.mode !== 'agent_session') throw new Error('Expected an assistant session');
    chat.conversations.set([{ ...row, assistantKind: 'team', payingGroupId: 'sales-group' }]);
    screen.fixture.detectChanges();
    expect(chat.teamSession()).toBe(true);
    expect(chat.setupIssue()).toBe('read_only');
    expect(chat.canSend('Hello')).toBe(false);
    expect(screen.root.querySelector('#message')).toBeNull();
    const requiresWelcome = 'welcome';
    chat.assignment.apply({
      memberId: 'me', assistantId: 'assistant', personalChatIssue: requiresWelcome,
    });
    screen.fixture.detectChanges();
    expect(chat.setupIssue()).toBeUndefined();
    expect(chat.canSend('Hello')).toBe(true);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('checks workspace restrictions in shared sessions without requiring personal setup', readOnlyTeam);
