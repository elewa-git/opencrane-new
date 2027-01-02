import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { assert, vi } from 'vitest';
import { computerStateSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import { DirectChatComponent } from '../../../../src/app/features/conversations/direct/direct-chat.component';
import { RANDOM_SOURCE, SOCKET_FACTORY } from '../../../../state/connection/socket-factory';
import type { SocketLike } from '../../../../state/connection/websocket.types';
import { ConversationMode } from '../../../../state/conversations/list/conversation-list.types';
import type { DirectMode } from '../../../../state/conversations/direct/requests/chat-api.types';
import { ParticipantEvent } from '../../../../state/conversations/direct/updates/direct-update.types';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { ChatEndpoint } from '../chat-endpoints';
import { onlyHumanCommand, readRequest, readSubscription, reply } from './direct-chat-http';
import type { ReplyOverride, RequestRecord } from './direct-chat-http.types';
import { fixtureElement as root } from '../../fixture-element';
import { messageField, waitForText } from './direct-chat-controls';

const directPage = '/workspace/direct';
const groupId = 'group-chat';
const appended = appendReceiptSchema.shape.status.value;
const plainText = 'text';
const empty = '';

const alice = { memberId: 'alice', displayName: 'Alex Kim' };
const colleagues = [
  { memberId: 'bob', displayName: 'Grace Achieng' },
  { memberId: 'carol', displayName: 'Chris Njeri' },
  { memberId: 'peter', displayName: 'Peter Otieno' },
];

function conversation(conversationId: string, colleagueId: string,
  mode: DirectMode = ConversationMode.Colleague)
{
  return {
    conversationId, createdBy: 'alice', createdAt: '2026-10-06T09:00:00Z',
    mode, participantIds: ['alice', colleagueId],
  };
}

function eventRow(position: number, authorId: string, text: string)
{
  return {
    id: `event-${position}`, position, type: ConversationEvent.Posted,
    time: '2026-10-06T09:00:00Z',
    data: { authorId, text, contentType: plainText },
  };
}

function recordSocketMessage(sentMessages: string[]): (data: string) => void
{
  return function recordMessage(data: string): void
  {
    sentMessages.push(data);
  };
}

function createFetchFixture()
{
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
  let loseMessageReply = false;
  let participantCreator = 'alice';
  let participantCanManage = true;
  let participantCanLeave = false;
  let notifyMessageStarted: (() => void) | undefined;
  let releaseHeldMessage: (() => void) | undefined;
  async function fixtureFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const request = readRequest(input, init);
    requests.push(request);
    const url = new URL(request.url, location.origin);
    if (request.method === 'POST' && url.pathname.endsWith('/messages')
      && (request.body?.['executionMode'] !== undefined
        || request.body?.['stopTurnId'] !== undefined))
      requestCounts.turns += 1;
    if (request.method === 'POST' && url.pathname === ChatEndpoint.Responses)
      requestCounts.models += 1;
    const overridden = replyOverride?.(request);
    if (overridden)
      return overridden;
    if (url.pathname === ChatEndpoint.Context)
      return reply({ ...alice, assistantId: 'assistant-not-used' });
    if (url.pathname === ChatEndpoint.Groups)
      return reply({ rows: [], next: null });
    if (url.pathname.endsWith('/participants') && request.method === 'GET') {
      return reply({ rows: [{ memberId: 'alice', displayName: 'Alex Kim' },
        { memberId: 'bob', displayName: 'Grace Achieng' },
        { memberId: 'carol', displayName: 'Chris Njeri' },
        { memberId: 'stale', displayName: null }], joinPosition: 1, accessPosition: 4,
      canManage: participantCanManage, canLeave: participantCanLeave });
    }
    if (url.pathname.endsWith('/participants') && request.method === 'POST') {
      return reply({ status: appended, sequence: 5 });
    }
    if (url.pathname === ChatEndpoint.Colleagues) {
      const term = url.searchParams.get('q');
      const query = term?.toLowerCase() ?? empty;
      function matchesQuery(person: (typeof colleagues)[number]): boolean
      {
        const name = person.displayName.toLowerCase();
        return name.includes(query);
      }
      const rows = colleagues.filter(matchesQuery);
      return reply({ rows, next: null });
    }
    if (url.pathname === ChatEndpoint.Conversations && request.method === 'GET') {
      return reply({ rows: savedConversations });
    }
    if (url.pathname === ChatEndpoint.Conversations && request.method === 'POST') {
      const body = request.body ?? {};
      const created = conversation(String(body['conversationId']), String(body['colleagueId']));
      if (body['mode'] === ConversationMode.Group) {
        created.mode = ConversationMode.Group;
        created.participantIds = [];
        const rawParticipants = body['participantIds'];
        if (Array.isArray(rawParticipants)) {
          for (const participantId of rawParticipants) {
            if (typeof participantId === 'string')
              created.participantIds.push(participantId);
          }
        }
      }
      savedConversations.push(created);
      return reply({ status: appended, sequence: 1 });
    }
    if (url.pathname.endsWith('/messages') && request.method === 'GET') {
      const parts = url.pathname.split('/');
      const conversationId = parts.at(-2) ?? empty;
      const rows = savedMessages.get(conversationId) ?? [];
      return reply({ rows, position: rows.length, generation: 1,
        computerState: computerStateSchema.enum.not_applicable });
    }
    if (url.pathname.endsWith('/messages') && request.method === 'POST') {
      const parts = url.pathname.split('/');
      const conversationId = parts.at(-2) ?? empty;
      const body = request.body ?? {};
      const rows = savedMessages.get(conversationId) ?? [];
      rows.push(eventRow(rows.length + 1, 'alice', String(body['text'])));
      savedMessages.set(conversationId, rows);
      if (notifyMessageStarted) {
        notifyMessageStarted();
        function hold(resolve: () => void): void
        {
          releaseHeldMessage = resolve;
        }
        await new Promise<void>(hold);
      }
      if (loseMessageReply)
        throw new TypeError('Connection lost after append');
      return reply({ status: appended, sequence: rows.length + 1 });
    }
    if (url.pathname.includes('/changes/')) {
      const parts = url.pathname.split('/');
      const commandId = parts.at(-1) ?? empty;
      return reply({ status: appended, conversationId: 'existing', commandId,
        type: ConversationEvent.Posted, sequence: 2,
        projection: { content: 'current', iam: 'current' } });
    }
    return reply({});
  }
  const fetchMock = vi.fn(fixtureFetch);
  vi.stubGlobal('fetch', fetchMock);
  function socketFactory(): SocketLike
  {
    const socket: SocketLike = {
      readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null,
      send: recordSocketMessage(sentSocketMessages), close: closeSocket,
    };
    function closeSocket(): void
    {
      closedSockets.push(socket);
    }
    sockets.push(socket);
    function openSocket(): void
    {
      socket.onopen?.(new Event('open'));
    }
    if (openNewSockets)
      queueMicrotask(openSocket);
    return socket;
  }
  return {
    requests,
    requestCounts,
    seedExistingHistory(size: number)
    {
      const rows: ReturnType<typeof eventRow>[] = [];
      for (let position = 1; position <= size; position++) {
        let text = `Older message ${position}`;
        if (position === 1)
          text = 'Is the Tuesday slot still open?';
        rows.push(eventRow(position, 'bob', text));
      }
      savedMessages.set('existing', rows);
    },
    override(handler: ReplyOverride)
    {
      replyOverride = handler;
    },
    clearOverride()
    {
      replyOverride = undefined;
    },
    sockets,
    sentSocketMessages,
    closedSockets,
    addGroupConversation()
    {
      savedConversations.push({ conversationId: groupId, createdBy: 'alice',
        createdAt: '2026-10-06T09:00:00Z', mode: ConversationMode.Group,
        participantIds: ['alice', 'bob', 'carol'] });
      savedMessages.set(groupId, [eventRow(1, 'bob', 'Hello everyone'),
        eventRow(2, 'carol', '@agent is just text')]);
    },
    addReviewableGroupMessage()
    {
      this.addGroupConversation();
      const rows = savedMessages.get(groupId);
      rows?.push(eventRow(3, 'alice',
        'Compare the two delivery proposals'));
    },
    addParticipantAfterSource()
    {
      function isGroup(row: ReturnType<typeof conversation>)
      {
        return row.conversationId === groupId;
      }
      const group = savedConversations.find(isGroup);
      group?.participantIds.push('peter');
      const added = { id: 'added-peter', position: 4, type: ParticipantEvent.Added,
        time: '2026-10-06T09:01:00Z', data: { participantId: 'peter' } };
      const rows = savedMessages.get(groupId);
      rows?.push(added);
    },
    addGroupConversationForParticipant()
    {
      participantCreator = 'bob';
      participantCanManage = false;
      participantCanLeave = true;
      savedConversations.push({ conversationId: groupId, createdBy: participantCreator,
        createdAt: '2026-10-06T09:00:00Z', mode: ConversationMode.Group,
        participantIds: ['alice', 'bob', 'carol'] });
      savedMessages.set(groupId, [eventRow(1, 'bob', 'Hello everyone')]);
    },
    socketFactory,
    pauseSocketOpening()
    {
      openNewSockets = false;
    },
    failNextMessageReply()
    {
      loseMessageReply = true;
    },
    holdNextMessageReply(resolve: () => void)
    {
      notifyMessageStarted = resolve;
    },
    releaseMessageReply()
    {
      releaseHeldMessage?.();
      releaseHeldMessage = undefined;
      notifyMessageStarted = undefined;
    },
  };
}

async function mountWithoutReady(
  api = createFetchFixture(), requestedId = empty,
): Promise<ComponentFixture<DirectChatComponent>>
{
  const address = requestedId
    ? `${directPage}?conversation=${encodeURIComponent(requestedId)}`
    : directPage;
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

async function mount(api = createFetchFixture()): Promise<ComponentFixture<DirectChatComponent>>
{
  const fixture = await mountWithoutReady(api);
  function hasDirectory(): void
  {
    fixture.detectChanges();
    assert.include(root(fixture).textContent, 'Grace Achieng');
  }
  await vi.waitFor(hasDirectory);
  return fixture;
}

function cleanUpDirectChatTest(): void
{
  vi.useRealTimers();
  sessionStorage.clear();
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

function messagePosts(api: ReturnType<typeof createFetchFixture>): RequestRecord[]
{
  function isMessagePost(request: RequestRecord): boolean
  {
    return request.method === 'POST' && request.url.endsWith('/messages');
  }
  return api.requests.filter(isMessagePost);
}

async function openExisting(fixture: ComponentFixture<DirectChatComponent>): Promise<void>
{
  const host = root(fixture);
  const existing = host.querySelector<HTMLButtonElement>('.conversation-row');
  existing?.click();
  await waitForText(fixture, 'Is the Tuesday slot still open?');
}

function assertOnlyHumanRequests(api: ReturnType<typeof createFetchFixture>): void
{
  assert.strictEqual(api.requestCounts.turns, 0);
  assert.strictEqual(api.requestCounts.models, 0);
  for (const request of api.requests) {
    const pathname = new URL(request.url, location.origin).pathname;
    const allowed = pathname === ChatEndpoint.Context || pathname === ChatEndpoint.Colleagues
      || pathname === ChatEndpoint.Groups
      || pathname === ChatEndpoint.Conversations
      || /^\/api\/conversations\/[\w-]+\/(messages|changes\/[\w-]+)$/.test(pathname);
    assert.strictEqual(allowed, true, `Unexpected direct-chat request: ${pathname}`);
    if (request.method !== 'POST')
      continue;
    assert.strictEqual(onlyHumanCommand(pathname, request.body), true);
  }
  for (const raw of api.sentSocketMessages)
    assert.strictEqual(readSubscription(raw).topic, 'conversation');
}

function fixedRandom(): number
{
  return 0;
}

function isPost(request: RequestRecord): boolean
{
  return request.method === 'POST';
}

function isListRead(request: RequestRecord): boolean
{
  const path = new URL(request.url, location.origin).pathname;
  return request.method === 'GET' && path === ChatEndpoint.Conversations;
}

function isCreatePost(request: RequestRecord): boolean
{
  return request.method === 'POST' && request.url.endsWith('/conversations');
}

async function waitForEmptyDraft(fixture: ComponentFixture<DirectChatComponent>): Promise<void>
{
  function isEmpty(): void
  {
    fixture.detectChanges();
    assert.strictEqual(messageField(fixture).value, '');
  }
  await vi.waitFor(isEmpty);
}

async function settleAnimationFrames(): Promise<void>
{
  function waitForFrame(resolve: () => void): void
  {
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
