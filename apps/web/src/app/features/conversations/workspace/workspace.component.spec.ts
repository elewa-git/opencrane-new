import { By } from '@angular/platform-browser';
import { SessionNavigationComponent } from './navigation/session-navigation.component';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { readPostedMessage, readSessionCreation } from '../../../../../test/support/conversations/workspace/workspace-command.validator';
import type { DownloadScenario } from '../../../../../test/support/conversations/workspace/workspace-capture.types';
import { TestBed } from '@angular/core/testing';
import { WorkspaceComponent } from './workspace.component';
import { closePanelDialog, openPanelDialog } from '../../../../../test/support/dialog-fixture';
import { SOCKET_FACTORY } from '../../../../../state/connection/socket-factory';
import type { SocketLike } from '../../../../../state/connection/websocket.types';
import { appendedChatResponse, savedFileReceipt } from '../../../../../test/support/conversations/workspace-message';
import {
  installWorkspaceBrowser, createCaptureWorkspace, sendConversationRow, screenshotRow,
  politeStatusText,
} from '../../../../../test/support/conversations/workspace/workspace-capture';

installWorkspaceBrowser();

async function showSavedSessionStatus(): Promise<void>
{
  const { fixture } = await createCaptureWorkspace();
  const navigation = fixture.debugElement.query(By.directive(SessionNavigationComponent));
  const screen = navigation.injector.get(SessionNavigationComponent);
  expect(screen['words']('working')).toBe('Working');
  expect(screen['words']('done')).toBe('Done');
  expect(screen['words']('stopped')).toBe('Stopped');
  expect(screen['words']('failed')).toBe('Failed');
  expect(screen['words']('closed')).toBe('Closed');
  expect(screen['words']('open')).toBe('Open');
  const lost = screen['rowStatus']('other', 'lost');
  expect(screen['words'](lost)).toBe('Failed');
  expect(screen['words']('unrecognised')).toBe('Open');

  const inherited = [
    screen['words']('constructor'),
    screen['words']('toString'),
    screen['words']('__proto__'),
  ];
  expect(inherited).toEqual(['Open', 'Open', 'Open']);
}
it('labels saved session states and falls back to Open', showSavedSessionStatus);

async function checkDownloadVisibility(scenario: DownloadScenario): Promise<void> {
  const { fixture, root } = await createCaptureWorkspace(scenario.rows);
  await vi.waitFor(() => expect(root.querySelector('.file-card')).not.toBeNull());
  const download = root.querySelector('.file-card a');
  expect(download !== null).toBe(scenario.expectedVisible);
  fixture.destroy();
}

const downloadScenarios: DownloadScenario[] = [
  {
    name: 'your own upload',
    expectedVisible: true,
    rows: [{
      id: 'upload', position: 1, type: 'file.uploaded', time: '2026-10-03T10:00:00Z',
      data: {
        conversationId: 'chat', fileId: 'file', uploadedBy: 'me',
        name: 'brief.pdf', size: 1024, mime: 'application/pdf',
      },
    }],
  },
  {
    name: 'another member’s ordinary upload',
    expectedVisible: false,
    rows: [{
      id: 'upload', position: 1, type: 'file.uploaded', time: '2026-10-03T10:00:00Z',
      data: {
        conversationId: 'chat', fileId: 'file', uploadedBy: 'someone-else',
        name: 'brief.pdf', size: 1024, mime: 'application/pdf',
      },
    }],
  },
  {
    name: 'an assistant file',
    expectedVisible: false,
    rows: [
      {
        id: 'message', position: 1, type: 'message.posted', time: '2026-10-03T10:00:00Z',
        data: { text: 'Create a brief', authorId: 'me' },
      },
      {
        id: 'assistant-file', position: 2, type: 'agent.file_changed',
        time: '2026-10-03T10:00:01Z',
        data: { turnId: 'message', path: 'brief.pdf', changeType: 'created' },
      },
    ],
  },
  {
    name: 'your upload in a closed conversation',
    expectedVisible: true,
    rows: [
      {
        id: 'upload', position: 1, type: 'file.uploaded', time: '2026-10-03T10:00:00Z',
        data: {
          conversationId: 'chat', fileId: 'file', uploadedBy: 'me',
          name: 'brief.pdf', size: 1024, mime: 'application/pdf',
        },
      },
      {
        id: 'closed', position: 2, type: 'conversation.closed',
        time: '2026-10-03T10:00:01Z', data: { conversationId: 'chat', closedBy: 'me' },
      },
    ],
  },
];

it.each(downloadScenarios)('shows Download only when the route can serve $name', checkDownloadVisibility);

it('keeps an authorised image download and preview after a live close', async () => {
  const uploaded = {
    id: 'upload', position: 1, type: 'file.uploaded', time: '2026-10-03T10:00:00Z',
    data: {
      conversationId: 'chat', fileId: 'file', uploadedBy: 'me',
      name: 'picture.png', size: 1024, mime: 'image/png',
    },
  };
  const context = await createCaptureWorkspace([uploaded]);
  try {
    await vi.waitFor(() => expect(context.root.querySelector('.file-card a')).not.toBeNull());
    expect(context.root.querySelector('.file-thumbnail')).not.toBeNull();

    const closed = {
      id: 'closed', position: 2, type: 'conversation.closed',
      time: '2026-10-03T10:00:01Z', data: { conversationId: 'chat', closedBy: 'me' },
    };
    sendConversationRow(context.socket, closed);
    context.fixture.detectChanges();

    expect(context.root.querySelector('.file-card a')).not.toBeNull();
    const thumbnail = context.root.querySelector<HTMLButtonElement>('.file-thumbnail');
    expect(thumbnail).not.toBeNull();
    thumbnail?.click();
    context.fixture.detectChanges();
    expect(context.root.querySelector('oc-file-preview dialog[open]')).not.toBeNull();
  } finally {
    context.fixture.destroy();
  }
});

it('explains an empty closed session without inviting another message', async () => {
  const context = await createCaptureWorkspace();
  try {
    const closed = {
      id: 'closed', position: 1, type: 'conversation.closed',
      time: '2026-10-03T10:00:01Z', data: { conversationId: 'chat', closedBy: 'me' },
    };
    sendConversationRow(context.socket, closed);
    context.fixture.detectChanges();

    const empty = context.root.querySelector('[aria-label="Empty conversation"]');
    expect(empty?.textContent).toContain('No messages');
    expect(empty?.textContent).toContain('closed');
    expect(empty?.textContent).not.toContain('Send a message');
  } finally {
    context.fixture.destroy();
  }
});

/** Allow session screenshots without describing the current member as their author. */
async function showsAnotherMembersScreenshot()
{
  const row = screenshotRow(1);
  row.data['uploadedBy'] = 'another-member';
  const context = await createCaptureWorkspace([row]);
  const card = context.root.querySelector('.screenshot-card');
  expect(card?.textContent).toContain('Captured by another participant');
  expect(card?.querySelector('a')).not.toBeNull();
  context.fixture.destroy();
}

it('keeps a screenshot available when another member took it', showsAnotherMembersScreenshot);

/** A closed transcript stays readable but cannot start or repeat a capture. */
async function refusesCaptureAfterClose()
{
  const closed: ChatRow = {
    id: 'closed', position: 1, type: 'conversation.closed',
    time: '2026-10-03T10:00:01Z', data: { conversationId: 'chat', closedBy: 'me' },
  };
  const context = await createCaptureWorkspace([closed]);
  const screen = context.fixture.componentInstance;
  const capture = screen['capture'];
  const start = vi.spyOn(capture, 'start');
  const repeat = vi.spyOn(capture, 'repeat');
  const refresh = vi.spyOn(screen['chat'], 'refresh');
  await screen['fileView'].startCapture();
  await screen['fileView'].repeatCapture();
  expect(start).not.toHaveBeenCalled();
  expect(repeat).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
  context.fixture.destroy();
}

it('ignores both screenshot actions in a closed conversation', refusesCaptureAfterClose);

/** Keep repeated clicks on the same unresolved screenshot to one history refresh. */
async function checksOnlyOnce()
{
  const width = { configurable: true, value: 1280 };
  Object.defineProperty(globalThis, 'innerWidth', width);
  const context = await createCaptureWorkspace();
  const screen = context.fixture.componentInstance;
  context.setReply(0);
  await screen['fileView'].startCapture();
  expect(screen['fileView'].captureCanStart()).toBe(false);
  const refresh = vi.spyOn(screen['chat'], 'refresh');
  refresh.mockResolvedValue(true);
  const first = screen['fileView'].checkCaptureStatus();
  expect(screen['fileView'].captureBusy()).toBe(true);
  const second = screen['fileView'].checkCaptureStatus();
  await Promise.all([first, second]);
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen['fileView'].captureBusy()).toBe(false);
  expect(screen['fileView'].captureCanStart()).toBe(true);
  expect(screen['view'].tab()).toBe('files');
  expect(screen['view'].panel()).toBe(true);
  context.fixture.destroy();
}

it('checks a lost screenshot reply once before reopening Files', checksOnlyOnce);

it('reads status without sending another screenshot request', async () => {
  const context = await createCaptureWorkspace();
  context.setReply(0);
  await context.fixture.componentInstance['capture'].start('chat', []);
  const screenshotPosts = context.calls.filter(call =>
    call.startsWith('POST ') && call.includes('/screenshots')).length;
  await context.fixture.componentInstance['fileView'].checkCaptureStatus();
  const finalScreenshotPosts = context.calls.filter(call =>
    call.startsWith('POST ') && call.includes('/screenshots')).length;
  expect(finalScreenshotPosts).toBe(screenshotPosts);
  expect(context.calls.some(call => call.startsWith('GET ') && call.includes('/messages')))
    .toBe(true);
  const state = context.fixture.componentInstance['capture'].state();
  expect(state.phase).toBe('unknown');
  if (state.phase === 'unknown') expect(state.checkedAt).toBeDefined();
  expect(context.fixture.componentInstance['chat'].error()).toBe('');
  context.fixture.destroy();
});

it('does not say Files were read after a failed status read', async () => {
  const context = await createCaptureWorkspace();
  context.setReply(0);
  await context.fixture.componentInstance['fileView'].startCapture();
  context.fixture.detectChanges();
  expect(context.fixture.componentInstance['capture'].state().phase).toBe('unknown');

  context.setMessageStatus(500);
  await context.fixture.componentInstance['fileView'].checkCaptureStatus();
  context.fixture.detectChanges();

  expect(context.root.textContent).toContain("Couldn't load newer messages");
  expect(context.root.textContent).toContain('Could not read Files at');
  expect(context.root.textContent).toContain('Check status again when the connection returns');
  expect(context.root.textContent).not.toContain('Files read again');
  expect(context.fixture.componentInstance['capture'].state().phase).toBe('unknown');
  context.fixture.destroy();
});

it('clears a previous load error after a successful refresh on a healthy list', async () => {
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = context.fixture.componentInstance['chat'];
  context.setMessageStatus(500);
  await chat.load();
  expect(chat.error()).toContain('Could not load the conversation');

  context.setMessageStatus(200);

  expect(await chat.refresh()).toBe(true);
  context.fixture.detectChanges();
  await context.fixture.whenStable();
  expect(chat.error()).toBe('');
  expect(context.root.textContent).not.toContain("Couldn't load newer messages");
  context.fixture.destroy();
});

it('shows one card and keeps the saved announcement when the feed contains its file', async () => {
  const context = await createCaptureWorkspace();
  await context.fixture.componentInstance['fileView'].startCapture();
  await vi.waitFor(() => expect(context.root.querySelectorAll('.screenshot-card'))
    .toHaveLength(1));
  const status = context.root.querySelector('.capture-line');
  expect(status?.getAttribute('role')).toBe('status');
  expect(status?.textContent).toContain('Screenshot saved');
  expect(status?.classList.contains('sr-only')).toBe(true);
  context.fixture.destroy();
});

it('keeps the already-saved line for a repeated response with one card', async () => {
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  await context.fixture.componentInstance['fileView'].startCapture();
  await vi.waitFor(() => expect(context.root.querySelectorAll('.screenshot-card'))
    .toHaveLength(1));
  context.fixture.detectChanges();
  expect(context.fixture.componentInstance['capture'].state())
    .toMatchObject({ phase: 'saved', fileId: 'screen', repeated: true });
  expect(context.root.querySelector('.capture-line')?.textContent)
    .toContain('Screenshot already saved');
  context.fixture.destroy();
});

it('shows one transcript rejection after the matching rejected event arrives', async () => {
  const context = await createCaptureWorkspace();
  context.setReply(422);
  await context.fixture.componentInstance['fileView'].startCapture();
  await vi.waitFor(() => expect(context.root.textContent).toContain('Screenshot rejected'));
  expect(context.root.querySelectorAll('.message-content oc-shared-state .message'))
    .toHaveLength(1);
  expect(context.root.textContent).not.toContain('screen.png');
  context.fixture.destroy();
});

it('moves the capture line announcement to LiveView when the session panel opens', async () => {
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1280 });
  const context = await createCaptureWorkspace();
  context.root.querySelector<HTMLButtonElement>('#panel-toggle')?.click();
  context.fixture.detectChanges();
  const captureLine = context.root.querySelector('.capture-line');
  expect(captureLine?.getAttribute('role')).toBe('status');
  context.root.querySelector<HTMLButtonElement>('#panel-toggle')?.click();
  context.fixture.detectChanges();
  expect(captureLine?.getAttribute('role')).toBeNull();
  expect(context.root.querySelector('.entry-capture-status [role="status"]')
    ?.getAttribute('role')).toBe('status');
  context.fixture.destroy();
});

it('moves between session tabs with the arrow keys', async () => {
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1280 });
  const context = await createCaptureWorkspace();
  const tabs = [...context.root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const activityTab = tabs.find(tab => tab.textContent?.includes('Activity'));
  const memoryTab = tabs.find(tab => tab.textContent?.includes('Memory'));
  if (!activityTab || !memoryTab) throw new Error('Missing session tabs');
  activityTab.focus();
  const arrow = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true,
    cancelable: true });
  activityTab.dispatchEvent(arrow);
  context.fixture.detectChanges();
  expect(arrow.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(memoryTab);
  expect(context.fixture.componentInstance['view'].tab()).toBe('memory');
  context.fixture.destroy();
});

it('clears the preview, screenshot rows and counts when access is denied', async () => {
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1280 });
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  context.setReply(503);
  await context.fixture.componentInstance['capture'].start('chat', []);
  context.fixture.componentInstance['view'].previewFile('uploads/chat/screen/screen.png');
  const closeReview = context.fixture.componentInstance['closeReview'];
  const selected = context.fixture.componentInstance['chat'].selectedConversation();
  if (!selected) throw new Error('Expected a selected session');
  expect(closeReview.open({ ...selected, canClose: true })).toBe(true);
  await closeReview.confirm();
  expect(closeReview.pendingId()).not.toBe('');
  context.fixture.detectChanges();
  expect(context.root.querySelector('oc-file-preview dialog')?.hasAttribute('open')).toBe(true);
  context.denyFeedRead();
  await context.fixture.componentInstance['chat'].refresh();
  await vi.waitFor(() => expect(context.fixture.componentInstance['chat'].denied()).toBe(true));
  context.fixture.detectChanges();
  expect(closeReview.pendingId()).toBe('');
  expect(context.fixture.componentInstance['capture'].state()).toEqual({ phase: 'idle' });
  expect(context.fixture.componentInstance['view'].preview()).toBe('');
  expect(context.root.textContent).toContain('Files unavailable');
  expect(context.root.querySelectorAll('.tab-count').length).toBe(2);
  expect([...context.root.querySelectorAll('.tab-count')]
    .every(count => count.textContent?.trim().startsWith('–'))).toBe(true);
  expect(context.root.textContent).not.toContain('screen.png');
  expect(context.root.querySelector('img[src*="files/view"]')).toBeNull();
  context.fixture.destroy();
});

async function clearsSessionOnPolicyClose(): Promise<void>
{
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  context.fixture.componentInstance['chat'].drafts.edit('Private draft');
  context.fixture.detectChanges();
  const transcript = context.root.querySelector<HTMLElement>('.transcript');
  if (!transcript)
    throw new Error('Expected a transcript');
  Object.defineProperty(transcript, 'scrollHeight', { configurable: true, value: 1500 });
  transcript.scrollTop = 200;
  const socketCount = context.socketFactory.mock.calls.length;

  vi.useFakeTimers();
  context.socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  context.fixture.detectChanges();
  assert.include(context.root.textContent, 'You no longer have access');
  // Run the focus change and pass the first possible reconnect without waiting on the browser.
  await vi.advanceTimersByTimeAsync(550);
  await context.fixture.whenStable();
  context.fixture.detectChanges();

  assert.include(context.root.textContent, 'You no longer have access');
  assert.notInclude(context.root.textContent, 'screen.png');
  assert.notInclude(context.root.textContent, 'Private draft');
  assert.isNull(context.root.querySelector('oc-chat-composer'));
  assert.strictEqual(transcript.scrollTop, 0);
  assert.strictEqual(document.activeElement, context.root.querySelector('.access-lock'));
  assert.lengthOf(context.socketFactory.mock.calls, socketCount);
  context.fixture.destroy();
}
it('clears an open session after a bare policy close without another socket',
  clearsSessionOnPolicyClose);

it('resets the capture state when the conversation changes', async () => {
  const context = await createCaptureWorkspace();
  context.setReply(503);
  await context.fixture.componentInstance['capture'].start('chat', []);
  expect(context.fixture.componentInstance['capture'].state().phase).toBe('failed');
  await context.fixture.componentInstance['chat'].select('another-chat');
  await vi.waitFor(() => expect(context.fixture.componentInstance['capture'].state())
    .toEqual({ phase: 'idle' }));
  context.fixture.destroy();
});

function sessionReply(path: string)
{
  if (path === '/auth/me')
    return { authenticated: true, user: { name: 'Alex' } };
  if (path === '/api/chat')
    return { memberId: 'me', assistantId: 'assistant' };
  if (path.endsWith('/approvals'))
    return { cards: [], csrf: 'fixture' };
  if (path === '/api/conversations')
    return { rows: [{ conversationId: 'chat', createdBy: 'me', assistantId: 'assistant',
      createdAt: '2026-10-02T10:00:00Z', mode: 'agent_session' }] };
  return { rows: [] };
}

it.each([500, 503, 401, 403])(
  'does not show empty states after a %s conversation read', async status => {
  history.replaceState({}, '', '/workspace?conversation=chat');
  vi.spyOn(globalThis, 'fetch').mockImplementation(input => {
    const path = input instanceof Request ? input.url : String(input);
    if (path.startsWith('/api/conversations/chat/messages')) {
      return Promise.resolve(new Response('{}', { status }));
    }
    const body = sessionReply(path);
    return Promise.resolve(new Response(JSON.stringify(body)));
  });
  const socket: SocketLike = {
    readyState: 1, onopen: null, onclose: null, onerror: null,
    onmessage: null, send: vi.fn(), close: vi.fn(),
  };
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY, useValue: () => socket }] });
  const fixture = TestBed.createComponent(WorkspaceComponent);
  await fixture.whenStable();

  const root = fixtureElement(fixture);
  const expectedMessage = status === 401 || status === 403 ? 'You no longer have access'
    : "Couldn't load newer messages";
  await vi.waitFor(() => expect(root.textContent).toContain(expectedMessage));
  expect(root.textContent).not.toContain('No messages yet');
  root.querySelector<HTMLButtonElement>('#panel-toggle')?.click();
  await fixture.whenStable();
  expect(root.textContent).not.toContain('No screenshots yet');
});
it('renders streamed replies and shows a stopped partial when the server ends the turn', async () => {
  history.replaceState({}, '', '/workspace?conversation=chat');
  const creation = { conversationId: 'chat', createdBy: 'me', assistantId: 'assistant' };
  const rows = [{
    id: 'create', position: 1, type: 'conversation.created',
    time: '2026-10-02T10:00:00Z', data: creation,
  },
    { id: 'message', position: 2, type: 'message.posted', time: '2026-10-02T10:00:00Z', data: { text: 'Hi', authorId: 'me' } }];
  vi.spyOn(globalThis, 'fetch').mockImplementation(input => {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/budget-stops?')) {
      return Promise.resolve(new Response('{"status":"not_stopped"}'));
    }
    const body = path === '/auth/me' ? { authenticated: true, user: { name: 'Alex Morgan' } } : path === '/api/chat' ? { memberId: 'me', assistantId: 'assistant' } : path.endsWith('/approvals') ? { cards: [], csrf: 'fixture' } : path === '/api/conversations' ? { rows: [{ ...creation,
      createdAt: '2026-10-02T10:00:00Z', mode: 'agent_session' }] }
      : { rows, position: 2, generation: 1, computerState: 'starting' };
    return Promise.resolve(new Response(JSON.stringify(body)));
  });
  const socket: SocketLike = { readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null, send: vi.fn(), close: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY, useValue: () => socket }] });
  const fixture = TestBed.createComponent(WorkspaceComponent); await fixture.whenStable();
  const root = fixtureElement(fixture);
  await vi.waitFor(() => expect(root.textContent).toContain('Starting your computer'));
  socket.onopen?.(new Event('open')); await fixture.whenStable();
  const message = (type: string, position: number, data: ChatRow['data'],
    time = '2026-10-02T10:00:00Z') => socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type: 'event', version: 1, topic: 'conversation', conversationId: 'chat', generation: 1, position,
    row: { id: `r${position}`, type, position, time, data } }) }));
  message('agent.message_delta', 3, { turnId: 'message', messageId: 'reply', text: 'Hello ' });
  message('agent.message_delta', 4, { turnId: 'message', messageId: 'reply', text: 'there' });
  await fixture.whenStable(); expect(root.textContent).toContain('Hello there');
  message('decision.recorded', 5, { turnId: 'message', reason: 'budget_exhausted' });
  await fixture.whenStable();
  function expectGenericBudgetNotice() {
    fixture.detectChanges();
    expect(root.querySelector('oc-budget-stop-notice')?.textContent)
      .toContain('Spending limit reached');
  }
  await vi.waitFor(expectGenericBudgetNotice);
  const budgetNotice = root.querySelector('oc-budget-stop-notice');
  expect(budgetNotice?.textContent).toContain('Spending limit reached');
  expect(politeStatusText(root)).toContain('Spending limit reached');
  expect(budgetNotice?.querySelector('[role="alert"]')).toBeNull();
  expect(budgetNotice?.textContent).toContain('Ask an admin to review the limit for this run.');
  expect(budgetNotice?.textContent).not.toContain('monthly budget period');
  const firstNotice = fixture.componentInstance['chat'].announcement();
  message('agent.turn_stop_requested', 6, { turnId: 'message', reason: 'budget' },
    '2026-10-02T10:01:00Z');
  await fixture.whenStable();
  expect(root.textContent).not.toContain('Stopping…');
  expect(fixture.componentInstance['chat'].turns()[1]?.endedAt)
    .toBe('2026-10-02T10:01:00Z');
  expect(fixture.componentInstance['chat'].announcement()).toBe(firstNotice);
  message('agent.turn_failed', 7, { turnId: 'message' });
  await fixture.whenStable(); expect(root.textContent).toContain('Stopped');
  expect(root.querySelector('[aria-live="polite"]')).not.toBeNull();
});

it('uploads with progress, retries the same bytes and key, and replays attached files in both views', async () => {
  history.replaceState({}, '', '/workspace?conversation=chat');
  const creation = { conversationId: 'chat', createdBy: 'me', assistantId: 'assistant' };
  const rows = [{
    id: 'create', position: 1, type: 'conversation.created',
    time: '2026-10-03T10:00:00Z', data: creation,
  }];
  let postedText = '';
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const path = input instanceof Request ? input.url : String(input);
    if (init?.method === 'POST' && path.endsWith('/messages') && typeof init.body === 'string')
    {
      const body = readPostedMessage(init.body);
      postedText = body.text;
      return Promise.resolve(appendedChatResponse(2));
    }
    return Promise.resolve(new Response(JSON.stringify(path === '/auth/me' ? { authenticated: true, user: { name: 'Alex' } }
      : path === '/api/chat' ? { memberId: 'me', assistantId: 'assistant' }
      : path.endsWith('/approvals') ? { cards: [], csrf: 'fixture' }
      : path === '/api/conversations' ? { rows: [{ ...creation,
        createdAt: '2026-10-03T10:00:00Z', mode: 'agent_session' }] }
        : { rows, position: 1, generation: 1, computerState: 'ready' })));
  });
  const socket: SocketLike = { readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null, send: vi.fn(), close: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY, useValue: () => socket }] });
  const requests: XMLHttpRequest[] = [], keys: string[] = [];
  vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(() => {});
  vi.spyOn(XMLHttpRequest.prototype, 'setRequestHeader').mockImplementation((name, value) => { if (name === 'Idempotency-Key') keys.push(value); });
  vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (this: XMLHttpRequest) { requests.push(this); });
  const fixture = TestBed.createComponent(WorkspaceComponent); await fixture.whenStable();
  const root = fixtureElement(fixture);
  await vi.waitFor(() => expect(root.querySelector('[aria-label="Attach"]')).not.toBeNull());
  const input = root.querySelector<HTMLInputElement>('input[type=file]');
  expect(input).not.toBeNull();
  Object.defineProperty(input, 'files', { value: [new File(['PDF'], 'project.pdf', { type: 'application/pdf' })] });
  input!.dispatchEvent(new Event('change')); await fixture.whenStable();
  await vi.waitFor(() => expect(requests.length).toBe(1));
  requests[0]!.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: 1, total: 2 }));
  await fixture.whenStable(); expect(root.textContent).toContain('50%');
  Object.defineProperty(requests[0], 'status', { value: 503 }); requests[0]!.dispatchEvent(new Event('load'));
  await vi.waitFor(() => expect(root.textContent).toContain('Upload unavailable'));
  const retry = [...root.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Retry upload');
  expect(retry).toBeDefined(); retry!.click(); await vi.waitFor(() => expect(requests).toHaveLength(2));
  expect(keys).toHaveLength(2); expect(keys[1]).toBe(keys[0]);
  Object.defineProperty(requests[1], 'status', { value: 201 });
  Object.defineProperty(requests[1], 'responseText', { value: JSON.stringify(savedFileReceipt('file', 1)) });
  requests[1]!.dispatchEvent(new Event('load'));
  const composer = root.querySelector('textarea')!; composer.value = 'Read it'; composer.dispatchEvent(new Event('input'));
  await new Promise<void>(resolve => setTimeout(resolve, 0)); await fixture.whenStable();
  expect(root.querySelector<HTMLButtonElement>('oc-chat-composer [type="submit"]')!.disabled).toBe(true);
  expect(root.querySelector('.attachment-chip [role="status"]')?.textContent?.trim())
    .toBe('Preparing files…');

  socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type: 'event', version: 1, topic: 'conversation', conversationId: 'chat', generation: 1, position: 2,
    row: { id: 'upload', position: 2, type: 'file.uploaded', time: '2026-10-03T10:00:01Z', data: { conversationId: 'chat', fileId: 'file', uploadedBy: 'me', name: 'project.pdf', size: 1024, mime: 'application/pdf' } } }) }));
  await fixture.whenStable();
  expect(root.querySelector('.transcript .file-card')).toBeNull();
  const drawer = root.querySelector('oc-hinge-drawer dialog');
  if (!drawer) throw new Error('Missing panel drawer');
  Object.defineProperty(drawer, 'showModal', { configurable: true, value: openPanelDialog });
  Object.defineProperty(drawer, 'close', { configurable: true, value: closePanelDialog });
  root.querySelector<HTMLButtonElement>('#panel-toggle')!.click();
  await fixture.whenStable();
  expect(root.querySelector('.panel-section')?.textContent).toContain('Attached by you');
  expect(root.querySelector('.panel-section')?.textContent).toContain('project.pdf');
  drawer.querySelector<HTMLButtonElement>('.back')!.click();
  await fixture.whenStable();
  socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type: 'event', version: 1, topic: 'conversation', conversationId: 'chat', generation: 1, position: 3,
    row: { id: 'delivered', position: 3, type: 'file.delivered', time: '2026-10-03T10:00:02Z', data: { fileId: 'file', outcome: 'saved' } } }) }));
  await fixture.whenStable();
  expect(root.querySelector('.attachment-chip [role="status"]')?.textContent?.trim())
    .toBe('Ready');
  expect(root.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.disabled)
    .toBe(false);
  composer.value = 'a'.repeat(32000); composer.dispatchEvent(new Event('input')); await fixture.whenStable();
  root.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.click();
  await vi.waitFor(() => expect(postedText).toBe('a'.repeat(32000)));
  expect(root.querySelector('.message.own .file-card')?.textContent).toContain('project.pdf');
  expect(root.querySelector('.attachment-chip')).toBeNull();
  expect(root.textContent).not.toContain('Uploaded · Ready');
  await vi.waitFor(() => expect(root.querySelector('h1')?.textContent).toContain('a'.repeat(24)));

});

it('clears a failed upload chip after sending another message in the same draft conversation', async () => {
  history.replaceState({}, '', '/workspace');
  const created: string[] = []; let failedList = false, messageConversation = '';
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const path = input instanceof Request ? input.url : String(input);
    if (path === '/api/conversations' && init?.method === 'POST' && typeof init.body === 'string') {
      const body = readSessionCreation(init.body);
      created.push(body.conversationId);
      return Promise.resolve(appendedChatResponse(1));
    }
    if (path === '/api/conversations' && created.length && !failedList) { failedList = true; return Promise.resolve(new Response('{}', { status: 503 })); }
    if (init?.method === 'POST' && path.endsWith('/messages'))
    {
      messageConversation = path.split('/')[3]!;
      return Promise.resolve(appendedChatResponse(2));
    }
    const rows = created.length ? [{ conversationId: created[0], assistantId: 'assistant', createdBy: 'me', createdAt: '2026-10-03T10:00:00Z' }] : [];
    return Promise.resolve(new Response(JSON.stringify(path === '/auth/me' ? { authenticated: true, user: { name: 'Alex' } }
      : path === '/api/chat' ? { memberId: 'me', assistantId: 'assistant' } : path.endsWith('/approvals') ? { cards: [], csrf: 'fixture' } : path === '/api/conversations' ? { rows }
      : { rows: [], position: 0, generation: 1, computerState: 'ready' })));
  });
  const socket: SocketLike = { readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null, send: vi.fn(), close: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY, useValue: () => socket }] });
  const opened = vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(() => {});
  vi.spyOn(XMLHttpRequest.prototype, 'setRequestHeader').mockImplementation(() => {});
  vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => {});
  const fixture = TestBed.createComponent(WorkspaceComponent); await fixture.whenStable();
  const root = fixtureElement(fixture);
  await vi.waitFor(() => expect(root.querySelector('[aria-label="Attach"]')).not.toBeNull());
  const input = root.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [new File(['notes'], 'notes.txt')] }); input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(root.textContent).toContain('Retry upload'));
  const field = root.querySelector('textarea')!; field.value = 'Hello'; field.dispatchEvent(new Event('input')); await fixture.whenStable();
  root.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.click();
  await vi.waitFor(() => expect(messageConversation).not.toBe(''));
  expect(messageConversation).toBe(created[0]); expect(new Set(created).size).toBe(1);
  await fixture.whenStable();
  expect(root.textContent).not.toContain('Retry upload');
  expect(opened).not.toHaveBeenCalled();
});
