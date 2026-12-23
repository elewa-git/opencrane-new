/* eslint max-lines: ["error", { max: 2825, skipBlankLines: true, skipComments: true }] */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { ChatComposer } from './composer';
import { DirectChat } from './direct-chat';
import { ChildReview } from '../../../state/conversations/direct/child-review.store';
import { RANDOM_SOURCE, SOCKET_FACTORY, type SocketLike } from '../../../state/connection/socket-factory';
import { WebSocketService } from '../../../state/connection/websocket.service';
import type { ChatRow } from '@opencrane/protocol';
import { deferredReply } from '../../../test/support/deferred-reply';
import {
  buttonNamed, chooseColleague, enterMessage, messageField, root, searchField, settle, typeDraft,
  waitForText,
} from '../../../test/support/direct-chat-controls';

type ReplyOverride = (request: RequestRecord) => Response | Promise<Response> | undefined;

type RequestRecord = {
  url: string; method: string; body?: Record<string, unknown>;
  signal: AbortSignal | null | undefined;
};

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

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  });
}

it('moves a confirmed chat from the server row and clears it when archive access is denied', async () => {
  const api = createFetchFixture();
  let archived = false;
  let denyNext = false;
  let commandId = '';
  function archiveReplies(request: RequestRecord): Response | undefined {
    const url = new URL(request.url, location.origin);
    if (url.pathname === '/api/conversations' && request.method === 'GET') {
      const section = url.searchParams.get('section') ?? 'recent';
      const row = { ...conversation('existing', 'bob'), joinEventId: 'join-one',
        archived, archivePosition: archived ? 12 : 0 };
      const rows = section === (archived ? 'archived' : 'recent') ? [row] : [];
      return reply({ rows, nextCursor: null });
    }
    if (url.pathname.endsWith('/state') && request.method === 'POST') {
      if (denyNext) return reply({}, 403);
      commandId = String(request.body?.['id']);
      archived = true;
      return reply({ status: 'appended', sequence: 12 });
    }
    if (url.pathname.includes('/changes/')) {
      return reply({ status: 'appended', conversationId: 'existing', commandId,
        type: 'conversation.archive_set', sequence: 12,
        projection: { content: 'current', iam: 'current' } });
    }
    return undefined;
  }
  api.override(archiveReplies);
  const fixture = await mountWithoutReady(api, 'existing');
  function hasArchiveButton(): void {
    fixture.detectChanges();
    expect(root(fixture).querySelector('.archive-button')).not.toBeNull();
  }
  await vi.waitFor(hasArchiveButton);
  const archiveButton = root(fixture).querySelector<HTMLButtonElement>('.archive-button');
  expect(archiveButton?.textContent?.trim()).toBe('Archive');
  archiveButton?.click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('You archived this conversation. Only your list changed.');
  expect(root(fixture).querySelector('.archive-button')?.textContent?.trim()).toBe('Unarchive');
  denyNext = true;
  root(fixture).querySelector<HTMLButtonElement>('.archive-button')?.click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('You no longer have access');
  expect(root(fixture).textContent).not.toContain('Is the Tuesday slot still open?');
  expect(root(fixture).querySelector('.archive-button')).toBeNull();
});

it('keeps an uncertain archive command through Recent, Archived, another chat and Back', async () => {
  const api = createFetchFixture();
  let checkedCommandId = '';
  let archiveCommandId = '';
  function lostArchiveReply(request: RequestRecord): Response | undefined {
    const url = new URL(request.url, location.origin);
    if (url.pathname === '/api/conversations' && request.method === 'GET') {
      const rows = [
        { ...conversation('existing', 'bob'), joinEventId: 'join-one',
          archived: false, archivePosition: 0 },
        { ...conversation('other-chat', 'carol'), joinEventId: 'join-two',
          archived: false, archivePosition: 0 },
      ];
      return reply({ rows, nextCursor: null });
    }
    if (url.pathname.endsWith('/state') && request.method === 'POST') {
      if (request.body?.['action'] === 'archive') {
        archiveCommandId = String(request.body['id']);
      }
      return reply({}, 503);
    }
    if (url.pathname.includes('/changes/')) {
      const checkedId = url.pathname.split('/').at(-1) ?? '';
      if (checkedId === archiveCommandId) checkedCommandId = checkedId;
      return reply({}, 404);
    }
    return undefined;
  }
  api.override(lostArchiveReply);
  const fixture = await mountWithoutReady(api, 'existing');
  await waitForText(fixture, 'Is the Tuesday slot still open?');
  root(fixture).querySelector<HTMLButtonElement>('.archive-button')?.click();
  await settle(fixture);
  const firstPost = api.requests.find(request => request.method === 'POST'
    && request.url.endsWith('/state') && request.body?.['action'] === 'archive');
  const originalBody = firstPost?.body;
  const commandId = String(originalBody?.['id']);
  expect(commandId).not.toBe('undefined');

  const links = [
    'a[href="/workspace/conversations"]',
    'a[href="/workspace/conversations?section=archived"]',
    '.back-link[href="/workspace"]',
  ];
  for (const selector of links) {
    const link = root(fixture).querySelector<HTMLAnchorElement>(selector);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link?.dispatchEvent(click);
    expect(click.defaultPrevented, selector).toBe(true);
  }
  const otherChat = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>(
    '.conversation-row')).find(button => button.textContent?.includes('Chris Njeri'));
  otherChat?.click();
  await settle(fixture);
  expect(root(fixture).querySelector('h1')?.textContent).toContain('Grace Achieng');
  expect(root(fixture).textContent).toContain('Check status');
  expect(root(fixture).textContent).toContain('before leaving this chat');
  root(fixture).querySelector<HTMLButtonElement>('.archive-notice button')?.click();
  await settle(fixture);
  expect(checkedCommandId).toBe(commandId);
  expect(root(fixture).textContent).toContain('No record of this change yet.');
  root(fixture).querySelector<HTMLButtonElement>('.archive-notice button:last-child')?.click();
  await settle(fixture);
  const posts = api.requests.filter(request => request.method === 'POST'
    && request.url.endsWith('/state') && request.body?.['action'] === 'archive');
  expect(posts).toHaveLength(2);
  expect(posts[1]?.body).toEqual(originalBody);
  fixture.destroy();
});

it('shows the server title in a group chat header and its tooltip', async () => {
  const api = createFetchFixture();
  const title = 'Planning next week and checking every open question together';
  function titledGroup(request: RequestRecord): Response | undefined {
    const url = new URL(request.url, location.origin);
    if (url.pathname === '/api/conversations' && request.method === 'GET') {
      const group = { conversationId: 'group-chat', mode: 'group', title,
        participantIds: ['alice', 'bob'], createdBy: 'alice',
        createdAt: '2026-10-06T09:00:00Z' };
      return reply({ rows: [group], nextCursor: null });
    }
    return undefined;
  }
  api.override(titledGroup);
  const fixture = await mountWithoutReady(api, 'group-chat');
  await settle(fixture);
  const heading = root(fixture).querySelector('h1');
  expect(heading?.textContent?.trim()).toBe(title);
  expect(heading?.title).toBe(title);
  fixture.destroy();
});

function objectValue(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value));
}

function stringProperty(value: unknown, key: string): string | undefined {
  const record = objectValue(value);
  const property = record?.[key];
  return typeof property === 'string' ? property : undefined;
}

function recordSocketMessage(sentMessages: string[]): (data: string) => void {
  return function recordMessage(data: string): void {
    sentMessages.push(data);
  };
}

function readRequest(input: RequestInfo | URL, init?: RequestInit): RequestRecord {
  let url: string;
  if (typeof input === 'string') url = input;
  else if (input instanceof Request) url = input.url;
  else url = input.toString();
  const method = init?.method ?? 'GET';
  let body: Record<string, unknown> | undefined;
  if (typeof init?.body === 'string') body = objectValue(JSON.parse(init.body) as unknown);
  if (body) return { url, method, body, signal: init?.signal };
  return { url, method, signal: init?.signal };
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
          const participantIds: unknown[] = rawParticipants;
          for (const participantId of participantIds) {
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
): Promise<ComponentFixture<DirectChat>> {
  const address = requestedId
    ? `/workspace/direct?conversation=${encodeURIComponent(requestedId)}`
    : '/workspace/direct';
  history.replaceState({}, '', address);
  TestBed.configureTestingModule({ imports: [DirectChat], providers: [
    { provide: SOCKET_FACTORY, useValue: api.socketFactory },
    { provide: RANDOM_SOURCE, useValue: fixedRandom },
  ] });
  const fixture = TestBed.createComponent(DirectChat);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

async function mount(api = createFetchFixture()): Promise<ComponentFixture<DirectChat>> {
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

afterEach(cleanUpDirectChatTest);

async function rendersHumanTranscript(): Promise<void> {
    const fixture = await mount();
    await openExisting(fixture);
    const rootElement = root(fixture);
    expect(rootElement.textContent).toContain('Is the Tuesday slot still open?');
    expect(rootElement.textContent).toContain('Yes');
    expect(rootElement.querySelector('.change-recipient')).not.toBeNull();
    expect(rootElement.querySelector('[aria-label="Stop"]')).toBeNull();
    expect(rootElement.textContent).not.toContain('Memory');
    expect(rootElement.textContent).not.toContain('Agent working');
    expect(rootElement.querySelectorAll('[role="status"][aria-live="polite"]')).toHaveLength(1);
    expect(rootElement.querySelector('.conversation-row')?.textContent).toContain('Grace Achieng');
    fixture.destroy();
  }

it('searches authorised colleagues and renders an ordered human transcript without assistant controls',
  rendersHumanTranscript);

async function blocksPendingMessage(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  const existing = root(fixture).querySelector<HTMLButtonElement>('.conversation-row');
  existing?.click();
  await settle(fixture);
  function holdPending(resolve: () => void): void {
    api.holdNextMessageReply(resolve);
  }
  const submitted = new Promise<void>(holdPending);
  enterMessage(fixture, 'First message');
  await waitForText(fixture, 'Sending message');
  expect(messageField(fixture).readOnly).toBe(true);
  expect(root(fixture).querySelector('.change-recipient')?.hasAttribute('disabled')).toBe(true);
  expect(messagePosts(api)).toHaveLength(1);
  api.releaseMessageReply();
  await submitted;
  await settle(fixture);
  fixture.destroy();
}

it('keeps the first pending message separate and blocks a second message while it applies', blocksPendingMessage);

async function resumesSocketHistory(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  const conversationRow = root(fixture).querySelector<HTMLButtonElement>('.conversation-row');
  conversationRow?.click();
  await waitForText(fixture, 'Is the Tuesday slot still open?');
  const socket = api.sockets.at(-1);
  if (!socket) throw new Error('Expected a direct conversation socket');
  socket.onopen?.(new Event('open'));
  await settle(fixture);
  const sentSubscription = api.sentSocketMessages[0];
  const subscription = objectValue(JSON.parse(String(sentSubscription ?? '{}')) as unknown);
  expect(subscription).toMatchObject({
    type: 'subscribe', conversationId: 'existing', since: 2,
  });
  const event = {
    version: 1, topic: 'conversation', conversationId: 'existing', type: 'event',
    position: 3, generation: 1,
    row: eventRow(3, 'bob', 'I will confirm before lunch. https://example.test `www.code.test`'),
  };
  const incoming = new MessageEvent('message', { data: JSON.stringify(event) });
  socket.onmessage?.(incoming);
  socket.onmessage?.(incoming);
  await waitForText(fixture, 'I will confirm before lunch.');
  expect(root(fixture).querySelector('.message a')?.getAttribute('href'))
    .toBe('https://example.test');
  expect(root(fixture).querySelector('.message code a')).toBeNull();
  expect(root(fixture).querySelectorAll('.message')).toHaveLength(3);
  assertOnlyHumanRequests(api);
  fixture.destroy();
}

it('subscribes after history and ignores duplicate event positions', resumesSocketHistory);

async function checksLostMessage(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  api.failNextMessageReply();
  enterMessage(fixture, 'Please check Tuesday');
  await waitForText(fixture, "couldn't tell");
  const messageRequest = messagePosts(api)[0];
  expect(messageRequest?.body?.['text']).toBe('Please check Tuesday');
  const commandId = stringProperty(messageRequest?.body, 'id');
  if (!commandId) throw new Error('Expected the sent command id');
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  expect(messagePosts(api)).toHaveLength(1);
  function checksCommand(request: RequestRecord): boolean {
    return request.url.includes(`/changes/${commandId}`);
  }
  expect(api.requests.some(checksCommand)).toBe(true);
  await waitForText(fixture, 'Please check Tuesday');
  expect(messageField(fixture).value).toBe('');
  fixture.destroy();
}

it('keeps a lost reply unknown, checks the same command and clears only after its receipt', checksLostMessage);

async function refreshesHealthyListWithoutSending(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  const field = searchField(fixture);
  field.value = 'Grace';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle(fixture);
  expect(api.requests.filter(isPost)).toHaveLength(0);
  const readsBeforeRefresh = api.requests.filter(isListRead).length;
  buttonNamed(fixture, 'Refresh').click();
  function hasRefreshed(): void {
    expect(api.requests.filter(isListRead).length).toBeGreaterThan(readsBeforeRefresh);
  }
  await vi.waitFor(hasRefreshed);
  await settle(fixture);
  expect(root(fixture).textContent).not.toContain('unavailable');
  expect(root(fixture).querySelector('.refresh-error')).toBeNull();
  expect(root(fixture).querySelectorAll('[role="status"][aria-live="polite"]')).toHaveLength(1);
  fixture.destroy();
}

it('keeps Enter in colleague search from sending and leaves a healthy refresh quiet', refreshesHealthyListWithoutSending);

async function sendsOnEnter(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  enterMessage(fixture, 'A message sent with Enter');
  await waitForEmptyDraft(fixture);
  const sentMessages = messagePosts(api);
  expect(sentMessages).toHaveLength(1);
  expect(sentMessages[0]?.body?.['text']).toBe('A message sent with Enter');
  fixture.destroy();
}

it('sends one direct message when Enter is pressed in the message field', sendsOnEnter);

async function createsTwoChats(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  enterMessage(fixture, 'First chat');
  await waitForEmptyDraft(fixture);
  await waitForText(fixture, 'First chat');
  fixture.detectChanges();
  expect(root(fixture).querySelector('.change-recipient')).not.toBeNull();
  root(fixture).querySelector<HTMLButtonElement>('.change-recipient')?.click();
  fixture.detectChanges();
  const search = searchField(fixture);
  search.value = 'Chris';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await waitForText(fixture, 'Chris Njeri');
  await chooseColleague(fixture, 'Chris Njeri');
  enterMessage(fixture, 'Second chat @agent');
  await waitForEmptyDraft(fixture);
  const creations = api.requests.filter(isCreatePost);
  const sends = messagePosts(api);
  expect(creations).toHaveLength(2);
  expect(sends.map(requestText))
    .toEqual(['First chat', 'Second chat @agent']);
  const commands = [...creations, ...sends];
  const commandIds = commands.map(requestId);
  expect(new Set(commandIds).size).toBe(4);
  assertOnlyHumanRequests(api);
  fixture.destroy();
}

it('creates two direct chats in one visit with a fresh command for each message', createsTwoChats);

it('creates group mode for several people only after the first message', createsGroupFromPeople);

async function requiresReviewBeforeSendingToMoreThanThreePeople(): Promise<void> {
  const api = createFetchFixture();
  const audience = [
    { memberId: 'bob', displayName: 'Grace Achieng' },
    { memberId: 'carol', displayName: 'Chris Njeri' },
    { memberId: 'dina', displayName: 'Dina Kamau' },
    { memberId: 'eric', displayName: 'Eric Maina' },
  ];
  api.override(function listFourColleagues(request: RequestRecord) {
    if (request.url.startsWith('/api/chat/colleagues')) {
      return reply({ rows: audience, next: null });
    }
    return undefined;
  });
  const fixture = await mount(api);
  const rootElement = root(fixture);
  const options = rootElement.querySelectorAll<HTMLButtonElement>('.colleague-option');
  for (const option of options) option.click();
  fixture.detectChanges();
  typeDraft(fixture, 'Hello all four people');
  enterMessage(fixture, 'Hello all four people');
  expect(rootElement.querySelector('.review-needed')?.textContent)
    .toContain('Review everyone who will receive this message before sending.');
  expect(api.requests.some(isCreatePost)).toBe(false);

  const dialog = rootElement.querySelector<HTMLDialogElement>('.audience-review');
  if (!dialog) throw new Error('Expected the audience review dialog');
  Object.defineProperty(dialog, 'showModal', {
    configurable: true,
    value: function showModal(this: HTMLDialogElement): void { this.setAttribute('open', ''); },
  });
  Object.defineProperty(dialog, 'close', {
    configurable: true,
    value: function close(this: HTMLDialogElement): void { this.removeAttribute('open'); },
  });
  rootElement.querySelector<HTMLButtonElement>('.review-audience')?.click();
  rootElement.querySelector<HTMLButtonElement>('.audience-back')?.click();
  enterMessage(fixture, 'Hello all four people');
  await vi.waitFor(() => expect(api.requests.some(isCreatePost)).toBe(true));
  fixture.destroy();
}

it('requires a full audience review before sending to more than three people',
  requiresReviewBeforeSendingToMoreThanThreePeople);

async function keepsPendingGroupRecoveryVisible(): Promise<void> {
  const api = createFetchFixture();
  api.override(function groupSnapshotAndLostReply(request: RequestRecord) {
    if (request.url.startsWith('/api/chat/groups?')) {
      return reply({ rows: [{ groupId: 'sales', name: 'Sales team' }], next: null });
    }
    if (request.url.endsWith('/api/chat/groups/sales')) {
      return reply({ groupId: 'sales', name: 'Sales team', position: 41,
        members: [{ memberId: 'bob', displayName: 'Grace Achieng' },
          { memberId: 'carol', displayName: 'Chris Njeri' }] });
    }
    if (request.method === 'POST' && request.url.endsWith('/messages')) {
      return reply({ status: 'unavailable' }, 503);
    }
    return undefined;
  });
  const fixture = await mount(api);
  const rootElement = root(fixture);
  const groupSelect = rootElement.querySelector<HTMLSelectElement>('#own-group');
  if (!groupSelect) throw new Error('Expected the group selector');
  groupSelect.value = 'sales';
  groupSelect.dispatchEvent(new Event('change', { bubbles: true }));
  await waitForText(fixture, 'Sales team (2 people, as of now)');
  enterMessage(fixture, 'Please keep this message');
  await waitForText(fixture, "couldn't tell whether the message was recorded");
  const changeGroup = rootElement.querySelector<HTMLButtonElement>('.snapshot-title');
  expect(changeGroup?.disabled).toBe(true);
  changeGroup?.click();
  fixture.detectChanges();
  expect(rootElement.querySelector('.composer-dock')).not.toBeNull();
  expect(buttonNamed(fixture, 'Check status').disabled).toBe(false);
  expect(rootElement.textContent).toContain('Sales team (2 people, as of now)');
  fixture.destroy();
}

it('keeps a lost group message recoverable while its reviewed recipients are locked',
  keepsPendingGroupRecoveryVisible);

async function createsGroupFromPeople(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  const options = root(fixture).querySelectorAll<HTMLButtonElement>('.colleague-option');
  options[0]?.click();
  options[1]?.click();
  fixture.detectChanges();
  expect(api.requests.some(isCreatePost)).toBe(false);
  enterMessage(fixture, 'Hello everyone');
  function groupWasCreated(): void {
    const create = api.requests.find(isCreatePost);
    expect(create?.body?.['mode']).toBe('group');
  }
  await vi.waitFor(groupWasCreated);
  const create = api.requests.find(isCreatePost);
  expect(create?.body).toMatchObject({ mode: 'group', participantIds: ['alice', 'bob', 'carol'] });
  expect(create?.body?.['colleagueId']).toBeUndefined();
  fixture.destroy();
}

function searchFor(fixture: ComponentFixture<DirectChat>, query: string): void {
  const field = root(fixture).querySelector<HTMLInputElement>('#colleague-search');
  if (!field) throw new Error('Expected colleague search');
  field.value = query;
  field.dispatchEvent(new Event('input'));
  fixture.detectChanges();
}

async function failedSearchIsVisible(status: number): Promise<void> {
  const fixture = await mount();
  function refuseSearch(): Promise<Response> {
    return Promise.resolve(new Response(null, { status }));
  }
  vi.stubGlobal('fetch', vi.fn(refuseSearch));
  searchFor(fixture, 'gr');
  await settle(fixture);
  const panel = root(fixture).querySelector('.draft');
  if (status === 403) {
    expect(root(fixture).textContent).toContain('You no longer have access');
  } else {
    expect(panel?.textContent).toContain('Could not search colleagues. Try again.');
  }
  expect(root(fixture).textContent).not.toContain('No colleagues match');
  expect(root(fixture).querySelectorAll('.colleague-option')).toHaveLength(0);
  fixture.destroy();
}

async function showsUnavailableSearch(): Promise<void> {
  await failedSearchIsVisible(503);
}
it('shows a visible search failure after a 503', showsUnavailableSearch);

async function showsRefusedSearch(): Promise<void> {
  await failedSearchIsVisible(403);
}
it('shows a visible search failure after a refused read', showsRefusedSearch);

async function ignoresOlderSearchReply(): Promise<void> {
  const fixture = await mount();
  let releaseOlder: ((response: Response) => void) | undefined;
  function holdOlder(resolve: (response: Response) => void): void {
    releaseOlder = resolve;
  }
  const olderReply = new Promise<Response>(holdOlder);
  function searchReply(input: string): Promise<Response> {
    if (input.includes('q=g&')) return olderReply;
    const data = { rows: [{ memberId: 'grace', displayName: 'Grace Achieng' }], next: null };
    return Promise.resolve(new Response(JSON.stringify(data)));
  }
  vi.stubGlobal('fetch', vi.fn(searchReply));
  searchFor(fixture, 'g');
  searchFor(fixture, 'gr');
  function newerReplyIsShown(): void {
    fixture.detectChanges();
    expect(root(fixture).querySelectorAll('.colleague-option')).toHaveLength(1);
  }
  await vi.waitFor(newerReplyIsShown);
  if (!releaseOlder) throw new Error('Expected the older request');
  releaseOlder(reply({ rows: colleagues, next: null }));
  function nextTask(resolve: () => void): void {
    setTimeout(resolve, 0);
  }
  await new Promise<void>(nextTask);
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root(fixture).querySelectorAll('.colleague-option')).toHaveLength(1);
  expect(root(fixture).textContent).not.toContain('Chris Njeri');
  fixture.destroy();
}
it('ignores an older search reply that arrives after the newer reply', ignoresOlderSearchReply);

function messagePosts(api: ReturnType<typeof createFetchFixture>): RequestRecord[] {
  function isMessagePost(request: RequestRecord): boolean {
    return request.method === 'POST' && request.url.endsWith('/messages');
  }
  return api.requests.filter(isMessagePost);
}

async function openExisting(fixture: ComponentFixture<DirectChat>): Promise<void> {
  root(fixture).querySelector<HTMLButtonElement>('.conversation-row')?.click();
  await waitForText(fixture, 'Is the Tuesday slot still open?');
}

async function keepsFirstSendAndEdits(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Chris Njeri');
  const held = deferredReply();
  function holdFirstSend(request: RequestRecord): Promise<Response> | undefined {
    if (request.method === 'POST' && request.url.endsWith('/messages')) return held.promise;
    return undefined;
  }
  api.override(holdFirstSend);
  enterMessage(fixture, 'First draft');
  function firstPostStarted(): void {
    fixture.detectChanges();
    expect(messagePosts(api)).toHaveLength(1);
  }
  await vi.waitFor(firstPostStarted);
  expect(messageField(fixture).readOnly).toBe(true);
  root(fixture).querySelector<HTMLButtonElement>('.conversation-row')?.click();
  fixture.detectChanges();
  expect(root(fixture).querySelector('.recipient-card')?.textContent).toContain('Chris Njeri');
  const newChat = root(fixture).querySelector<HTMLAnchorElement>('a[href="/workspace/direct"]');
  const navigation = new MouseEvent('click', { bubbles: true, cancelable: true });
  newChat?.dispatchEvent(navigation);
  expect(navigation.defaultPrevented).toBe(true);
  expect(root(fixture).querySelector('.conversation-row')?.getAttribute('aria-disabled')).toBe('true');
  // Dispatch directly too: the parent must refuse a second submit even without the child guard.
  const composer = fixture.debugElement.query(By.directive(ChatComposer));
  composer.triggerEventHandler('submitted', 'First draft');
  expect(messagePosts(api)).toHaveLength(1);
  typeDraft(fixture, 'An edit that arrived before the receipt');
  held.release(reply({ status: 'appended', sequence: 2 }));
  await settle(fixture);
  expect(messageField(fixture).value).toBe('An edit that arrived before the receipt');
  fixture.destroy();
}

it('keeps create and first send locked as one change and preserves an edit in the gap', keepsFirstSendAndEdits);

async function retriesApplyingPermissions(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  let reads = 0;
  let posts = 0;
  function permissionsApplying(request: RequestRecord): Response | undefined {
    if (!request.url.includes('/messages')) return undefined;
    if (request.method === 'GET' && ++reads === 1) return reply({ status: 'access_applying' }, 425);
    if (request.method === 'POST' && ++posts === 1) return reply({ status: 'access_applying' }, 425);
    return undefined;
  }
  api.override(permissionsApplying);
  enterMessage(fixture, 'Wait for permissions');
  await waitForText(fixture, 'Starting the conversation');
  expect(messageField(fixture).value).toBe('Wait for permissions');
  expect(messageField(fixture).readOnly).toBe(true);
  function confirmed(): void {
    fixture.detectChanges();
    expect(messageField(fixture).value).toBe('');
  }
  await vi.waitFor(confirmed, { timeout: 4000 });
  expect(posts).toBe(2);
  const attempts = messagePosts(api);
  expect(attempts[0]?.body).toEqual(attempts[1]?.body);
  expect(root(fixture).textContent).not.toContain('no longer have access');
  fixture.destroy();
}

it('keeps the draft through access applying and retries the first read and post', retriesApplyingPermissions);

async function boundsPermissionRetries(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  function keepApplying(request: RequestRecord): Response | undefined {
    if (request.url.includes('/messages')) return reply({ status: 'access_applying' }, 425);
    return undefined;
  }
  api.override(keepApplying);
  vi.useFakeTimers();
  enterMessage(fixture, 'Keep this first message');
  await vi.advanceTimersByTimeAsync(12_000);
  fixture.detectChanges();
  expect(root(fixture).textContent).toContain('Permissions are still being applied');
  expect(messageField(fixture).value).toBe('Keep this first message');
  expect(messageField(fixture).readOnly).toBe(true);
  const count = api.requests.length;
  await vi.advanceTimersByTimeAsync(12_000);
  expect(api.requests).toHaveLength(count);
  vi.useRealTimers();
  fixture.destroy();
}

it('bounds access applying retries and keeps a retryable first message', boundsPermissionRetries);

async function retriesMissingCreate(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  let loseCreate = true;
  function missingCreate(request: RequestRecord): Response | undefined {
    if (request.url === '/api/conversations' && request.method === 'POST' && loseCreate) {
      loseCreate = false;
      throw new TypeError('Request did not reach the server');
    }
    if (request.url.includes('/changes/')) return reply({ status: 'refused' }, 403);
    return undefined;
  }
  api.override(missingCreate);
  enterMessage(fixture, 'Please keep this');
  await waitForText(fixture, "couldn't tell whether the conversation started");
  buttonNamed(fixture, 'Check status').click();
  await waitForText(fixture, 'The chat was not created');
  expect(messageField(fixture).value).toBe('Please keep this');
  expect(root(fixture).textContent).not.toContain('access changed');
  buttonNamed(fixture, 'Try again').click();
  await settle(fixture);
  function isCreation(request: RequestRecord): boolean {
    return request.url === '/api/conversations' && request.method === 'POST';
  }
  const creations = api.requests.filter(isCreation);
  expect(creations).toHaveLength(2);
  expect(creations[0]?.body).toEqual(creations[1]?.body);
  fixture.destroy();
}

it('says a lost create was not created on a 403 check and retries the same ids', retriesMissingCreate);

async function retriesMissingMessage(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  let loseSend = true;
  function missingMessage(request: RequestRecord): Response | undefined {
    if (request.method === 'POST' && request.url.endsWith('/messages') && loseSend) {
      loseSend = false;
      return reply({ status: 'unavailable' }, 503);
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return undefined;
  }
  api.override(missingMessage);
  enterMessage(fixture, 'Not received yet');
  await waitForText(fixture, "couldn't tell whether the message was recorded");
  buttonNamed(fixture, 'Check status').click();
  await waitForText(fixture, 'No record of this message yet. It may still arrive.');
  expect(messageField(fixture).value).toBe('Not received yet');
  buttonNamed(fixture, 'Send again').click();
  await settle(fixture);
  const sends = messagePosts(api);
  expect(sends).toHaveLength(2);
  expect(sends[0]?.body).toEqual(sends[1]?.body);
  fixture.destroy();
}

it('offers a same-command resend after a 503 and a missing message status', retriesMissingMessage);

async function keepsRefusedDraft(status: number): Promise<void> {
    const api = createFetchFixture();
    const fixture = await mount(api);
    await openExisting(fixture);
    function refuseMessage(request: RequestRecord): Response | undefined {
      if (request.method === 'POST') return reply({ status: 'refused' }, status);
      return undefined;
    }
    api.override(refuseMessage);
    enterMessage(fixture, 'A private draft');
    await settle(fixture);
    expect(messageField(fixture).value).toBe('A private draft');
    const failure = root(fixture).querySelector('.send-feedback');
    const failureText = failure?.textContent;
    expect(failureText).toBeTruthy();
    buttonNamed(fixture, 'Refresh').click();
    await settle(fixture);
    expect(root(fixture).querySelector('.send-feedback')?.textContent).toBe(failureText);
    typeDraft(fixture, 'Corrected private draft');
    expect(root(fixture).querySelector('.send-feedback')?.textContent).not.toContain(failureText);
    fixture.destroy();
  }

it.each([400, 409])('keeps typed text after a %i send and keeps its failure through refresh',
  keepsRefusedDraft);

async function purgesProtectedContentAfterRefusedGroupSend(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  const groupRow = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>('.conversation-row'))
    .find((row) => row.textContent?.includes('Chris Njeri'));
  groupRow?.click();
  await settle(fixture);
  typeDraft(fixture, 'Protected group draft');
  function refusePost(request: RequestRecord): Response | undefined {
    if (request.method === 'POST') return reply({ status: 'refused' }, 403);
    return undefined;
  }
  api.override(refusePost);
  enterMessage(fixture, 'Protected group draft');
  await settle(fixture);
  expect(root(fixture).querySelector('h1')?.textContent).toContain('Unavailable');
  expect(root(fixture).textContent).not.toContain('Hello everyone');
  expect(root(fixture).textContent).not.toContain('Chris Njeri');
  expect(root(fixture).querySelector('oc-chat-composer')).toBeNull();
  fixture.destroy();
}

it('purges protected content after a refused group message post',
  purgesProtectedContentAfterRefusedGroupSend);

async function retainsConversationNames(): Promise<void> {
  const fixture = await mount();
  const field = searchField(fixture);
  field.value = 'Chris';
  field.dispatchEvent(new Event('input'));
  await settle(fixture);
  expect(root(fixture).querySelector('.conversation-row')?.textContent).toContain('Grace Achieng');
  fixture.destroy();
}

it('keeps conversation names when a different colleague is searched', retainsConversationNames);

async function ignoresLateHistory(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  const held = deferredReply();
  function holdHistory(request: RequestRecord): Promise<Response> | undefined {
    if (request.method === 'GET' && request.url.includes('/existing/messages')) return held.promise;
    return undefined;
  }
  api.override(holdHistory);
  root(fixture).querySelector<HTMLButtonElement>('.conversation-row')?.click();
  fixture.detectChanges();
  root(fixture).querySelector<HTMLButtonElement>('.change-recipient')?.click();
  fixture.detectChanges();
  await chooseColleague(fixture, 'Chris Njeri');
  held.release(reply({ rows: [eventRow(1, 'bob', 'Grace private history')], position: 1,
    generation: 1, computerState: 'not_applicable' }));
  await settle(fixture);
  expect(root(fixture).textContent).not.toContain('Grace private history');
  expect(api.sockets).toHaveLength(0);
  fixture.destroy();
}

it('does not paint late history under a new recipient', ignoresLateHistory);

async function distinguishesHistoryStates(): Promise<void> {
    const api = createFetchFixture();
    const fixture = await mount(api);
    const held = deferredReply();
    function holdHistory(request: RequestRecord): Promise<Response> | undefined {
      if (request.url.includes('/messages')) return held.promise;
      return undefined;
    }
    api.override(holdHistory);
    root(fixture).querySelector<HTMLButtonElement>('.conversation-row')?.click();
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain('Loading messages');
    expect(root(fixture).textContent).not.toContain('No messages yet');
    held.release(reply({}, 503));
    await settle(fixture);
    expect(root(fixture).textContent).toContain('Messages could not be loaded');
    expect(root(fixture).textContent).not.toContain('No messages yet');
    fixture.destroy();
  }

it('shows a loading history rather than an empty transcript and a failure rather than no messages',
  distinguishesHistoryStates);

async function keepsRefreshFocus(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  function unavailableList(request: RequestRecord): Response | undefined {
    if (request.url === '/api/conversations') return reply({}, 503);
    return undefined;
  }
  api.override(unavailableList);
  buttonNamed(fixture, 'Refresh').click();
  await settle(fixture);
  const refresh = root(fixture).querySelector<HTMLButtonElement>('.refresh-error button');
  if (!refresh) throw new Error('Expected refresh banner');
  const held = deferredReply();
  function holdList(request: RequestRecord): Promise<Response> | undefined {
    if (request.url === '/api/conversations') return held.promise;
    return undefined;
  }
  api.override(holdList);
  refresh.focus();
  refresh.click();
  fixture.detectChanges();
  expect(document.activeElement).toBe(refresh);
  expect(refresh.getAttribute('aria-disabled')).toBe('true');
  held.release(reply({}, 503));
  await settle(fixture);
  expect(document.activeElement).toBe(refresh);
  fixture.destroy();
}

it('keeps refresh-banner focus until the result is known', keepsRefreshFocus);

async function keepsFirstRetryFocus(): Promise<void> {
  const api = createFetchFixture();
  function failList(request: RequestRecord): Response | undefined {
    if (request.url === '/api/conversations') return reply({}, 503);
    return undefined;
  }
  api.override(failList);
  const fixture = await mountWithoutReady(api);
  await waitForText(fixture, 'Try again');
  expect(root(fixture).textContent).not.toContain('No direct conversations yet');
  const retry = buttonNamed(fixture, 'Try again');
  const held = deferredReply();
  function holdContext(request: RequestRecord): Promise<Response> | undefined {
    if (request.url === '/api/chat') return held.promise;
    return undefined;
  }
  api.override(holdContext);
  retry.focus();
  retry.click();
  fixture.detectChanges();
  expect(document.activeElement).toBe(retry);
  expect(retry.getAttribute('aria-disabled')).toBe('true');
  held.release(reply({}, 503));
  await settle(fixture);
  expect(document.activeElement).toBe(retry);
  fixture.destroy();
}

it('keeps first-load retry focus and avoids false empty-list messages', keepsFirstRetryFocus);

async function showsUnavailableForMissingRequestedConversation(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mountWithoutReady(api, 'removed-group');
  await waitForText(fixture, 'Conversation not found or unavailable');
  expect(root(fixture).querySelector('h1')?.textContent).toContain('Unavailable');
  expect(root(fixture).textContent).not.toContain('You no longer have access');
  expect(root(fixture).textContent).not.toContain('Loading direct conversations');
  const availableConversation = root(fixture).querySelector<HTMLButtonElement>(
    '.rail .conversation-row',
  );
  expect(availableConversation?.textContent).toContain('Grace Achieng');
  expect(availableConversation).not.toBeNull();
  expect(root(fixture).querySelector('textarea')).toBeNull();
  expect(api.sockets).toHaveLength(0);

  availableConversation?.click();
  await waitForText(fixture, 'Is the Tuesday slot still open?');
  expect(root(fixture).textContent).not.toContain('Conversation not found or unavailable');
  expect(root(fixture).querySelector('textarea')).not.toBeNull();
  fixture.destroy();
}

it('shows an unavailable state for a missing requested conversation',
  showsUnavailableForMissingRequestedConversation);

it('opens an archived group missing from the first direct list page', async () => {
  const api = createFetchFixture();
  api.addGroupConversation();
  function archivedGroup(request: RequestRecord): Response | undefined {
    const url = new URL(request.url, location.origin);
    if (url.pathname !== '/api/conversations' || request.method !== 'GET') return undefined;
    if (url.searchParams.get('section') === 'archived') {
      return reply({ rows: [{ conversationId: 'group-chat', mode: 'group',
        createdAt: '2026-10-06T09:00:00Z', participantIds: ['alice', 'bob', 'carol'],
        title: 'Planning next week' }], nextCursor: null });
    }
    return reply({ rows: [], nextCursor: null });
  }
  api.override(archivedGroup);
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  expect(root(fixture).querySelector('h1')?.textContent).not.toContain('Unavailable');
  expect(root(fixture).textContent).not.toContain('No direct conversations yet');
  fixture.destroy();
});

it('does not call an unfinished direct list empty', async () => {
  const api = createFetchFixture();
  function unfinished(request: RequestRecord): Response | undefined {
    if (request.url === '/api/conversations') {
      return reply({ rows: [], nextCursor: 'next' });
    }
    return undefined;
  }
  api.override(unfinished);
  const fixture = await mountWithoutReady(api);
  expect(root(fixture).textContent).not.toContain('No direct conversations yet');
  fixture.destroy();
});

it('keeps listed chats and offers retry when resume lookup is unavailable', async () => {
  const api = createFetchFixture();
  function unavailableLookup(request: RequestRecord): Response | undefined {
    if (request.url.startsWith('/api/conversations?')) return reply({}, 503);
    return undefined;
  }
  api.override(unavailableLookup);
  const fixture = await mountWithoutReady(api, 'older-chat');
  await waitForText(fixture, 'Try again');
  expect(root(fixture).textContent).toContain('Grace Achieng');
  expect(root(fixture).textContent).toContain('Try again');
  expect(root(fixture).textContent).not.toContain('Conversation not found or unavailable');
  fixture.destroy();
});

it('opens a saved chat after one list change during lookup', async () => {
  const api = createFetchFixture();
  let lookupCount = 0;
  function changedThenFound(request: RequestRecord): Response | undefined {
    if (!request.url.startsWith('/api/conversations?')) return undefined;
    lookupCount += 1;
    if (lookupCount === 1) return reply({ status: 'list_changed' }, 409);
    return reply({ rows: [conversation('older-chat', 'bob')], nextCursor: null });
  }
  api.override(changedThenFound);

  const fixture = await mountWithoutReady(api, 'older-chat');
  await vi.waitFor(() => expect(lookupCount).toBe(2));
  fixture.detectChanges();
  expect(fixture.componentInstance['selectedConversationId']()).toBe('older-chat');
  expect(root(fixture).querySelector('textarea')).not.toBeNull();
  expect(lookupCount).toBe(2);
  fixture.destroy();
});

it('offers Retry after two list changes during saved-chat lookup', async () => {
  const api = createFetchFixture();
  let lookupCount = 0;
  function changedLookup(request: RequestRecord): Response | undefined {
    if (!request.url.startsWith('/api/conversations?')) return undefined;
    lookupCount += 1;
    return reply({ status: 'list_changed' }, 409);
  }
  api.override(changedLookup);

  const fixture = await mountWithoutReady(api, 'older-chat');
  await vi.waitFor(() => expect(lookupCount).toBe(2));
  fixture.detectChanges();
  expect(lookupCount).toBe(2);
  expect(root(fixture).textContent).toContain('Conversation list changed again');
  expect(root(fixture).textContent).not.toContain('Direct conversations are unavailable right now');
  expect(buttonNamed(fixture, 'Try again')).not.toBeNull();
  fixture.destroy();
});

it('ignores a saved-chat lookup reply after the screen is destroyed', async () => {
  const api = createFetchFixture();
  const fixture = await mount(api);
  const held = deferredReply();
  function holdLookup(request: RequestRecord): Promise<Response> | undefined {
    if (request.url.startsWith('/api/conversations?')) return held.promise;
    return undefined;
  }
  api.override(holdLookup);
  history.replaceState({}, '', '/workspace/direct?conversation=older-chat');
  buttonNamed(fixture, 'Refresh').click();
  await vi.waitFor(() => {
    expect(api.requests.some(request => request.url.startsWith('/api/conversations?'))).toBe(true);
  });

  const socketCount = api.sockets.length;
  fixture.destroy();
  held.release(reply({ rows: [conversation('older-chat', 'bob')], nextCursor: null }));
  await Promise.resolve();
  await Promise.resolve();

  expect(api.requests.some(request => request.url.includes('/older-chat/messages'))).toBe(false);
  expect(api.sockets).toHaveLength(socketCount);
});

async function clearsAfterRealRefusal(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  typeDraft(fixture, 'Private text');
  const held = deferredReply();
  function holdList(request: RequestRecord): Promise<Response> | undefined {
    if (request.url === '/api/conversations') return held.promise;
    return undefined;
  }
  api.override(holdList);
  buttonNamed(fixture, 'Refresh').click();
  await Promise.resolve();
  const socket = api.sockets.at(-1);
  const refused = { version: 1, topic: 'conversation', type: 'refused',
    conversationId: 'existing', position: 2, generation: 1 };
  socket?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(refused) }));
  fixture.detectChanges();
  held.release(reply({ rows: [conversation('existing', 'bob')] }));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('You no longer have access');
  expect(root(fixture).textContent).not.toContain('Grace Achieng');
  expect(root(fixture).querySelector('textarea')).toBeNull();
  expect(root(fixture).querySelectorAll('article.message, .conversation-row')).toHaveLength(0);
  expect(api.closedSockets).toContain(socket);
  fixture.destroy();
}

it('clears protected data and ignores a held refresh after real access loss', clearsAfterRealRefusal);

it.each(['direct', 'group'])(
  'clears an open %s chat on a bare policy close without reconnecting', async mode => {
    const api = createFetchFixture();
    if (mode === 'group') {
      function groupList(request: RequestRecord): Response | undefined {
        if (request.url !== '/api/conversations' || request.method !== 'GET') return undefined;
        return reply({ rows: [{ ...conversation('existing', 'bob'), mode: 'group',
          participantIds: ['alice', 'bob', 'carol'], title: 'Private planning' }] });
      }
      api.override(groupList);
    }
    const fixture = await mount(api);
    await openExisting(fixture);
    typeDraft(fixture, 'Private draft');
    const socket = api.sockets.at(-1);
    const socketCount = api.sockets.length;
    expect(root(fixture).textContent).toContain('Is the Tuesday slot still open?');
    socket?.onclose?.(new CloseEvent('close', { code: 1008 }));
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain('You no longer have access');
    await settle(fixture);

    expect(root(fixture).textContent).toContain('You no longer have access');
    expect(root(fixture).textContent).not.toContain('Is the Tuesday slot still open?');
    expect(root(fixture).textContent).not.toContain('Grace Achieng');
    expect(root(fixture).textContent).not.toContain('Private draft');
    expect(root(fixture).querySelector('textarea')).toBeNull();
    await new Promise<void>(resolve => setTimeout(resolve, 550));
    expect(api.sockets).toHaveLength(socketCount);
    fixture.destroy();
  },
);

async function purgesSocketHistoryAndIgnoresLatePrivateEvents(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected a conversation socket handler');
  const receive = socket.onmessage;
  const privateEvent = {
    version: 1, topic: 'conversation', type: 'event', conversationId: 'existing',
    position: 3, generation: 1, row: eventRow(3, 'bob', 'Private socket text'),
  };
  receive(new MessageEvent('message', { data: JSON.stringify(privateEvent) }));
  await waitForText(fixture, 'Private socket text');

  const refused = { version: 1, topic: 'conversation', type: 'refused',
    conversationId: 'existing', position: 3, generation: 1 };
  receive(new MessageEvent('message', { data: JSON.stringify(refused) }));
  await settle(fixture);
  const socketService = fixture.debugElement.injector.get(WebSocketService);
  expect(root(fixture).textContent).toContain('You no longer have access');
  expect(root(fixture).textContent).not.toContain('Private socket text');
  expect(socketService.messages()).toEqual([]);
  expect(socketService.lastMessage()).toBeUndefined();

  const lateEvent = {
    ...privateEvent, position: 4, row: eventRow(4, 'bob', 'Late private socket text'),
  };
  receive(new MessageEvent('message', { data: JSON.stringify(lateEvent) }));
  fixture.detectChanges();
  expect(root(fixture).textContent).not.toContain('Late private socket text');
  expect(socketService.messages()).toEqual([]);
  expect(socketService.lastMessage()).toBeUndefined();
  fixture.destroy();
}

it('purges socket history and ignores private events after access loss',
  purgesSocketHistoryAndIgnoresLatePrivateEvents);

async function focusesUnavailableNoticeAfterPhoneMenuRevocation(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  const dialog = root(fixture).querySelector<HTMLDialogElement>('oc-navigation-menu dialog');
  if (!dialog) throw new Error('Expected the phone navigation dialog');
  const navigationDialog = dialog;
  function showNavigation(): void {
    navigationDialog.setAttribute('open', '');
  }
  function closeNavigation(): void {
    navigationDialog.removeAttribute('open');
  }
  Object.defineProperty(dialog, 'showModal', { configurable: true, value: showNavigation });
  Object.defineProperty(dialog, 'close', { configurable: true, value: closeNavigation });
  const opener = root(fixture).querySelector<HTMLButtonElement>('.navigation-toggle');
  opener?.click();
  await settle(fixture);
  expect(root(fixture).querySelector('oc-navigation-menu dialog')?.hasAttribute('open')).toBe(true);
  const socket = api.sockets.at(-1);
  const refused = { version: 1, topic: 'conversation', type: 'refused',
    conversationId: 'existing', position: 2, generation: 1 };
  socket?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(refused) }));
  await settle(fixture);
  await settleAnimationFrames();
  const unavailableHeading = root(fixture).querySelector('h1');
  expect(root(fixture).querySelector('oc-navigation-menu dialog')?.hasAttribute('open')).toBe(false);
  expect(document.activeElement).toBe(unavailableHeading);
  fixture.destroy();
}

it('focuses the unavailable notice after phone-menu revocation',
  focusesUnavailableNoticeAfterPhoneMenuRevocation);

async function restoresSearchFocus(): Promise<void> {
  const fixture = await mount();
  await chooseColleague(fixture, 'Grace Achieng');
  root(fixture).querySelector<HTMLButtonElement>('.change-recipient')?.click();
  fixture.detectChanges();
  function searchHasFocus(): void {
    expect(document.activeElement).toBe(searchField(fixture));
  }
  await vi.waitFor(searchHasFocus);
  fixture.destroy();
}

it('returns focus to colleague search when the selected person is changed', restoresSearchFocus);

async function announcesMessageReceipts(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  const socket = api.sockets.at(-1);
  const incoming = { version: 1, topic: 'conversation', type: 'event', conversationId: 'existing',
    position: 3, generation: 1, row: eventRow(3, 'bob', 'New reply') };
  socket?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(incoming) }));
  fixture.detectChanges();
  expect(root(fixture).querySelector('[role="status"]')?.textContent)
    .toContain('New message from Grace Achieng');
  function failHistory(request: RequestRecord): Response | undefined {
    if (request.method === 'GET' && request.url.includes('/messages')) return reply({}, 503);
    return undefined;
  }
  api.override(failHistory);
  enterMessage(fixture, 'Confirmed message');
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Saved.');
  expect(root(fixture).querySelector('[role="status"]')?.textContent).toContain('Saved.');
  expect(messageField(fixture).value).toBe('');
  fixture.destroy();
}

it('announces received messages and preserves the recorded receipt when history fails', announcesMessageReceipts);

async function opensGroupTranscriptWithRecordedAuthors(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  const groupRow = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>('.conversation-row'))
    .find((row) => row.textContent?.includes('Chris Njeri'));
  expect(groupRow).toBeDefined();
  groupRow?.click();
  await settle(fixture);
  const screen = root(fixture);
  expect(screen.textContent).toContain('Hello everyone');
  expect(screen.textContent).toContain('Chris Njeri');
  expect(screen.textContent).toContain('@agent is just text');
  expect(screen.querySelector('[aria-label="Stop"]')).toBeNull();
  expect(screen.textContent).not.toContain('Delivered');
  enterMessage(fixture, '@agent stays text');
  messageField(fixture).dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true,
  }));
  await settle(fixture);
  const groupSends = api.requests.filter((request) => request.method === 'POST'
    && request.url.endsWith('/messages'));
  expect(groupSends).toHaveLength(1);
  expect(typeof groupSends[0]?.body?.['id']).toBe('string');
  expect(groupSends[0]?.body?.['text']).toBe('@agent stays text');
  expect(root(fixture).textContent).toContain('Saved');
  fixture.destroy();
}

it('opens group history with each stored human author and no assistant controls',
  opensGroupTranscriptWithRecordedAuthors);

async function openParticipantScreen(fixture: ComponentFixture<DirectChat>): Promise<void> {
  const groupRow = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>('.conversation-row'))
    .find((row) => row.textContent?.includes('Chris Njeri'));
  if (!groupRow) throw new Error('Expected a group conversation row');
  groupRow.click();
  await settle(fixture);
  buttonNamed(fixture, 'Participants').click();
  await settle(fixture);
}

async function opensParticipantPickerWithCreatorLockedAndStalePeopleVisible(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const screen = root(fixture);
  expect(screen.textContent).toContain('Creator · cannot leave');
  expect(screen.textContent).toContain('Removed from company');
  expect(screen.textContent).toContain('Peter Otieno');
  const creator = Array.from(screen.querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Alex Kim'));
  expect(creator?.querySelector('button')).toBeNull();
  expect(screen.querySelector('.participant-leave')).toBeNull();
  const opener = buttonNamed(fixture, 'Participants');
  const heading = root(fixture).querySelector('#participantHeading');
  await vi.waitFor(headingHasFocus.bind(null, heading));
  buttonNamed(fixture, '‹ Back to conversation').click();
  await settle(fixture);
  await vi.waitFor(openerHasFocus.bind(null, opener));
  fixture.destroy();
}

it('locks the creator and keeps a stale participant visible',
  opensParticipantPickerWithCreatorLockedAndStalePeopleVisible);

async function keepsRemovedMemberIdsOutOfClosedParticipantPanel(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  function closedGroupHistory(request: RequestRecord): Response | undefined {
    const path = new URL(request.url, location.origin).pathname;
    if (path !== '/api/conversations/group-chat/messages' || request.method !== 'GET') {
      return undefined;
    }
    const closed = { id: 'closed-group', position: 2, type: 'conversation.closed',
      time: '2026-10-06T09:00:00Z',
      data: { conversationId: 'group-chat', closedBy: 'alice' } };
    return reply({ rows: [eventRow(1, 'bob', 'Hello everyone'), closed],
      position: 2, generation: 1, computerState: 'not_applicable' });
  }
  api.override(closedGroupHistory);
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const panel = root(fixture).querySelector('.participant-panel');
  expect(panel?.textContent).toContain('Former colleague');
  expect(panel?.textContent).toContain('Participants cannot be changed.');
  expect(panel?.textContent).not.toContain('stale');
  expect(panel?.querySelector('.participant-search')).toBeNull();
  expect(panel?.querySelector('.participant-action')).toBeNull();
  expect(panel?.querySelector('.participant-leave')).toBeNull();
  expect(root(fixture).textContent).toContain('This conversation is closed.');
  fixture.destroy();
}

it('keeps removed member ids out of a closed group participant panel',
  keepsRemovedMemberIdsOutOfClosedParticipantPanel);

function headingHasFocus(heading: Element | null): void {
  expect(document.activeElement).toBe(heading);
}

function openerHasFocus(opener: HTMLButtonElement): void {
  expect(document.activeElement).toBe(opener);
}

async function purgesViewAfterOwnLeave(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversationForParticipant();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  buttonNamed(fixture, 'Leave conversation').click();
  await settle(fixture);
  expect(root(fixture).querySelector('h1')?.textContent).toContain('Unavailable');
  expect(root(fixture).textContent).not.toContain('Hello everyone');
  expect(root(fixture).textContent).not.toContain('Grace Achieng');
  expect(root(fixture).querySelector('oc-chat-composer')).toBeNull();
  expect(api.requests.some((request) => request.method === 'POST'
    && request.body?.['action'] === 'leave')).toBe(true);
  fixture.destroy();
}

it('purges the transcript and draft after a participant leaves', purgesViewAfterOwnLeave);

async function showsApplyingParticipantStatus(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  let statusReads = 0;
  function participantStillApplying(request: RequestRecord): Response | undefined {
    if (request.url.includes('/changes/')) {
      statusReads += 1;
      const commandId = request.url.split('/').at(-1);
      return reply({ status: 'appended', conversationId: 'group-chat', commandId,
        type: 'participant.removed', sequence: 5,
        projection: { content: 'current', iam: statusReads === 1 ? 'applying' : 'current' } });
    }
    return undefined;
  }
  api.override(participantStillApplying);
  const grace = Array.from(root(fixture).querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  grace?.querySelector<HTMLButtonElement>('button')?.click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Change is applying.');
  expect(buttonNamed(fixture, 'Check status').disabled).toBe(false);
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Participant change confirmed.');
  fixture.destroy();
}

it('shows an applying participant change separately from an unknown reply',
  showsApplyingParticipantStatus);

async function showsColleagueWhoWentStaleAsRemoved(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function refuseStaleAdd(request: RequestRecord): Response | undefined {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      return reply({ status: 'refused' }, 403);
    }
    return undefined;
  }
  api.override(refuseStaleAdd);
  const add = Array.from(root(fixture).querySelectorAll('.eligible-list li'))
    .find((row) => row.textContent?.includes('Peter Otieno'));
  add?.querySelector<HTMLButtonElement>('button')?.click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Peter Otieno is removed');
  expect(root(fixture).querySelector('h1')?.textContent).not.toContain('Unavailable');
  fixture.destroy();
}

it('shows a colleague who went stale as removed without clearing the viewer',
  showsColleagueWhoWentStaleAsRemoved);

async function checksLostParticipantReplyWithoutResending(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = Array.from(root(fixture).querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  const remove = grace?.querySelector<HTMLButtonElement>('button');
  remove?.click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('The reply was lost');
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  const posts = api.requests.filter((request) => request.url.endsWith('/participants')
    && request.method === 'POST');
  const statusReads = api.requests.filter((request) => request.url.includes('/changes/'));
  expect(posts).toHaveLength(1);
  expect(statusReads).toHaveLength(1);
  expect(statusReads[0]?.url).toContain(posts[0]?.body?.['id']);
  expect(root(fixture).textContent).toContain('result is still unknown');
  fixture.destroy();
}

it('checks a lost participant reply by its original command id without resending',
  checksLostParticipantReplyWithoutResending);

async function keepsAnUnknownParticipantCommandWithItsConversation(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = Array.from(root(fixture).querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  grace?.querySelector<HTMLButtonElement>('button')?.click();
  await settle(fixture);
  const commandId = String(api.requests.find((request) =>
    request.url.endsWith('/participants') && request.method === 'POST')?.body?.['id']);
  buttonNamed(fixture, '‹ Back to conversation').click();
  await settle(fixture);
  const otherConversation = Array.from(root(fixture).querySelectorAll('.conversation-row'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  otherConversation?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Hello everyone');
  buttonNamed(fixture, 'Participants').click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Check the original change status');
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  expect(api.requests.filter((request) => request.url.endsWith('/participants')
    && request.method === 'POST')).toHaveLength(1);
  expect(api.requests.some((request) => request.url.endsWith(`/changes/${commandId}`))).toBe(true);
  fixture.destroy();
}

it('keeps an unknown participant command with its conversation',
  keepsAnUnknownParticipantCommandWithItsConversation);

async function keepsUnknownParticipantCommandAfterWorkspaceNavigation(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = Array.from(root(fixture).querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  grace?.querySelector<HTMLButtonElement>('button')?.click();
  await settle(fixture);
  const commandId = String(api.requests.find((request) =>
    request.url.endsWith('/participants') && request.method === 'POST')?.body?.['id']);

  const workspaceLink = root(fixture).querySelector<HTMLAnchorElement>(
    '.back-link[href="/workspace"]');
  const navigation = new MouseEvent('click', { bubbles: true, cancelable: true });
  workspaceLink?.dispatchEvent(navigation);
  expect(navigation.defaultPrevented).toBe(true);

  buttonNamed(fixture, '‹ Back to conversation').click();
  buttonNamed(fixture, 'Participants').click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Check the original change status');
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  expect(api.requests.filter((request) => request.url.endsWith('/participants')
    && request.method === 'POST')).toHaveLength(1);
  expect(api.requests.some((request) => request.url.endsWith(`/changes/${commandId}`))).toBe(true);
  fixture.destroy();
}

it('keeps an unknown participant command when a workspace link is clicked',
  keepsUnknownParticipantCommandAfterWorkspaceNavigation);

async function replacesParticipantsAfterSocketResync(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const currentConversation = {
    conversationId: 'group-chat', createdBy: 'alice',
    createdAt: '2026-10-06T09:00:00Z', mode: 'group',
    participantIds: ['alice', 'carol'],
  };
  function currentParticipantState(request: RequestRecord): Response | undefined {
    if (request.method !== 'GET') return undefined;
    if (request.url === '/api/conversations') return reply({ rows: [currentConversation] });
    if (request.url.endsWith('/participants')) {
      return reply({ rows: [
        { memberId: 'alice', displayName: 'Alex Kim' },
        { memberId: 'carol', displayName: 'Chris Njeri' },
      ], joinPosition: 1, accessPosition: 4, canManage: true, canLeave: false });
    }
    return undefined;
  }
  api.override(currentParticipantState);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected a conversation socket handler');
  const resync = {
    version: 1, topic: 'conversation', type: 'resync', conversationId: 'group-chat',
    position: 3, generation: 2,
  };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(resync) }));
  await settle(fixture);

  const participantRows = Array.from(root(fixture).querySelectorAll(
    '.participant-list:first-of-type li'));
  expect(participantRows.some((row) => row.textContent?.includes('Grace Achieng'))).toBe(false);
  expect(participantRows.some((row) => row.textContent?.includes('Chris Njeri'))).toBe(true);
  const conversationRow = root(fixture).querySelector('.conversation-row');
  expect(conversationRow?.textContent).not.toContain('Grace Achieng');
  expect(conversationRow?.textContent).toContain('Chris Njeri');
  expect(root(fixture).querySelector('h1')?.textContent).not.toContain('Grace Achieng');
  expect(root(fixture).querySelector('h1')?.textContent).toContain('Chris Njeri');
  fixture.destroy();
}

it('replaces the participant picker and conversation title after socket resync',
  replacesParticipantsAfterSocketResync);

async function searchesAndPagesParticipantChoicesOnTheServer(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function participantSearch(request: RequestRecord): Response | undefined {
    const url = new URL(request.url, location.origin);
    if (!url.pathname.endsWith('/api/chat/colleagues')) return undefined;
    if (url.searchParams.get('q') !== 'Zara') return undefined;
    if (!url.searchParams.has('after')) {
      return reply({ rows: [{ memberId: 'zara', displayName: 'Zara Njeri' }], next: 'zara' });
    }
    return reply({ rows: [{ memberId: 'zulu', displayName: 'Zulfiqar Ali' }], next: null });
  }
  api.override(participantSearch);
  const search = root(fixture).querySelector<HTMLInputElement>('.participant-search input');
  if (!search) throw new Error('Expected the participant search field');
  search.value = 'Zara';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Zara Njeri');
  buttonNamed(fixture, 'Load more colleagues').click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Zulfiqar Ali');
  const searches = api.requests.filter((request) =>
    new URL(request.url, location.origin).pathname === '/api/chat/colleagues');
  const lastSearchUrl = new URL(searches.at(-1)?.url ?? '/api/chat/colleagues', location.origin);
  expect(lastSearchUrl.searchParams.get('after')).toBe('zara');
  fixture.destroy();
}

it('searches and pages eligible participants on the server',
  searchesAndPagesParticipantChoicesOnTheServer);

async function trapsPhoneParticipantPickerFocus(): Promise<void> {
  vi.stubGlobal('innerWidth', 390);
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const panel = root(fixture).querySelector<HTMLElement>('.participant-panel');
  expect(panel?.getAttribute('aria-modal')).toBe('true');
  const controls = Array.from(panel?.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled])') ?? []);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) throw new Error('Expected participant picker controls');
  last.focus();
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(first);
  first.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
  }));
  expect(document.activeElement).toBe(last);
  fixture.destroy();
}

it('traps focus inside the phone participant picker', trapsPhoneParticipantPickerFocus);

async function updatesParticipantRowsFromLiveRemoval(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected a conversation socket handler');
  const participantReadsBefore = api.requests.filter((request) =>
    request.url.endsWith('/participants') && request.method === 'GET').length;
  const removedRow = {
    id: 'participant-removed-5', position: 3, type: 'participant.removed',
    time: '2026-10-06T09:01:00Z',
    data: { conversationId: 'group-chat', participantId: 'bob', removedBy: 'alice' },
  };
  const removal = {
    version: 1, topic: 'conversation', type: 'event', conversationId: 'group-chat',
    position: 3, generation: 1, row: removedRow,
  };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(removal) }));
  await settle(fixture);

  const participantRows = Array.from(root(fixture).querySelectorAll(
    '.participant-list:first-of-type li'));
  expect(participantRows.some((row) => row.textContent?.includes('Grace Achieng'))).toBe(false);
  const participantReadsAfter = api.requests.filter((request) =>
    request.url.endsWith('/participants') && request.method === 'GET').length;
  expect(participantReadsAfter).toBe(participantReadsBefore);
  fixture.destroy();
}

it('updates participant rows from a live removal without reloading',
  updatesParticipantRowsFromLiveRemoval);

async function followsNewestMessages(): Promise<void> {
  const api = createFetchFixture();
  api.seedExistingHistory(40);
  const fixture = await mount(api);
  const transcript = root(fixture).querySelector<HTMLElement>('.transcript');
  if (!transcript) throw new Error('Expected transcript');
  Object.defineProperty(transcript, 'scrollHeight', { configurable: true, value: 1500 });
  Object.defineProperty(transcript, 'clientHeight', { configurable: true, value: 200 });
  await openExisting(fixture);
  function scrolledToEnd(): void {
    expect(transcript?.scrollTop).toBe(1500);
  }
  await vi.waitFor(scrolledToEnd);
  transcript.scrollTop = 100;
  transcript.dispatchEvent(new Event('scroll'));
  const socket = api.sockets.at(-1);
  const incoming = { version: 1, topic: 'conversation', type: 'event', conversationId: 'existing',
    position: 41, generation: 1, row: eventRow(41, 'bob', 'New reply below') };
  socket?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(incoming) }));
  await settle(fixture);
  await settleAnimationFrames();
  expect(transcript.scrollTop).toBe(100);
  fixture.destroy();
}

it('scrolls loaded and new messages to the end unless the person has scrolled up', followsNewestMessages);

async function keepsSeparateDrafts(): Promise<void> {
  const fixture = await mount();
  await openExisting(fixture);
  typeDraft(fixture, 'Only for Grace');
  root(fixture).querySelector<HTMLButtonElement>('.change-recipient')?.click();
  fixture.detectChanges();
  await chooseColleague(fixture, 'Chris Njeri');
  expect(messageField(fixture).value).toBe('');
  await openExisting(fixture);
  expect(messageField(fixture).value).toBe('Only for Grace');
  fixture.destroy();
}

it('keeps separate drafts for a conversation and a new recipient', keepsSeparateDrafts);

async function keepsDraftsWithTheirGroupConversation(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openExisting(fixture);
  typeDraft(fixture, 'Private direct note');
  const groupRow = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>('.conversation-row'))
    .find((row) => row.textContent?.includes('Chris Njeri'));
  groupRow?.click();
  await settle(fixture);
  expect(messageField(fixture).value).toBe('');
  typeDraft(fixture, 'Group-only note');
  await openExisting(fixture);
  expect(messageField(fixture).value).toBe('Private direct note');
  const reopenedGroup = Array.from(
    root(fixture).querySelectorAll<HTMLButtonElement>('.conversation-row'),
  ).find((row) => row.textContent?.includes('Chris Njeri'));
  reopenedGroup?.click();
  await settle(fixture);
  expect(messageField(fixture).value).toBe('Group-only note');
  fixture.destroy();
}

it('keeps each draft with its direct or group conversation', keepsDraftsWithTheirGroupConversation);

async function refreshesCurrentSearch(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  function failSearch(request: RequestRecord): Response | undefined {
    if (request.url.includes('/colleagues')) return reply({}, 503);
    return undefined;
  }
  api.override(failSearch);
  const field = searchField(fixture);
  field.value = 'Nobody';
  field.dispatchEvent(new Event('input'));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Could not search colleagues. Try again.');
  expect(root(fixture).textContent).not.toContain('No colleagues match');
  expect(root(fixture).querySelectorAll('.colleague-option')).toHaveLength(0);
  api.clearOverride();
  field.value = 'Chris';
  field.dispatchEvent(new Event('input'));
  await settle(fixture);
  buttonNamed(fixture, 'Refresh').click();
  await settle(fixture);
  expect(searchField(fixture).value).toBe('Chris');
  const options = root(fixture).querySelector('.colleague-options');
  expect(options?.textContent).toContain('Chris Njeri');
  expect(options?.textContent).not.toContain('Grace Achieng');
  fixture.destroy();
}

it('shows search failures honestly and refreshes the typed query', refreshesCurrentSearch);

function assertOnlyHumanRequests(api: ReturnType<typeof createFetchFixture>): void {
  const anyString: unknown = expect.any(String);
  const anyNumber: unknown = expect.any(Number);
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
    if (pathname === '/api/conversations') {
      expect(request.body).toEqual({ id: anyString, conversationId: anyString,
        mode: 'direct', colleagueId: anyString });
    } else {
      expect(request.body).toEqual({ id: anyString, text: anyString });
    }
  }
  for (const raw of api.sentSocketMessages) {
    const sent: unknown = JSON.parse(raw);
    expect(sent).toEqual({ type: 'subscribe', topic: 'conversation',
      conversationId: anyString, since: anyNumber, generation: anyNumber });
  }
}

async function sendsHumanRequestsOnly(): Promise<void> {
    const api = createFetchFixture();
    const fixture = await mount(api);
    await chooseColleague(fixture, 'Grace Achieng');
    enterMessage(fixture, 'Ordinary text @agent');
    await settle(fixture);
    assertOnlyHumanRequests(api);
    expect(root(fixture).querySelector('#attach-toggle')).toBeNull();
    expect(root(fixture).textContent).not.toContain('Agent session');
    expect(root(fixture).textContent).not.toContain('Message your agent');
    expect(root(fixture).querySelector('[aria-label="Stop"]')).toBeNull();
    fixture.destroy();
  }

it('counts zero turn and model requests on the real API paths and shows only direct controls',
  sendsHumanRequestsOnly);

async function detectsRealAiRequests(): Promise<void> {
  const api = createFetchFixture();
  const turn = { method: 'POST', body: JSON.stringify({ id: 'turn', text: 'AI request',
    executionMode: 'restricted' }) };
  await fetch('/api/conversations/existing/messages', turn);
  const model = { method: 'POST', body: JSON.stringify({ model: 'test', input: 'AI request' }) };
  await fetch('/v1/responses', model);
  expect(api.requestCounts).toEqual({ turns: 1, models: 1 });
  function mustRefuseAi(): void {
    assertOnlyHumanRequests(api);
  }
  expect(mustRefuseAi).toThrow();
}

it('detects a turn on the messages path and a model call on the responses path', detectsRealAiRequests);

async function ignoresLateDirectoryReply(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  const held = deferredReply();
  function holdOlderSearch(request: RequestRecord): Promise<Response> | undefined {
    if (request.url.includes('q=g&')) return held.promise;
    return undefined;
  }
  api.override(holdOlderSearch);
  const field = searchField(fixture);
  field.value = 'g';
  field.dispatchEvent(new Event('input'));
  field.value = 'Grace';
  field.dispatchEvent(new Event('input'));
  await waitForText(fixture, 'Grace Achieng');
  held.release(reply({ rows: colleagues, next: null }));
  function nextTask(resolve: () => void): void {
    setTimeout(resolve, 0);
  }
  await new Promise<void>(nextTask);
  await settle(fixture);
  expect(root(fixture).querySelectorAll('.colleague-option')).toHaveLength(1);
  fixture.destroy();
}

it('ignores older recipient results while the query changes', ignoresLateDirectoryReply);

async function locksAfterCreateReceipt(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  const held = deferredReply();
  let firstRead = true;
  function holdFirstRead(request: RequestRecord): Promise<Response> | undefined {
    if (request.method === 'GET' && request.url.includes('/messages') && firstRead) {
      firstRead = false;
      return held.promise;
    }
    return undefined;
  }
  api.override(holdFirstRead);
  enterMessage(fixture, 'First message once');
  function createConfirmed(): void {
    fixture.detectChanges();
    expect(firstRead).toBe(false);
  }
  await vi.waitFor(createConfirmed);
  expect(messageField(fixture).readOnly).toBe(true);
  messageField(fixture).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const composer = fixture.debugElement.query(By.directive(ChatComposer));
  composer.triggerEventHandler('submitted', 'First message once');
  expect(messagePosts(api)).toHaveLength(0);
  held.release(reply({ rows: [], position: 0, generation: 1, computerState: 'not_applicable' }));
  await settle(fixture);
  expect(messagePosts(api)).toHaveLength(1);
  expect(messageField(fixture).value).toBe('');
  fixture.destroy();
}

it('keeps the composer locked after create while the first permission read is held', locksAfterCreateReceipt);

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

function requestText(request: RequestRecord): unknown {
    return request.body?.['text'];
  }

function requestId(request: RequestRecord): unknown {
    return request.body?.['id'];
  }

async function waitForEmptyDraft(fixture: ComponentFixture<DirectChat>): Promise<void> {
  function isEmpty(): void {
    fixture.detectChanges();
    expect(messageField(fixture).value).toBe('');
  }
  await vi.waitFor(isEmpty);
}

async function checksPermissionsWithoutPosting(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  let applying = true;
  function waitForPermissions(request: RequestRecord): Response | undefined {
    if (applying && request.url.includes('/messages')) {
      return reply({ status: 'access_applying' }, 425);
    }
    return undefined;
  }
  api.override(waitForPermissions);
  vi.useFakeTimers();
  enterMessage(fixture, 'Keep the first message');
  await vi.advanceTimersByTimeAsync(12_000);
  fixture.detectChanges();
  applying = false;
  buttonNamed(fixture, 'Check status').click();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  expect(messagePosts(api)).toHaveLength(0);
  expect(messageField(fixture).value).toBe('Keep the first message');
  expect(root(fixture).textContent).toContain('Permissions are ready');
  buttonNamed(fixture, 'Send again').click();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  expect(messagePosts(api)).toHaveLength(1);
  expect(messageField(fixture).value).toBe('');
  fixture.destroy();
}

it('checks ready permissions without posting until Send again is chosen',
  checksPermissionsWithoutPosting);

async function restoresFocusAfterRefresh(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  function failList(request: RequestRecord): Response | undefined {
    if (isListRead(request)) return reply({}, 503);
    return undefined;
  }
  api.override(failList);
  buttonNamed(fixture, 'Refresh').click();
  await settle(fixture);
  const refresh = root(fixture).querySelector<HTMLButtonElement>('.refresh-error button');
  if (!refresh) throw new Error('Expected refresh banner');
  api.clearOverride();
  refresh.focus();
  refresh.click();
  await settle(fixture);
  function composerHasFocus(): void {
    expect(document.activeElement).toBe(messageField(fixture));
  }
  await vi.waitFor(composerHasFocus);
  fixture.destroy();
}

it('restores focus to the composer after a successful banner refresh', restoresFocusAfterRefresh);

async function keepsDraftWhenPermissionReadFails(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  function failRead(request: RequestRecord): Response | undefined {
    if (request.method === 'GET' && request.url.includes('/messages')) return reply({}, 503);
    return undefined;
  }
  api.override(failRead);
  enterMessage(fixture, 'Keep this unsent message');
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Could not check the new chat');
  expect(root(fixture).textContent).not.toContain('Permissions are still being applied');
  expect(messagePosts(api)).toHaveLength(0);
  expect(messageField(fixture).value).toBe('Keep this unsent message');
  fixture.destroy();
}

it('keeps an unsent draft after an unavailable permission read without claiming a delay',
  keepsDraftWhenPermissionReadFails);

async function waitsForFontsBeforeScrolling(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  const transcript = root(fixture).querySelector<HTMLElement>('.transcript');
  if (!transcript) throw new Error('Expected transcript');
  const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
  let finishFonts: () => void = missingFonts;
  function missingFonts(): void {
    throw new Error('Expected pending fonts');
  }
  function holdFonts(resolve: () => void): void {
    finishFonts = resolve;
  }
  const ready = new Promise<void>(holdFonts);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
  Object.defineProperty(transcript, 'scrollHeight', { configurable: true, value: 1500 });
  Object.defineProperty(transcript, 'clientHeight', { configurable: true, value: 200 });
  try {
    await openExisting(fixture);
    function waitForFrame(resolve: () => void): void {
      requestAnimationFrame(resolve);
    }
    await new Promise<void>(waitForFrame);
    expect(transcript.scrollTop).toBe(0);
    Object.defineProperty(transcript, 'scrollHeight', { configurable: true, value: 2000 });
    finishFonts();
    function scrolledAfterFonts(): void {
      expect(transcript?.scrollTop).toBe(2000);
    }
    await vi.waitFor(scrolledAfterFonts);
  } finally {
    finishFonts();
    if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
    else Reflect.deleteProperty(document, 'fonts');
    fixture.destroy();
  }
}

it('waits for the fonts before scrolling the loaded transcript to the newest message',
  waitsForFontsBeforeScrolling);

async function settleAnimationFrames(): Promise<void> {
  function waitForFrame(resolve: () => void): void {
    requestAnimationFrame(resolve);
  }
  await new Promise<void>(waitForFrame);
  await new Promise<void>(waitForFrame);
}

async function doesNotAnnounceOtherEvents(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  const before = root(fixture).querySelector('[role="status"]')?.textContent;
  const row = { id: 'closed', position: 3, type: 'conversation.closed',
    time: '2026-10-06T09:00:00Z', data: { conversationId: 'existing', closedBy: 'bob' } };
  const incoming = { version: 1, topic: 'conversation', type: 'event', conversationId: 'existing',
    position: 3, generation: 1, row };
  const socket = api.sockets.at(-1);
  socket?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(incoming) }));
  await settle(fixture);
  expect(root(fixture).querySelector('[role="status"]')?.textContent).toBe(before);
  expect(root(fixture).textContent).not.toContain('New message from');
  fixture.destroy();
}

it('does not announce a non-message event as a received message', doesNotAnnounceOtherEvents);

async function movesRecipientDraftIntoCreatedChat(): Promise<void> {
  const fixture = await mount();
  await chooseColleague(fixture, 'Grace Achieng');
  typeDraft(fixture, 'First chat draft');
  root(fixture).querySelector<HTMLButtonElement>('.change-recipient')?.click();
  fixture.detectChanges();
  await chooseColleague(fixture, 'Grace Achieng');
  expect(messageField(fixture).value).toBe('First chat draft');
  enterMessage(fixture, 'First chat draft');
  await waitForEmptyDraft(fixture);
  await settle(fixture);
  root(fixture).querySelector<HTMLButtonElement>('.change-recipient')?.click();
  fixture.detectChanges();
  await chooseColleague(fixture, 'Grace Achieng');
  expect(messageField(fixture).value).toBe('');
  fixture.destroy();
}

it('does not restore a sent recipient draft when starting another chat with the same person',
  movesRecipientDraftIntoCreatedChat);

async function subscribesOnceAfterSending(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  await settle(fixture);
  const socketCount = api.sockets.length;
  expect(api.sentSocketMessages).toHaveLength(1);
  enterMessage(fixture, 'Confirm the delivery');
  await waitForText(fixture, 'Saved. Refresh to read it in the transcript.');
  await settle(fixture);
  expect(api.sockets).toHaveLength(socketCount);
  expect(api.sentSocketMessages).toHaveLength(1);
  fixture.destroy();
}
it('subscribes only once on a socket when a sent message refreshes history',
  subscribesOnceAfterSending);

async function reconnectsAfterBusyClose(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  await settle(fixture);
  const socket = api.sockets.at(-1);
  socket?.onclose?.(new CloseEvent('close', { code: 1013 }));
  fixture.detectChanges();
  expect(root(fixture).textContent).toContain('Reconnecting');
  expect(root(fixture).textContent).not.toContain('You no longer have access');
  fixture.destroy();
}
it('shows reconnecting after a busy socket closes', reconnectsAfterBusyClose);

async function displaysFirstGroupMessageAfterApplyingRead(): Promise<void> {
  const api = createFetchFixture();
  const fixture = await mount(api);
  let posted = false;
  let applyingReads = 0;
  let changingLists = 0;
  function temporarilyApplying(request: RequestRecord): Response | undefined {
    if (request.method === 'POST' && request.url.includes('/messages')) posted = true;
    if (!posted || request.method !== 'GET') return undefined;
    if (request.url.includes('/messages') && applyingReads++ === 0) return reply({}, 425);
    if (request.url === '/api/conversations' && changingLists++ === 0) return reply({}, 409);
    return undefined;
  }
  api.override(temporarilyApplying);
  const options = root(fixture).querySelectorAll<HTMLButtonElement>('.colleague-option');
  options[0]?.click();
  options[1]?.click();
  fixture.detectChanges();
  vi.useFakeTimers();
  enterMessage(fixture, 'First saved group message');
  await vi.advanceTimersByTimeAsync(1_000);
  fixture.detectChanges();
  expect(root(fixture).querySelector('.transcript')?.textContent)
    .toContain('First saved group message');
  expect(api.sockets).toHaveLength(1);
  expect(root(fixture).textContent).not.toContain('unavailable right now');
  expect(messagePosts(api)).toHaveLength(1);
  fixture.destroy();
}

it('shows the first saved group message and opens live updates after applying reads',
  displaysFirstGroupMessageAfterApplyingRead);


async function catchesUpAfterOneLiveGap(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  await settle(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected a conversation socket');
  let reads = 0;
  const saved = eventRow(4, 'bob', 'Message after a live gap');
  function applyingThenCurrent(request: RequestRecord): Response | undefined {
    if (request.method !== 'GET' || !request.url.includes('/messages')) return undefined;
    reads += 1;
    if (reads === 1) return reply({}, 425);
    return reply({ rows: [eventRow(1, 'bob', 'Hello everyone'), saved],
      position: 4, generation: 1, computerState: 'not_applicable' });
  }
  api.override(applyingThenCurrent);
  vi.useFakeTimers();
  const update = { version: 1, topic: 'conversation', type: 'event',
    conversationId: 'group-chat', position: 4, generation: 1, row: saved };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(update) }));
  await vi.advanceTimersByTimeAsync(1_000);
  fixture.detectChanges();
  expect(root(fixture).querySelector('.transcript')?.textContent)
    .toContain('Message after a live gap');
  expect(reads).toBe(2);
  fixture.destroy();
}

it('catches up a single live update after the projection briefly refuses the read',
  catchesUpAfterOneLiveGap);


async function closeDuringHistoryRetry(code: number) {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  await settle(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage || !socket.onclose) throw new Error('Expected a group socket');
  const saved = eventRow(4, 'alice', 'Saved while the socket was closed');
  const reads: RequestRecord[] = [];
  let applying = true;
  function historyReply(request: RequestRecord): Response | undefined {
    if (request.method !== 'GET' || !request.url.includes('/messages')) return undefined;
    reads.push(request);
    if (applying) return reply({}, 425);
    return reply({ rows: [eventRow(1, 'bob', 'Hello everyone'), saved],
      position: 4, generation: 1, computerState: 'not_applicable' });
  }
  api.override(historyReply);
  api.pauseSocketOpening();
  vi.useFakeTimers();
  const update = { version: 1, topic: 'conversation', type: 'event',
    conversationId: 'group-chat', position: 4, generation: 1, row: saved };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(update) }));
  await vi.advanceTimersByTimeAsync(0);
  expect(reads).toHaveLength(1);
  socket.onclose(new CloseEvent('close', { code }));
  return { api, fixture, reads, finishApplying(this: void) { applying = false; } };
}

async function stopsHistoryOnSocketClose(code: number): Promise<void> {
  const { fixture, reads } = await closeDuringHistoryRetry(code);
  expect(reads[0]?.signal?.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(1_000);
  fixture.detectChanges();
  expect(reads).toHaveLength(1);
  expect(root(fixture).querySelector('.transcript')?.textContent).toContain('Hello everyone');
  fixture.destroy();
}

it.each([1000, 1006, 1013])('stops history retries immediately on socket close %i',
  stopsHistoryOnSocketClose);

async function catchesUpAfterClosedRetry(): Promise<void> {
  const { api, fixture, reads, finishApplying } = await closeDuringHistoryRetry(1013);
  await vi.advanceTimersByTimeAsync(1_000);
  fixture.detectChanges();
  finishApplying();
  const replacement = api.sockets.at(-1);
  expect(api.sockets).toHaveLength(2);
  replacement?.onopen?.(new Event('open'));
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  expect(root(fixture).querySelector('.transcript')?.textContent)
    .toContain('Saved while the socket was closed');
  expect(reads).toHaveLength(2);
  expect(reads[1]?.signal?.aborted).toBe(false);
  expect(api.sentSocketMessages).toHaveLength(2);
  expect(JSON.parse(api.sentSocketMessages[1] ?? '{}')).toMatchObject({ since: 4 });
  fixture.destroy();
}

it('reads saved group messages again after a socket closes during history retries',
  catchesUpAfterClosedRetry);

async function abortsReplacedHistory(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  await settle(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected a group socket');
  const held = deferredReply();
  const reads: RequestRecord[] = [];
  const saved = eventRow(4, 'alice', 'Current saved message');
  function historyReply(request: RequestRecord): Response | Promise<Response> | undefined {
    if (request.method !== 'GET' || !request.url.includes('/messages')) return undefined;
    reads.push(request);
    if (reads.length === 1) return held.promise;
    return reply({ rows: [saved], position: 4, generation: 1,
      computerState: 'not_applicable' });
  }
  api.override(historyReply);
  const resync = { version: 1, topic: 'conversation', type: 'resync',
    conversationId: 'group-chat', position: 4, generation: 1 };
  const incoming = new MessageEvent('message', { data: JSON.stringify(resync) });
  socket.onmessage(incoming);
  await settle(fixture);
  expect(reads[0]?.signal?.aborted).toBe(false);
  socket.onmessage(incoming);
  expect(reads[0]?.signal?.aborted).toBe(true);
  await waitForText(fixture, 'Current saved message');
  held.release(reply({ rows: [eventRow(3, 'bob', 'Replaced history reply')],
    position: 3, generation: 1, computerState: 'not_applicable' }));
  await settle(fixture);
  expect(reads).toHaveLength(2);
  expect(root(fixture).querySelector('.transcript')?.textContent).toContain('Current saved message');
  expect(root(fixture).textContent).not.toContain('Replaced history reply');
  fixture.destroy();
}

it('aborts an older history read before replacing it and ignores its late reply',
  abortsReplacedHistory);

function deliverChatRow(socket: SocketLike, conversationId: string,
  row: ReturnType<typeof eventRow>): void {
  const update = { version: 1, topic: 'conversation', type: 'event', conversationId,
    position: row.position, generation: 1, row };
  socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(update) }));
}

async function liveMessageDuringGroupRead(continuation?: Response) {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  await settle(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected a group socket');

  const held = deferredReply();
  const reads: RequestRecord[] = [];
  function holdHistory(request: RequestRecord): Promise<Response> | undefined {
    if (request.method !== 'GET' || !request.url.includes('/messages')) return undefined;
    reads.push(request);
    if (reads.length === 2 && continuation) return Promise.resolve(continuation);
    return held.promise;
  }
  api.override(holdHistory);
  const message = 'Confirm the delivery';
  enterMessage(fixture, message);
  await settle(fixture);
  expect(reads).toHaveLength(1);
  const live = eventRow(3, 'alice', message);
  live.id = String(messagePosts(api)[0]?.body?.['id']);
  deliverChatRow(socket, 'group-chat', live);
  await waitForText(fixture, message);
  const rows = [eventRow(1, 'bob', 'Hello everyone'), eventRow(2, 'carol', '@agent is just text')];
  const earlier = { rows, position: 2, generation: 1, computerState: 'not_applicable' };
  return { api, fixture, socket, reads, message, held, earlier };
}

async function keepsLiveGroupMessage(): Promise<void> {
  const { api, fixture, socket, reads, message, held, earlier } = await liveMessageDuringGroupRead();
  held.release(reply(earlier));
  await settle(fixture);
  const transcript = root(fixture).querySelector('.transcript');
  expect(transcript?.textContent).toContain(message);
  expect(transcript?.querySelectorAll('article.own')).toHaveLength(1);
  deliverChatRow(socket, 'group-chat', eventRow(4, 'bob', 'All set'));
  await settle(fixture);
  expect(transcript?.textContent).toContain('All set');
  expect(reads).toHaveLength(1);
  expect(messagePosts(api)).toHaveLength(1);
  fixture.destroy();
}

it('keeps the sender’s live group message when an older history read finishes',
  keepsLiveGroupMessage);

async function replacesGroupHistory(): Promise<void> {
  const { fixture, held, earlier, message } = await liveMessageDuringGroupRead();
  held.release(reply({ ...earlier, generation: 2 }));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Hello everyone');
  expect(root(fixture).textContent).not.toContain(message);
  fixture.destroy();
}

it('accepts a new generation even if a live message appeared first', replacesGroupHistory);

async function narrowsGroupHistory(paged: boolean): Promise<void> {
  const allowed = eventRow(5, 'bob', 'After joining again');
  const current = { rows: [allowed], position: 5, generation: 1, computerState: 'not_applicable' };
  const continuation = paged ? reply(current) : undefined;
  const { fixture, held, earlier, message } = await liveMessageDuringGroupRead(continuation);
  const narrowed = { ...earlier, rows: earlier.rows.slice(1) };
  const first = paged ? { ...earlier, position: 3 } : narrowed;
  held.release(reply(first));
  await settle(fixture);
  expect(root(fixture).textContent).not.toContain('Hello everyone');
  expect(root(fixture).textContent).not.toContain(message);
  const visible = paged ? 'After joining again' : '@agent is just text';
  expect(root(fixture).textContent).toContain(visible);
  fixture.destroy();
}

it.each([false, true])('hides earlier group history after rejoining, paged %s', narrowsGroupHistory);

async function refusesGroupHistory(): Promise<void> {
  const { fixture, held, message } = await liveMessageDuringGroupRead();
  held.release(reply({}, 403));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('You no longer have access');
  expect(root(fixture).textContent).not.toContain(message);
  expect(root(fixture).querySelectorAll('article.message, textarea')).toHaveLength(0);
  fixture.destroy();
}

it('clears live messages when the history read refuses access', refusesGroupHistory);

async function retainsRateLimitedChat(mode: string, viewportWidth: number): Promise<void> {
  vi.stubGlobal('innerWidth', viewportWidth);
  const api = createFetchFixture();
  let conversationId = 'existing';
  if (mode === 'group') {
    api.addGroupConversation();
    conversationId = 'group-chat';
  }
  const rows = [eventRow(1, 'bob', 'First saved message'),
    eventRow(2, 'alice', 'Second saved message')];
  function savedHistory(request: RequestRecord): Response | undefined {
    if (request.method === 'POST' && request.url.includes('/messages')) return reply({}, 503);
    if (request.method !== 'GET' || !request.url.includes('/messages')) return undefined;
    return reply({ rows, position: rows.length, generation: 1,
      computerState: 'not_applicable' });
  }
  api.override(savedHistory);
  const fixture = await mountWithoutReady(api, conversationId);
  await waitForText(fixture, 'Second saved message');
  await settle(fixture);
  enterMessage(fixture, 'An uncertain message');
  await settle(fixture);
  const posts = api.requests.filter(isPost);
  expect(posts).toHaveLength(1);
  typeDraft(fixture, 'Keep this draft');
  const socket = api.sockets.at(-1);
  if (!socket) throw new Error('Expected an open chat socket');
  const applied = eventRow(3, 'bob', 'Applied before the close');
  rows.push(applied);
  deliverChatRow(socket, conversationId, applied);
  await settle(fixture);
  api.pauseSocketOpening();
  vi.useFakeTimers();
  socket.onclose?.(new CloseEvent('close', { code: 1013, reason: 'rate limit' }));
  fixture.detectChanges();
  expect(root(fixture).textContent).toContain('Reconnecting');
  expect(root(fixture).textContent).toContain('Applied before the close');
  expect(messageField(fixture).value).toBe('Keep this draft');
  expect(fixture.componentInstance['selectedConversationId']()).toBe(conversationId);
  expect(fixture.componentInstance['position']).toBe(3);
  rows.push(eventRow(4, 'bob', 'Saved while disconnected'));
  await vi.advanceTimersByTimeAsync(500);
  expect(api.sockets).toHaveLength(2);
  const replacement = api.sockets[1];
  if (!replacement) throw new Error('Expected a replacement socket');
  replacement.onopen?.(new Event('open'));
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  function hasResumedSubscription(): void {
    fixture.detectChanges();
    expect(api.sentSocketMessages).toHaveLength(2);
  }
  await vi.waitFor(hasResumedSubscription);
  expect(JSON.parse(api.sentSocketMessages[1] ?? '{}')).toEqual({
    type: 'subscribe', topic: 'conversation', conversationId, since: 4, generation: 1,
  });
  deliverChatRow(replacement, conversationId, rows[3]!);
  deliverChatRow(replacement, conversationId, eventRow(5, 'bob', 'Live after reconnect'));
  fixture.detectChanges();
  expect(root(fixture).querySelectorAll('article.message')).toHaveLength(5);
  expect(root(fixture).textContent).toContain('Saved while disconnected');
  expect(root(fixture).textContent).toContain('Live after reconnect');
  expect(messageField(fixture).value).toBe('Keep this draft');
  expect(api.sentSocketMessages).toHaveLength(2);
  expect(api.requests.filter(isPost)).toEqual(posts);
  expect(api.requestCounts).toEqual({ turns: 0, models: 0 });
  fixture.destroy();
}

const rateLimitedChatScenarios = [
  ['direct', 390],
  ['direct', 1280],
  ['group', 390],
  ['group', 1280],
] as const;

it.each(rateLimitedChatScenarios)(
  'retains a rate-limited %s chat at %ipx and catches up once', retainsRateLimitedChat);

async function revokedDuringReconnect(viewportWidth: number): Promise<void> {
  vi.stubGlobal('innerWidth', viewportWidth);
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  typeDraft(fixture, 'Private waiting draft');
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected an open chat socket');
  const oldReceive = socket.onmessage;
  const held = deferredReply();
  function holdHistory(request: RequestRecord): Promise<Response> | undefined {
    if (request.method === 'GET' && request.url.includes('/messages')) return held.promise;
    return undefined;
  }
  api.override(holdHistory);
  api.pauseSocketOpening();
  vi.useFakeTimers();
  socket.onclose?.(new CloseEvent('close', { code: 1013, reason: 'rate limit' }));
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(500);
  const replacement = api.sockets.at(-1);
  replacement?.onopen?.(new Event('open'));
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  // Represent removal during the wait by the server refusing the replacement connection.
  replacement?.onclose?.(new CloseEvent('close', { code: 1008 }));
  held.release(reply({ rows: [eventRow(3, 'bob', 'Late protected history')],
    position: 3, generation: 1, computerState: 'not_applicable' }));
  const late = { version: 1, topic: 'conversation', type: 'event',
    conversationId: 'existing', position: 4, generation: 1,
    row: eventRow(4, 'bob', 'Late protected socket message') };
  oldReceive(new MessageEvent('message', { data: JSON.stringify(late) }));
  await vi.advanceTimersByTimeAsync(1000);
  fixture.detectChanges();
  expect(root(fixture).textContent).toContain('You no longer have access');
  expect(root(fixture).querySelectorAll('article.message, textarea')).toHaveLength(0);
  expect(root(fixture).textContent).not.toContain('Late protected');
  expect(fixture.componentInstance['position']).toBe(0);
  expect(fixture.componentInstance['draft']()).toBe('');
  expect(fixture.componentInstance['selectedConversationId']()).toBe('');
  expect(api.sockets).toHaveLength(2);
  fixture.destroy();
}

it.each([390, 1280])(
  'never restores a chat revoked during the rate-limit reconnect wait at %ipx',
  revokedDuringReconnect);

const reviewAssistant = { assistantId: 'team-sales', ownerId: 'sales', kind: 'team',
  computerId: 'computer-sales', generation: 1, status: 'ready',
  changedAt: '2026-10-06T09:00:00Z', name: 'Sales assistant',
  payingGroupId: 'sales', canStartSession: true, busy: false };

it('never uses assistant or participant identifiers as display names', () => {
  const review = new ChildReview(vi.fn<() => void>(), vi.fn<() => void>());
  expect(review.assistantName('opaque-assistant')).toBe('Shared assistant');
  expect(review.audienceNames(['opaque-member'], 'alice', [])).toBe('Participant');
});

function reviewFixture() {
  const api = createFetchFixture();
  api.addReviewableGroupMessage();
  function childReplies(request: RequestRecord): Response | undefined {
    if (request.url === '/api/assistants') return reply({ rows: [reviewAssistant] });
    if (request.url === '/api/chat/groups/paying-team') return reply({
      groupId: 'paying-team', name: 'Sales paying group', position: 1, members: [],
    });
    if (request.url.endsWith('/child-review')) return reply({
      requestId: request.body?.['requestId'], sourceMessageId: 'event-3',
      assistantId: 'team-sales', participantIds: ['alice', 'bob'],
      allowanceBoundCents: 740, payingGroupId: 'paying-team',
      review: 'signed-review', expiresAt: Date.now() + 600_000,
    });
    if (request.url.endsWith('/children') && request.method === 'POST') {
      return reply({ requestId: request.body?.['requestId'], state: 'queued' }, 202);
    }
    return undefined;
  }
  api.override(childReplies);
  return api;
}

async function openReviewGroup(api: ReturnType<typeof reviewFixture>) {
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Compare the two delivery proposals');
  return fixture;
}

function childPosts(api: ReturnType<typeof reviewFixture>, suffix: string): RequestRecord[] {
  return api.requests.filter(request => request.method === 'POST' && request.url.endsWith(suffix));
}

it('keeps a typed mention ordinary and offers review only on an own group message', async () => {
  const api = reviewFixture();
  const fixture = await openReviewGroup(api);
  enterMessage(fixture, '@agent please compare these');
  await settle(fixture);
  expect(childPosts(api, '/children')).toHaveLength(0);
  expect(childPosts(api, '/child-review')).toHaveLength(0);
  expect(root(fixture).querySelectorAll('.child-review-action')).toHaveLength(2);
  fixture.destroy();
  TestBed.resetTestingModule();

  const directApi = createFetchFixture();
  const directFixture = await mountWithoutReady(directApi, 'existing');
  await waitForText(directFixture, 'Yes, I will confirm by noon.');
  expect(root(directFixture).querySelector('.child-review-action')).toBeNull();
  directFixture.destroy();
});

it('shows reviewed payer, audience and allowance; Cancel and Escape save no child', async () => {
  const api = reviewFixture();
  const fixture = await openReviewGroup(api);
  root(fixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
  await waitForText(fixture, '€7.40');
  await waitForText(fixture, 'Sales paying group');
  expect(root(fixture).textContent).not.toContain('paying-team');
  expect(root(fixture).textContent).toContain('Alex Kim, Grace Achieng');
  expect(root(fixture).textContent).not.toContain('€10.00');
  buttonNamed(fixture, 'Cancel').click();
  await settle(fixture);
  expect(childPosts(api, '/children')).toHaveLength(0);
  root(fixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
  await waitForText(fixture, '€7.40');
  root(fixture).querySelector('oc-modal-sheet dialog[open]')?.dispatchEvent(
    new Event('cancel', { bubbles: true, cancelable: true }));
  await settle(fixture);
  expect(childPosts(api, '/children')).toHaveLength(0);
  expect(root(fixture).querySelector('oc-modal-sheet dialog[open]')).toBeNull();
  fixture.destroy();
});

it('excludes someone added after the source from the first review and later resets', async () => {
  const api = reviewFixture();
  api.addParticipantAfterSource();
  const fixture = await openReviewGroup(api);
  root(fixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
  await waitForText(fixture, '€7.40');
  const firstReview = childPosts(api, '/child-review')[0];
  expect(firstReview?.body?.['participantIds']).toEqual(['alice', 'bob', 'carol']);
  expect(root(fixture).querySelector('oc-modal-sheet dialog')?.textContent)
    .not.toContain('Peter Otieno');
  fixture.destroy();
});

it.each(['unavailable', 'network', 'malformed'])(
  'shows assistant discovery %s as an error with retry', async failure => {
    const api = reviewFixture();
    let attempts = 0;
    function failingAssistants(request: RequestRecord): Response | Promise<Response> | undefined {
      if (request.url !== '/api/assistants') return undefined;
      attempts += 1;
      if (attempts > 1) return reply({ rows: [reviewAssistant] });
      if (failure === 'network') return Promise.reject(new TypeError('Connection lost'));
      if (failure === 'malformed') return reply({ rows: 'invalid' });
      return reply({ status: 'unavailable' }, 503);
    }
    api.override(failingAssistants);
    const fixture = await openReviewGroup(api);
    typeDraft(fixture, '@agent please compare these');
    await waitForText(fixture, 'Assistants could not be loaded');
    expect(root(fixture).textContent).not.toContain('No assistants are available');
    buttonNamed(fixture, 'Try assistants again').click();
    await waitForText(fixture, 'Typing @agent is plain text');
    expect(attempts).toBe(2);
    fixture.destroy();
  });

it('keeps mention guidance below the composer while typing', async () => {
  const api = reviewFixture();
  const fixture = await openReviewGroup(api);
  typeDraft(fixture, '@agent please compare these');
  const composer = root(fixture).querySelector('.composer-wrap');
  const guidance = root(fixture).querySelector('.child-mention-guidance');
  expect(composer?.compareDocumentPosition(guidance!))
    .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  fixture.destroy();
});

it('starts once with the original review and checks the original id after an uncertain reply',
  async () => {
    const api = reviewFixture();
    let startCount = 0;
    function lostStart(request: RequestRecord): Response | undefined {
      if (request.url === '/api/assistants') return reply({ rows: [reviewAssistant] });
      if (request.url.endsWith('/child-review')) return reply({
        requestId: request.body?.['requestId'], sourceMessageId: 'event-3',
        assistantId: 'team-sales', participantIds: ['alice', 'bob'],
        allowanceBoundCents: 740, payingGroupId: 'paying-team',
        review: 'signed-review', expiresAt: Date.now() + 600_000,
      });
      if (request.url.endsWith('/children') && request.method === 'POST') {
        startCount += 1;
        return reply({ status: 'unavailable' }, 503);
      }
      if (request.url.includes('/children/') && request.method === 'GET') {
        return reply({ state: 'unknown' });
      }
      return undefined;
    }
    api.override(lostStart);
    const fixture = await openReviewGroup(api);
    root(fixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
    await waitForText(fixture, '€7.40');
    buttonNamed(fixture, 'Start child thread').click();
    buttonNamed(fixture, 'Start child thread').click();
    // Wait for the response; the pending status button appears before it arrives.
    await waitForText(fixture, 'Start not confirmed. Check the same request status.');
    expect(root(fixture).querySelector('oc-modal-sheet dialog[open]')).toBeNull();
    await vi.waitFor(() => expect(buttonNamed(fixture, 'Check status').disabled).toBe(false));
    buttonNamed(fixture, 'Check status').click();
    await settle(fixture);
    const start = childPosts(api, '/children')[0];
    expect(startCount).toBe(1);
    expect(start?.body).toMatchObject({ sourceMessageId: 'event-3', review: 'signed-review' });
    expect(api.requests.some(request => request.url.endsWith(
      `/children/${String(start?.body?.['requestId'])}`))).toBe(true);
    const checksBeforeRefresh = api.requests.filter(request =>
      request.method === 'GET' && request.url.includes('/children/')).length;
    fixture.destroy();
    TestBed.resetTestingModule();
    const refreshed = await openReviewGroup(api);
    await vi.waitFor(() => expect(api.requests.filter(request =>
      request.method === 'GET' && request.url.includes('/children/')).length)
      .toBeGreaterThan(checksBeforeRefresh));
    expect(childPosts(api, '/children')).toHaveLength(1);
    expect(root(refreshed).querySelector('.child-review-action')).toBeNull();
    refreshed.destroy();
  });

it('hides the action when the shared assistant is revoked and clears text on review denial',
  async () => {
    const api = reviewFixture();
    function revoked(request: RequestRecord): Response | undefined {
      if (request.url === '/api/assistants') {
        return reply({ rows: [{ ...reviewAssistant, canStartSession: false }] });
      }
      return undefined;
    }
    api.override(revoked);
    const fixture = await openReviewGroup(api);
    expect(root(fixture).querySelector('.child-review-action')).toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();

    const deniedApi = reviewFixture();
    function denied(request: RequestRecord): Response | undefined {
      if (request.url === '/api/assistants') return reply({ rows: [reviewAssistant] });
      if (request.url.endsWith('/child-review')) return reply({ status: 'refused' }, 403);
      return undefined;
    }
    deniedApi.override(denied);
    const deniedFixture = await openReviewGroup(deniedApi);
    root(deniedFixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
    await waitForText(deniedFixture, 'You no longer have access');
    expect(root(deniedFixture).textContent).not.toContain('Compare the two delivery proposals');
    expect(root(deniedFixture).querySelector('oc-modal-sheet dialog[open]')).toBeNull();
    deniedFixture.destroy();
  });

it('requires a fresh review after expiry and keeps the start request out of the log', async () => {
  const api = reviewFixture();
  let reviews = 0;
  function expired(request: RequestRecord): Response | undefined {
    if (request.url === '/api/assistants') return reply({ rows: [reviewAssistant] });
    if (request.url.endsWith('/child-review')) {
      reviews += 1;
      return reply({ requestId: request.body?.['requestId'], sourceMessageId: 'event-3',
        assistantId: 'team-sales', participantIds: ['alice', 'bob'],
        allowanceBoundCents: 740, payingGroupId: 'paying-team',
        review: 'expired-review', expiresAt: Date.now() - 1 });
    }
    return undefined;
  }
  api.override(expired);
  const fixture = await openReviewGroup(api);
  root(fixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
  await waitForText(fixture, '€7.40');
  buttonNamed(fixture, 'Start child thread').click();
  await waitForText(fixture, 'This review expired');
  expect(childPosts(api, '/children')).toHaveLength(0);
  buttonNamed(fixture, 'Review again').click();
  await vi.waitFor(() => expect(reviews).toBe(2));
  fixture.destroy();
});

it('resets the audience and requests a new signed review after review_stale', async () => {
  const api = reviewFixture();
  api.addParticipantAfterSource();
  const reviews: RequestRecord[] = [];
  function stale(request: RequestRecord): Response | undefined {
    if (request.url === '/api/assistants') return reply({ rows: [reviewAssistant] });
    if (request.url.endsWith('/child-review')) {
      reviews.push(request);
      return reply({ requestId: request.body?.['requestId'], sourceMessageId: 'event-3',
        assistantId: 'team-sales', participantIds: request.body?.['participantIds'],
        allowanceBoundCents: 740, payingGroupId: 'paying-team',
        review: `signed-${reviews.length}`, expiresAt: Date.now() + 600_000 });
    }
    if (request.url.endsWith('/children') && request.method === 'POST') {
      return reply({ status: 'review_stale' }, 409);
    }
    return undefined;
  }
  api.override(stale);
  const fixture = await openReviewGroup(api);
  root(fixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
  await waitForText(fixture, '€7.40');
  root(fixture).querySelector<HTMLInputElement>('input[value="only-me"]')?.click();
  await settle(fixture);
  buttonNamed(fixture, 'Start child thread').click();
  await waitForText(fixture, 'Access changed. Review the request again.');
  buttonNamed(fixture, 'Review again').click();
  await vi.waitFor(() => expect(reviews).toHaveLength(3));
  expect(reviews[1]?.body?.['participantIds']).toEqual(['alice']);
  expect(reviews[2]?.body?.['participantIds']).toEqual(['alice', 'bob', 'carol']);
  expect(reviews[2]?.body?.['requestId']).not.toBe(reviews[1]?.body?.['requestId']);
  fixture.destroy();
});

it('offers another review after a temporary failure without claiming a child exists', async () => {
  const api = reviewFixture();
  let reviewCount = 0;
  function unavailableOnce(request: RequestRecord): Response | undefined {
    if (request.url === '/api/assistants') return reply({ rows: [reviewAssistant] });
    if (request.url.endsWith('/child-review')) {
      reviewCount += 1;
      if (reviewCount === 1) return reply({ status: 'unavailable' }, 503);
      return reply({ requestId: request.body?.['requestId'], sourceMessageId: 'event-3',
        assistantId: 'team-sales', participantIds: ['alice', 'bob'],
        allowanceBoundCents: 740, payingGroupId: 'paying-team',
        review: 'signed-review', expiresAt: Date.now() + 600_000 });
    }
    return undefined;
  }
  api.override(unavailableOnce);
  const fixture = await openReviewGroup(api);
  root(fixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
  await waitForText(fixture, 'Review unavailable. Try again.');
  expect(root(fixture).textContent).not.toContain('Child thread queued');
  expect(childPosts(api, '/children')).toHaveLength(0);
  buttonNamed(fixture, 'Review again').click();
  await waitForText(fixture, '€7.40');
  expect(reviewCount).toBe(2);
  fixture.destroy();
});

it('discards a late review after the group chat loses access', async () => {
  const api = reviewFixture();
  let releaseReview: ((response: Response) => void) | undefined;
  function holdReview(resolve: (response: Response) => void): void {
    releaseReview = resolve;
  }
  function delayed(request: RequestRecord): Response | Promise<Response> | undefined {
    if (request.url === '/api/assistants') return reply({ rows: [reviewAssistant] });
    if (request.url.endsWith('/child-review')) {
      return new Promise<Response>(holdReview);
    }
    return undefined;
  }
  api.override(delayed);
  const fixture = await openReviewGroup(api);
  root(fixture).querySelector<HTMLButtonElement>('.child-review-action')?.click();
  await waitForText(fixture, 'Checking this request');
  api.sockets.at(-1)?.onclose?.(new CloseEvent('close', { code: 1008 }));
  await waitForText(fixture, 'You no longer have access');
  releaseReview?.(reply({ requestId: 'late', sourceMessageId: 'event-3',
    assistantId: 'team-sales', participantIds: ['alice'],
    allowanceBoundCents: 740, payingGroupId: 'private-payer',
    review: 'late-review', expiresAt: Date.now() + 600_000 }));
  await settle(fixture);
  expect(root(fixture).textContent).not.toContain('Compare the two delivery proposals');
  expect(root(fixture).textContent).not.toContain('private-payer');
  expect(root(fixture).querySelector('oc-modal-sheet dialog[open]')).toBeNull();
  fixture.destroy();
});
