/* eslint max-lines: ["error", { max: 2999, skipBlankLines: true, skipComments: true }] */
import { z } from 'zod';
import { chatRowSchema, type ChatRow } from '@opencrane/protocol';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Workspace } from './workspace';
import { ChatComposer } from './composer';
import { RANDOM_SOURCE, SOCKET_FACTORY, type SocketLike } from '../core/socket-factory';

interface CaptureWorkspace {
  fixture: ComponentFixture<Workspace>;
  root: HTMLElement;
  calls: string[];
  postBodies: unknown[];
  socket: SocketLike;
  socketFactory: ReturnType<typeof vi.fn>;
  setReply(status: number): void;
  denyFeedRead(): void;
  setMessageStatus(status: number): void;
  setStopResponse(response: Promise<Response>): void;
  confirmPendingMessage(): void;
  rows: Record<string, unknown>[];
}

async function createCaptureWorkspace(
  initialRows: Record<string, unknown>[] = [],
  approvalCards: Record<string, unknown>[] | ((path: string) => Record<string, unknown>[]) = [],
  assistantKind?: 'team',
  computerState = 'ready',
  listPlacement?: 'recent-page-two' | 'archived' | 'missing' | 'changed-twice'
    | 'denied-page-two',
  dispatcherReady = true,
  readMetadata = false,
  requestedId = 'chat',
  listDeniedStatus: 401 | 403 = 403,
): Promise<CaptureWorkspace> {
  history.replaceState({}, '', `/workspace?conversation=${requestedId}`);
  const rows = [...initialRows];
  const calls: string[] = [];
  const postBodies: unknown[] = [];
  let replyStatus = 201;
  let denyMessages = false;
  let messageStatus = 200;
  let messageRecorded = false;
  let stopResponse: Promise<Response> | undefined;
  const initialConversation = { conversationId: 'chat', assistantId: 'assistant', assistantKind,
    payingGroupId: assistantKind === 'team' ? 'opaque-sales' : undefined,
    createdBy: 'me', createdAt: '2026-10-03T10:00:00Z', status: 'open', mode: 'agent_session',
    title: 'Private client notes',
    joinEventId: readMetadata ? 'join-chat' : undefined,
    throughPosition: readMetadata ? 0 : undefined };
  const conversations = [initialConversation];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const path = input instanceof Request ? input.url : String(input);
    const pathname = new URL(path, location.origin).pathname;
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    if (init?.method === 'POST' && typeof init.body === 'string') {
      postBodies.push(JSON.parse(init.body));
    }
    if (pathname === '/auth/me') {
      return Promise.resolve(new Response('{"authenticated":true,"user":{"name":"Alex"}}'));
    }
    if (pathname === '/api/chat') {
      return Promise.resolve(new Response('{"memberId":"me","assistantId":"assistant"}'));
    }
    if (pathname === '/api/chat/groups/opaque-sales') {
      return Promise.resolve(new Response(JSON.stringify({
        groupId: 'opaque-sales', name: 'Sales team', position: 1, members: [],
      })));
    }
    if (pathname.endsWith('/approvals')) {
      const currentCards = typeof approvalCards === 'function'
        ? approvalCards(path)
        : approvalCards;
      return Promise.resolve(new Response(JSON.stringify({ cards: currentCards, csrf: 'fixture' })));
    }
    if (pathname === '/api/conversations' && init?.method !== 'POST') {
      if (listPlacement) {
        if (listPlacement === 'denied-page-two') {
          const cursor = new URL(path, location.origin).searchParams.get('cursor');
          if (cursor) return Promise.resolve(new Response('{}', { status: listDeniedStatus }));
          return Promise.resolve(new Response(JSON.stringify({
            rows: conversations, nextCursor: 'next',
          })));
        }
        if (listPlacement === 'changed-twice' && path.includes('?')) {
          return Promise.resolve(new Response('{"status":"list_changed"}', { status: 409 }));
        }
        const query = new URL(path, location.origin).searchParams;
        const section = query.get('section');
        const cursor = query.get('cursor');
        const found = listPlacement === 'archived' ? section === 'archived'
          : section === 'recent' && cursor === 'next';
        const nextCursor = listPlacement === 'recent-page-two'
          && section === 'recent' && !cursor ? 'next' : null;
        return Promise.resolve(new Response(JSON.stringify({
          rows: found ? conversations : [], nextCursor,
        })));
      }
      return Promise.resolve(new Response(JSON.stringify({ rows: conversations })));
    }
    if (pathname === '/api/conversations' && init?.method === 'POST'
      && typeof init.body === 'string') {
      const command = z.object({ conversationId: z.string() }).parse(JSON.parse(init.body));
      const conversation = { ...initialConversation, conversationId: command.conversationId };
      conversations.push(conversation);
      return Promise.resolve(new Response('{"status":"appended","sequence":1}'));
    }
    if (pathname.endsWith('/state') && init?.method === 'POST') {
      return Promise.resolve(new Response('{"status":"appended","sequence":2}'));
    }
    if (pathname.endsWith('/screenshots')) {
      if (replyStatus === 0) return Promise.reject(new TypeError('Network lost'));
      if (replyStatus === 201 && !rows.some(row => row['type'] === 'file.uploaded')) {
        rows.push(screenshotRow(rows.length + 1));
      }
      if (replyStatus === 422) rows.push(rejectedRow(rows.length + 1));
      const body = replyStatus === 201
        ? { status: 'appended', fileId: 'screen' }
        : replyStatus === 422 ? { status: 'infected', fileId: 'rejected-screen' } : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: replyStatus }));
    }
    if (pathname.includes('/changes/')) {
      if (messageRecorded) {
        return Promise.resolve(new Response(JSON.stringify({ status: 'appended',
          commandId: pathname.split('/').at(-1) })));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }
    if (pathname.endsWith('/messages')) {
      if (denyMessages) return Promise.resolve(new Response('{}', { status: 403 }));
      if (init?.method === 'POST' && isStopRequestBody(init.body) && stopResponse) {
        return stopResponse;
      }
      if (messageStatus === 0) {
        return Promise.reject(new TypeError('Network lost'));
      }
      if (messageStatus !== 200) {
        return Promise.resolve(new Response('{}', { status: messageStatus }));
      }
      const since = Number(new URL(path, location.origin).searchParams.get('since') ?? 0);
      const query = new URL(path, location.origin).searchParams;
      const tail = Number(query.get('tail'));
      const before = Number(query.get('before'));
      const limit = Number(query.get('limit'));
      let visibleRows = rows.filter(row => Number(row['position']) > since);
      if (tail) visibleRows = newestPostedTurns(rows, tail);
      if (before) visibleRows = rows.filter(row => Number(row['position']) < before).slice(-limit);
      const oldest = Number(visibleRows[0]?.['position']);
      const cursor = oldest > 1 ? oldest : null;
      return Promise.resolve(new Response(JSON.stringify({ rows: visibleRows,
        position: rows.length, generation: 1, computerState, dispatcherReady,
        before: cursor })));
    }
    if (pathname.endsWith('/files/view')) {
      return Promise.resolve(new Response('<svg/>', {
        headers: { 'content-type': 'image/svg+xml' },
      }));
    }
    return Promise.resolve(new Response('{}'));
  });
  const socket: SocketLike = {
    readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null,
    send: vi.fn(), close: vi.fn(),
  };
  const socketFactory = vi.fn(() => socket);
  TestBed.configureTestingModule({ providers: [
    { provide: SOCKET_FACTORY, useValue: socketFactory },
    { provide: RANDOM_SOURCE, useValue: () => 0 },
  ] });
  const fixture = TestBed.createComponent(Workspace);
  await fixture.whenStable();
  const expectedSelection = listPlacement === 'missing' || listPlacement === 'changed-twice'
    || listPlacement === 'denied-page-two'
    ? '' : 'chat';
  await vi.waitFor(() => expect(fixture.componentInstance['chat'].selected())
    .toBe(expectedSelection));
  await vi.waitFor(() => expect(fixture.componentInstance['chat'].loading()).toBe(false));
  fixture.detectChanges();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Missing workspace root');
  return {
    fixture, root, calls, postBodies, rows, socket, socketFactory,
    setReply(status) { replyStatus = status; },
    denyFeedRead() { denyMessages = true; },
    confirmPendingMessage() { messageRecorded = true; },
    setMessageStatus(status) { messageStatus = status; },
    setStopResponse(response) { stopResponse = response; },
  };
}

function newestPostedTurns(rows: Record<string, unknown>[], limit: number): Record<string, unknown>[] {
  const newest: Record<string, unknown>[] = [];
  let postCount = 0;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (postCount === limit) break;
    newest.push(row);
    if (row['type'] === 'message.posted') postCount += 1;
  }
  newest.reverse();
  return newest;
}

function isStopRequestBody(body: BodyInit | null | undefined): boolean {
  if (typeof body !== 'string') return false;
  const parsed: unknown = JSON.parse(body);
  const request = z.record(z.string(), z.unknown()).safeParse(parsed);
  return request.success && typeof request.data['stopTurnId'] === 'string';
}

function screenshotRow(position: number): Record<string, unknown> {
  return { id: `screen-${position}`, position, type: 'file.uploaded',
    time: '2026-10-02T10:42:00Z', data: {
      conversationId: 'chat', fileId: 'screen', uploadedBy: 'me', name: 'screen.png',
      size: 421888, mime: 'image/png', screenshot: {
        computerId: 'computer', generation: 4, capturedAt: '2026-10-02T10:42:00Z',
        width: 1440, height: 900,
      },
    } };
}

function rejectedRow(position: number): Record<string, unknown> {
  return { id: `rejected-${position}`, position, type: 'file.rejected',
    time: '2026-10-02T10:42:00Z', data: {
      conversationId: 'chat', fileId: 'rejected-screen', uploadedBy: 'me',
      name: 'screen.png', size: 421888, sha256: 'hash', reason: 'infected',
      screenshot: { computerId: 'computer', generation: 4,
        capturedAt: '2026-10-02T10:42:00Z', width: 1440, height: 900 },
    } };
}

function openPanelDialog(this: HTMLDialogElement): void {
  this.setAttribute('open', '');
}

function closePanelDialog(this: HTMLDialogElement): void {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
}

function politeStatusText(root: HTMLElement): string {
  const statuses = root.querySelectorAll('[role="status"][aria-live="polite"]');
  const messages: string[] = [];
  for (const status of statuses) messages.push(status.textContent ?? '');
  return messages.join(' ');
}

interface DownloadScenario {
  name: string;
  expectedVisible: boolean;
  rows: object[];
}

async function checkDownloadVisibility(scenario: DownloadScenario): Promise<void> {
  history.replaceState({}, '', '/workspace?conversation=chat');
  vi.spyOn(globalThis, 'fetch').mockImplementation(input => {
    const path = input instanceof Request ? input.url : String(input);
    const pathname = new URL(path, location.origin).pathname;
    let body: object;
    if (pathname === '/auth/me') {
      body = { authenticated: true, user: { name: 'Alex' } };
    } else if (pathname === '/api/chat') {
      body = { memberId: 'me', assistantId: 'assistant' };
    } else if (pathname.endsWith('/approvals')) {
      body = { cards: [], csrf: 'fixture' };
    } else if (pathname === '/api/conversations') {
      body = { rows: [{
        conversationId: 'chat', assistantId: 'assistant', createdBy: 'me',
        createdAt: '2026-10-03T10:00:00Z', status: 'open',
      }] };
    } else {
      body = {
        rows: scenario.rows,
        position: scenario.rows.length,
        generation: 1,
        computerState: 'ready',
      };
    }
    return Promise.resolve(new Response(JSON.stringify(body)));
  });

  const socket: SocketLike = {
    readyState: 1, onopen: null, onclose: null, onerror: null,
    onmessage: null, send: vi.fn(), close: vi.fn(),
  };
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY, useValue: () => socket }] });
  const fixture = TestBed.createComponent(Workspace);
  await fixture.whenStable();

  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('No workspace root');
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

function runDownloadScenario(scenario: DownloadScenario): Promise<void> {
  return checkDownloadVisibility(scenario);
}

const originalViewportWidth = globalThis.innerWidth;
const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');

function installDialogMethods(): void {
  const methods = {
    showModal: { configurable: true, writable: true, value: openPanelDialog },
    close: { configurable: true, writable: true, value: closePanelDialog },
  };
  Object.defineProperties(HTMLDialogElement.prototype, methods);
}

function restoreDialogMethod(name: string, original: PropertyDescriptor | undefined): void {
  if (original) {
    Object.defineProperty(HTMLDialogElement.prototype, name, original);
  } else {
    Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
}

beforeEach(installDialogMethods);

afterEach(() => {
  vi.useRealTimers();
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreDialogMethod('showModal', originalShowModal);
  restoreDialogMethod('close', originalClose);
  history.replaceState({}, '', '/');
  Object.defineProperty(globalThis, 'innerWidth', {
    configurable: true, value: originalViewportWidth,
  });
});

it.each(downloadScenarios)('shows Download only when the route can serve $name', runDownloadScenario);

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

it('reads status without sending another screenshot request', async () => {
  const context = await createCaptureWorkspace();
  context.setReply(0);
  await context.fixture.componentInstance['capture'].start('chat', []);
  const screenshotPosts = context.calls.filter(call =>
    call.startsWith('POST ') && call.includes('/screenshots')).length;
  await context.fixture.componentInstance['checkCaptureStatus']();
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
  await context.fixture.componentInstance['startCapture']();
  context.fixture.detectChanges();
  expect(context.fixture.componentInstance['capture'].state().phase).toBe('unknown');

  context.setMessageStatus(500);
  await context.fixture.componentInstance['checkCaptureStatus']();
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
  await context.fixture.componentInstance['startCapture']();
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
  await context.fixture.componentInstance['startCapture']();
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
  await context.fixture.componentInstance['startCapture']();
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
  expect(context.fixture.componentInstance['panelTab']()).toBe('memory');
  context.fixture.destroy();
});

it('clears the preview, screenshot rows and counts when access is denied', async () => {
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1280 });
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  context.setReply(503);
  await context.fixture.componentInstance['capture'].start('chat', []);
  context.fixture.componentInstance['preview'].set('uploads/chat/screen/screen.png');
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
  expect(context.fixture.componentInstance['preview']()).toBe('');
  expect(context.root.textContent).toContain('Files unavailable');
  expect(context.root.querySelectorAll('.tab-count').length).toBe(2);
  expect([...context.root.querySelectorAll('.tab-count')]
    .every(count => count.textContent?.trim().startsWith('–'))).toBe(true);
  expect(context.root.textContent).not.toContain('screen.png');
  expect(context.root.querySelector('img[src*="files/view"]')).toBeNull();
  context.fixture.destroy();
});

it('clears an open session after a bare policy close without another socket', async () => {
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  context.fixture.componentInstance['draft'].set('Private draft');
  context.fixture.detectChanges();
  const transcript = context.root.querySelector<HTMLElement>('.transcript');
  if (!transcript) throw new Error('Expected a transcript');
  Object.defineProperty(transcript, 'scrollHeight', { configurable: true, value: 1500 });
  transcript.scrollTop = 200;
  const socketCount = context.socketFactory.mock.calls.length;

  context.socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  context.fixture.detectChanges();
  expect(context.root.textContent).toContain('You no longer have access');
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  await new Promise(requestAnimationFrame);

  expect(context.root.textContent).toContain('You no longer have access');
  expect(context.root.textContent).not.toContain('screen.png');
  expect(context.root.textContent).not.toContain('Private draft');
  expect(context.root.querySelector('oc-chat-composer')).toBeNull();
  expect(transcript.scrollTop).toBe(0);
  expect(document.activeElement).toBe(context.root.querySelector('.access-lock'));
  await new Promise<void>(resolve => setTimeout(resolve, 550));
  expect(context.socketFactory).toHaveBeenCalledTimes(socketCount);
  context.fixture.destroy();
});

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

it.each([500, 503, 401, 403])(
  'does not show empty states after a %s conversation read', async status => {
  history.replaceState({}, '', '/workspace?conversation=chat');
  vi.spyOn(globalThis, 'fetch').mockImplementation(input => {
    const path = input instanceof Request ? input.url : String(input);
    if (path.startsWith('/api/conversations/chat/messages')) {
      return Promise.resolve(new Response('{}', { status }));
    }
    let body: object;
    if (path === '/auth/me') {
      body = { authenticated: true, user: { name: 'Alex' } };
    } else if (path === '/api/chat') {
      body = { memberId: 'me', assistantId: 'assistant' };
    } else if (path.endsWith('/approvals')) {
      body = { cards: [], csrf: 'fixture' };
    } else if (path === '/api/conversations') {
      body = { rows: [{ conversationId: 'chat', createdBy: 'me', assistantId: 'assistant',
        createdAt: '2026-10-02T10:00:00Z', mode: 'agent_session' }] };
    } else {
      body = { rows: [] };
    }
    return Promise.resolve(new Response(JSON.stringify(body)));
  });
  const socket: SocketLike = {
    readyState: 1, onopen: null, onclose: null, onerror: null,
    onmessage: null, send: vi.fn(), close: vi.fn(),
  };
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY, useValue: () => socket }] });
  const fixture = TestBed.createComponent(Workspace);
  await fixture.whenStable();

  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('No workspace root');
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
  const fixture = TestBed.createComponent(Workspace); await fixture.whenStable();
  const value: unknown = fixture.nativeElement;
  if (!(value instanceof HTMLElement)) throw new Error('No root');
  const root = value;
  await vi.waitFor(() => expect(root.textContent).toContain('Starting your computer'));
  socket.onopen?.(new Event('open')); await fixture.whenStable();
  const message = (type: string, position: number, data: object,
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
  expect(budgetNotice?.textContent).toContain('An Owner or Admin can review the limit');
  expect(budgetNotice?.textContent).toContain('next monthly budget period (UTC)');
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
    if (init?.method === 'POST' && typeof init.body === 'string') {
      const body: unknown = JSON.parse(init.body);
      if (body && typeof body === 'object' && 'text' in body && typeof body.text === 'string') postedText = body.text;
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
  const fixture = TestBed.createComponent(Workspace); await fixture.whenStable();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('No root');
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
  Object.defineProperty(requests[1], 'responseText', { value: JSON.stringify({ fileId: 'file' }) });
  requests[1]!.dispatchEvent(new Event('load'));
  const composer = root.querySelector('textarea')!; composer.value = 'Read it'; composer.dispatchEvent(new Event('input'));
  await new Promise(resolve => setTimeout(resolve, 0)); await fixture.whenStable();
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
      const body: unknown = JSON.parse(init.body);
      if (body && typeof body === 'object' && 'conversationId' in body && typeof body.conversationId === 'string') created.push(body.conversationId);
      return Promise.resolve(new Response('{}'));
    }
    if (path === '/api/conversations' && created.length && !failedList) { failedList = true; return Promise.resolve(new Response('{}', { status: 503 })); }
    if (init?.method === 'POST' && path.endsWith('/messages')) messageConversation = path.split('/')[3]!;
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
  const fixture = TestBed.createComponent(Workspace); await fixture.whenStable();
  const root: unknown = fixture.nativeElement; if (!(root instanceof HTMLElement)) throw new Error('No root');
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

function toolRows(): Record<string, unknown>[] {
  return [
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Run the command', authorId: 'me' } },
    { id: 'command', position: 2, type: 'agent.command_ran',
      time: '2026-10-04T10:01:00Z', data: { turnId: 'message', exitCode: 1 } },
  ];
}

it('shows newest activity first while keeping transcript lines in saved order', async () => {
  const rows = toolRows();
  rows.push({ id: 'newer-command', position: 3, type: 'agent.command_ran',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', exitCode: 0,
      activityLabel: 'Listed files' } });
  const capture = await createCaptureWorkspace(rows);
  function recordId(record: { id: string }): string { return record.id; }
  function lineId(line: Element): string { return line.id; }
  const activityIds = capture.fixture.componentInstance['activity']().map(recordId);
  expect(activityIds).toEqual(['newer-command', 'command']);
  const transcriptLines = [...capture.root.querySelectorAll('.tool-line')];
  const transcriptIds = transcriptLines.map(lineId);
  expect(transcriptIds).toEqual(['tool-command', 'tool-newer-command']);
  capture.fixture.destroy();
});

it('shows a masked command in Activity only after a member expands its row', async () => {
  const rows = toolRows();
  rows.push({ id: 'masked', position: 3, type: 'agent.command_ran',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', exitCode: 0,
      activityLabel: 'Searched files', preview: 'rg ••• •••' } });
  const capture = await createCaptureWorkspace(rows);
  try {
    const tabs = [...capture.root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const activityTab = tabs.find(tab => tab.textContent?.includes('Activity'));
    activityTab?.click();
    capture.fixture.detectChanges();
    const panel = capture.root.querySelector('[aria-label="Activity"]');
    expect(panel?.textContent).not.toContain('rg ••• •••');
    const button = panel?.querySelector<HTMLButtonElement>('.activity-row');
    button?.click();
    capture.fixture.detectChanges();
    expect(panel?.querySelector('.activity-preview')?.textContent).toContain('rg ••• •••');
    expect(panel?.querySelectorAll('.activity-preview')).toHaveLength(1);
  } finally {
    capture.fixture.destroy();
  }
});

it.each(['old first', 'new first'] as const)(
  'ignores an old native detail reply after the same drawer reopens: %s',
  async order => {
    const rows = [
      { id: 'message', position: 1, type: 'message.posted',
        time: '2026-10-16T10:00:00Z', data: { text: 'Help', authorId: 'me' } },
      { id: 'refused', position: 2, type: 'agent.native_consent_refused',
        time: '2026-10-16T10:00:01Z', data: { turnId: 'message', conversationId: 'chat',
          nativeRequestId: 'native-92', reason: 'unsupported_native_consent' } },
    ];
    const context = await createCaptureWorkspace(rows);
    const workspace = context.fixture.componentInstance;
    const record = { id: 'refused', label: 'Unsupported native consent', detail: '',
      failed: true, time: '2026-10-16T10:00:01Z', nativeRequestId: 'native-92' };
    let finishOld: ((succeeded: boolean) => void) | undefined;
    let finishNew: ((succeeded: boolean) => void) | undefined;
    const oldReply = new Promise<boolean>(resolve => { finishOld = resolve; });
    const newReply = new Promise<boolean>(resolve => { finishNew = resolve; });
    vi.spyOn(workspace['chat'], 'refresh')
      .mockImplementationOnce(() => oldReply)
      .mockImplementationOnce(() => newReply);
    const opener = document.createElement('button');
    workspace['openToolDetails'](record, opener);
    workspace['closeToolDetails']();
    workspace['openToolDetails'](record, opener);
    expect(workspace['nativeDetailState']()).toBe('loading');

    if (!finishOld || !finishNew) throw new Error('Detail replies were not held');
    if (order === 'old first') {
      finishOld(false);
      await oldReply;
      await Promise.resolve();
      expect(workspace['nativeDetailState']()).toBe('loading');
      finishNew(true);
    } else {
      finishNew(true);
      await vi.waitFor(() => expect(workspace['nativeDetailState']()).toBe('ready'));
      finishOld(false);
      await oldReply;
      await Promise.resolve();
    }
    await vi.waitFor(() => expect(workspace['nativeDetailState']()).toBe('ready'));
    context.fixture.destroy();
  },
);

function runningToolRows(): Record<string, unknown>[] {
  return [
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'started', position: 2, type: 'agent.tool_call_started',
      time: '2026-10-04T10:01:00Z', data: { turnId: 'message', callId: 'tool-call-1',
        serverId: 'fixture-erp', toolName: 'read_order' } },
  ];
}

function sendConversationRow(
  socket: SocketLike,
  row: Record<string, unknown>,
  conversationId = 'chat',
): void {
  const position = Number(row['position']);
  const message = {
    version: 1,
    topic: 'conversation',
    conversationId,
    type: 'event',
    position,
    generation: 1,
    row,
  };
  socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
}

it('expands tool details from the line and focuses the line from Activity', async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const capture = await createCaptureWorkspace(toolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine) throw new Error('Missing tool line');
  Object.defineProperty(toolLine, 'getClientRects', {
    value: () => [{ width: 100, height: 44 }],
  });

  capture.fixture.componentInstance['jumpToTool']('command');
  capture.fixture.detectChanges();
  expect(document.activeElement).toBe(toolLine);
  expect(toolLine.closest('.message')?.classList.contains('highlighted')).toBe(true);

  toolLine.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  const details = capture.root.querySelector('.tool-details');
  expect(toolLine.getAttribute('aria-expanded')).toBe('true');
  expect(details?.id).toBe(toolLine.getAttribute('aria-controls'));
  expect(details?.querySelector('dd')?.textContent).toBe('Failed (exit code 1)');
  expect(details?.textContent).toContain('4 Oct 2026, 10:01 UTC');
  expect(details?.textContent).toContain('Technical reference');
  expect(details?.textContent).toContain('Not available yet');
  expect(details?.textContent).toContain('Sanitised');
  expect(capture.root.querySelector('oc-hinge-drawer[open]')).toBeNull();
  toolLine.click();
  capture.fixture.detectChanges();
  expect(toolLine.getAttribute('aria-expanded')).toBe('false');
  expect(capture.root.querySelector<HTMLElement>('.tool-details')?.hidden).toBe(true);
  expect(document.activeElement).toBe(toolLine);
});

it('keeps a direct ordinary tool call out of the native details drawer', async () => {
  const capture = await createCaptureWorkspace(toolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine) throw new Error('Missing tool line');
  const commandRecord = capture.fixture.componentInstance['activity']()[0];
  if (!commandRecord) throw new Error('Missing command record');
  capture.fixture.componentInstance['openToolDetails'](commandRecord, toolLine);
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['toolDetails']()).toBeUndefined();
});

it('shows the recorded native refusal and keeps its safe details after a failed read', async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const rows = [
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-16T10:00:00Z', data: { text: 'Help with a file', authorId: 'me' } },
    { id: 'refused', position: 2, type: 'agent.native_consent_refused',
      time: '2026-10-16T10:00:01Z', data: { turnId: 'message', conversationId: 'chat',
        nativeRequestId: 'native-92', serverName: '<Files server>',
        reason: 'unsupported_native_consent' } },
  ];
  const incompleteApproval = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-16T10:32:00Z', state: 'requested', stepUp: false,
    canDecide: false, canApprove: false, canDeny: true, missingFields: ['orderId'],
    review: { action: 'Change order note', tool: 'update_note', target: '',
      data: '{}', destination: 'Files server', account: 'No account needed',
      consequence: 'Changes the draft note.' },
  };
  const context = await createCaptureWorkspace(rows, [incompleteApproval]);
  const line = context.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!line) throw new Error('Missing native refusal line');
  expect(line.textContent).toContain('native-92');
  expect(line.textContent).toContain('<Files server>');
  expect(line.getAttribute('aria-expanded')).toBeNull();
  expect(line.getAttribute('aria-controls')).toBeNull();
  expect(context.root.querySelector('.tool-details')).toBeNull();
  expect(line.querySelector('files')).toBeNull();
  line.click();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  const dialogs = Array.from(context.root.querySelectorAll('oc-hinge-drawer dialog'));
  const drawer = dialogs.find(candidate => candidate.querySelector('h2')?.textContent
    === 'Unsupported native consent');
  expect(drawer?.textContent).toContain('No gateway permission was granted');
  expect(drawer?.textContent).toContain('native-92');
  expect(drawer?.textContent).not.toContain('Call status');
  context.fixture.componentInstance['closeToolDetails']();
  context.fixture.detectChanges();
  context.setMessageStatus(503);
  line.click();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  expect(context.root.textContent).toContain('Unsupported native consent');
  expect(context.root.textContent).toContain('native-92');
  expect(context.root.textContent).toContain('Saved details could not be refreshed');
  expect(context.root.textContent).toContain('orderId');
  context.denyFeedRead();
  await context.fixture.componentInstance['chat'].refresh();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  expect(context.root.textContent).not.toContain('native-92');
  expect(context.root.textContent).not.toContain('orderId');
  expect(context.root.textContent).not.toContain('No gateway permission was granted');
  sendConversationRow(context.socket, rows[1]!);
  context.fixture.detectChanges();
  expect(context.root.textContent).not.toContain('native-92');
  expect(context.root.textContent).not.toContain('orderId');
  context.fixture.destroy();
});

it('updates open inline tool details when its finish event arrives', async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const capture = await createCaptureWorkspace(runningToolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine) throw new Error('Missing running tool line');
  toolLine.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.textContent).toContain('Running · The call has not finished.');

  const finishedRow = { id: 'finished', position: 3, type: 'agent.tool_call_finished',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: 'completed', durationMs: 240 } };
  sendConversationRow(capture.socket, finishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  expect(capture.root.querySelector('.tool-line')?.textContent).toContain('read_order · Completed');
  expect(capture.root.textContent).not.toContain('Running · The call has not finished.');
  expect(capture.root.querySelector('.tool-details')?.textContent).toContain('Call completed');
  capture.fixture.destroy();
});

it('shows an unconfirmed tool when its turn ends without a finish report', async () => {
  const capture = await createCaptureWorkspace(runningToolRows());
  const endedRow = { id: 'ended', position: 3, type: 'agent.turn_failed',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', reason: 'computer_lost' } };
  sendConversationRow(capture.socket, endedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  const toolLine = capture.root.querySelector('.tool-line');
  expect(toolLine?.textContent).toContain('read_order · Unconfirmed');
  expect(toolLine?.textContent).not.toContain('Running');
  capture.fixture.destroy();
});

it('refreshes unavailable stop details once when queued work gets its end report', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const initialFetch = globalThis.fetch;
  let budgetReads = 0;
  function budgetStopFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.includes('/budget-stops?')) return initialFetch(input, init);
    budgetReads += 1;
    if (budgetReads === 1) return Promise.resolve(new Response('{}', { status: 503 }));
    const details = {
      status: 'stopped', stopId: 'fixture-stop', calls: [],
      reasons: [{ scope: 'paying_group', period: 'monthly', cause: 'bound_refused',
        resetAt: '2026-11-01T00:00:00Z', remedy: 'ask_admin_or_wait' }],
      work: [{ turnId: 'message', execution: 'ended' }],
      positions: { stop: 2, turn: 3, conversation: 4, computer: 5, budget: 6 },
    };
    return Promise.resolve(new Response(JSON.stringify(details)));
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(budgetStopFetch);

  const stopRequested = { id: 'stop-requested', position: 2,
    type: 'agent.turn_stop_requested', time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message', reason: 'budget' } };
  sendConversationRow(capture.socket, stopRequested);
  await vi.waitFor(() => expect(capture.root.textContent).toContain('Stop details unavailable'));
  expect(budgetReads).toBe(1);

  const ended = { id: 'turn-ended', position: 3, type: 'agent.turn_failed',
    time: '2026-10-04T10:00:03Z', data: { turnId: 'message' } };
  sendConversationRow(capture.socket, ended);
  await vi.waitFor(() => expect(budgetReads).toBe(2));
  await vi.waitFor(() => expect(capture.root.textContent).toContain('Group monthly limit reached'));
  expect(capture.root.textContent).not.toContain('Stop details unavailable');
  expect(capture.fixture.componentInstance['chat'].turns().at(-1)?.endedAt)
    .toBe('2026-10-04T10:00:02Z');
  capture.fixture.destroy();
});

it('shows stopping until the server ends the turn and keeps later tool reports', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const deltaRow = { id: 'delta', position: 2, type: 'agent.message_delta',
    time: '2026-10-04T10:00:01Z', data: { turnId: 'message', messageId: 'reply', text: 'Working' } };
  sendConversationRow(capture.socket, deltaRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();

  capture.root.querySelector<HTMLButtonElement>('.writing button')?.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.textContent).toContain('Stopping…');
  expect(capture.root.textContent).not.toContain('Stopped · partial reply kept');
  expect(capture.root.querySelector('oc-chat-composer .stop')).toBeNull();
  expect(capture.root.querySelector('oc-chat-composer .send')).toBeNull();
  expect(capture.root.querySelector('.turn-status')?.textContent).toContain('Stopping…');
  expect(capture.root.querySelector('oc-chat-composer')?.textContent).toContain('Stopping…');

  const stopRequested = { id: 'stop-requested', position: 3,
    type: 'agent.turn_stop_requested', time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message' } };
  sendConversationRow(capture.socket, stopRequested);
  const toolStarted = { id: 'tool-started', position: 4, type: 'agent.tool_call_started',
    time: '2026-10-04T10:00:03Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order' } };
  sendConversationRow(capture.socket, toolStarted);
  const toolFinished = { id: 'tool-finished', position: 5, type: 'agent.tool_call_finished',
    time: '2026-10-04T10:00:04Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: 'completed' } };
  sendConversationRow(capture.socket, toolFinished);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.textContent).toContain('Stopping…');
  expect(capture.root.querySelector('.tool-line')?.textContent)
    .toContain('read_order · Completed');
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 1 completed.');

  const ended = { id: 'turn-ended', position: 6, type: 'agent.turn_failed',
    time: '2026-10-04T10:00:05Z',
    data: { turnId: 'message', reason: 'stop_interrupted' } };
  sendConversationRow(capture.socket, ended);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.textContent).toContain('Stopped · partial reply kept');
  expect(capture.root.textContent).not.toContain('Stopping…');
  capture.fixture.destroy();
});

async function checksMaintenanceNotice(sessionKind: 'personal' | 'team') {
  const message = { id: 'message', position: 1, type: 'message.posted',
    time: '2026-10-04T10:00:00Z', data: { text: 'Hello', authorId: 'me' } };
  const assistantKind = sessionKind === 'team' ? 'team' : undefined;
  const capture = await createCaptureWorkspace(
    [message], [], assistantKind, 'starting', undefined, false);
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.waitSeconds.set(14);
    capture.fixture.detectChanges();
    expect(capture.root.querySelector('.connection-strip')?.textContent)
      .toContain('Starting your computer');

    chat.waitSeconds.set(15);
    capture.fixture.detectChanges();
    const notice = capture.root.querySelector('.connection-strip');
    expect(notice?.textContent).toContain(
      'The assistant service is waiting for maintenance. Your message is saved and will run afterwards.');
    expect(notice?.querySelector('small')).toBeNull();

    const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
      type: 'ready', position: 1, generation: 1, computerState: 'starting',
      dispatcherReady: true };
    capture.socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify(ready),
    }));
    capture.fixture.detectChanges();
    expect(notice?.textContent).toContain('Starting your computer');

    capture.socket.onopen?.(new Event('open'));
    capture.socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ ...ready, computerState: 'ready' }),
    }));
    capture.fixture.detectChanges();
    expect(capture.root.querySelector('.connection-strip')).toBeNull();
  } finally {
    capture.fixture.destroy();
  }
}

it.each(['personal', 'team'] as const)(
  'explains a long dispatcher wait and returns to the start notice for %s sessions',
  checksMaintenanceNotice,
);

it('shows Stop not confirmed after a queued cancellation timeout without ending the turn', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ], [], undefined, 'starting');
  vi.useFakeTimers();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    await chat.stop();
    const stopRequested = { id: 'stop-requested', position: 3,
      type: 'agent.turn_stop_requested', time: '2026-10-04T10:00:02Z',
      data: { turnId: 'message' } };
    sendConversationRow(capture.socket, stopRequested);

    await vi.advanceTimersByTimeAsync(10_000);
    capture.fixture.detectChanges();

    expect(chat.turns().at(-1)?.state).toBe('working');
    expect(capture.root.textContent).toContain('Stop not confirmed');
    expect(capture.root.textContent).not.toContain('Stopped · partial reply kept');
    expect(capture.root.querySelector('oc-chat-composer .stop')).not.toBeNull();

    const ended = { id: 'turn-ended', position: 4, type: 'agent.turn_failed',
      time: '2026-10-04T10:00:05Z',
      data: { turnId: 'message', reason: 'stop_interrupted' } };
    sendConversationRow(capture.socket, ended);
    capture.fixture.detectChanges();
    expect(chat.turns().at(-1)?.state).toBe('stopped');
    expect(capture.root.textContent).toContain('Stopped · partial reply kept');
    expect(capture.root.textContent).not.toContain('Stop not confirmed');
  } finally {
    vi.useRealTimers();
    capture.fixture.destroy();
  }
});

it('shows a saved stop request as active after the workspace reloads', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
    { id: 'stop-requested', position: 3, type: 'agent.turn_stop_requested',
      time: '2026-10-04T10:00:02Z', data: { turnId: 'message' } },
  ]);

  expect(capture.root.textContent).not.toContain('Stopping…');
  expect(capture.root.querySelector('oc-chat-composer .stop')).not.toBeNull();
  expect(capture.fixture.componentInstance['chat'].turns().at(-1)?.state).toBe('working');
  capture.fixture.destroy();
});

it('does not send Stop for a completed turn', async () => {
  const completedCapture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'ended', position: 2, type: 'agent.turn_completed',
      time: '2026-10-04T10:00:01Z', data: { turnId: 'message' } },
  ]);
  const completedChat = completedCapture.fixture.componentInstance['chat'];
  await completedChat.stop();
  expect(completedCapture.postBodies.filter(isStopBody)).toHaveLength(0);
  completedCapture.fixture.destroy();
});

it('does not reopen a completed turn after a delayed Stop reply', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  let resolveStopResponse: (response: Response) => void = () => undefined;
  const delayedStopResponse = new Promise<Response>(resolve => {
    resolveStopResponse = resolve;
  });
  capture.setStopResponse(delayedStopResponse);
  const chat = capture.fixture.componentInstance['chat'];
  const stopRequest = chat.stop();
  sendConversationRow(capture.socket, { id: 'ended', position: 3,
    type: 'agent.turn_completed', time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message' } });
  capture.fixture.detectChanges();
  expect(chat.turns().at(-1)?.state).toBe('done');

  resolveStopResponse(new Response('{"status":"appended"}'));
  await stopRequest;
  capture.fixture.detectChanges();

  expect(chat.turns().at(-1)?.state).toBe('done');
  expect(capture.root.textContent).toContain('Done');
  expect(capture.root.textContent).not.toContain('Stopping…');
  capture.fixture.destroy();
});

it('restores Stop when the stop request was not saved', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  capture.setMessageStatus(409);
  const chat = capture.fixture.componentInstance['chat'];

  await chat.stop();
  capture.fixture.detectChanges();

  expect(capture.postBodies.filter(isStopBody)).toHaveLength(3);
  expect(chat.turns().at(-1)?.state).toBe('working');
  expect(capture.root.textContent).toContain('Stop not confirmed');
  expect(capture.root.querySelector('oc-chat-composer .stop')).not.toBeNull();
  const firstStopId = stopCommandId(capture.postBodies.filter(isStopBody)[0]);
  expect(capture.calls).toContain(`GET /api/conversations/chat/changes/${firstStopId}`);

  await chat.stop();
  const stopIds = capture.postBodies.filter(isStopBody).map(stopCommandId);
  expect(stopIds).toHaveLength(6);
  expect(new Set(stopIds).size).toBe(2);
  capture.fixture.destroy();
});

it('does not restore Stopping when the stop reply arrives after its timeout', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  let resolveStopResponse: (response: Response) => void = () => undefined;
  const delayedStopResponse = new Promise<Response>(resolve => {
    resolveStopResponse = resolve;
  });
  capture.setStopResponse(delayedStopResponse);
  vi.useFakeTimers();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    const stopRequest = chat.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain('Stop not confirmed');
    const retryButton = capture.root.querySelector<HTMLButtonElement>(
      'oc-chat-composer .stop');
    expect(retryButton?.disabled).toBe(false);

    resolveStopResponse(new Response('{"status":"appended"}'));
    await stopRequest;
    capture.fixture.detectChanges();

    expect(chat.turns().at(-1)?.state).toBe('working');
    expect(capture.root.textContent).toContain('Stop not confirmed');
    expect(capture.root.textContent).not.toContain('Stopping…');
  } finally {
    vi.useRealTimers();
    capture.fixture.destroy();
  }
});

it('keeps replacement subscription replay quiet until its ready message', async () => {
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();
  expect(chat['conversationReady']).toBe(true);

  chat.newSession();
  const sent = await chat.send('Start a session');
  expect(sent).toBe(true);
  const conversationId = chat.selected();
  const messageBody = capture.postBodies.find(isMessageBody);
  if (!messageBody) throw new Error('Missing sent message command');
  const messageId = messageBody.id;
  const replayedStart = { id: 'replacement-start', position: 1,
    type: 'agent.tool_call_started', time: '2026-10-04T10:01:00Z',
    data: { turnId: messageId, callId: 'tool-call-1', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify({ version: 1, topic: 'conversation', conversationId,
      type: 'row', position: 1, generation: 1, row: replayedStart }),
  }));
  await capture.fixture.whenStable();

  expect(chat.announcement()).toBe('');
  sendConversationReady(capture.socket, conversationId, 1);
  await capture.fixture.whenStable();
  expect(chat.announcement()).toBe('');
  capture.fixture.destroy();
});

it('does not send a message while an uploaded file awaits delivery', async () => {
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  const file = new File(['contents'], 'ready.txt');
  const pending = chat.uploadBatch.start(file, 'chat', 'ready-key');
  if (!pending) throw new Error('Missing upload');
  chat.uploadBatch.confirmed('ready-file');

  const sent = await chat.send('Send with the file');

  expect(sent).toBe(false);
  expect(capture.postBodies.filter(isMessageBody)).toEqual([]);
  capture.fixture.destroy();
});

it('does not send a message between files in an upload batch', async () => {
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  chat.uploadBatch.batchRunning.set(true);

  const sent = await chat.send('Wait for the whole batch');

  expect(sent).toBe(false);
  expect(capture.postBodies.filter(isMessageBody)).toEqual([]);
  capture.fixture.destroy();
});

it('announces each live tool transition once and stays quiet during history replay', async () => {
  const rows = [
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ];
  const capture = await createCaptureWorkspace(rows);
  const statusRegion = capture.root.querySelector<HTMLElement>(
    '.main > .sr-only[role="status"][aria-live="polite"]',
  );
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');
  expect(statusRegion).not.toBeNull();
  if (!statusRegion) throw new Error('Missing polite conversation status');
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();

  const startedRow = { id: 'started', position: 2, type: 'agent.tool_call_started',
    time: '2026-10-04T10:01:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order' } };
  sendConversationRow(capture.socket, startedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(statusRegion.textContent).toContain('read_order call 1 started.');

  const streamedRow = { id: 'delta', position: 3, type: 'agent.message_delta',
    time: '2026-10-04T10:01:30Z', data: { turnId: 'message', messageId: 'reply', text: 'Still working.' } };
  sendConversationRow(capture.socket, streamedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 1 started.');

  const secondStartRow = { id: 'started-again', position: 4,
    type: 'agent.tool_call_started', time: '2026-10-04T10:01:40Z',
    data: { turnId: 'message', callId: 'tool-call-2', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  sendConversationRow(capture.socket, secondStartRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 2 started.');

  sendConversationRow(capture.socket, startedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 2 started.');

  const finishedRow = { id: 'finished', position: 5, type: 'agent.tool_call_finished',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: 'completed' } };
  sendConversationRow(capture.socket, finishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(statusRegion.textContent).toContain('read_order call 1 completed.');
  expect(capture.root.querySelectorAll('.main > .sr-only[role="status"][aria-live="polite"]'))
    .toHaveLength(1);

  const secondFinishedRow = { id: 'finished-again', position: 6,
    type: 'agent.tool_call_finished', time: '2026-10-04T10:02:30Z',
    data: { turnId: 'message', callId: 'tool-call-2', serverId: 'fixture-erp',
      toolName: 'read_order', status: 'completed' } };
  sendConversationRow(capture.socket, secondFinishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(statusRegion.textContent).toContain('read_order call 2 completed.');

  const endedRow = { id: 'ended', position: 7, type: 'agent.turn_failed',
    time: '2026-10-04T10:03:00Z', data: { turnId: 'message', reason: 'computer_lost' } };
  sendConversationRow(capture.socket, endedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  const lateFinishRow = { id: 'late-finish', position: 8,
    type: 'agent.tool_call_finished', time: '2026-10-04T10:04:00Z',
    data: { turnId: 'message', callId: 'tool-call-1', toolName: 'read_order',
      status: 'completed' } };
  sendConversationRow(capture.socket, lateFinishRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 2 completed.');
  capture.fixture.destroy();
});

it('does not announce tool rows replayed before the socket is ready', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const replayedStart = { id: 'replayed-start', position: 2,
    type: 'agent.tool_call_started', time: '2026-10-04T10:00:01Z',
    data: { turnId: 'message', callId: 'tool-call-1', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  sendConversationRow(capture.socket, replayedStart);
  await capture.fixture.whenStable();
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');

  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');

  const liveStart = { ...replayedStart, id: 'live-start', position: 3,
    data: { ...replayedStart.data, callId: 'tool-call-2' } };
  sendConversationRow(capture.socket, liveStart);
  await capture.fixture.whenStable();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 2 started.');
  capture.fixture.destroy();
});

function sendConversationReady(
  socket: SocketLike,
  conversationId = 'chat',
  position = 2,
): void {
  const message = {
    version: 1,
    topic: 'conversation',
    conversationId,
    type: 'ready',
    position,
    generation: 1,
    computerState: 'ready',
  };
  socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
}

function isStopBody(value: unknown): boolean {
  const body = z.record(z.string(), z.unknown()).safeParse(value);
  return body.success && typeof body.data['stopTurnId'] === 'string';
}

function stopCommandId(value: unknown): string {
  const body = z.object({ id: z.string() }).parse(value);
  return body.id;
}

function isMessageBody(value: unknown): value is { id: string; text: string } {
  const body = z.record(z.string(), z.unknown()).safeParse(value);
  return body.success && typeof body.data['id'] === 'string'
    && typeof body.data['text'] === 'string';
}

it('announces one recovery after the socket reconnects and its conversation is ready', async () => {
  const capture = await createCaptureWorkspace();
  const field = capture.root.querySelector<HTMLTextAreaElement>('textarea');
  field?.focus();
  const originalOpen = capture.socket.onopen;
  originalOpen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close'));
  await vi.waitFor(() => expect(capture.socket.onopen).not.toBe(originalOpen));
  capture.socket.onopen?.(new Event('open'));

  const readyMessage = {
    version: 1,
    topic: 'conversation',
    conversationId: 'chat',
    type: 'ready',
    position: 0,
    generation: 1,
    computerState: 'ready',
  };
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify(readyMessage),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  const reconnected = capture.root.querySelector('.reconnected-line');
  expect(reconnected?.textContent).toContain('Reconnected at');
  expect(capture.root.querySelectorAll('.reconnected-line')).toHaveLength(1);
  expect(capture.fixture.componentInstance['chat'].announcement()).toMatch(/Reconnected at/);
  expect(document.activeElement).toBe(field);

  capture.fixture.componentInstance['chat'].announcement.set('');
  capture.fixture.componentInstance['chat'].reconnectedAt.set('');
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify({ ...readyMessage, computerState: 'starting' }),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.querySelector('.reconnected-line')).toBeNull();
  expect(capture.fixture.componentInstance['chat'].reconnectedAt()).toBe('');
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');

  capture.socket.onclose?.(new CloseEvent('close'));
  const previousOpen = capture.socket.onopen;
  await vi.waitFor(() => expect(capture.socket.onopen).not.toBe(previousOpen));
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify(readyMessage),
  }));
  await capture.fixture.whenStable();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toMatch(/Reconnected again at/);
});

it('does not announce a reconnect that started in the conversation being left', async () => {
  const capture = await createCaptureWorkspace();
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close'));
  await capture.fixture.whenStable();

  await capture.fixture.componentInstance['chat'].select('other');
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify({
      version: 1,
      topic: 'conversation',
      conversationId: 'other',
      type: 'ready',
      position: 0,
      generation: 1,
      computerState: 'ready',
    }),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  expect(capture.root.querySelector('.reconnected-line')).toBeNull();
  expect(capture.fixture.componentInstance['chat'].reconnectedAt()).toBe('');
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');
});

it('removes a used approval and its open drawer on closure despite a late approval reply',
  async () => {
    const dialogMethods = { showModal: openPanelDialog, close: closePanelDialog };
    Object.assign(HTMLDialogElement.prototype, dialogMethods);
    const usedAt = '2026-10-04T10:17:00Z';
    const approval = {
      approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
      expiresAt: '2026-10-04T10:32:00Z', state: 'outcome_unknown', stepUp: false,
      canDecide: false, usedAt, uses: [{ permitId: 'permit-1', usedAt }],
      review: { action: 'Change the note', tool: 'write', target: 'SO-1042', data: '{}',
        destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
    };
    const capture = await createCaptureWorkspace([], [approval]);
    try {
      await vi.waitFor(() => expect(capture.root.querySelector('.approval-terminal'))
        .not.toBeNull());
      const line = capture.root.querySelector<HTMLButtonElement>('.approval-terminal')!;
      line.click();
      capture.fixture.detectChanges();
      const drawer = capture.root.querySelector('oc-approval-cards dialog[open]');
      expect(drawer).not.toBeNull();
      expect(drawer?.textContent).toContain('4 Oct 2026, 10:17 UTC');
      let releaseRead: ((response: Response) => void) | undefined;
      function holdApprovalRead(): Promise<Response> {
        function saveRelease(resolve: (response: Response) => void): void {
          releaseRead = resolve;
        }
        return new Promise<Response>(saveRelease);
      }
      vi.mocked(fetch).mockImplementationOnce(holdApprovalRead);
      drawer?.querySelector<HTMLButtonElement>('.state-action')!.click();
      expect(releaseRead).toBeDefined();
      const closedRow = { id: 'closed', position: 1, type: 'conversation.closed',
        time: '2026-10-04T10:20:00Z', data: { conversationId: 'chat', closedBy: 'me' } };
      sendConversationRow(capture.socket, closedRow);
      capture.fixture.detectChanges();
      expect(capture.root.textContent).toContain('This session is closed');
      expect(capture.root.querySelector('oc-approval-cards')).toBeNull();
      expect(capture.root.querySelector('.approval-terminal')).toBeNull();
      expect(capture.root.querySelector('oc-approval-cards dialog')).toBeNull();
      expect(capture.root.textContent).not.toContain('4 Oct 2026, 10:17 UTC');
      if (!releaseRead) {
        throw new Error('The approval status read did not start');
      }
      const reply = { cards: [approval], csrf: 'fixture' };
      releaseRead(new Response(JSON.stringify(reply)));
      await capture.fixture.whenStable();
      capture.fixture.detectChanges();
      expect(capture.root.querySelector('oc-approval-cards')).toBeNull();
      expect(capture.root.querySelector('.approval-terminal')).toBeNull();
      expect(capture.root.querySelector('oc-approval-cards dialog')).toBeNull();
      expect(capture.root.textContent).not.toContain('4 Oct 2026, 10:17 UTC');
    } finally {
      capture.fixture.destroy();
    }
  });

it('shows Waiting on you without adding another live announcement', async () => {
  const approval = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-04T10:32:00Z', state: 'requested', stepUp: false, canDecide: true,
    review: { action: 'Change the note', tool: 'write', target: 'SO-1042', data: '{}',
      destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
  };
  const capture = await createCaptureWorkspace([], path =>
    path.includes('/conversations/chat/approvals') ? [approval] : []);
  try {
    await vi.waitFor(() => expect(capture.root.textContent).toContain('Waiting on you'));
    const headerStatus = capture.root.querySelector('.waiting-status');
    expect(headerStatus?.getAttribute('aria-live')).toBe('polite');
    expect(capture.root.querySelectorAll('.workspace-header [aria-live]')).toHaveLength(1);
    await capture.fixture.componentInstance['chat'].select('county-rollout');
    await vi.waitFor(() => expect(capture.root.textContent).not.toContain('Waiting on you'));
    expect(capture.root.querySelector('.waiting-status')).toBeNull();
  } finally {
    capture.fixture.destroy();
  }
});

it('uses Enter in the message field to submit its text', () => {
  const fixture = TestBed.createComponent(ChatComposer);
  fixture.componentRef.setInput('draft', 'Check the order note');
  fixture.detectChanges();
  const submitted: string[] = [];
  fixture.componentInstance.submitted.subscribe(text => submitted.push(text));
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Message composer is missing');
  const field = root.querySelector<HTMLTextAreaElement>('#message');
  if (!field) throw new Error('Message field is missing');
  field.focus();
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  field.dispatchEvent(enter);
  expect(enter.defaultPrevented).toBe(true);
  expect(submitted).toEqual(['Check the order note']);
  fixture.destroy();
});

it('clears Waiting on you when the approval cards are destroyed', async () => {
  const approval = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-04T10:32:00Z', state: 'requested', stepUp: false, canDecide: true,
    review: { action: 'Change the note', tool: 'write', target: 'SO-1042', data: '{}',
      destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
  };
  const capture = await createCaptureWorkspace([], path =>
    path.includes('/conversations/chat/approvals') ? [approval] : []);
  try {
    await vi.waitFor(() => expect(capture.root.textContent).toContain('Waiting on you'));
    capture.fixture.componentInstance['chat'].newSession();
    capture.fixture.detectChanges();
    await capture.fixture.componentInstance['chat'].select('county-rollout');
    await vi.waitFor(() => expect(capture.root.textContent).not.toContain('Waiting on you'));
    expect(capture.root.querySelector('.waiting-status')).toBeNull();
  } finally {
    capture.fixture.destroy();
  }
});

it('shows lost private output as incomplete and never offers Stop or Done', async () => {
  const rows = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-06T10:00:00Z',
      data: { authorId: 'me', text: 'Draft the reply.' } },
    { id: 'started', position: 2, type: 'agent.turn_started', time: '2026-10-06T10:00:01Z',
      data: { turnId: 'message', executionMode: 'restricted' } },
    { id: 'lost', position: 3, type: 'agent.output_lost', time: '2026-10-06T10:01:00Z',
      data: { turnId: 'message' } },
    { id: 'completed', position: 4, type: 'agent.turn_completed', time: '2026-10-06T10:01:01Z',
      data: { turnId: 'message' } },
  ];
  const capture = await createCaptureWorkspace(rows, [], 'team');
  try {
    expect(capture.root.textContent).toContain("Didn't complete · nothing was repeated");
    expect(capture.root.textContent).not.toContain('Done');
    expect(capture.root.querySelector('.turn-status')).not.toBeNull();
    expect(capture.root.querySelector('.turn-status')?.textContent).not.toContain('Stop');
  } finally {
    capture.fixture.destroy();
  }
});

it('disables the team composer during recovery and shows the last confirmed turn', async () => {
  const rows = [
    { id: 'confirmed-message', position: 1, type: 'message.posted',
      time: '2026-10-06T09:59:00Z', data: { authorId: 'me', text: 'Earlier request.' } },
    { id: 'confirmed-turn', position: 2, type: 'agent.turn_completed',
      time: '2026-10-06T10:01:00Z', data: { turnId: 'confirmed-message' } },
    { id: 'active-message', position: 3, type: 'message.posted',
      time: '2026-10-06T10:02:00Z', data: { authorId: 'me', text: 'Current request.' } },
    { id: 'active-start', position: 4, type: 'agent.turn_started',
      time: '2026-10-06T10:02:01Z', data: { turnId: 'active-message', executionMode: 'restricted' } },
    { id: 'active-delta', position: 5, type: 'agent.message_delta',
      time: '2026-10-06T10:02:02Z', data: { turnId: 'active-message', messageId: 'reply', text: 'Working' } },
  ];
  const capture = await createCaptureWorkspace(rows, [], 'team', 'recovering');
  try {
    expect(capture.root.textContent).toContain('Recovering your authorised context');
    expect(capture.root.textContent).toContain('last confirmed turn was at');
    expect(capture.root.querySelector<HTMLTextAreaElement>('#message')?.disabled).toBe(true);
    expect(capture.root.querySelector('[aria-label="Attach"]')).toBeNull();
    expect(capture.root.querySelector('.stop')).toBeNull();
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps a memory-free choice in the draft and does not send it', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const field = capture.root.querySelector<HTMLTextAreaElement>('#message');
    if (!field) throw new Error('Message field is missing');
    field.value = 'Review the order note';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    capture.fixture.detectChanges();

    const memoryFreeButton = [...capture.root.querySelectorAll<HTMLButtonElement>(
      'oc-memory-free-notice button')]
      .find(button => button.textContent?.includes('Start a fresh memory-free turn'));
    if (!memoryFreeButton) throw new Error('Memory-free choice is missing');
    memoryFreeButton.click();
    capture.fixture.detectChanges();

    expect(field.value).toBe('Review the order note');
    expect(capture.root.textContent).toContain('This turn has no earlier context');
    expect(capture.root.textContent).toContain('This mode applies to your next turn');
    expect(capture.calls.filter(call => call.startsWith('POST '))).toEqual([]);
    expect(capture.root.querySelector('[aria-label="Attach"]')).toBeNull();

    capture.root.querySelector<HTMLButtonElement>('.send')?.click();
    await capture.fixture.whenStable();
    expect(capture.postBodies.at(-1)).toMatchObject({
      text: 'Review the order note', executionMode: 'memory_free',
    });
  } finally {
    capture.fixture.destroy();
  }
});

it('shows the checked paying group name in a private team session', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    await vi.waitFor(() => expect(capture.root.textContent).toContain('Sales team'));
    expect(capture.root.textContent).not.toContain('opaque-sales');
    expect(capture.calls).toContain('GET /api/chat/groups/opaque-sales');
    expect(capture.root.querySelector('.avatar.agent')?.getAttribute('aria-label'))
      .toBe('Shared assistant');
  } finally {
    capture.fixture.destroy();
  }
});

it('does not call an unfinished workspace list empty', async () => {
  history.replaceState({}, '', '/workspace');
  function unfinished(input: RequestInfo | URL): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    let body: object = {};
    if (path === '/api/chat') body = { memberId: 'me', assistantId: 'assistant' };
    if (path === '/auth/me') body = { authenticated: true, user: { name: 'Alex' } };
    if (path === '/api/conversations') body = { rows: [], nextCursor: 'next' };
    return Promise.resolve(new Response(JSON.stringify(body)));
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(unfinished);
  const socket: SocketLike = { readyState: 1, onopen: null, onclose: null, onerror: null,
    onmessage: null, send: vi.fn(), close: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY,
    useValue: () => socket }] });
  const fixture = TestBed.createComponent(Workspace);
  await fixture.whenStable();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('No workspace root');
  expect(root.textContent).not.toContain('No conversations yet');
  fixture.destroy();
});

it.each(['recent-page-two', 'archived'] as const)(
  'resumes a %s team session with its own assistant in restricted mode', async placement => {
    const capture = await createCaptureWorkspace([], [], 'team', 'ready', placement);
    try {
      const chat = capture.fixture.componentInstance['chat'];
      expect(chat.selected()).toBe('chat');
      expect(chat.teamSession()).toBe(true);
      expect(chat.executionMode()).toBe('restricted');
      expect(chat.selectedAssistantId()).toBe('assistant');
      expect(capture.calls.some(call => call.includes('limit=50'))).toBe(true);
    } finally {
      capture.fixture.destroy();
    }
  },
);

it('shows the generic unavailable state for an inaccessible saved session', async () => {
  const capture = await createCaptureWorkspace([], [], undefined, 'ready', 'missing');
  try {
    expect(capture.root.textContent).toContain("This conversation isn't available");
    expect(capture.root.textContent).not.toContain('Access unavailable');
    expect(capture.root.querySelector('.composer-dock')).toBeNull();
    expect(capture.calls.some(call => call.includes('section=archived'))).toBe(true);
  } finally {
    capture.fixture.destroy();
  }
});

it.each([401, 403] as const)(
  'clears earlier session names when a later saved-link page returns %i', async status => {
    const capture = await createCaptureWorkspace(
      [], [], undefined, 'ready', 'denied-page-two', true, false, 'missing', status);
    try {
      const chat = capture.fixture.componentInstance['chat'];
      expect(chat.denied()).toBe(true);
      expect(chat.conversations()).toEqual([]);
      expect(capture.root.textContent).not.toContain('Private client notes');
      expect(capture.root.textContent).toContain('You no longer have access');
    } finally {
      capture.fixture.destroy();
    }
  });

it('keeps saved rows when a socket resync read temporarily fails', async () => {
  const savedRow = { id: 'saved', position: 1, type: 'message.posted',
    time: '2026-10-04T10:00:00Z', data: { text: 'Keep this message', authorId: 'me' } };
  const capture = await createCaptureWorkspace([savedRow]);
  try {
    capture.setMessageStatus(503);
    const resync = { version: 1, topic: 'conversation', type: 'resync',
      conversationId: 'chat', position: 1, generation: 1 };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(resync) }));
    await vi.waitFor(() => expect(capture.fixture.componentInstance['chat'].historyFailure())
      .toBe(true));
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain('Keep this message');
    expect(capture.root.textContent).toContain('Showing what we loaded at');
    expect(capture.root.textContent).not.toContain('No messages were loaded');
    capture.rows.splice(0, 1, { ...savedRow, id: 'replacement',
      data: { text: 'Replacement message', authorId: 'me' } });
    capture.setMessageStatus(200);
    await capture.fixture.componentInstance['chat'].retryRead();
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain('Replacement message');
    expect(capture.root.textContent).not.toContain('Keep this message');
    expect(capture.fixture.componentInstance['chat'].rows()).toHaveLength(1);
  } finally {
    capture.fixture.destroy();
  }
});

it('hides the saved title from the unavailable heading tooltip', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.requestedLookupFailed.set(true);
    capture.fixture.detectChanges();
    const heading = capture.root.querySelector('h1');
    expect(heading?.textContent).toContain('Unavailable');
    expect(heading?.getAttribute('title')).toBe('Unavailable');
  } finally {
    capture.fixture.destroy();
  }
});

it('offers Retry when a saved session list changes twice', async () => {
  const capture = await createCaptureWorkspace([], [], undefined, 'ready', 'changed-twice');
  try {
    expect(capture.root.textContent).toContain('Conversation list changed again');
    expect(capture.root.textContent).not.toContain('Could not load the conversation');
    expect(capture.root.querySelector('.error button')?.textContent).toContain('Retry');
    expect(capture.calls.filter(call => call.includes('section=recent'))).toHaveLength(2);
  } finally {
    capture.fixture.destroy();
  }
});

function isDisabledModeButton(button: HTMLButtonElement): boolean {
  return button.disabled;
}

function isStopButton(button: HTMLButtonElement): boolean {
  return button.textContent?.trim() === 'Stop';
}

function memoryModeButtons(root: HTMLElement): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>('.mode-choice button')];
}

it('flips the composer footnote to match the selected memory mode', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const footnote = capture.root.querySelector('.composer-footnote');
    expect(footnote?.textContent).toContain("this turn is not saved on the shared computer's disk");
    memoryModeButtons(capture.root)[1]!.click();
    capture.fixture.detectChanges();
    expect(footnote?.textContent).toContain(
      "This turn has no earlier context and writes to the shared computer's disk");
    expect(capture.root.querySelector('.composer-dock')?.textContent)
      .toContain('This turn has no earlier context');
    memoryModeButtons(capture.root)[0]!.click();
    capture.fixture.detectChanges();
    expect(footnote?.textContent).toContain("this turn is not saved on the shared computer's disk");
  } finally {
    capture.fixture.destroy();
  }
});

it('locks the mode of a queued memory-free message and retries that same command', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.chooseMemoryFree();
    capture.setMessageStatus(503);
    expect(await chat.send('Keep this mode')).toBe(false);
    capture.fixture.detectChanges();
    const buttons = memoryModeButtons(capture.root);
    expect(buttons.every(isDisabledModeButton)).toBe(true);
    expect(capture.root.textContent).toContain('Retry or discard the queued message first');
    buttons[0]!.click();
    chat.choosePrivate();
    expect(chat.executionMode()).toBe('memory_free');
    capture.setMessageStatus(200);
    expect(await chat.send('Keep this mode')).toBe(true);
    expect(capture.postBodies.at(-1)).toEqual(capture.postBodies.at(-2));
    expect(capture.postBodies.at(-1)).toMatchObject({ executionMode: 'memory_free' });
  } finally {
    capture.fixture.destroy();
  }
});

function recoveredTurnRows(state: 'lost' | 'done'): ChatRow[] {
  const rows: ChatRow[] = [
    { id: 'request', position: 1, type: 'message.posted', time: '2026-10-06T10:02:00Z',
      data: { authorId: 'me', text: 'My request' } },
  ];
  const type = state === 'lost' ? 'agent.output_lost' : 'agent.turn_completed';
  rows.push({ id: 'outcome', position: 2, type, time: '2026-10-06T10:03:01Z',
    data: { turnId: 'request' } });
  return rows;
}

it('shows the fresh-computer lost-request notice only for the affected last turn', async () => {
  const capture = await createCaptureWorkspace(recoveredTurnRows('done'), [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.computerRecovered.set(true);
    chat.computerLostAt.set('2026-10-06T10:03:00Z');
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("Your last request didn't complete");
    chat.rows.set(recoveredTurnRows('lost'));
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain("Your last request didn't complete");
    chat.computerLostAt.set('2026-10-06T10:04:00Z');
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("Your last request didn't complete");
    chat.computerLostAt.set('2026-10-06T10:03:00Z');
    const later = recoveredTurnRows('done');
    later[0]!['id'] = 'later';
    later[0]!['position'] = 3;
    later[1]!['position'] = 4;
    later[1]!['data'] = { turnId: 'later' };
    const updatedRows = [...chat.rows(), ...later];
    chat.rows.set(updatedRows);
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("Your last request didn't complete");
    chat.rows.set([]);
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("Your last request didn't complete");
  } finally {
    capture.fixture.destroy();
  }
});

it('announces memory-free selection and focuses the composer from the notice', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const button = capture.root.querySelector<HTMLButtonElement>('oc-memory-free-notice button')!;
    button.focus();
    button.click();
    capture.fixture.detectChanges();
    expect(document.activeElement).toBe(capture.root.querySelector('#message'));
    expect(capture.fixture.componentInstance['chat'].announcement())
      .toBe('Memory-free selected. This turn has no earlier context and writes to the shared disk.');
  } finally {
    capture.fixture.destroy();
  }
});

it('announces recovery, explains it in personal chats and restores lost composer focus', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    const field = capture.root.querySelector<HTMLTextAreaElement>('#message')!;
    field.focus();
    const recovering = { version: 1, type: 'ready', topic: 'conversation',
      conversationId: 'chat', generation: 1, position: 0, computerState: 'recovering' };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(recovering) }));
    capture.fixture.detectChanges();
    expect(chat.announcement()).toBe('Your computer is recovering. Sending is paused.');
    expect(capture.root.textContent).toContain('Recovering your authorised context');
    document.body.tabIndex = -1;
    document.body.focus();
    expect(document.activeElement).toBe(document.body);
    const ready = { ...recovering, computerState: 'ready' };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
    capture.fixture.detectChanges();
    expect(chat.announcement()).toBe('Your computer is ready again. You can send.');
    expect(document.activeElement).toBe(field);
  } finally {
    capture.fixture.destroy();
  }
});

it('places recovery after the last reply and hides both Stop buttons', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'request', position: 1, type: 'message.posted', time: '2026-10-06T10:02:00Z',
      data: { authorId: 'me', text: 'Work on this' } },
    { id: 'delta', position: 2, type: 'agent.message_delta', time: '2026-10-06T10:02:01Z',
      data: { turnId: 'request', messageId: 'reply', text: 'Partial reply' } },
  ], [], 'team', 'recovering');
  try {
    const notice = capture.root.querySelector('oc-recovery-notice')!;
    const lastReply = capture.root.querySelectorAll('article').item(1);
    expect(lastReply.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
    const stopButtons = [...capture.root.querySelectorAll('button')]
      .filter(isStopButton);
    expect(stopButtons).toHaveLength(0);
  } finally {
    capture.fixture.destroy();
  }
});

it('pauses queued Retry during recovery and keeps the pending message mode', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    capture.setMessageStatus(503);
    await chat.send('Wait for recovery');
    const before = capture.postBodies.length;
    chat.computer.set('recovering');
    capture.setMessageStatus(200);
    capture.fixture.detectChanges();
    const retry = capture.root.querySelector<HTMLButtonElement>('.connection-strip button')!;
    expect(retry.disabled).toBe(true);
    expect(retry.title).toContain('Sending is paused');
    expect(await chat.send('Wait for recovery')).toBe(false);
    expect(capture.postBodies).toHaveLength(before);
  } finally {
    capture.fixture.destroy();
  }
});

it('sends team turns privately by default and resets memory-free after a 200 receipt', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    expect(await chat.send('Default private')).toBe(true);
    expect(capture.postBodies.at(-1)).not.toHaveProperty('executionMode');
    chat.rows.set([]);
    chat.chooseMemoryFree();
    expect(await chat.send('One memory-free turn')).toBe(true);
    expect(capture.postBodies.at(-1)).toMatchObject({ executionMode: 'memory_free' });
    expect(chat.executionMode()).toBe('restricted');
    chat.rows.set([]);
    expect(await chat.send('Private again')).toBe(true);
    expect(capture.postBodies.at(-1)).not.toHaveProperty('executionMode');
    expect(capture.postBodies.at(-1)).not.toMatchObject({ id: z.object({ id: z.string() }).parse(capture.postBodies.at(-2)).id });
  } finally {
    capture.fixture.destroy();
  }
});

it('omits executionMode in personal chats even when the mode signal is memory-free', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.chooseMemoryFree();
    expect(await chat.send('Personal request')).toBe(true);
    expect(capture.postBodies.at(-1)).not.toHaveProperty('executionMode');
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps partial lost output and counts only a genuinely completed turn as confirmed', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'done', position: 1, type: 'message.posted', time: '2026-10-06T10:00:00Z',
      data: { authorId: 'me', text: 'Earlier' } },
    { id: 'done-end', position: 2, type: 'agent.turn_completed', time: '2026-10-06T10:01:00Z',
      data: { turnId: 'done' } },
    { id: 'lost', position: 3, type: 'message.posted', time: '2026-10-06T10:02:00Z',
      data: { authorId: 'me', text: 'Later' } },
    { id: 'partial', position: 4, type: 'agent.message_delta', time: '2026-10-06T10:02:01Z',
      data: { turnId: 'lost', messageId: 'reply', text: 'Partial answer' } },
    { id: 'lost-output', position: 5, type: 'agent.output_lost', time: '2026-10-06T10:03:01Z',
      data: { turnId: 'lost' } },
    { id: 'lost-end', position: 6, type: 'agent.turn_completed', time: '2026-10-06T10:04:00Z',
      data: { turnId: 'lost' } },
  ], [], 'team', 'recovering');
  try {
    expect(capture.root.textContent).toContain('Reply did not complete · partial reply kept');
    expect(capture.root.textContent).toContain('Your last confirmed turn was at 10:01');
    const chat = capture.fixture.componentInstance['chat'];
    const withoutCompletion = chat.rows().slice(0, -1);
    chat.rows.set(withoutCompletion);
    chat.computer.set('ready');
    capture.fixture.detectChanges();
    const stopButtons = [...capture.root.querySelectorAll('button')]
      .filter(isStopButton);
    expect(stopButtons).toHaveLength(0);
  } finally {
    capture.fixture.destroy();
  }
});

it('clears recovered state when switching chats before the new feed arrives', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.computerRecovered.set(true);
    chat.computerLostAt.set('2026-10-06T10:03:00Z');
    const selection = chat.select('another');
    expect(chat.computerRecovered()).toBe(false);
    expect(chat.computerLostAt()).toBe('');
    await selection;
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps typed text and a single pending command after a lost send reply', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const field = capture.root.querySelector<HTMLTextAreaElement>('#message')!;
    field.value = 'Keep my words';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    capture.fixture.detectChanges();
    capture.setMessageStatus(0);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    expect(capture.postBodies).toHaveLength(1);
    expect(field.value).toBe('Keep my words');
    const command = z.object({ id: z.string() }).parse(capture.postBodies[0]);
    expect(capture.root.textContent).toContain(command.id);
    const chat = capture.fixture.componentInstance['chat'];
    await chat.select('another');
    chat.newSession();
    expect(chat.selected()).toBe('chat');
    expect(capture.postBodies).toHaveLength(1);
    expect(capture.root.textContent).toContain("We couldn't tell whether your message was recorded");
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps typed text on a refused send and does not report a healthy refresh as failed', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const field = capture.root.querySelector<HTMLTextAreaElement>('#message')!;
    field.value = 'My draft';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    capture.fixture.detectChanges();
    capture.setMessageStatus(400);
    capture.root.querySelector<HTMLButtonElement>('.send')!.click();
    await capture.fixture.whenStable();
    expect(field.value).toBe('My draft');
    capture.setMessageStatus(200);
    const chat = capture.fixture.componentInstance['chat'];
    chat.error.set('');
    expect(await chat.refresh()).toBe(true);
    expect(chat.error()).toBe('');
    expect(field.value).toBe('My draft');
  } finally {
    capture.fixture.destroy();
  }
});

it('checks a lost send reply with a 200 receipt and clears its pending command', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    capture.setMessageStatus(0);
    expect(await chat.send('Already received')).toBe(false);
    const command = z.object({ id: z.string() }).parse(capture.postBodies[0]);
    capture.confirmPendingMessage();
    expect(await chat.send('Already received')).toBe(true);
    expect(capture.postBodies).toHaveLength(1);
    expect(capture.calls).toContain(`GET /api/conversations/chat/changes/${command.id}`);
    expect(chat.queued()).toBe(false);
    chat.rows.set([]);
    capture.setMessageStatus(200);
    expect(await chat.send('Next message')).toBe(true);
    expect(capture.postBodies.at(-1)).not.toMatchObject({ id: command.id });
  } finally {
    capture.fixture.destroy();
  }
});

function isConversationCreation(body: unknown): body is { id: string; conversationId: string } {
  const schema = z.object({ id: z.string(), conversationId: z.string() });
  return schema.safeParse(body).success;
}

it('creates two fresh conversations in one visit with separate commands', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.newSession();
    expect(await chat.send('First new conversation')).toBe(true);
    chat.newSession();
    expect(await chat.send('Second new conversation')).toBe(true);
    const creates = capture.postBodies.filter(isConversationCreation);
    expect(creates).toHaveLength(2);
    expect(creates[1]!.conversationId).not.toBe(creates[0]!.conversationId);
    expect(creates[1]!.id).not.toBe(creates[0]!.id);
  } finally {
    capture.fixture.destroy();
  }
});

it('confirms a first send after its reply is lost and its status briefly returns 404', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.newSession();
    capture.setMessageStatus(0);
    const originalFetch = vi.mocked(fetch).getMockImplementation()!;
    const statusReads: { path: string; status: number }[] = [];
    async function brieflyMissing(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const path = String(input);
      const reply = await originalFetch(input, init);
      if (path.includes('/changes/')) {
        statusReads.push({ path, status: reply.status });
        capture.fixture.detectChanges();
        expect(capture.root.textContent).not.toContain("couldn't tell whether");
        capture.confirmPendingMessage();
      }
      return reply;
    }
    vi.mocked(fetch).mockImplementation(brieflyMissing);
    const field = capture.root.querySelector<HTMLTextAreaElement>('#message')!;
    field.value = 'First message';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    capture.fixture.detectChanges();
    await capture.fixture.componentInstance['send'](field.value);
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("couldn't tell whether");
    expect(field.value).toBe('');
    expect(capture.postBodies).toHaveLength(2);
    const command = z.object({ id: z.string() }).parse(capture.postBodies[1]);
    const statusPath = `/api/conversations/${chat.selected()}/changes/${command.id}`;
    expect(statusReads).toEqual([{ path: statusPath, status: 404 }, { path: statusPath, status: 200 }]);
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps a message pending until its send returns a 200 receipt', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    capture.setMessageStatus(202);
    const chat = capture.fixture.componentInstance['chat'];
    expect(await chat.send('Wait for the receipt')).toBe(false);
    expect(chat.queued()).toBe(true);
    expect(chat.turns()).toHaveLength(0);
  } finally {
    capture.fixture.destroy();
  }
});

async function loadsChatWithDeliveredUpload(outcome: string) {
  const rows = toolRows();
  const upload = { id: 'upload', position: rows.length + 1, type: 'file.uploaded',
    time: '2026-10-03T10:00:01Z', data: { conversationId: 'chat', fileId: 'file',
      uploadedBy: 'me', name: 'notes.txt', size: 5, mime: 'text/plain' } };
  rows.push(upload);
  const delivered = { id: 'delivered', position: rows.length + 1, type: 'file.delivered',
    time: '2026-10-03T10:00:02Z', data: { fileId: 'file', outcome } };
  rows.push(delivered);
  const capture = await createCaptureWorkspace(rows);
  expect(capture.root.textContent).not.toContain('Could not load the conversation');
  expect(capture.root.querySelector('.transcript .file-card')?.textContent).toContain('notes.txt');
  expect(capture.root.querySelector('.tool-line')).not.toBeNull();
}
it.each(['saved', 'kept_existing'])(
  'loads the workspace with legacy rows and an upload with outcome %s', loadsChatWithDeliveredUpload);

function replacementChatSocket() {
  const send = vi.fn();
  const socket: SocketLike = {
    readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null,
    send, close: vi.fn(),
  };
  return { socket, send };
}

async function retainsRateLimitedSession(viewportWidth: number): Promise<void> {
  vi.stubGlobal('innerWidth', viewportWidth);
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = context.fixture.componentInstance['chat'];
  context.setMessageStatus(0);
  expect(await chat.send('An uncertain message')).toBe(false);
  context.setMessageStatus(200);
  context.fixture.componentInstance['draft'].set('Keep my draft');
  context.socket.onopen?.(new Event('open'));
  const toolHistory = runningToolRows();
  const message = { ...toolHistory[0], position: 2 };
  const tool = { ...toolHistory[1], position: 3 };
  sendConversationRow(context.socket, message);
  sendConversationRow(context.socket, tool);
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  const { socket: replacement, send } = replacementChatSocket();
  context.socketFactory.mockReturnValue(replacement);
  const posts = [...context.postBodies];
  expect(posts).toHaveLength(1);
  vi.useFakeTimers();
  context.socket.onclose?.(new CloseEvent('close', { code: 1013, reason: 'rate limit' }));
  context.fixture.detectChanges();
  expect(chat.selected()).toBe('chat');
  expect(chat['position']).toBe(3);
  expect(chat.rows()).toHaveLength(3);
  expect(context.fixture.componentInstance['draft']()).toBe('Keep my draft');
  expect(context.root.textContent).toContain('screen.png');
  expect(context.root.textContent).not.toContain('You no longer have access');
  await vi.advanceTimersByTimeAsync(500);
  replacement.onopen?.(new Event('open'));
  context.fixture.detectChanges();
  expect(send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
    type: 'subscribe', topic: 'conversation', conversationId: 'chat', since: 3, generation: 1,
  }));
  const finished = { id: 'finished', position: 4, type: 'agent.tool_call_finished',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order' } };
  const completed = { id: 'completed', position: 5, type: 'agent.message_completed',
    time: '2026-10-04T10:03:00Z', data: { turnId: 'message', text: 'Order read once' } };
  sendConversationRow(replacement, tool);
  sendConversationRow(replacement, finished);
  sendConversationRow(replacement, completed);
  sendConversationReady(replacement, 'chat', 5);
  context.fixture.detectChanges();
  function rowPosition(row: ChatRow): number {
    return row.position;
  }
  expect(chat.rows().map(rowPosition)).toEqual([1, 2, 3, 4, 5]);
  expect(context.root.textContent).toContain('Order read once');
  expect(context.fixture.componentInstance['draft']()).toBe('Keep my draft');
  expect(chat.selected()).toBe('chat');
  expect(chat['position']).toBe(5);
  expect(context.postBodies).toEqual(posts);
  expect(send).toHaveBeenCalledTimes(1);
  context.fixture.destroy();
}

it.each([390, 1280])(
  'retains a rate-limited session at %ipx and resumes without resending uncertain work',
  retainsRateLimitedSession);

async function purgesRevokedReconnect(refusal: string, viewportWidth: number): Promise<void> {
  vi.stubGlobal('innerWidth', viewportWidth);
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = context.fixture.componentInstance['chat'];
  context.fixture.componentInstance['draft'].set('Private waiting draft');
  context.fixture.componentInstance['preview'].set('uploads/chat/screen/screen.png');
  context.setReply(503);
  await context.fixture.componentInstance['capture'].start('chat', []);
  context.setMessageStatus(0);
  await chat.send('Uncertain private message');
  context.setMessageStatus(200);
  const { socket: replacement } = replacementChatSocket();
  context.socketFactory.mockReturnValue(replacement);
  const oldReceive = context.socket.onmessage;
  vi.useFakeTimers();
  context.socket.onclose?.(new CloseEvent('close', { code: 1013, reason: 'rate limit' }));
  context.fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(500);
  replacement.onopen?.(new Event('open'));
  context.fixture.detectChanges();
  let releaseHistory: (response: Response) => void = () => undefined;
  function holdResponse(resolve: (response: Response) => void): void {
    releaseHistory = resolve;
  }
  const heldHistory = new Promise<Response>(holdResponse);
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Expected the workspace HTTP fixture');
  function holdHistory(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages') && !init?.method) return heldHistory;
    return originalFetch!(input, init);
  }
  vi.mocked(fetch).mockImplementation(holdHistory);
  const refresh = chat.refresh();
  const receive = replacement.onmessage;
  if (refusal === '1008') {
    replacement.onclose?.(new CloseEvent('close', { code: 1008 }));
  } else {
    const refused = { version: 1, topic: 'conversation', type: 'refused',
      conversationId: 'chat', position: 1, generation: 1 };
    receive?.(new MessageEvent('message', { data: JSON.stringify(refused) }));
  }
  releaseHistory(new Response(JSON.stringify({ rows: [screenshotRow(2)],
    position: 2, generation: 1, computerState: 'ready' })));
  await refresh;
  const late = { version: 1, topic: 'conversation', type: 'event',
    conversationId: 'chat', position: 3, generation: 1, row: screenshotRow(3) };
  const lateEvent = new MessageEvent('message', { data: JSON.stringify(late) });
  oldReceive?.(lateEvent);
  receive?.(lateEvent);
  await vi.advanceTimersByTimeAsync(1000);
  context.fixture.detectChanges();
  expect(context.root.textContent).toContain('You no longer have access');
  expect(context.root.textContent).not.toContain('screen.png');
  expect(chat.rows()).toEqual([]);
  expect(chat.selected()).toBe('');
  expect(chat['position']).toBe(0);
  expect(chat['pending']).toBeUndefined();
  expect(context.fixture.componentInstance['draft']()).toBe('');
  expect(context.fixture.componentInstance['preview']()).toBe('');
  expect(context.fixture.componentInstance['capture'].state()).toEqual({ phase: 'idle' });
  expect(location.search).toBe('');
  expect(context.socketFactory).toHaveBeenCalledTimes(2);
  context.fixture.destroy();
}

const revokedReconnectScenarios = [
  ['1008', 390],
  ['1008', 1280],
  ['refused', 390],
  ['refused', 1280],
] as const;

it.each(revokedReconnectScenarios)(
  'purges a session revoked during the rate-limit wait on %s at %ipx and ignores late replies',
  purgesRevokedReconnect);

async function cancelsReconnectAfterRefusedRead(viewportWidth: number): Promise<void> {
  vi.stubGlobal('innerWidth', viewportWidth);
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = context.fixture.componentInstance['chat'];
  context.fixture.componentInstance['draft'].set('Private draft during the wait');
  context.socket.onopen?.(new Event('open'));
  const oldReceive = context.socket.onmessage;
  vi.useFakeTimers();
  context.socket.onclose?.(new CloseEvent('close', { code: 1013, reason: 'rate limit' }));
  context.fixture.detectChanges();
  context.denyFeedRead();
  await chat.refresh();
  await vi.advanceTimersByTimeAsync(1000);
  const late = { version: 1, topic: 'conversation', type: 'event',
    conversationId: 'chat', position: 2, generation: 1, row: screenshotRow(2) };
  oldReceive?.(new MessageEvent('message', { data: JSON.stringify(late) }));
  context.fixture.detectChanges();
  expect(context.socketFactory).toHaveBeenCalledTimes(1);
  expect(context.root.textContent).toContain('You no longer have access');
  expect(context.root.textContent).not.toContain('screen.png');
  expect(chat.rows()).toEqual([]);
  expect(chat.selected()).toBe('');
  expect(chat['position']).toBe(0);
  expect(context.fixture.componentInstance['draft']()).toBe('');
  context.fixture.destroy();
}

it.each([390, 1280])(
  'cancels the pending reconnect when a read reports revocation during the wait at %ipx',
  cancelsReconnectAfterRefusedRead);

function postedRow(position: number): Record<string, unknown> {
  return { id: `message-${position}`, position, type: 'message.posted',
    time: '2026-10-14T10:00:00Z', data: { text: `Saved message ${position}`, authorId: 'me' } };
}

function savedPosition(row: ChatRow): number {
  return row.position;
}

it('shows the active reply and Stop when a turn has more than 50 reports', async () => {
  const rows: Record<string, unknown>[] = [postedRow(1)];
  for (let index = 0; index < 55; index += 1) {
    rows.push({ id: `report-${index}`, position: index + 2, type: 'agent.message_delta',
      time: '2026-10-14T10:00:01Z',
      data: { turnId: 'message-1', messageId: 'reply', text: 'Working' } });
  }
  const capture = await createCaptureWorkspace(rows);
  expect(capture.fixture.componentInstance['chat'].active()?.id).toBe('message-1');
  expect(capture.root.textContent).toContain('Working');
  expect(capture.root.querySelector<HTMLButtonElement>('button.stop')).not.toBeNull();
  capture.fixture.destroy();
});

it.each([390, 1280])('opens the newest messages and preserves scroll on older pages at %ipx',
  async viewportWidth => {
    vi.stubGlobal('innerWidth', viewportWidth);
    const rows = Array.from({ length: 60 }, (_, index) => postedRow(index + 1));
    const capture = await createCaptureWorkspace(rows);
    const chat = capture.fixture.componentInstance['chat'];
    const transcript = capture.root.querySelector<HTMLElement>('.transcript');
    if (!transcript) throw new Error('Transcript is missing');
    expect(capture.calls).toContain('GET /api/conversations/chat/messages?tail=50');
    expect(chat.rows().map(savedPosition)).toEqual(Array.from(
      { length: 50 }, (_, index) => index + 11));
    let height = 3000;
    Object.defineProperty(transcript, 'scrollHeight', { get: () => height });
    transcript.scrollTop = 100;
    transcript.dispatchEvent(new Event('scroll'));
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain('Loading older messages');
    height = 3300;
    await vi.waitFor(() => expect(chat.rows()).toHaveLength(60));
    capture.fixture.detectChanges();
    await vi.waitFor(() => expect(transcript.scrollTop).toBe(400));
    expect(chat.rows().map(savedPosition)).toEqual(Array.from(
      { length: 60 }, (_, index) => index + 1));
    expect(capture.calls).toContain('GET /api/conversations/chat/messages?before=11&limit=50');
    capture.fixture.destroy();
  });

it.each(['select', 'new'] as const)(
  'clears an older-page loader when a %s conversation replaces the pending one',
  async change => {
    const rows = Array.from({ length: 60 }, (_, index) => postedRow(index + 1));
    const capture = await createCaptureWorkspace(rows);
    const chat = capture.fixture.componentInstance['chat'];
    const originalFetch = vi.mocked(fetch).getMockImplementation();
    if (!originalFetch) throw new Error('Missing HTTP fixture');
    let releasePage: (reply: Response) => void = () => undefined;
    const delayedPage = new Promise<Response>(resolve => { releasePage = resolve; });
    function holdOlderPage(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const path = input instanceof Request ? input.url : String(input);
      if (path.includes('/messages?before=')) return delayedPage;
      return originalFetch!(input, init);
    }
    vi.mocked(fetch).mockImplementation(holdOlderPage);
    const oldRead = chat.loadOlder();
    expect(chat.olderLoading()).toBe(true);
    if (change === 'select') await chat.select('next-chat');
    else chat.newSession();
    expect(chat.olderLoading()).toBe(false);
    releasePage(new Response(JSON.stringify({ rows: [postedRow(10)], position: 60,
      generation: 1, computerState: 'ready', before: null })));
    await oldRead;
    expect(chat.olderLoading()).toBe(false);
    capture.fixture.destroy();
  });

it('keeps the scroll snapshot through a live row until the older page arrives', async () => {
  const rows = Array.from({ length: 60 }, (_, index) => postedRow(index + 1));
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  const workspace = capture.fixture.componentInstance;
  const transcript = capture.root.querySelector<HTMLElement>('.transcript');
  if (!transcript) throw new Error('Transcript is missing');
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  let releasePage: (reply: Response) => void = () => undefined;
  const delayedPage = new Promise<Response>(resolve => { releasePage = resolve; });
  function holdOlderPage(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages?before=')) return delayedPage;
    return originalFetch!(input, init);
  }
  vi.mocked(fetch).mockImplementation(holdOlderPage);
  let height = 3000;
  Object.defineProperty(transcript, 'scrollHeight', { get: () => height });
  await new Promise(requestAnimationFrame);
  transcript.scrollTop = 100;
  const pending = workspace['loadOlder'](transcript);
  const liveRow = chatRowSchema.parse(postedRow(61));
  chat.rows.update(current => [...current, liveRow]);
  capture.fixture.detectChanges();
  await new Promise(requestAnimationFrame);
  expect(workspace['olderScroll']).toMatchObject({ top: 100, height: 3000 });
  height = 3300;
  releasePage(new Response(JSON.stringify({ rows: [postedRow(10)], position: 61,
    generation: 1, computerState: 'ready', before: null })));
  await pending;
  capture.fixture.detectChanges();
  expect(chat.olderFailure()).toBe(false);
  expect(chat.rows().map(savedPosition)).toContain(10);
  await vi.waitFor(() => expect(transcript.scrollTop).toBe(400));
  expect(workspace['olderScroll']).toBeUndefined();
  capture.fixture.destroy();
});

it('keeps the new chat scroll snapshot when an old chat page finishes first', async () => {
  const rows = Array.from({ length: 60 }, (_, index) => postedRow(index + 1));
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  const workspace = capture.fixture.componentInstance;
  const transcript = capture.root.querySelector<HTMLElement>('.transcript');
  if (!transcript) throw new Error('Transcript is missing');
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  let releaseA: (reply: Response) => void = () => undefined;
  let releaseB: (reply: Response) => void = () => undefined;
  const pageA = new Promise<Response>(resolve => { releaseA = resolve; });
  const pageB = new Promise<Response>(resolve => { releaseB = resolve; });
  function holdOlderPages(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/chat/messages?before=')) return pageA;
    if (path.includes('/next-chat/messages?before=')) return pageB;
    return originalFetch!(input, init);
  }
  vi.mocked(fetch).mockImplementation(holdOlderPages);
  let height = 3000;
  Object.defineProperty(transcript, 'scrollHeight', { get: () => height });
  await new Promise(requestAnimationFrame);
  transcript.scrollTop = 100;
  const olderA = workspace['loadOlder'](transcript);
  await chat.select('next-chat');
  capture.fixture.detectChanges();
  transcript.scrollTop = 80;
  const olderB = workspace['loadOlder'](transcript);
  expect(workspace['olderScroll']).toMatchObject({
    conversationId: 'next-chat', top: 80, height: 3000,
  });
  releaseA(new Response(JSON.stringify({ rows: [postedRow(10)], position: 60,
    generation: 1, computerState: 'ready', before: null })));
  await olderA;
  expect(workspace['olderScroll']).toMatchObject({
    conversationId: 'next-chat', top: 80, height: 3000,
  });
  height = 3300;
  releaseB(new Response(JSON.stringify({ rows: [postedRow(10)], position: 60,
    generation: 1, computerState: 'ready', before: null })));
  await olderB;
  capture.fixture.detectChanges();
  await vi.waitFor(() => expect(transcript.scrollTop).toBe(380));
  expect(workspace['olderScroll']).toBeUndefined();
  capture.fixture.destroy();
});

it('discards the scroll snapshot when an older page adds no rendered turn', async () => {
  const rows = Array.from({ length: 60 }, (_, index) => postedRow(index + 1));
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  const workspace = capture.fixture.componentInstance;
  const transcript = capture.root.querySelector<HTMLElement>('.transcript');
  if (!transcript) throw new Error('Transcript is missing');
  transcript.scrollTop = 100;
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  function orphanPage(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.includes('/messages?before=')) return originalFetch!(input, init);
    const orphan = { id: 'orphan', position: 10, type: 'agent.message_delta',
      time: '2026-10-14T10:00:00Z',
      data: { turnId: 'missing', messageId: 'reply', text: 'Working' } };
    return Promise.resolve(new Response(JSON.stringify({ rows: [orphan], position: 60,
      generation: 1, computerState: 'ready', before: null })));
  }
  vi.mocked(fetch).mockImplementation(orphanPage);
  await workspace['loadOlder'](transcript);
  capture.fixture.detectChanges();
  expect(chat.olderFailure()).toBe(false);
  expect(chat.olderBefore()).toBeNull();
  expect(chat.rows()).toHaveLength(51);
  expect(workspace['olderScroll']).toBeUndefined();
  capture.fixture.destroy();
});

it('clears a checked conversation when an older-page read loses access', async () => {
  const rows = Array.from({ length: 60 }, (_, index) => postedRow(index + 1));
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  capture.denyFeedRead();
  expect(await chat.loadOlder()).toBe(false);
  expect(chat.denied()).toBe(true);
  expect(chat.rows()).toEqual([]);
  expect(chat.selected()).toBe('');
  expect(chat.olderLoading()).toBe(false);
  capture.fixture.destroy();
});

it('applies three history pages and an overlapping socket row once in order', async () => {
  const capture = await createCaptureWorkspace([postedRow(1)]);
  const chat = capture.fixture.componentInstance['chat'];
  expect(chat.railLoading()).toBe(false);
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  let releasePage: (reply: Response) => void = () => undefined;
  const delayedPage = new Promise<Response>(resolve => { releasePage = resolve; });
  function pagedRead(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.includes('/messages?since=')) return originalFetch!(input, init);
    const since = Number(new URL(path, location.origin).searchParams.get('since'));
    if (since === 1) return delayedPage;
    const row = postedRow(since + 1);
    return Promise.resolve(new Response(JSON.stringify({ rows: [row], position: 4,
      generation: 1, computerState: 'ready' })));
  }
  vi.mocked(fetch).mockImplementation(pagedRead);
  const refresh = chat.refresh();
  sendConversationRow(capture.socket, postedRow(4));
  releasePage(new Response(JSON.stringify({ rows: [postedRow(2)], position: 4,
    generation: 1, computerState: 'ready' })));
  await refresh;
  capture.fixture.detectChanges();
  expect(chat.rows().map(savedPosition)).toEqual([1, 2, 3, 4]);
  expect(capture.root.textContent?.match(/Saved message 4/g)).toHaveLength(1);
  capture.fixture.destroy();
});

it('waits for the reconnect gap to drain before announcing caught up', async () => {
  const capture = await createCaptureWorkspace([postedRow(1)]);
  const chat = capture.fixture.componentInstance['chat'];
  capture.socket.onopen?.(new Event('open'));
  const originalOpen = capture.socket.onopen;
  capture.socket.onclose?.(new CloseEvent('close'));
  await vi.waitFor(() => expect(capture.socket.onopen).not.toBe(originalOpen));
  capture.socket.onopen?.(new Event('open'));
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  let releaseGap: (reply: Response) => void = () => undefined;
  const delayedGap = new Promise<Response>(resolve => { releaseGap = resolve; });
  function heldGap(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages?since=1')) return delayedGap;
    return originalFetch!(input, init);
  }
  vi.mocked(fetch).mockImplementation(heldGap);
  const refresh = chat.refresh();
  const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
    type: 'ready', position: 2, generation: 1, computerState: 'ready' };
  capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
  expect(chat.announcement()).not.toContain("You're caught up");
  releaseGap(new Response(JSON.stringify({ rows: [postedRow(2)], position: 2,
    generation: 1, computerState: 'ready' })));
  await refresh;
  expect(chat.rows().map(savedPosition)).toEqual([1, 2]);
  expect(chat.announcement()).toContain("You're caught up");
  capture.fixture.destroy();
});

it('marks only the newest rendered session message after paging and while visible', async () => {
  const capture = await createCaptureWorkspace([postedRow(1), postedRow(2)], [],
    undefined, 'ready', undefined, true, true);
  const chat = capture.fixture.componentInstance['chat'];
  capture.socket.onopen?.(new Event('open'));
  const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
    type: 'ready', position: 2, generation: 1, computerState: 'ready' };
  capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
  capture.fixture.detectChanges();
  await chat.markRendered(true);
  await vi.waitFor(() => expect(chat['readMarker']['running']).toBe(false));
  expect(capture.postBodies).toMatchObject([{ action: 'read', throughPosition: 2,
    throughEventId: 'message-2', joinEventId: 'join-chat' }]);

  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  let releasePage: (reply: Response) => void = () => undefined;
  const delayedPage = new Promise<Response>(resolve => { releasePage = resolve; });
  function holdPage(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages?since=2')) return delayedPage;
    return originalFetch!(input, init);
  }
  vi.mocked(fetch).mockImplementation(holdPage);
  const refresh = chat.refresh();
  sendConversationRow(capture.socket, postedRow(3));
  await chat.markRendered(true);
  expect(capture.postBodies).toHaveLength(1);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  releasePage(new Response(JSON.stringify({ rows: [postedRow(3)], position: 3,
    generation: 1, computerState: 'ready' })));
  await refresh;
  capture.fixture.detectChanges();
  await chat.markRendered(true);
  expect(capture.postBodies).toHaveLength(1);
  visibility.mockReturnValue('visible');
  await chat.markRendered(true);
  expect(capture.postBodies).toMatchObject([{}, { action: 'read', throughPosition: 3,
    throughEventId: 'message-3' }]);
  visibility.mockRestore();
  capture.fixture.destroy();
});

it('drops an earlier join before marking messages from a new join', async () => {
  const capture = await createCaptureWorkspace([postedRow(1)], [],
    undefined, 'ready', undefined, true, true);
  const chat = capture.fixture.componentInstance['chat'];
  capture.socket.onopen?.(new Event('open'));
  const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
    type: 'ready', position: 1, generation: 1, computerState: 'ready' };
  capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
  await chat.markRendered(true);
  await vi.waitFor(() => expect(chat['readMarker']['running']).toBe(false));
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  function afterRejoin(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    const url = new URL(path, location.origin);
    if (url.pathname === '/api/conversations') {
      const row = { ...chat.selectedConversation(), joinEventId: 'join-again',
        throughPosition: 0 };
      return Promise.resolve(new Response(JSON.stringify({ rows: [row] })));
    }
    if (url.pathname.endsWith('/messages')) {
      return Promise.resolve(new Response(JSON.stringify({ rows: [postedRow(3)],
        position: 3, generation: 1, computerState: 'ready' })));
    }
    return originalFetch!(input, init);
  }
  vi.mocked(fetch).mockImplementation(afterRejoin);
  await chat['reloadReadRow']();
  expect(chat.rows().map(savedPosition)).toEqual([3]);
  expect(chat.caughtUp()).toBe(false);
  expect(capture.postBodies).toHaveLength(1);
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify({
    ...ready, position: 3 }) }));
  capture.fixture.detectChanges();
  await chat.markRendered(true);
  expect(capture.postBodies).toMatchObject([{}, { action: 'read', joinEventId: 'join-again',
    throughPosition: 3, throughEventId: 'message-3' }]);
  capture.fixture.destroy();
});

it('ignores a list reply that arrives after socket access loss', async () => {
  const capture = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = capture.fixture.componentInstance['chat'];
  const oldConversation = chat.selectedConversation();
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  let releaseList: (reply: Response) => void = () => undefined;
  let listRequested = false;
  const delayedList = new Promise<Response>(resolve => { releaseList = resolve; });
  function holdList(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (path === '/api/conversations' && !init?.method) {
      listRequested = true;
      return delayedList;
    }
    return originalFetch!(input, init);
  }
  vi.mocked(fetch).mockImplementation(holdList);
  const loading = chat.load();
  await vi.waitFor(() => expect(listRequested).toBe(true));
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  releaseList(new Response(JSON.stringify({ rows: [oldConversation] })));
  await loading;
  expect(chat.conversations()).toEqual([]);
  expect(chat.rows()).toEqual([]);
  expect(chat.selected()).toBe('');
  capture.fixture.destroy();
});

it('ignores a saved-message status reply after socket access loss', async () => {
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  capture.setMessageStatus(0);
  expect(await chat.send('Private waiting message')).toBe(false);
  capture.setMessageStatus(200);
  const originalFetch = vi.mocked(fetch).getMockImplementation();
  if (!originalFetch) throw new Error('Missing HTTP fixture');
  let releaseStatus: (reply: Response) => void = () => undefined;
  let statusId = '';
  const delayedStatus = new Promise<Response>(resolve => { releaseStatus = resolve; });
  function holdStatus(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/changes/') && !init?.method) {
      statusId = path.split('/').at(-1) ?? '';
      return delayedStatus;
    }
    return originalFetch!(input, init);
  }
  vi.mocked(fetch).mockImplementation(holdStatus);
  const retry = chat.send('Private waiting message');
  await vi.waitFor(() => expect(statusId).not.toBe(''));
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  releaseStatus(new Response(JSON.stringify({ status: 'appended', commandId: statusId })));
  await retry;
  expect(chat.rows()).toEqual([]);
  expect(chat.selected()).toBe('');
  expect(chat['pending']).toBeUndefined();
  capture.fixture.destroy();
});

async function rendersAssistantMarkdown() {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: '# My question https://example.test', authorId: 'me' } },
  ]);
  const delta = { id: 'delta', position: 2, type: 'agent.message_delta',
    time: '2026-10-04T10:00:01Z',
    data: { turnId: 'message', messageId: 'reply', text: '## Answer\n\nSource [1]' } };
  sendConversationRow(capture.socket, delta);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.querySelector('.own .prose a')?.getAttribute('href'))
    .toBe('https://example.test');
  expect(capture.root.querySelector('oc-assistant-markdown h2')?.textContent).toBe('Answer');
  capture.root.querySelector<HTMLButtonElement>('oc-assistant-markdown .citation')?.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.querySelector('oc-file-preview')?.textContent).toContain('Citation [1]');
  capture.fixture.destroy();
}

it('shares inline links with member messages while keeping assistant block formatting',
  rendersAssistantMarkdown);

async function opensPublishedImageLink() {
  const time = '2026-10-04T10:00:00Z';
  const rows = [
    { id: 'message', position: 1, type: 'message.posted', time,
      data: { text: 'Show the drawing', authorId: 'me' } },
    { id: 'upload', position: 2, type: 'file.uploaded', time,
      data: { conversationId: 'chat', fileId: 'drawing', turnId: 'message',
        uploadedBy: 'me', name: 'drawing.svg', size: 80, mime: 'image/svg+xml' } },
    { id: 'card', position: 3, type: 'agent.file_changed', time,
      data: { turnId: 'message', path: 'uploads/chat/drawing/drawing.svg',
        changeType: 'created' } },
    { id: 'reply', position: 4, type: 'agent.message_delta', time,
      data: { turnId: 'message', messageId: 'reply',
        text: '[Drawing](/workspace/artifacts/drawing.svg) '
          + '[Private](/workspace/artifacts/private.svg)' } },
  ];
  const capture = await createCaptureWorkspace(rows);
  const card = capture.root.querySelector('oc-conversation-file-card');
  expect(card?.querySelector('button img')?.getAttribute('src')).toContain('preview=true');
  const reply = capture.root.querySelector('.agent-turn oc-assistant-markdown');
  expect(reply?.textContent).toContain('private.svg — not shared by the agent.');
  expect(reply?.querySelectorAll('.workspace-file-link')).toHaveLength(1);
  expect(capture.root.textContent).not.toContain('/workspace/artifacts/');
  reply?.querySelector<HTMLButtonElement>('.workspace-file-link')?.click();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['preview']())
    .toBe('uploads/chat/drawing/drawing.svg');
  capture.fixture.destroy();
}

it('opens a published image link through the file preview and hides unavailable links',
  opensPublishedImageLink);
async function displaysAndClearsPrivateReply(): Promise<void> {
  const question = { id: 'turn', position: 1, type: 'message.posted',
    time: '2026-11-05T10:00:00Z', data: { text: 'Show the plan', authorId: 'me' } };
  const { fixture, root, socket } = await createCaptureWorkspace([question]);
  function send(frame: unknown): void {
    const options = { data: JSON.stringify(frame) };
    socket.onmessage?.(new MessageEvent('message', options));
    fixture.detectChanges();
  }
  socket.onopen?.(new Event('open'));
  await fixture.whenStable();
  const identity = { version: 1, topic: 'conversation', conversationId: 'chat' };
  const ready = { ...identity, type: 'ready', position: 1, generation: 2 };
  send(ready);
  const started = { id: 'start', position: 2, type: 'agent.turn_started',
    time: '2026-11-05T10:00:00Z', data: { turnId: 'turn' } };
  const start = { ...identity, type: 'event', position: 2, generation: 2, row: started };
  send(start);
  const binding = { ...identity, turnId: 'turn', threadId: 'thread',
    generation: 7, inputGeneration: 'input' };
  const reply = { ...binding, type: 'private_reply',
    data: { turnId: 'turn', text: '**Synthetic private reply** <img src=x> [1]' } };
  send(reply);
  expect(root.querySelector('oc-assistant-markdown strong')?.textContent)
    .toBe('Synthetic private reply');
  expect(root.querySelector('oc-assistant-markdown img')).toBeNull();
  send(reply);
  expect(root.querySelectorAll('.agent-turn oc-assistant-markdown')).toHaveLength(1);
  const lost = { ...started, id: 'lost', position: 3, type: 'agent.output_lost' };
  const loss = { ...identity, type: 'event', position: 3, generation: 2, row: lost };
  send(loss);
  expect(root.textContent).toContain('Synthetic private reply');
  expect(root.textContent).not.toContain("Didn't complete");
  const clearance = { ...binding, type: 'private_output_cleared' };
  send(clearance);
  expect(root.querySelector('.agent-turn oc-assistant-markdown')).toBeNull();
  expect(root.innerHTML).not.toContain('Synthetic private reply');
  expect(root.querySelector('[aria-label="Citation 1"]')).toBeNull();
  expect(root.textContent).toContain('Reply unavailable');
  send(reply);
  expect(root.querySelector('.agent-turn oc-assistant-markdown')).toBeNull();
}
it('shows a private reply once as safe Markdown and removes its text and labels on clearance',
  displaysAndClearsPrivateReply);

async function keepsOrdinaryPartialReply(): Promise<void> {
  const time = '2026-11-05T10:00:00Z';
  const question = { id: 'turn', position: 1, type: 'message.posted', time,
    data: { text: 'Show a plan.', authorId: 'me' } };
  const delta = { id: 'delta', position: 2, type: 'agent.message_delta', time,
    data: { text: 'Saved partial answer', turnId: 'turn', messageId: 'reply' } };
  const lost = { id: 'lost', position: 3, type: 'agent.output_lost', time,
    data: { turnId: 'turn' } };
  const { root } = await createCaptureWorkspace([question, delta, lost]);
  expect(root.textContent).toContain('Saved partial answer');
  expect(root.textContent).toContain('partial reply kept');
  expect(root.textContent).not.toContain('Reply unavailable');
}
it('keeps the saved partial-reply outcome for ordinary lost output', keepsOrdinaryPartialReply);

async function missingKeyNoticeUsesSelectedAssistant(personalAssistantId: string | null) {
  const context = await createCaptureWorkspace([], [], 'team');
  const originalFetch = vi.mocked(globalThis.fetch).getMockImplementation();
  const requested: string[] = [];
  function readFixture(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    const url = new URL(path, location.origin);
    if (url.pathname === '/api/my/tools/needs') {
      requested.push(url.searchParams.get('assistantId') ?? '');
      const body = { rows: [{ serverId: 'fixture', name: 'Fixture' }] };
      return Promise.resolve(new Response(JSON.stringify(body)));
    }
    if (!originalFetch) throw new Error('Missing workspace fixture');
    return originalFetch(input, init);
  }
  vi.mocked(globalThis.fetch).mockImplementation(readFixture);
  const chat = context.fixture.componentInstance['chat'];
  chat.assistantId.set(personalAssistantId);
  chat.personalConnections.set(true);
  function noticeIsVisible() {
    context.fixture.detectChanges();
    expect(context.root.textContent).toContain('Connect your key in My tools');
  }
  await vi.waitFor(noticeIsVisible);
  expect(requested).toEqual(['assistant']);
  context.fixture.destroy();
}
it.each([null, 'different-personal-assistant'])(
  'uses the selected shared assistant for the key notice with personal default %s',
  missingKeyNoticeUsesSelectedAssistant);

async function showsInstallationName(name: string, expected: string): Promise<void> {
  const meta = document.createElement('meta');
  meta.name = 'opencrane-org';
  meta.content = name;
  document.head.append(meta);
  try {
    const { root } = await createCaptureWorkspace();
    expect(root.querySelector('.current-user small')?.textContent)
      .toBe(`${expected} · Personal`);
  } finally {
    meta.remove();
  }
}

it.each([
  ['  Acme & Sons  ', 'Acme & Sons'],
  ['', 'Your organisation'],
  ['   ', 'Your organisation'],
])('shows the installation name %j in the workspace', showsInstallationName);

async function showsPhoneOrganisation(): Promise<void> {
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 390 });
  const meta = document.createElement('meta');
  meta.name = 'opencrane-org';
  meta.content = 'Acme & Sons';
  document.head.append(meta);
  try {
    const { root, fixture } = await createCaptureWorkspace();
    root.querySelector<HTMLButtonElement>('#navigation-toggle')?.click();
    fixture.detectChanges();
    expect(root.querySelector('#workspace-navigation .rail-footer')?.textContent)
      .toContain('Acme & Sons');
  } finally {
    meta.remove();
  }
}

it('shows the installation name when a phone user opens session navigation',
  showsPhoneOrganisation);
