import { assert } from 'vitest';
import { mountWelcomeWorkspace } from '../../../../../../test/support/onboarding/welcome-workspace';
import { typeWorkspaceMessage } from '../../../../../../test/support/conversations/workspace-message';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';

async function welcomeRefusal()
{
  const capture = await mountWelcomeWorkspace();
  const sent = capture.sent;
  try {
    const chat = capture.fixture.debugElement.injector.get(ChatSessionStore);
    function ready()
    {
      assert.strictEqual(chat.selected(), 'chat');
      assert.strictEqual(chat.loading(), false);
      capture.fixture.detectChanges();
    }
    await vi.waitFor(ready);
    chat.newSession();
    capture.fixture.detectChanges();
    const field = typeWorkspaceMessage(capture, 'Please help');
    const button = capture.root.querySelector<HTMLButtonElement>('.send');
    if (!button)
      throw new Error('Missing Send button');
    button.click();
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    assert.include(capture.root.textContent, 'Finish the welcome before sending a personal message.');
    const link = capture.root.querySelector<HTMLAnchorElement>('a[href="/welcome"]');
    assert.strictEqual(link?.textContent, 'Finish the welcome');
    assert.notInclude(capture.root.textContent, 'Run interrupted');
    assert.notInclude(capture.root.textContent, 'message queued');
    assert.strictEqual(chat.denied(), false);
    assert.strictEqual(chat.queued(), false);
    assert.strictEqual(chat.connected(), true);
    assert.notInclude(capture.root.textContent, 'Reconnecting');
    assert.deepEqual(chat.turns(), []);
    assert.lengthOf(sent, 1);
    assert.strictEqual(field.value, 'Please help');
    capture.completeWelcome();
    button.click();
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    assert.lengthOf(sent, 2);
    assert.notDeepInclude(sent[1], { id: sent[0]!.id });
    assert.isNull(capture.root.querySelector('a[href="/welcome"]'));
    assert.lengthOf(chat.rows(), 1);
  } finally {
    capture.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('links an unfinished member to welcome without queueing, retrying or starting a turn',
  welcomeRefusal);
