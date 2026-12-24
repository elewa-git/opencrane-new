import { afterEach, beforeEach, expect, vi } from 'vitest';
import { z } from 'zod';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Workspace } from '../../src/app/chat/workspace';
import { dialogFixture } from './dialog-fixture';
import {
  RANDOM_SOURCE, SOCKET_FACTORY, type SocketLike,
} from '../../state/connection/socket-factory';
import { appendedChatResponse, savedFileReceipt } from './workspace-message';

/** Restore the page, dialogs, timers and request mocks after every workspace example. */
function installWorkspaceBrowser()
{
  const originalViewportWidth = globalThis.innerWidth;
  const dialogs = dialogFixture();

  beforeEach(dialogs.install);

  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    dialogs.restore();
    history.replaceState({}, '', '/');
    Object.defineProperty(globalThis, 'innerWidth', {
      configurable: true, value: originalViewportWidth,
    });
  });
}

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
      return Promise.resolve(appendedChatResponse(1));
    }
    if (pathname.endsWith('/state') && init?.method === 'POST') {
      return Promise.resolve(appendedChatResponse(2));
    }
    if (pathname.endsWith('/screenshots')) {
      if (replyStatus === 0) return Promise.reject(new TypeError('Network lost'));
      if (replyStatus === 201 && !rows.some(row => row['type'] === 'file.uploaded')) {
        rows.push(screenshotRow(rows.length + 1));
      }
      if (replyStatus === 422) rows.push(rejectedRow(rows.length + 1));
      const body = replyStatus === 201
        ? savedFileReceipt('screen', rows.length)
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
      if (init?.method === 'POST')
        return Promise.resolve(appendedChatResponse(rows.length + 1));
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

function politeStatusText(root: HTMLElement): string {
  const statuses = root.querySelectorAll('[role="status"][aria-live="polite"]');
  const messages: string[] = [];
  for (const status of statuses) messages.push(status.textContent ?? '');
  return messages.join(' ');
}

function toolRows(): Record<string, unknown>[] {
  return [
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Run the command', authorId: 'me' } },
    { id: 'command', position: 2, type: 'agent.command_ran',
      time: '2026-10-04T10:01:00Z', data: { turnId: 'message', exitCode: 1 } },
  ];
}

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

export {
  installWorkspaceBrowser, createCaptureWorkspace, sendConversationRow, screenshotRow,
  politeStatusText, toolRows, runningToolRows, sendConversationReady,
};
