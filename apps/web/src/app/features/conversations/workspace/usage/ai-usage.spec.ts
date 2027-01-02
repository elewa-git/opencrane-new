import { assert } from 'vitest';
import type { ChatGptUsage } from '@opencrane/protocol-models-chatgpt';
import { chooseModel, fixturePlanOfferId, mountWelcomeWorkspace } from '../../../../../../test/support/onboarding/welcome-workspace';
import { typeWorkspaceMessage } from '../../../../../../test/support/conversations/workspace-message';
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

async function personalUsage(usage: ChatGptUsage | undefined, organisationLimitReached = false)
{
  const chatGptPlan = { organisationLimitReached, offerId: fixturePlanOfferId,
    organisationModel: 'company-model', personalModel: 'personal-model', usage };
  const screen = await mountWelcomeWorkspace({ chatGptPlan });
  const chat = screen.fixture.debugElement.injector.get(ChatSessionStore);
  function loaded(): void
  {
    assert.isFalse(chat.loading());
  }
  await vi.waitFor(loaded);
  screen.completeWelcome();
  screen.fixture.detectChanges();
  const { root } = screen;
  const picker = root.querySelector<HTMLSelectElement>('#chat-model-choice')!;
  assert.strictEqual(picker.value, 'organisation');
  assert.include(picker.textContent, 'company-model');
  assert.include(picker.textContent, 'personal-model');
  chooseModel(root, 'plan');
  screen.fixture.detectChanges();
  return { ...screen, chat, picker };
}

function resetUsageMocks(): void
{
  vi.restoreAllMocks();
}

afterEach(resetUsageMocks);

async function switchesPersonalWindow(): Promise<void>
{
  const screen = await personalUsage(metered);
  const { fixture, root, sent, chat, picker } = screen;
  try {
    typeWorkspaceMessage(screen, 'Keep my draft');
    const toggle = root.querySelector<HTMLButtonElement>('[aria-label^="AI usage"]')!;
    assert.include(toggle.getAttribute('aria-label'), '0%');
    const details = root.querySelector('dialog[aria-label="AI usage"]')!;
    assert.include(details.textContent, '60% remaining');
    assert.include(details.textContent, '2 available');
    const alert = root.querySelector('.personal-payer')!;
    const reset = alert.querySelector('a');
    assert.include(reset?.textContent, 'Use reset in ChatGPT');
    assert.strictEqual(reset?.href, 'https://chatgpt.com/settings/usage');
    assert.include(reset?.rel, 'noreferrer');
    const change = alert.querySelector<HTMLButtonElement>('.switch-organisation')!;
    change.click();
    fixture.detectChanges();
    assert.strictEqual(picker.value, 'organisation');
    assert.strictEqual(chat.drafts.text(), 'Keep my draft');
    assert.notInclude(details.textContent, '2 available');
    assert.include(toggle.getAttribute('aria-label'), 'Organisation');
    assert.deepEqual(sent, []);
    assert.strictEqual(await chat.send(chat.drafts.text()), true);
    assert.lengthOf(sent, 1);
    assert.notProperty(sent[0], 'useChatGptPlan');
    assert.notProperty(sent[0], 'chatGptPlanOfferId');
  } finally {
    fixture.destroy();
  }
}
it('shows the tightest personal window and switches without sending or changing the draft',
  switchesPersonalWindow);

async function hidesResetAfterConsentChange(): Promise<void>
{
  const { fixture, root, chat, sent, picker } = await personalUsage(metered);
  try {
    typeWorkspaceMessage({ fixture, root }, 'Unsaved question');
    const replacement = { offerId: 'd'.repeat(64), organisationLimitReached: false, usage: metered };
    const context = { memberId: chat.memberId(), assistantId: chat.assistantId(),
      chatGptPlan: replacement };
    chat.assignment.apply(context);
    fixture.detectChanges();
    assert.strictEqual(picker.value, '');
    assert.strictEqual(chat.canSend('Unsaved question'), false);
    assert.notInclude(root.textContent, 'Use reset in ChatGPT');
    assert.notInclude(root.textContent, '2 available');
    assert.strictEqual(chat.drafts.text(), 'Unsaved question');
    assert.lengthOf(sent, 0);
  } finally {
    fixture.destroy();
  }
}
it('retires the offer and reset action when consent changes',
  hidesResetAfterConsentChange);

async function showsGroupLimit(): Promise<void>
{
  const { fixture, root, sent } = await personalUsage(metered, true);
  try {
    const chat = fixture.debugElement.injector.get(ChatSessionStore);
    chat.drafts.choosePayment({ payment: 'organisation' });
    fixture.detectChanges();
    const ring = root.querySelector('[aria-label^="AI usage"]')!;
    assert.include(ring.getAttribute('aria-label'), 'limit reached');
    assert.notInclude(ring.getAttribute('aria-label'), 'remaining');
    assert.strictEqual(chat.canSend('New message'), false);
    assert.lengthOf(sent, 0);
  } finally {
    fixture.destroy();
  }
}
it('shows a shared organisation limit even when the member has not spent anything',
  showsGroupLimit);

async function checksUnavailableReset(_case: string, usage: ChatGptUsage | undefined): Promise<void>
{
  const { fixture, root, sent } = await personalUsage(usage, true);
  try {
    assert.notInclude(root.textContent, 'Use reset in ChatGPT');
    assert.isNull(root.querySelector('.switch-organisation'));
    assert.strictEqual(root.querySelector<HTMLOptionElement>('#chat-model-choice option[value="organisation"]')?.disabled, true);
    if (!usage || usage.checkedAt < now - 300) {
      assert.include(root.textContent, 'Limits unavailable');
      const usageButton = root.querySelector('[aria-label^="AI usage"]');
      assert.notInclude(usageButton?.getAttribute('aria-label'), '%');
    }
    assert.lengthOf(sent, 0);
  } finally {
    fixture.destroy();
  }
}

it.each<[string, ChatGptUsage | undefined]>([
  ['unknown', undefined], ['stale', { ...metered, checkedAt: now - 301 }],
  ['zero resets', { ...metered, manualResets: { availableCount: 0, expiresAt: [] } }],
  ['expired reset', { ...metered, manualResets: { availableCount: 1, expiresAt: [now - 2] } }],
])('does not promise an unavailable reset or unusable company model with %s', checksUnavailableReset);
