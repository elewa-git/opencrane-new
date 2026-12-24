import { mountWelcomeWorkspace } from '../../../../../../test/support/welcome-workspace';
import { typeWorkspaceMessage } from '../../../../../../test/support/workspace-message';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';

async function welcomeRefusal() {
  const capture = await mountWelcomeWorkspace();
  const sent = capture.sent;
  try {
    const chat = capture.fixture.debugElement.injector.get(ChatSessionStore);
    function ready() {
      expect(chat.selected()).toBe('chat');
      expect(chat.loading()).toBe(false);
      capture.fixture.detectChanges();
    }
    await vi.waitFor(ready);
    chat.newSession();
    capture.fixture.detectChanges();
    const field = typeWorkspaceMessage(capture, 'Please help');
    const button = capture.root.querySelector<HTMLButtonElement>('.send');
    if (!button) throw new Error('Missing Send button');
    button.click();
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain('Finish the welcome before sending a personal message.');
    const link = capture.root.querySelector<HTMLAnchorElement>('a[href="/welcome"]');
    expect(link?.textContent).toBe('Finish the welcome');
    expect(capture.root.textContent).not.toContain('Run interrupted');
    expect(capture.root.textContent).not.toContain('message queued');
    expect(chat.denied()).toBe(false);
    expect(chat.queued()).toBe(false);
    expect(chat.connected()).toBe(true);
    expect(capture.root.textContent).not.toContain('Reconnecting');
    expect(chat.turns()).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(field.value).toBe('Please help');
    capture.completeWelcome();
    button.click();
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    expect(sent).toHaveLength(2);
    expect(sent[1]).not.toMatchObject({ id: sent[0]!.id });
    expect(capture.root.querySelector('a[href="/welcome"]')).toBeNull();
    expect(chat.rows()).toHaveLength(1);
  } finally {
    capture.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('links an unfinished member to welcome without queueing, retrying or starting a turn',
  welcomeRefusal);
