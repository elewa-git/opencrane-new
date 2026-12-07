import { mountWorkspaceFixture } from '../../../test/support/workspace-fixture';
import { typeWorkspaceMessage } from '../../../test/support/workspace-message';
import { ChatSession } from './chat-session';

async function welcomeRefusal() {
  const sent: unknown[] = [];
  let completed = false;
  async function fetchWorkspace(input: RequestInfo | URL, options?: RequestInit) {
    const path = new URL(String(input), location.origin).pathname;
    let result: unknown = {};
    if (path === '/auth/me') result = { authenticated: true, user: { name: 'Alex' } };
    if (path === '/api/chat') result = { memberId: 'me', assistantId: 'assistant' };
    if (path === '/api/conversations') {
      result = { rows: [{ conversationId: 'chat', assistantId: 'assistant',
        assistantKind: 'personal', createdBy: 'me', createdAt: '', mode: 'agent_session',
        title: 'Personal chat', status: 'open' }] };
    }
    if (path.endsWith('/approvals')) result = { cards: [], csrf: 'fixture' };
    if (path.endsWith('/messages')) {
      if (options?.method === 'POST') {
        sent.push(JSON.parse(String(options.body)));
        if (!completed) {
          const refusal = JSON.stringify({ status: 'refused', reason: 'welcome_required' });
          return new Response(refusal, { status: 409 });
        }
        result = { status: 'appended', sequence: 1 };
      } else {
        result = { rows: [], position: 0, generation: 1, computer: 'ready' };
      }
    }
    return new Response(JSON.stringify(result));
  }
  const capture = await mountWorkspaceFixture(fetchWorkspace);
  try {
    const chat = capture.fixture.debugElement.injector.get(ChatSession);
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
    expect(chat.turns()).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(field.value).toBe('Please help');
    completed = true;
    button.click();
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    expect(sent).toHaveLength(2);
    expect(sent[1]).not.toMatchObject({ id: (sent[0] as { id: string }).id });
    expect(capture.root.querySelector('a[href="/welcome"]')).toBeNull();
    expect(chat.rows()).toHaveLength(1);
  } finally {
    capture.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('links an unfinished member to welcome without queueing, retrying or starting a turn',
  welcomeRefusal);
