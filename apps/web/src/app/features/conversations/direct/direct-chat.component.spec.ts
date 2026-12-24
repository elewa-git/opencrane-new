import { type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { ChatComposerComponent } from '../elements/chat-composer.component';
import { DirectChatComponent } from './direct-chat.component';
import { WebSocketService } from '../../../../../state/connection/websocket.service';
import {
  readSubscription, reply, requestId, requestText,
} from '../../../../../test/support/conversations/direct/direct-chat-http';
import type { RequestRecord } from '../../../../../test/support/conversations/direct/direct-chat-http.types';
import { deferredReply } from '../../../../../test/support/deferred-reply';
import { fixtureElement as root } from '../../../../../test/support/fixture-element';
import {
  buttonNamed, chooseColleague, enterMessage, messageField, searchField, settle, typeDraft, waitForText,
} from '../../../../../test/support/conversations/direct/direct-chat-controls';
import {
  createFetchFixture, conversation, mountWithoutReady, cleanUpDirectChatTest, mount,
  openExisting, messagePosts, eventRow, assertOnlyHumanRequests, isPost, isListRead,
  waitForEmptyDraft, isCreatePost, colleagues, settleAnimationFrames,
} from '../../../../../test/support/conversations/direct/direct-chat-fixture';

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
  const subscription = readSubscription(sentSubscription);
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
  const commandId = messageRequest && requestId(messageRequest);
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

function searchFor(fixture: ComponentFixture<DirectChatComponent>, query: string): void {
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
  const composer = fixture.debugElement.query(By.directive(ChatComposerComponent));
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
  expect(fixture.componentInstance['page'].selectedConversationId()).toBe('older-chat');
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
