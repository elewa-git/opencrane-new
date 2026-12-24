import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { expect, vi } from 'vitest';
import { DirectChatComponent } from '../../../../src/app/features/conversations/direct/direct-chat.component';
import {
  RANDOM_SOURCE, SOCKET_FACTORY, type SocketLike,
} from '../../../../state/connection/socket-factory';
import { onlyHumanCommand, readRequest, readSubscription, reply } from './direct-chat-http';
import type { ReplyOverride, RequestRecord } from './direct-chat-http.types';
import type { ChatRow } from '@opencrane/protocol';
import { fixtureElement as root } from '../../fixture-element';
import { messageField, waitForText } from './direct-chat-controls';

const alice = { memberId: 'alice', displayName: 'Alex Kim' };
const colleagues = [
  { memberId: 'bob', displayName: 'Grace Achieng' },
  { memberId: 'carol', displayName: 'Chris Njeri' },
  { memberId: 'peter', displayName: 'Peter Otieno' },
];

function conversation(conversationId: string, colleagueId: string) {
  return {
    conversationId, createdBy: 'alice', createdAt: '2026-10-06T09:00:00Z',
    mode: 'direct', participantIds: ['alice', colleagueId],
  };
}

function eventRow(position: number, authorId: string, text: string) {
  return {
    id: `event-${position}`, position, type: 'message.posted',
    time: '2026-10-06T09:00:00Z',
    data: { authorId, text, contentType: 'text' },
  };
}

function recordSocketMessage(sentMessages: string[]): (data: string) => void {
  return function recordMessage(data: string): void {
    sentMessages.push(data);
  };
}

function createFetchFixture() {
  const requests: RequestRecord[] = [];
  const requestCounts = { turns: 0, models: 0 };
  let replyOverride: ReplyOverride | undefined;
  const sockets: SocketLike[] = [];
  const sentSocketMessages: string[] = [];
  const closedSockets: SocketLike[] = [];
  let openNewSockets = true;
  const savedConversations = [conversation('existing', 'bob')];
  const savedMessages = new Map<string, ChatRow[]>([
    ['existing', [eventRow(1, 'bob', 'Is the Tuesday slot still open?'),
      eventRow(2, 'alice', 'Yes, I will confirm by noon.')]],
  ]);
  let messageFailure: 'none' | 'lost' = 'none';
  let participantCreator = 'alice';
  let participantCanManage = true;
  let participantCanLeave = false;
  let notifyMessageStarted: (() => void) | undefined;
  let releaseHeldMessage: (() => void) | undefined;
  async function fixtureFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const request = readRequest(input, init);
    requests.push(request);
    const url = new URL(request.url, location.origin);
    if (request.method === 'POST' && url.pathname.endsWith('/messages')
      && (request.body?.['executionMode'] !== undefined
        || request.body?.['stopTurnId'] !== undefined)) requestCounts.turns += 1;
    if (request.method === 'POST' && url.pathname === '/v1/responses') requestCounts.models += 1;
    const overridden = replyOverride?.(request);
    if (overridden) return overridden;
    if (url.pathname === '/api/chat') return reply({ ...alice, assistantId: 'assistant-not-used' });
    if (url.pathname === '/api/chat/groups') return reply({ rows: [], next: null });
    if (url.pathname.endsWith('/participants') && request.method === 'GET') {
      return reply({ rows: [{ memberId: 'alice', displayName: 'Alex Kim' },
        { memberId: 'bob', displayName: 'Grace Achieng' },
        { memberId: 'carol', displayName: 'Chris Njeri' },
        { memberId: 'stale', displayName: null }], joinPosition: 1, accessPosition: 4,
      canManage: participantCanManage, canLeave: participantCanLeave });
    }
    if (url.pathname.endsWith('/participants') && request.method === 'POST') {
      return reply({ status: 'appended', sequence: 5 });
    }
    if (url.pathname === '/api/chat/colleagues') {
      const query = url.searchParams.get('q')?.toLowerCase() ?? '';
      function matchesQuery(person: (typeof colleagues)[number]): boolean {
        const name = person.displayName.toLowerCase();
        return name.includes(query);
      }
      const rows = colleagues.filter(matchesQuery);
      return reply({ rows, next: null });
    }
    if (url.pathname === '/api/conversations' && request.method === 'GET') {
      return reply({ rows: savedConversations });
    }
    if (url.pathname === '/api/conversations' && request.method === 'POST') {
      const body = request.body ?? {};
      const created = conversation(String(body['conversationId']), String(body['colleagueId']));
      if (body['mode'] === 'group') {
        created.mode = 'group';
        created.participantIds = [];
        const rawParticipants = body['participantIds'];
        if (Array.isArray(rawParticipants)) {
          for (const participantId of rawParticipants) {
            if (typeof participantId === 'string') created.participantIds.push(participantId);
          }
        }
      }
      savedConversations.push(created);
      return reply({ status: 'appended', sequence: 1 });
    }
    if (url.pathname.endsWith('/messages') && request.method === 'GET') {
      const conversationId = url.pathname.split('/').at(-2) ?? '';
      const rows = savedMessages.get(conversationId) ?? [];
      return reply({ rows, position: rows.length, generation: 1,
        computerState: 'not_applicable' });
    }
    if (url.pathname.endsWith('/messages') && request.method === 'POST') {
      const conversationId = url.pathname.split('/').at(-2) ?? '';
      const body = request.body ?? {};
      const rows = savedMessages.get(conversationId) ?? [];
      rows.push(eventRow(rows.length + 1, 'alice', String(body['text'])));
      savedMessages.set(conversationId, rows);
      if (notifyMessageStarted) {
        notifyMessageStarted();
        function hold(resolve: () => void): void {
    releaseHeldMessage = resolve;
  }
        await new Promise<void>(hold);
      }
      if (messageFailure === 'lost') throw new TypeError('Connection lost after append');
      return reply({ status: 'appended', sequence: rows.length + 1 });
    }
    if (url.pathname.includes('/changes/')) {
      const commandId = url.pathname.split('/').at(-1) ?? '';
      return reply({ status: 'appended', conversationId: 'existing', commandId,
        type: 'message.posted', sequence: 2,
        projection: { content: 'current', iam: 'current' } });
    }
    return reply({});
  }
  const fetchMock = vi.fn(fixtureFetch);
  vi.stubGlobal('fetch', fetchMock);
  function socketFactory(): SocketLike {
    const socket: SocketLike = {
      readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null,
      send: recordSocketMessage(sentSocketMessages), close: closeSocket,
    };
    function closeSocket(): void {
      closedSockets.push(socket);
    }
    sockets.push(socket);
    function openSocket(): void {
      socket.onopen?.(new Event('open'));
    }
    if (openNewSockets) queueMicrotask(openSocket);
    return socket;
  }
  return {
    requests,
    requestCounts,
    seedExistingHistory(size: number) {
      const rows: ReturnType<typeof eventRow>[] = [];
      for (let position = 1; position <= size; position++) {
        let text = `Older message ${position}`;
        if (position === 1) text = 'Is the Tuesday slot still open?';
        rows.push(eventRow(position, 'bob', text));
      }
      savedMessages.set('existing', rows);
    },
    override(handler: ReplyOverride) { replyOverride = handler; },
    clearOverride() { replyOverride = undefined; },
    sockets,
    sentSocketMessages,
    closedSockets,
    addGroupConversation() {
      savedConversations.push({ conversationId: 'group-chat', createdBy: 'alice',
        createdAt: '2026-10-06T09:00:00Z', mode: 'group',
        participantIds: ['alice', 'bob', 'carol'] });
      savedMessages.set('group-chat', [eventRow(1, 'bob', 'Hello everyone'),
        eventRow(2, 'carol', '@agent is just text')]);
    },
    addReviewableGroupMessage() {
      this.addGroupConversation();
      savedMessages.get('group-chat')?.push(eventRow(3, 'alice',
        'Compare the two delivery proposals'));
    },
    addParticipantAfterSource() {
      const group = savedConversations.find(row => row.conversationId === 'group-chat');
      group?.participantIds.push('peter');
      const added = { id: 'added-peter', position: 4, type: 'participant.added',
        time: '2026-10-06T09:01:00Z', data: { participantId: 'peter' } };
      savedMessages.get('group-chat')?.push(added);
    },
    addGroupConversationForParticipant() {
      participantCreator = 'bob';
      participantCanManage = false;
      participantCanLeave = true;
      savedConversations.push({ conversationId: 'group-chat', createdBy: participantCreator,
        createdAt: '2026-10-06T09:00:00Z', mode: 'group',
        participantIds: ['alice', 'bob', 'carol'] });
      savedMessages.set('group-chat', [eventRow(1, 'bob', 'Hello everyone')]);
    },
    socketFactory,
    pauseSocketOpening() { openNewSockets = false; },
    failNextMessageReply() { messageFailure = 'lost'; },
    holdNextMessageReply(resolve: () => void) { notifyMessageStarted = resolve; },
    releaseMessageReply() {
      releaseHeldMessage?.();
      releaseHeldMessage = undefined;
      notifyMessageStarted = undefined;
    },
  };
}

async function mountWithoutReady(
  api = createFetchFixture(), requestedId = '',
): Promise<ComponentFixture<DirectChatComponent>> {
  const address = requestedId
    ? `/workspace/direct?conversation=${encodeURIComponent(requestedId)}`
    : '/workspace/direct';
  history.replaceState({}, '', address);
  TestBed.configureTestingModule({ imports: [DirectChatComponent], providers: [
    { provide: SOCKET_FACTORY, useValue: api.socketFactory },
    { provide: RANDOM_SOURCE, useValue: fixedRandom },
  ] });
  const fixture = TestBed.createComponent(DirectChatComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

async function mount(api = createFetchFixture()): Promise<ComponentFixture<DirectChatComponent>> {
  const fixture = await mountWithoutReady(api);
  function hasDirectory(): void {
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain('Grace Achieng');
  }
  await vi.waitFor(hasDirectory);
  return fixture;
}

function cleanUpDirectChatTest(): void {
  vi.useRealTimers();
  sessionStorage.clear();
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

function messagePosts(api: ReturnType<typeof createFetchFixture>): RequestRecord[] {
  function isMessagePost(request: RequestRecord): boolean {
    return request.method === 'POST' && request.url.endsWith('/messages');
  }
  return api.requests.filter(isMessagePost);
}

async function openExisting(fixture: ComponentFixture<DirectChatComponent>): Promise<void> {
  root(fixture).querySelector<HTMLButtonElement>('.conversation-row')?.click();
  await waitForText(fixture, 'Is the Tuesday slot still open?');
}

function assertOnlyHumanRequests(api: ReturnType<typeof createFetchFixture>): void {
  expect(api.requestCounts.turns).toBe(0);
  expect(api.requestCounts.models).toBe(0);
  for (const request of api.requests) {
    const pathname = new URL(request.url, location.origin).pathname;
    const allowed = pathname === '/api/chat' || pathname === '/api/chat/colleagues'
      || pathname === '/api/chat/groups'
      || pathname === '/api/conversations'
      || /^\/api\/conversations\/[\w-]+\/(messages|changes\/[\w-]+)$/.test(pathname);
    expect(allowed, `Unexpected direct-chat request: ${pathname}`).toBe(true);
    if (request.method !== 'POST') continue;
    expect(onlyHumanCommand(pathname, request.body)).toBe(true);
  }
  for (const raw of api.sentSocketMessages)
    expect(readSubscription(raw).topic).toBe('conversation');
}

function fixedRandom(): number {
    return 0;
  }

function isPost(request: RequestRecord): boolean {
    return request.method === 'POST';
  }

function isListRead(request: RequestRecord): boolean {
  const path = new URL(request.url, location.origin).pathname;
  return request.method === 'GET' && path === '/api/conversations';
}

function isCreatePost(request: RequestRecord): boolean {
  return request.method === 'POST' && request.url.endsWith('/conversations');
}

async function waitForEmptyDraft(fixture: ComponentFixture<DirectChatComponent>): Promise<void> {
  function isEmpty(): void {
    fixture.detectChanges();
    expect(messageField(fixture).value).toBe('');
  }
  await vi.waitFor(isEmpty);
}

async function settleAnimationFrames(): Promise<void> {
  function waitForFrame(resolve: () => void): void {
    requestAnimationFrame(resolve);
  }
  await new Promise<void>(waitForFrame);
  await new Promise<void>(waitForFrame);
}

export {
  createFetchFixture, conversation, mountWithoutReady, cleanUpDirectChatTest, mount,
  openExisting, messagePosts, eventRow, assertOnlyHumanRequests, isPost, isListRead,
  waitForEmptyDraft, isCreatePost, colleagues, settleAnimationFrames,
};
