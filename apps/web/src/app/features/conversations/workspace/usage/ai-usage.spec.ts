import type { ChatGptUsage } from '@opencrane/protocol';
import { chooseModel, fixturePlanOfferId, mountWelcomeWorkspace } from '../../../../../../test/support/welcome-workspace';
import { typeWorkspaceMessage } from '../../../../../../test/support/workspace-message';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';

const now = Math.floor(Date.now() / 1000);
const metered = {
  checkedAt: now,
  windows: [
    { usedPercent: 100, windowDurationMins: 300, resetsAt: now + 3600 },
    { usedPercent: 40, windowDurationMins: 10080, resetsAt: now + 86400 },
  ],
  manualResets: { availableCount: 2, expiresAt: [now + 86400] },
};

async function personalUsage(usage: ChatGptUsage | undefined, organisationLimitReached = false) {
  const chatGptPlan = { organisationLimitReached, offerId: fixturePlanOfferId,
    organisationModel: 'company-model', personalModel: 'personal-model', usage };
  const screen = await mountWelcomeWorkspace({ chatGptPlan });
  const chat = screen.fixture.debugElement.injector.get(ChatSessionStore);
  await vi.waitFor(() => expect(chat.loading()).toBe(false));
  screen.completeWelcome();
  screen.fixture.detectChanges();
  const { root } = screen;
  const picker = root.querySelector<HTMLSelectElement>('#chat-model-choice')!;
  expect(picker.value).toBe('organisation');
  expect(picker.textContent).toContain('company-model');
  expect(picker.textContent).toContain('personal-model');
  chooseModel(root, 'plan');
  screen.fixture.detectChanges();
  return { ...screen, chat, picker };
}

afterEach(() => vi.restoreAllMocks());

it('shows the tightest personal window and switches without sending or changing the draft', async () => {
  const screen = await personalUsage(metered);
  const { fixture, root, sent, chat, picker } = screen;
  try {
    typeWorkspaceMessage(screen, 'Keep my draft');
    const toggle = root.querySelector<HTMLButtonElement>('[aria-label^="AI usage"]')!;
    expect(toggle.getAttribute('aria-label')).toContain('0%');
    const details = root.querySelector('dialog[aria-label="AI usage"]')!;
    expect(details.textContent).toContain('60% remaining');
    expect(details.textContent).toContain('2 available');
    const alert = root.querySelector('.personal-payer')!;
    const reset = alert.querySelector('a');
    expect(reset?.textContent).toContain('Use reset in ChatGPT');
    expect(reset?.href).toBe('https://chatgpt.com/settings/usage');
    expect(reset?.rel).toContain('noreferrer');
    const change = alert.querySelector<HTMLButtonElement>('.switch-organisation')!;
    change.click();
    fixture.detectChanges();
    expect(picker.value).toBe('organisation');
    expect(chat.drafts.text()).toBe('Keep my draft');
    expect(details.textContent).not.toContain('2 available');
    expect(toggle.getAttribute('aria-label')).toContain('Organisation');
    expect(sent).toEqual([]);
    expect(await chat.send(chat.drafts.text())).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toHaveProperty('useChatGptPlan');
    expect(sent[0]).not.toHaveProperty('chatGptPlanOfferId');
  } finally {
    fixture.destroy();
  }
});

it('retires the offer and reset action when consent changes', async () => {
  const { fixture, root, chat, sent, picker } = await personalUsage(metered);
  try {
    typeWorkspaceMessage({ fixture, root }, 'Unsaved question');
    const replacement = { offerId: 'd'.repeat(64), organisationLimitReached: false, usage: metered };
    const context = { memberId: chat.memberId(), assistantId: chat.assistantId(),
      chatGptPlan: replacement };
    chat.assignment.apply(context);
    fixture.detectChanges();
    expect(picker.value).toBe('');
    expect(chat.canSend('Unsaved question')).toBe(false);
    expect(root.textContent).not.toContain('Use reset in ChatGPT');
    expect(root.textContent).not.toContain('2 available');
    expect(chat.drafts.text()).toBe('Unsaved question');
    expect(sent).toHaveLength(0);
  } finally {
    fixture.destroy();
  }
});

it('shows a shared organisation limit even when the member has not spent anything', async () => {
  const { fixture, root, sent } = await personalUsage(metered, true);
  try {
    const chat = fixture.debugElement.injector.get(ChatSessionStore);
    chat.drafts.choosePayment({ payment: 'organisation' });
    fixture.detectChanges();
    const ring = root.querySelector('[aria-label^="AI usage"]')!;
    expect(ring.getAttribute('aria-label')).toContain('limit reached');
    expect(ring.getAttribute('aria-label')).not.toContain('remaining');
    expect(chat.canSend('New message')).toBe(false);
    expect(sent).toHaveLength(0);
  } finally {
    fixture.destroy();
  }
});

it.each<[string, ChatGptUsage | undefined]>([
  ['unknown', undefined], ['stale', { ...metered, checkedAt: now - 301 }],
  ['zero resets', { ...metered, manualResets: { availableCount: 0, expiresAt: [] } }],
  ['expired reset', { ...metered, manualResets: { availableCount: 1, expiresAt: [now - 2] } }],
])('does not promise an unavailable reset or unusable company model with %s', async (_, usage) => {
  const { fixture, root, sent } = await personalUsage(usage, true);
  try {
    expect(root.textContent).not.toContain('Use reset in ChatGPT');
    expect(root.querySelector('.switch-organisation')).toBeNull();
    expect(root.querySelector<HTMLOptionElement>('#chat-model-choice option[value="organisation"]')?.disabled).toBe(true);
    if (!usage || usage.checkedAt < now - 300) {
      expect(root.textContent).toContain('Limits unavailable');
      expect(root.querySelector('[aria-label^="AI usage"]')?.getAttribute('aria-label')).not.toContain('%');
    }
    expect(sent).toHaveLength(0);
  } finally {
    fixture.destroy();
  }
});
