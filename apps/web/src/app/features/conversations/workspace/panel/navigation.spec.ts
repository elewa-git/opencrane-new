import { assert } from 'vitest';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import type { WorkspaceReadReply } from '../../../../../../test/support/conversations/workspace/workspace-capture.types';
import { emptyApprovalPage } from '../../../../../../test/support/conversations/workspace/workspace-fixture';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { BrowserSessionStore } from '../../../../../../state/identity/browser-session.store';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';
import { WorkspaceComponent } from '../workspace.component';
import { SOCKET_FACTORY } from '../../../../../../state/connection/socket-factory';
import type { SocketLike } from '../../../../../../state/connection/websocket.types';

const wire = {
  owner: 'owner',
  admin: 'admin',
  member: 'member',
  session: 'agent_session',
  open: 'open',
  team: 'team',
  message: 'message.posted',
  memberPath: '/auth/me',
  chat: '/api/chat',
  list: '/api/conversations',
  sharedHistory: '/api/conversations/shared-chat/messages?tail=50',
  knownPayer: '/api/chat/groups/known-payer',
  restrictedPayer: '/api/chat/groups/restricted-payer',
  expiredPayer: '/api/chat/groups/expired-payer',
  ready: 'ready',
  queued: 'queued',
  upload: 'upload',
  failed: 'failed',
  plainText: 'text/plain',
} as const;

function showModal(this: HTMLDialogElement): void
{
  this.setAttribute('open', '');
}

function closeDialog(this: HTMLDialogElement): void
{
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
}

function installDialogMethods(dialog: HTMLDialogElement): void
{
  const methods = {
    showModal: { configurable: true, writable: true, value: showModal },
    close: { configurable: true, writable: true, value: closeDialog },
  };
  Object.defineProperties(dialog, methods);
}

let viewerRole: typeof wire.owner | typeof wire.admin | typeof wire.member | undefined;

const firstConversation = {
  conversationId: 'chat', assistantId: 'assistant', createdBy: 'me', mode: wire.session,
  createdAt: '2026-10-04T10:00:00Z', title: 'Original session', status: wire.open,
} as const;

const knownPayingGroup = {
  groupId: 'known-payer', name: 'Earlier paying group', position: 1, members: [],
};
const sharedConversation = {
  ...firstConversation, conversationId: 'shared-chat', createdBy: 'colleague',
  title: 'Shared session', assistantKind: wire.team, payingGroupId: 'restricted-payer',
} as const;
const sharedMessage = {
  id: 'shared-message', position: 1, type: wire.message, time: firstConversation.createdAt,
  data: { text: 'Notes for a shared task', authorId: 'colleague' },
};

function navigationReply(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
{
  const path = input instanceof Request ? input.url : String(input);
  let body: WorkspaceReadReply;
  if (init?.method === 'POST') {
    return Promise.resolve(new Response('{}', { status: 503 }));
  }
  if (path.endsWith('/approvals'))
    return Promise.resolve(emptyApprovalPage());
  if (path === wire.memberPath) {
    body = { authenticated: true, user: { name: 'Alex' } };
  } else if (path === wire.chat) {
    body = { memberId: 'me', assistantId: 'assistant', role: viewerRole };
  } else if (path === wire.list) {
    body = { rows: [firstConversation] };
  } else if (path === wire.knownPayer) {
    body = knownPayingGroup;
  } else if (path === wire.restrictedPayer) {
    return Promise.resolve(new Response('{}', { status: 403 }));
  } else if (path === wire.expiredPayer) {
    return Promise.resolve(new Response('{}', { status: 401 }));
  } else if (path === wire.sharedHistory) {
    body = { rows: [sharedMessage], position: 1, generation: 1, computerState: wire.ready };
  } else {
    body = { rows: [], position: 0, generation: 1, computerState: wire.ready };
  }
  return Promise.resolve(new Response(JSON.stringify(body)));
}

function clickButton(root: HTMLElement, selector: string): void
{
  const target = button(root, selector);
  target.click();
}

function label(root: HTMLElement, selector: string): string | undefined
{
  const target = root.querySelector(selector);
  return target?.textContent?.trim();
}

function button(root: HTMLElement, selector: string): HTMLButtonElement
{
  const element = root.querySelector<HTMLButtonElement>(selector);
  if (!element)
    throw new Error(`Missing button ${selector}`);
  return element;
}

async function mountedWorkspace(width = 390): Promise<ComponentFixture<WorkspaceComponent>>
{
  vi.stubGlobal('innerWidth', width);
  history.replaceState({}, '', '/workspace?conversation=chat');
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(navigationReply);
  const socket: SocketLike = {
    readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null,
    send: vi.fn(), close: vi.fn(),
  };
  const provider = { provide: SOCKET_FACTORY, useValue: createSocket };
  function createSocket(): SocketLike
  {
    return socket;
  }
  TestBed.configureTestingModule({ providers: [provider] });
  const fixture = TestBed.createComponent(WorkspaceComponent);
  await fixture.whenStable();
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  function loaded(): void
  {
    assert.strictEqual(chat.loading(), false);
    assert.strictEqual(chat.selected(), 'chat');
  }
  await vi.waitFor(loaded);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  for (const dialog of root.querySelectorAll('dialog')) {
    installDialogMethods(dialog);
  }
  return fixture;
}

function resetNavigation(): void
{
  viewerRole = undefined;
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState({}, '', '/');
}

afterEach(resetNavigation);

function assertRequested(path: string): void
{
  const request = vi.mocked(fetch);
  for (const [address, options] of request.mock.calls) {
    if (address === path && options != null)
      return;
  }
  assert.fail('No request with options for ' + path);
}

async function keepSharedChatAfterGroupRefusal(): Promise<void>
{
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  const earlierConversation = {
    ...firstConversation, assistantKind: wire.team, payingGroupId: knownPayingGroup.groupId,
  } as const;
  chat.sessions.showSessions([earlierConversation, sharedConversation]);

  function checkedNameIsVisible(): void
  {
    assert.include(root.querySelector('.payer-id-note')?.textContent, knownPayingGroup.name);
  }
  await vi.waitFor(checkedNameIsVisible);

  const selection = chat.select(sharedConversation.conversationId);
  fixture.detectChanges();
  await selection;
  await fixture.whenStable();

  assertRequested(wire.restrictedPayer);
  assert.strictEqual(label(root, 'h1'), sharedConversation.title);
  assert.include(root.querySelector('.transcript')?.textContent, sharedMessage.data.text);
  const watch = button(root, 'oc-live-view button.entry');
  assert.strictEqual(watch.textContent?.trim(), 'Watch your computer');
  assert.strictEqual(watch.disabled, false);
  assert.strictEqual(label(root, '.payer-id-note'), 'Paying group: Not available.');
  assert.notInclude(root.textContent, knownPayingGroup.name);
  assert.notInclude(root.textContent, sharedConversation.payingGroupId);
}

it('keeps the shared chat and viewer when the paying group refuses details',
  keepSharedChatAfterGroupRefusal);

async function clearChatAfterGroupSignOut(): Promise<void>
{
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  const conversation = {
    ...firstConversation, assistantKind: wire.team, payingGroupId: 'expired-payer',
  } as const;
  chat.sessions.showSessions([conversation]);

  function accessWasCleared(): void
  {
    assert.include(root.textContent, 'You no longer have access');
  }
  await vi.waitFor(accessWasCleared);
  assertRequested(wire.expiredPayer);
  assert.isNull(root.querySelector('.payer-id-note'));
  assert.isNull(root.querySelector('oc-live-view'));
}

it('clears the chat when the paying group lookup returns 401', clearChatAfterGroupSignOut);

async function clearChatAfterHistoryRefusal(status: 401 | 403): Promise<void>
{
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  const watch = button(root, 'oc-live-view button.entry');
  assert.strictEqual(watch.textContent?.trim(), 'Watch your computer');
  const fetchStub = vi.mocked(fetch);
  fetchStub.mockResolvedValueOnce(new Response('{}', { status }));
  await chat.refresh();
  await fixture.whenStable();

  assert.include(root.textContent, 'You no longer have access');
  assert.notInclude(root.textContent, firstConversation.title);
  assert.isNull(root.querySelector('oc-live-view'));
}

it.each([401, 403] as const)('clears the chat when chat history returns %s',
  clearChatAfterHistoryRefusal);

async function checkGuardedNavigation(condition: typeof wire.queued | typeof wire.upload): Promise<void>
{
  const fixture = await mountedWorkspace();
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  chat.sessions.showSessions([
    {
      conversationId: 'other', assistantId: 'assistant', createdBy: 'me',
      mode: wire.session, createdAt: '2026-10-04T10:00:00Z', title: 'Other session', status: wire.failed,
    },
  ]);
  const uploadRequests: XMLHttpRequest[] = [];
  let pendingUpload: Promise<void> | undefined;
  function recordUpload(this: XMLHttpRequest): void
  {
    uploadRequests.push(this);
  }
  function uploadStarted(): void
  {
    assert.lengthOf(uploadRequests, 1);
    assert.strictEqual(chat.uploadBatch.uploading(), true);
  }
  if (condition === wire.queued) {
    await chat.send('Keep this queued message');
    assert.strictEqual(chat.queued(), true);
  } else {
    const openMock = vi.spyOn(XMLHttpRequest.prototype, 'open');
    openMock.mockImplementation(vi.fn());
    const setRequestHeaderMock = vi.spyOn(XMLHttpRequest.prototype, 'setRequestHeader');
    setRequestHeaderMock.mockImplementation(vi.fn());
    const sendMock = vi.spyOn(XMLHttpRequest.prototype, 'send');
    sendMock.mockImplementation(recordUpload);
    const file = new File(['Keep these bytes'], 'notes.txt', { type: wire.plainText });
    pendingUpload = chat.upload(file);
    await vi.waitFor(uploadStarted);
  }
  clickButton(root, '#navigation-toggle');
  await fixture.whenStable();
  const menu = root.querySelector('oc-navigation-menu');
  if (!(menu instanceof HTMLElement))
    throw new Error('Missing menu');
  const links = menu.querySelectorAll('a');
  assert.lengthOf(links, 6);
  const settings = menu.querySelector('oc-usage-toggle dialog a[href="/account"]');
  assert.include(settings?.textContent, 'Account settings');
  const usage = button(menu, 'oc-usage-toggle button[aria-haspopup="dialog"]');
  assert.include(usage.getAttribute('aria-label'), 'Organisation budget');
  usage.focus();
  usage.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  assert.strictEqual(document.activeElement, button(menu, 'oc-sign-out button'));
  const apps = menu.querySelector('a[href="/account/tools"]');
  assert.include(apps?.textContent, 'Browse apps');
  assert.strictEqual(apps?.getAttribute('target'), '_blank');
  assert.include(menu.querySelector('a[href="/account"]')?.textContent, 'Account & budget');
  assert.include(menu.querySelector('a[href="/workspace/direct"]')?.textContent, 'New direct chat');
  assert.include(menu.querySelector('a[href="/workspace/conversations"]')?.textContent, 'Recent conversations');
  assert.include(menu.querySelector('a[href="/workspace/conversations?section=archived"]')?.textContent, 'Archived');
  assert.include(menu.textContent, 'Failed');
  assert.notInclude(menu.textContent, 'Projects');
  assert.include(menu.textContent, 'Archived');
  clickButton(menu, '.session-row');
  await fixture.whenStable();
  assert.strictEqual(chat.selected(), 'chat');
  assert.strictEqual(location.search, '?conversation=chat');
  clickButton(root, '#navigation-toggle');
  await fixture.whenStable();
  clickButton(menu, '.new-session');
  await fixture.whenStable();
  assert.strictEqual(chat.selected(), 'chat');
  if (condition === wire.queued)
    assert.strictEqual(chat.queued(), true);
  else
    assert.strictEqual(chat.uploadBatch.uploading(), true);
  assert.include(chat.error(), 'before changing sessions');
  if (pendingUpload) {
    assert.strictEqual(chat.uploadBatch.name(), 'notes.txt');
    const uploadRequest = uploadRequests[0];
    uploadRequest?.dispatchEvent(new Event('abort'));
    await pendingUpload;
  }
}

it.each([wire.queued, wire.upload] as const)(
  'phone session buttons preserve a %s operation', checkGuardedNavigation,
);

async function checkNewSession(): Promise<void>
{
  const fixture = await mountedWorkspace();
  const root = fixtureElement(fixture);
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  assert.strictEqual(chat.selected(), 'chat');
  assert.strictEqual(chat.conversations()[0]?.conversationId, 'chat');
  assert.isNull(root.querySelector('oc-draft-welcome'));
  clickButton(root, '#navigation-toggle');
  await fixture.whenStable();
  clickButton(root, 'oc-navigation-menu .new-session');
  await fixture.whenStable();
  assert.strictEqual(chat.selected(), '');
  assert.strictEqual(label(root, 'h1'), 'New session');
  assert.strictEqual(location.search, '');
  assert.include(root.querySelector('oc-draft-welcome h2')?.textContent, 'What can I help you with?');
  assert.isNotNull(root.querySelector('a[href="/workspace/shared"]'));
  assert.lengthOf(root.querySelectorAll('textarea#message'), 1);
  const composer = root.querySelector<HTMLTextAreaElement>('#message')!;
  clickButton(root, '[aria-label="Remove agent recipient"]');
  await fixture.whenStable();
  assert.isNull(root.querySelector('.starter'));
  clickButton(root, 'button.recipient');
  await fixture.whenStable();
  assert.lengthOf(root.querySelectorAll('.starter'), 3);
  clickButton(root, '.starter');
  clickButton(root, '.starter:last-child');
  await fixture.whenStable();
  assert.strictEqual(document.activeElement, composer);
  assert.include(composer.value, 'Help me prepare for a meeting');
  assert.strictEqual(chat.selected(), '');
  assert.strictEqual(chat.queued(), false);
  composer.value = 'Keep my edits';
  composer.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  assert.isNull(root.querySelector('.starter'));
  assert.strictEqual(composer.value, 'Keep my edits');
  composer.value = '';
  composer.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  assert.lengthOf(root.querySelectorAll('.starter'), 3);
}

it('phone New session opens a draft instead of loading the first conversation', checkNewSession);

async function desktopDraftPanel(): Promise<void>
{
  const fixture = await mountedWorkspace(1280);
  const root = fixtureElement(fixture);
  assert.isNotNull(root.querySelector('.desktop-panel'));
  assert.include(root.querySelector('.rail a[href="/account"]')?.textContent, 'Account & budget');
  clickButton(root, '.rail .new-session');
  await fixture.whenStable();
  const toggle = button(root, '#panel-toggle');
  assert.isNull(root.querySelector('.desktop-panel'));
  assert.strictEqual(toggle.getAttribute('aria-expanded'), 'false');
  toggle.click();
  await fixture.whenStable();
  assert.isNotNull(root.querySelector('.desktop-panel'));
  assert.strictEqual(toggle.getAttribute('aria-expanded'), 'true');
}

it('keeps the desktop session panel available but collapsed on a fresh draft', desktopDraftPanel);

async function checkSettings(role: typeof viewerRole): Promise<void>
{
  viewerRole = role;
  const fixture = await mountedWorkspace();
  const root = fixtureElement(fixture);
  clickButton(root, '#navigation-toggle');
  await fixture.whenStable();
  const expectedLinks = role === wire.owner || role === wire.admin ? 2 : 0;
  assert.lengthOf(root.querySelectorAll('a[href="/org/integrations"]'), expectedLinks);
  fixture.destroy();
}

it.each([wire.owner, wire.admin, wire.member, undefined] as const)(
  'shows Settings only to owners and admins: %s', checkSettings,
);

async function checkSignOut(selector: string): Promise<void>
{
  const fixture = await mountedWorkspace();
  const root = fixtureElement(fixture);
  clickButton(root, '#navigation-toggle');
  await fixture.whenStable();
  const form = root.querySelector<HTMLFormElement>(`${selector} oc-sign-out form`);
  assert.isNotNull(form);
  assert.strictEqual(form?.getAttribute('method'), 'post');
  assert.strictEqual(form?.getAttribute('action'), '/auth/logout');
  assert.strictEqual(form?.getAttribute('enctype'), wire.plainText);
  assert.strictEqual(form?.querySelector('button[type="submit"]')?.textContent, 'Sign out');
  const session = TestBed.inject(BrowserSessionStore);
  const signOut = vi.spyOn(session, 'signOut');
  const submit = new Event('submit', { bubbles: true, cancelable: true });
  form?.dispatchEvent(submit);
  assert.strictEqual(submit.defaultPrevented, false);
  assert.lengthOf(signOut.mock.calls, 1);
  assert.strictEqual(session.isActive(), false);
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

  assert.isNull(dialog.querySelector('oc-account-budget'));
  toggle.click();
  await fixture.whenStable();
  assert.strictEqual(dialog.open, true);
  const feed = dialog.querySelector('oc-account-budget');
  assert.isNotNull(feed);
  clickButton(dialog, '[aria-label="Close usage"]');
  await fixture.whenStable();
  assert.strictEqual(dialog.open, false);
  assert.strictEqual(dialog.querySelector('oc-account-budget'), feed);
  toggle.click();
  await fixture.whenStable();
  assert.strictEqual(dialog.open, true);
  assert.strictEqual(dialog.querySelector('oc-account-budget'), feed);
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

  assert.strictEqual(panel.getAttribute('aria-expanded'), 'true');
  panel.click();
  await fixture.whenStable();
  assert.strictEqual(panel.getAttribute('aria-expanded'), 'false');

  await resize(390);
  rail.click();
  await fixture.whenStable();
  await resize(700);
  assert.strictEqual(rail.getAttribute('aria-expanded'), 'true');
  await resize(701);
  assert.strictEqual(rail.getAttribute('aria-expanded'), 'false');

  await resize(1099);
  const drawer = root.querySelector('oc-hinge-drawer dialog');
  if (!(drawer instanceof HTMLDialogElement))
    throw new Error('Missing session drawer');
  installDialogMethods(drawer);
  panel.click();
  await fixture.whenStable();
  assert.strictEqual(panel.getAttribute('aria-expanded'), 'true');
  await resize(1100);
  assert.strictEqual(panel.getAttribute('aria-expanded'), 'false');
  assert.isNull(root.querySelector('.desktop-panel'));
  await resize(1099);
  assert.strictEqual(panel.getAttribute('aria-expanded'), 'false');
}

it('closes each phone drawer at its own breakpoint and remembers the desktop choice',
  resizeWorkspace);
