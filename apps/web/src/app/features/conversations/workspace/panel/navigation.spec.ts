import { fixtureElement } from '../../../../../../test/support/fixture-element';
import type { WorkspaceReadReply } from '../../../../../../test/support/workspace-capture.types';
import { emptyApprovalPage } from '../../../../../../test/support/workspace-fixture';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { BrowserSession } from '../../../../../../state/identity/browser-session';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';
import { WorkspaceComponent } from '../workspace.component';
import { SOCKET_FACTORY, type SocketLike } from '../../../../../../state/connection/socket-factory';

function showModal(this: HTMLDialogElement): void {
  this.setAttribute('open', '');
}

function closeDialog(this: HTMLDialogElement): void {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
}

function installDialogMethods(dialog: HTMLDialogElement): void {
  const methods = {
    showModal: { configurable: true, writable: true, value: showModal },
    close: { configurable: true, writable: true, value: closeDialog },
  };
  Object.defineProperties(dialog, methods);
}

let viewerRole: 'owner' | 'admin' | 'member' | undefined;

const firstConversation = {
  conversationId: 'chat', assistantId: 'assistant', createdBy: 'me', mode: 'agent_session',
  createdAt: '2026-10-04T10:00:00Z', title: 'Original session', status: 'open',
} as const;

const knownPayingGroup = {
  groupId: 'known-payer', name: 'Earlier paying group', position: 1, members: [],
};
const sharedConversation = {
  ...firstConversation, conversationId: 'shared-chat', createdBy: 'colleague',
  title: 'Shared session', assistantKind: 'team', payingGroupId: 'restricted-payer',
} as const;
const sharedMessage = {
  id: 'shared-message', position: 1, type: 'message.posted', time: firstConversation.createdAt,
  data: { text: 'Notes for a shared task', authorId: 'colleague' },
};

function navigationReply(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = input instanceof Request ? input.url : String(input);
  let body: WorkspaceReadReply;
  if (init?.method === 'POST') {
    return Promise.resolve(new Response('{}', { status: 503 }));
  }
  if (path.endsWith('/approvals'))
    return Promise.resolve(emptyApprovalPage());
  if (path === '/auth/me') {
    body = { authenticated: true, user: { name: 'Alex' } };
  } else if (path === '/api/chat') {
    body = { memberId: 'me', assistantId: 'assistant', role: viewerRole };
  } else if (path === '/api/conversations') {
    body = { rows: [firstConversation] };
  } else if (path === '/api/chat/groups/known-payer') {
    body = knownPayingGroup;
  } else if (path === '/api/chat/groups/restricted-payer') {
    return Promise.resolve(new Response('{}', { status: 403 }));
  } else if (path === '/api/chat/groups/expired-payer') {
    return Promise.resolve(new Response('{}', { status: 401 }));
  } else if (path === '/api/conversations/shared-chat/messages?tail=50') {
    body = { rows: [sharedMessage], position: 1, generation: 1, computerState: 'ready' };
  } else {
    body = { rows: [], position: 0, generation: 1, computerState: 'ready' };
  }
  return Promise.resolve(new Response(JSON.stringify(body)));
}

function button(root: HTMLElement, selector: string): HTMLButtonElement {
  const element = root.querySelector<HTMLButtonElement>(selector);
  if (!element) throw new Error(`Missing button ${selector}`);
  return element;
}

async function mountedWorkspace(width = 390): Promise<ComponentFixture<WorkspaceComponent>> {
  vi.stubGlobal('innerWidth', width);
  history.replaceState({}, '', '/workspace?conversation=chat');
  vi.spyOn(globalThis, 'fetch').mockImplementation(navigationReply);
  const socket: SocketLike = {
    readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null,
    send: vi.fn(), close: vi.fn(),
  };
  const provider = { provide: SOCKET_FACTORY, useValue: createSocket };
  function createSocket(): SocketLike {
    return socket;
  }
  TestBed.configureTestingModule({ providers: [provider] });
  const fixture = TestBed.createComponent(WorkspaceComponent);
  await fixture.whenStable();
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  function loaded(): void {
    expect(chat.loading()).toBe(false);
    expect(chat.selected()).toBe('chat');
  }
  await vi.waitFor(loaded);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  for (const dialog of root.querySelectorAll('dialog')) {
    installDialogMethods(dialog);
  }
  return fixture;
}

function resetNavigation(): void {
  viewerRole = undefined;
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState({}, '', '/');
}

afterEach(resetNavigation);

async function keepSharedChatAfterGroupRefusal(): Promise<void> {
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  const earlierConversation = {
    ...firstConversation, assistantKind: 'team', payingGroupId: knownPayingGroup.groupId,
  } as const;
  chat.sessions.showSessions([earlierConversation, sharedConversation]);

  function checkedNameIsVisible(): void {
    expect(root.querySelector('.payer-id-note')?.textContent).toContain(knownPayingGroup.name);
  }
  await vi.waitFor(checkedNameIsVisible);

  const selection = chat.select(sharedConversation.conversationId);
  fixture.detectChanges();
  await selection;
  await fixture.whenStable();

  expect(fetch).toHaveBeenCalledWith('/api/chat/groups/restricted-payer', expect.anything());
  expect(root.querySelector('h1')?.textContent?.trim()).toBe(sharedConversation.title);
  expect(root.querySelector('.transcript')?.textContent).toContain(sharedMessage.data.text);
  const watch = button(root, 'oc-live-view button.entry');
  expect(watch.textContent?.trim()).toBe('Watch your computer');
  expect(watch.disabled).toBe(false);
  expect(root.querySelector('.payer-id-note')?.textContent?.trim())
    .toBe('Paying group: Not available.');
  expect(root.textContent).not.toContain(knownPayingGroup.name);
  expect(root.textContent).not.toContain(sharedConversation.payingGroupId);
}

it('keeps the shared chat and viewer when the paying group refuses details',
  keepSharedChatAfterGroupRefusal);

async function clearChatAfterGroupSignOut(): Promise<void> {
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  const conversation = {
    ...firstConversation, assistantKind: 'team', payingGroupId: 'expired-payer',
  } as const;
  chat.sessions.showSessions([conversation]);

  function accessWasCleared(): void {
    expect(root.textContent).toContain('You no longer have access');
  }
  await vi.waitFor(accessWasCleared);
  expect(fetch).toHaveBeenCalledWith('/api/chat/groups/expired-payer', expect.anything());
  expect(root.querySelector('.payer-id-note')).toBeNull();
  expect(root.querySelector('oc-live-view')).toBeNull();
}

it('clears the chat when the paying group lookup returns 401', clearChatAfterGroupSignOut);

async function clearChatAfterHistoryRefusal(status: 401 | 403): Promise<void> {
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  expect(button(root, 'oc-live-view button.entry').textContent?.trim()).toBe('Watch your computer');
  vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status }));
  await chat.refresh();
  await fixture.whenStable();

  expect(root.textContent).toContain('You no longer have access');
  expect(root.textContent).not.toContain(firstConversation.title);
  expect(root.querySelector('oc-live-view')).toBeNull();
}

it.each([401, 403] as const)('clears the chat when chat history returns %s',
  clearChatAfterHistoryRefusal);

async function checkGuardedNavigation(condition: 'queued' | 'upload'): Promise<void> {
  const fixture = await mountedWorkspace();
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  chat.sessions.showSessions([
    {
      conversationId: 'other', assistantId: 'assistant', createdBy: 'me',
      mode: 'agent_session', createdAt: '2026-10-04T10:00:00Z', title: 'Other session', status: 'failed',
    },
  ]);
  const uploadRequests: XMLHttpRequest[] = [];
  let pendingUpload: Promise<void> | undefined;
  function recordUpload(this: XMLHttpRequest): void {
    uploadRequests.push(this);
  }
  function uploadStarted(): void {
    expect(uploadRequests).toHaveLength(1);
    expect(chat.uploadBatch.uploading()).toBe(true);
  }
  if (condition === 'queued') {
    await chat.send('Keep this queued message');
    expect(chat.queued()).toBe(true);
  } else {
    vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(vi.fn());
    vi.spyOn(XMLHttpRequest.prototype, 'setRequestHeader').mockImplementation(vi.fn());
    vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(recordUpload);
    const file = new File(['Keep these bytes'], 'notes.txt', { type: 'text/plain' });
    pendingUpload = chat.upload(file);
    await vi.waitFor(uploadStarted);
  }
  button(root, '#navigation-toggle').click();
  await fixture.whenStable();
  const menu = root.querySelector('oc-navigation-menu');
  if (!(menu instanceof HTMLElement)) throw new Error('Missing menu');
  const links = menu.querySelectorAll('a');
  expect(links).toHaveLength(6);
  const settings = menu.querySelector('oc-usage-toggle dialog a[href="/account"]');
  expect(settings?.textContent).toContain('Account settings');
  const usage = button(menu, 'oc-usage-toggle button[aria-haspopup="dialog"]');
  expect(usage.getAttribute('aria-label')).toContain('Organisation budget');
  usage.focus();
  usage.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  expect(document.activeElement).toBe(button(menu, 'oc-sign-out button'));
  const apps = menu.querySelector('a[href="/account/tools"]');
  expect(apps?.textContent).toContain('Browse apps');
  expect(apps?.getAttribute('target')).toBe('_blank');
  expect(menu.querySelector('a[href="/account"]')?.textContent).toContain('Account & budget');
  expect(menu.querySelector('a[href="/workspace/direct"]')?.textContent)
    .toContain('New direct chat');
  expect(menu.querySelector('a[href="/workspace/conversations"]')?.textContent)
    .toContain('Recent conversations');
  expect(menu.querySelector('a[href="/workspace/conversations?section=archived"]')?.textContent)
    .toContain('Archived');
  expect(menu.textContent).toContain('Failed');
  expect(menu.textContent).not.toContain('Projects');
  expect(menu.textContent).toContain('Archived');
  button(menu, '.session-row').click();
  await fixture.whenStable();
  expect(chat.selected()).toBe('chat');
  expect(location.search).toBe('?conversation=chat');
  button(root, '#navigation-toggle').click();
  await fixture.whenStable();
  button(menu, '.new-session').click();
  await fixture.whenStable();
  expect(chat.selected()).toBe('chat');
  if (condition === 'queued') expect(chat.queued()).toBe(true);
  else expect(chat.uploadBatch.uploading()).toBe(true);
  expect(chat.error()).toContain('before changing sessions');
  if (pendingUpload) {
    expect(chat.uploadBatch.name()).toBe('notes.txt');
    const uploadRequest = uploadRequests[0];
    uploadRequest?.dispatchEvent(new Event('abort'));
    await pendingUpload;
  }
}

it.each(['queued', 'upload'] as const)(
  'phone session buttons preserve a %s operation', checkGuardedNavigation,
);

async function checkNewSession(): Promise<void> {
  const fixture = await mountedWorkspace();
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  expect(chat.selected()).toBe('chat');
  expect(chat.conversations()[0]?.conversationId).toBe('chat');
  expect(root.querySelector('oc-draft-welcome')).toBeNull();
  button(root, '#navigation-toggle').click();
  await fixture.whenStable();
  button(root, 'oc-navigation-menu .new-session').click();
  await fixture.whenStable();
  expect(chat.selected()).toBe('');
  expect(root.querySelector('h1')?.textContent?.trim()).toBe('New session');
  expect(location.search).toBe('');
  expect(root.querySelector('oc-draft-welcome h2')?.textContent).toContain('What can I help you with?');
  expect(root.querySelector('a[href="/workspace/shared"]')).not.toBeNull();
  expect(root.querySelectorAll('textarea#message')).toHaveLength(1);
  const composer = root.querySelector<HTMLTextAreaElement>('#message')!;
  button(root, '[aria-label="Remove agent recipient"]').click();
  await fixture.whenStable();
  expect(root.querySelector('.starter')).toBeNull();
  button(root, 'button.recipient').click();
  await fixture.whenStable();
  expect(root.querySelectorAll('.starter')).toHaveLength(3);
  button(root, '.starter').click();
  button(root, '.starter:last-child').click();
  await fixture.whenStable();
  expect(document.activeElement).toBe(composer);
  expect(composer.value).toContain('Help me prepare for a meeting');
  expect(chat.selected()).toBe('');
  expect(chat.queued()).toBe(false);
  composer.value = 'Keep my edits';
  composer.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  expect(root.querySelector('.starter')).toBeNull();
  expect(composer.value).toBe('Keep my edits');
  composer.value = '';
  composer.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  expect(root.querySelectorAll('.starter')).toHaveLength(3);
}

it('phone New session opens a draft instead of loading the first conversation', checkNewSession);

async function desktopDraftPanel(): Promise<void> {
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  expect(root.querySelector('.desktop-panel')).not.toBeNull();
  expect(root.querySelector('.rail a[href="/account"]')?.textContent).toContain('Account & budget');
  button(root, '.rail .new-session').click();
  await fixture.whenStable();
  const toggle = button(root, '#panel-toggle');
  expect(root.querySelector('.desktop-panel')).toBeNull();
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  toggle.click();
  await fixture.whenStable();
  expect(root.querySelector('.desktop-panel')).not.toBeNull();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
}

it('keeps the desktop session panel available but collapsed on a fresh draft', desktopDraftPanel);

async function checkSettings(role: typeof viewerRole): Promise<void> {
  viewerRole = role;
  const fixture = await mountedWorkspace();
  const root = fixtureElement(fixture);
  button(root, '#navigation-toggle').click();
  await fixture.whenStable();
  const expectedLinks = role === 'owner' || role === 'admin' ? 2 : 0;
  expect(root.querySelectorAll('a[href="/org/integrations"]')).toHaveLength(expectedLinks);
  fixture.destroy();
}

it.each(['owner', 'admin', 'member', undefined] as const)(
  'shows Settings only to owners and admins: %s', checkSettings,
);

async function checkSignOut(selector: string): Promise<void> {
  const fixture = await mountedWorkspace();
  const root = fixtureElement(fixture);
  button(root, '#navigation-toggle').click();
  await fixture.whenStable();
  const form = root.querySelector<HTMLFormElement>(`${selector} oc-sign-out form`);
  expect(form).not.toBeNull();
  expect(form?.getAttribute('method')).toBe('post');
  expect(form?.getAttribute('action')).toBe('/auth/logout');
  expect(form?.getAttribute('enctype')).toBe('text/plain');
  expect(form?.querySelector('button[type="submit"]')?.textContent).toBe('Sign out');
  const session = TestBed.inject(BrowserSession);
  const signOut = vi.spyOn(session, 'signOut');
  const submit = new Event('submit', { bubbles: true, cancelable: true });
  form?.dispatchEvent(submit);
  expect(submit.defaultPrevented).toBe(false);
  expect(signOut).toHaveBeenCalledOnce();
  expect(session.isActive()).toBe(false);
  fixture.destroy();
}

it.each(['.rail-footer', 'oc-navigation-menu .rail-footer'])(
  'ends the browser session through the native Sign out form in %s', checkSignOut,
);

/** Keep the same spending feed alive for the ring after the person dismisses the dialog. */
async function retainUsageRing(): Promise<void>
{
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  const toggle = button(root, '.rail oc-usage-toggle [aria-haspopup="dialog"]');
  const dialog = root.querySelector<HTMLDialogElement>('.rail dialog[aria-label="AI usage"]');
  if (!dialog)
    throw new Error('Missing usage dialog');

  expect(dialog.querySelector('oc-account-budget')).toBeNull();
  toggle.click();
  await fixture.whenStable();
  expect(dialog.open).toBe(true);
  const feed = dialog.querySelector('oc-account-budget');
  expect(feed).not.toBeNull();
  button(dialog, '[aria-label="Close usage"]').click();
  await fixture.whenStable();
  expect(dialog.open).toBe(false);
  expect(dialog.querySelector('oc-account-budget')).toBe(feed);
  toggle.click();
  await fixture.whenStable();
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector('oc-account-budget')).toBe(feed);
}

it('loads the budget on the first opening and retains the same live card', retainUsageRing);

/** Keep desktop preferences independent of the temporary drawers at smaller widths. */
async function resizeWorkspace(): Promise<void>
{
  const fixture = await mountedWorkspace(1100);
  const root = fixtureElement(fixture);
  const panel = button(root, '#panel-toggle');
  const rail = button(root, '#navigation-toggle');

  /** Deliver a real window event so the breakpoint checks run in their usual order. */
  async function resize(width: number): Promise<void>
  {
    vi.stubGlobal('innerWidth', width);
    globalThis.dispatchEvent(new Event('resize'));
    await fixture.whenStable();
  }

  expect(panel.getAttribute('aria-expanded')).toBe('true');
  panel.click();
  await fixture.whenStable();
  expect(panel.getAttribute('aria-expanded')).toBe('false');

  await resize(390);
  rail.click();
  await fixture.whenStable();
  await resize(700);
  expect(rail.getAttribute('aria-expanded')).toBe('true');
  await resize(701);
  expect(rail.getAttribute('aria-expanded')).toBe('false');

  await resize(1099);
  const drawer = root.querySelector('oc-hinge-drawer dialog');
  if (!(drawer instanceof HTMLDialogElement))
    throw new Error('Missing session drawer');
  installDialogMethods(drawer);
  panel.click();
  await fixture.whenStable();
  expect(panel.getAttribute('aria-expanded')).toBe('true');
  await resize(1100);
  expect(panel.getAttribute('aria-expanded')).toBe('false');
  expect(root.querySelector('.desktop-panel')).toBeNull();
  await resize(1099);
  expect(panel.getAttribute('aria-expanded')).toBe('false');
}

it('closes each phone drawer at its own breakpoint and remembers the desktop choice',
  resizeWorkspace);
