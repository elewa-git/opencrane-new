import { mountWelcomeWorkspace } from '../../../test/support/welcome-workspace';
import { typeWorkspaceMessage } from '../../../test/support/workspace-message';
import { ChatSession } from './chat-session';

async function personalSetup() {
  const context = { personalChatIssue: 'welcome', role: 'member' };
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
  const context: { personalChatIssue?: string } = {};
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
    screen.fixture.componentInstance['desktop'].set(true);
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
    chat.assignment.issue.set('welcome');
    screen.fixture.detectChanges();
    expect(chat.setupIssue()).toBeUndefined();
    expect(chat.canSend('Hello')).toBe(true);
  } finally {
    screen.fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('checks workspace restrictions in shared sessions without requiring personal setup', readOnlyTeam);
