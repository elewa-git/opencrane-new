import { By } from '@angular/platform-browser';
import { assert, afterEach, it, vi } from 'vitest';
import { chatMessageSchema, computerStateSchema } from '@opencrane/protocol/chat';
import { ConversationEvent } from '../../../../../../state/conversations/conversation-event.types';
import { DirectResult } from '../../../../../../state/conversations/direct/requests/chat-api.types';
import { SessionExecutionMode } from '../../../../../../state/conversations/session-mode.types';
import { ChatEndpoint } from '../../../../../../test/support/conversations/chat-endpoints';
import { ConversationMode } from '../../../../../../state/conversations/list/conversation-list.types';
import { ChatComposerComponent } from '../../elements/chat-composer.component';
import type { SocketLike } from '../../../../../../state/connection/websocket.types';
import { readSubscription, reply } from '../../../../../../test/support/conversations/direct/direct-chat-http';
import type { RequestRecord } from '../../../../../../test/support/conversations/direct/direct-chat-http.types';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { fixtureElement as root } from '../../../../../../test/support/fixture-element';
import {
  changeRecipient, clickButton, findControl, rowWithText, visibleRows, chooseColleague,
  enterMessage, messageField, searchField, settle, typeDraft, waitForText,
} from '../../../../../../test/support/conversations/direct/direct-chat-controls';
import {
  createFetchFixture, mountWithoutReady, cleanUpDirectChatTest, mount, openExisting,
  messagePosts, eventRow, assertOnlyHumanRequests, isPost, isListRead, waitForEmptyDraft,
  colleagues, settleAnimationFrames,
} from '../../../../../../test/support/conversations/direct/direct-chat-fixture';

const rateLimit = 'rate limit';
const expectedSubscription = 'subscribe';
const earlierText = '@agent is just text';
const laterText = 'After joining again';
const updates = chatMessageSchema.options[0].shape.type.enum;

afterEach(cleanUpDirectChatTest);

async function followsNewestMessages(): Promise<void>
{
  const api = createFetchFixture();
  api.seedExistingHistory(40);
  const fixture = await mount(api);
  const transcript = findControl<HTMLElement>(fixture, '.transcript');
  if (!transcript)
    throw new Error('Expected transcript');
  Object.defineProperty(transcript, 'scrollHeight', { configurable: true, value: 1500 });
  Object.defineProperty(transcript, 'clientHeight', { configurable: true, value: 200 });
  await openExisting(fixture);
  function scrolledToEnd(): void
  {
    assert.strictEqual(transcript?.scrollTop, 1500);
  }
  await vi.waitFor(scrolledToEnd);
  transcript.scrollTop = 100;
  transcript.dispatchEvent(new Event('scroll'));
  const socket = api.sockets.at(-1);
  const incoming = { version: 1, topic: 'conversation', type: updates.event, conversationId: 'existing',
    position: 41, generation: 1, row: eventRow(41, 'bob', 'New reply below') };
  socket?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(incoming) }));
  await settle(fixture);
  await settleAnimationFrames();
  assert.strictEqual(transcript.scrollTop, 100);
  fixture.destroy();
}

it('scrolls loaded and new messages to the end unless the person has scrolled up', followsNewestMessages);

async function keepsSeparateDrafts(): Promise<void>
{
  const fixture = await mount();
  await openExisting(fixture);
  typeDraft(fixture, 'Only for Grace');
  changeRecipient(fixture);
  await chooseColleague(fixture, 'Chris Njeri');
  assert.strictEqual(messageField(fixture).value, '');
  await openExisting(fixture);
  assert.strictEqual(messageField(fixture).value, 'Only for Grace');
  fixture.destroy();
}

it('keeps separate drafts for a conversation and a new recipient', keepsSeparateDrafts);

async function keepsDraftsWithTheirGroupConversation(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openExisting(fixture);
  typeDraft(fixture, 'Private direct note');
  const groupRow = rowWithText<HTMLButtonElement>(root(fixture), '.conversation-row', 'Chris Njeri');
  groupRow?.click();
  await settle(fixture);
  assert.strictEqual(messageField(fixture).value, '');
  typeDraft(fixture, 'Group-only note');
  await openExisting(fixture);
  assert.strictEqual(messageField(fixture).value, 'Private direct note');
  const reopenedGroup = rowWithText<HTMLButtonElement>(
    root(fixture), '.conversation-row', 'Chris Njeri',
  );
  reopenedGroup?.click();
  await settle(fixture);
  assert.strictEqual(messageField(fixture).value, 'Group-only note');
  fixture.destroy();
}

it('keeps each draft with its direct or group conversation', keepsDraftsWithTheirGroupConversation);

async function refreshesCurrentSearch(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  function failSearch(request: RequestRecord): Response | undefined
  {
    if (request.url.includes('/colleagues'))
      return reply({}, 503);
    return undefined;
  }
  api.override(failSearch);
  const field = searchField(fixture);
  field.value = 'Nobody';
  field.dispatchEvent(new Event('input'));
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Could not search colleagues. Try again.');
  assert.notInclude(root(fixture).textContent, 'No colleagues match');
  assert.lengthOf(visibleRows(fixture, '.colleague-option'), 0);
  api.clearOverride();
  field.value = 'Chris';
  field.dispatchEvent(new Event('input'));
  await settle(fixture);
  clickButton(fixture, 'Refresh');
  await settle(fixture);
  assert.strictEqual(searchField(fixture).value, 'Chris');
  const options = findControl(fixture, '.colleague-options');
  assert.include(options?.textContent, 'Chris Njeri');
  assert.notInclude(options?.textContent, 'Grace Achieng');
  fixture.destroy();
}

it('shows search failures honestly and refreshes the typed query', refreshesCurrentSearch);

async function sendsHumanRequestsOnly(): Promise<void>
{
    const api = createFetchFixture();
    const fixture = await mount(api);
    await chooseColleague(fixture, 'Grace Achieng');
    enterMessage(fixture, 'Ordinary text @agent');
    await settle(fixture);
    assertOnlyHumanRequests(api);
    assert.isNull(findControl(fixture, '#attach-toggle'));
    assert.notInclude(root(fixture).textContent, 'Agent session');
    assert.notInclude(root(fixture).textContent, 'Message your agent');
    assert.isNull(findControl(fixture, '[aria-label="Stop"]'));
    fixture.destroy();
  }

it('counts zero turn and model requests on the real API paths and shows only direct controls',
  sendsHumanRequestsOnly);

async function detectsRealAiRequests(): Promise<void>
{
  const api = createFetchFixture();
  const turn = { method: 'POST', body: JSON.stringify({ id: 'turn', text: 'AI request',
    executionMode: SessionExecutionMode.restricted }) };
  await fetch('/api/conversations/existing/messages', turn);
  const model = { method: 'POST', body: JSON.stringify({ model: 'test', input: 'AI request' }) };
  await fetch('/v1/responses', model);
  assert.deepEqual(api.requestCounts, { turns: 1, models: 1 });
  function mustRefuseAi(): void
  {
    assertOnlyHumanRequests(api);
  }
  assert.throws(mustRefuseAi);
}

it('detects a turn on the messages path and a model call on the responses path', detectsRealAiRequests);

async function ignoresLateDirectoryReply(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  const held = deferredReply();
  function holdOlderSearch(request: RequestRecord): Promise<Response> | undefined
  {
    if (request.url.includes('q=g&'))
      return held.promise;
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
  function nextTask(resolve: () => void): void
  {
    setTimeout(resolve, 0);
  }
  await new Promise<void>(nextTask);
  await settle(fixture);
  assert.lengthOf(visibleRows(fixture, '.colleague-option'), 1);
  fixture.destroy();
}

it('ignores older recipient results while the query changes', ignoresLateDirectoryReply);

async function locksAfterCreateReceipt(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  const held = deferredReply();
  let firstRead = true;
  function holdFirstRead(request: RequestRecord): Promise<Response> | undefined
  {
    if (request.method === 'GET' && request.url.includes('/messages') && firstRead) {
      firstRead = false;
      return held.promise;
    }
    return undefined;
  }
  api.override(holdFirstRead);
  enterMessage(fixture, 'First message once');
  function createConfirmed(): void
  {
    fixture.detectChanges();
    assert.strictEqual(firstRead, false);
  }
  await vi.waitFor(createConfirmed);
  assert.strictEqual(messageField(fixture).readOnly, true);
  const composerField = messageField(fixture);
  composerField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const composer = fixture.debugElement.query(By.directive(ChatComposerComponent));
  composer.triggerEventHandler('submitted', 'First message once');
  assert.lengthOf(messagePosts(api), 0);
  held.release(reply({ rows: [], position: 0, generation: 1, computerState: computerStateSchema.enum.not_applicable }));
  await settle(fixture);
  assert.lengthOf(messagePosts(api), 1);
  assert.strictEqual(messageField(fixture).value, '');
  fixture.destroy();
}

it('keeps the composer locked after create while the first permission read is held', locksAfterCreateReceipt);

async function checksPermissionsWithoutPosting(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  let applying = true;
  function waitForPermissions(request: RequestRecord): Response | undefined
  {
    if (applying && request.url.includes('/messages')) {
      return reply({ status: DirectResult.Applying }, 425);
    }
    return undefined;
  }
  api.override(waitForPermissions);
  vi.useFakeTimers();
  enterMessage(fixture, 'Keep the first message');
  await vi.advanceTimersByTimeAsync(12_000);
  fixture.detectChanges();
  applying = false;
  clickButton(fixture, 'Check status');
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  assert.lengthOf(messagePosts(api), 0);
  assert.strictEqual(messageField(fixture).value, 'Keep the first message');
  assert.include(root(fixture).textContent, 'Permissions are ready');
  clickButton(fixture, 'Send again');
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  assert.lengthOf(messagePosts(api), 1);
  assert.strictEqual(messageField(fixture).value, '');
  fixture.destroy();
}

it('checks ready permissions without posting until Send again is chosen',
  checksPermissionsWithoutPosting);

async function restoresFocusAfterRefresh(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  function failList(request: RequestRecord): Response | undefined
  {
    if (isListRead(request))
      return reply({}, 503);
    return undefined;
  }
  api.override(failList);
  clickButton(fixture, 'Refresh');
  await settle(fixture);
  const refresh = findControl<HTMLButtonElement>(fixture, '.refresh-error button');
  if (!refresh)
    throw new Error('Expected refresh banner');
  api.clearOverride();
  refresh.focus();
  refresh.click();
  await settle(fixture);
  function composerHasFocus(): void
  {
    assert.strictEqual(document.activeElement, messageField(fixture));
  }
  await vi.waitFor(composerHasFocus);
  fixture.destroy();
}

it('restores focus to the composer after a successful banner refresh', restoresFocusAfterRefresh);

async function keepsDraftWhenPermissionReadFails(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  await chooseColleague(fixture, 'Grace Achieng');
  function failRead(request: RequestRecord): Response | undefined
  {
    if (request.method === 'GET' && request.url.includes('/messages'))
      return reply({}, 503);
    return undefined;
  }
  api.override(failRead);
  enterMessage(fixture, 'Keep this unsent message');
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Could not check the new chat');
  assert.notInclude(root(fixture).textContent, 'Permissions are still being applied');
  assert.lengthOf(messagePosts(api), 0);
  assert.strictEqual(messageField(fixture).value, 'Keep this unsent message');
  fixture.destroy();
}

it('keeps an unsent draft after an unavailable permission read without claiming a delay',
  keepsDraftWhenPermissionReadFails);

async function waitsForFontsBeforeScrolling(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  const transcript = findControl<HTMLElement>(fixture, '.transcript');
  if (!transcript)
    throw new Error('Expected transcript');
  const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
  let finishFonts: () => void = missingFonts;
  function missingFonts(): void
  {
    throw new Error('Expected pending fonts');
  }
  function holdFonts(resolve: () => void): void
  {
    finishFonts = resolve;
  }
  const ready = new Promise<void>(holdFonts);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
  Object.defineProperty(transcript, 'scrollHeight', { configurable: true, value: 1500 });
  Object.defineProperty(transcript, 'clientHeight', { configurable: true, value: 200 });
  try {
    await openExisting(fixture);
    function waitForFrame(resolve: () => void): void
    {
      requestAnimationFrame(resolve);
    }
    await new Promise<void>(waitForFrame);
    assert.strictEqual(transcript.scrollTop, 0);
    Object.defineProperty(transcript, 'scrollHeight', { configurable: true, value: 2000 });
    finishFonts();
    function scrolledAfterFonts(): void
    {
      assert.strictEqual(transcript?.scrollTop, 2000);
    }
    await vi.waitFor(scrolledAfterFonts);
  } finally {
    finishFonts();
    if (originalFonts)
      Object.defineProperty(document, 'fonts', originalFonts);
    else
      Reflect.deleteProperty(document, 'fonts');
    fixture.destroy();
  }
}

it('waits for the fonts before scrolling the loaded transcript to the newest message',
  waitsForFontsBeforeScrolling);

async function doesNotAnnounceOtherEvents(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  const before = findControl(fixture, '[role="status"]')?.textContent;
  const row = { id: 'closed', position: 3, type: ConversationEvent.Closed,
    time: '2026-10-06T09:00:00Z', data: { conversationId: 'existing', closedBy: 'bob' } };
  const incoming = { version: 1, topic: 'conversation', type: updates.event, conversationId: 'existing',
    position: 3, generation: 1, row };
  const socket = api.sockets.at(-1);
  socket?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(incoming) }));
  await settle(fixture);
  assert.strictEqual(findControl(fixture, '[role="status"]')?.textContent, before);
  assert.notInclude(root(fixture).textContent, 'New message from');
  fixture.destroy();
}

it('does not announce a non-message event as a received message', doesNotAnnounceOtherEvents);

async function movesRecipientDraftIntoCreatedChat(): Promise<void>
{
  const fixture = await mount();
  await chooseColleague(fixture, 'Grace Achieng');
  typeDraft(fixture, 'First chat draft');
  changeRecipient(fixture);
  await chooseColleague(fixture, 'Grace Achieng');
  assert.strictEqual(messageField(fixture).value, 'First chat draft');
  enterMessage(fixture, 'First chat draft');
  await waitForEmptyDraft(fixture);
  await settle(fixture);
  changeRecipient(fixture);
  await chooseColleague(fixture, 'Grace Achieng');
  assert.strictEqual(messageField(fixture).value, '');
  fixture.destroy();
}

it('does not restore a sent recipient draft when starting another chat with the same person',
  movesRecipientDraftIntoCreatedChat);

async function subscribesOnceAfterSending(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  await settle(fixture);
  const socketCount = api.sockets.length;
  assert.lengthOf(api.sentSocketMessages, 1);
  enterMessage(fixture, 'Confirm the delivery');
  await waitForText(fixture, 'Saved. Refresh to read it in the transcript.');
  await settle(fixture);
  assert.lengthOf(api.sockets, socketCount);
  assert.lengthOf(api.sentSocketMessages, 1);
  fixture.destroy();
}
it('subscribes only once on a socket when a sent message refreshes history',
  subscribesOnceAfterSending);

async function reconnectsAfterBusyClose(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  await settle(fixture);
  const socket = api.sockets.at(-1);
  socket?.onclose?.(new CloseEvent('close', { code: 1013 }));
  fixture.detectChanges();
  assert.include(root(fixture).textContent, 'Reconnecting');
  assert.notInclude(root(fixture).textContent, 'You no longer have access');
  fixture.destroy();
}
it('shows reconnecting after a busy socket closes', reconnectsAfterBusyClose);

async function displaysFirstGroupMessageAfterApplyingRead(): Promise<void>
{
  const api = createFetchFixture();
  const fixture = await mount(api);
  let posted = false;
  let applyingReads = 0;
  let changingLists = 0;
  function temporarilyApplying(request: RequestRecord): Response | undefined
  {
    if (request.method === 'POST' && request.url.includes('/messages'))
      posted = true;
    if (!posted || request.method !== 'GET')
      return undefined;
    if (request.url.includes('/messages') && applyingReads++ === 0)
      return reply({}, 425);
    if (request.url === ChatEndpoint.Conversations && changingLists++ === 0)
      return reply({}, 409);
    return undefined;
  }
  api.override(temporarilyApplying);
  const host = root(fixture);
  const options = host.querySelectorAll<HTMLButtonElement>('.colleague-option');
  options[0]?.click();
  options[1]?.click();
  fixture.detectChanges();
  vi.useFakeTimers();
  enterMessage(fixture, 'First saved group message');
  await vi.advanceTimersByTimeAsync(1_000);
  fixture.detectChanges();
  assert.include(findControl(fixture, '.transcript')?.textContent, 'First saved group message');
  assert.lengthOf(api.sockets, 1);
  assert.notInclude(root(fixture).textContent, 'unavailable right now');
  assert.lengthOf(messagePosts(api), 1);
  fixture.destroy();
}

it('shows the first saved group message and opens live updates after applying reads',
  displaysFirstGroupMessageAfterApplyingRead);


async function catchesUpAfterOneLiveGap(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  await settle(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage)
    throw new Error('Expected a conversation socket');
  let reads = 0;
  const saved = eventRow(4, 'bob', 'Message after a live gap');
  function applyingThenCurrent(request: RequestRecord): Response | undefined
  {
    if (request.method !== 'GET' || !request.url.includes('/messages'))
      return undefined;
    reads += 1;
    if (reads === 1)
      return reply({}, 425);
    return reply({ rows: [eventRow(1, 'bob', 'Hello everyone'), saved],
      position: 4, generation: 1, computerState: computerStateSchema.enum.not_applicable });
  }
  api.override(applyingThenCurrent);
  vi.useFakeTimers();
  const update = { version: 1, topic: 'conversation', type: updates.event,
    conversationId: 'group-chat', position: 4, generation: 1, row: saved };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(update) }));
  await vi.advanceTimersByTimeAsync(1_000);
  fixture.detectChanges();
  assert.include(findControl(fixture, '.transcript')?.textContent, 'Message after a live gap');
  assert.strictEqual(reads, 2);
  fixture.destroy();
}

it('catches up a single live update after the projection briefly refuses the read',
  catchesUpAfterOneLiveGap);


async function closeDuringHistoryRetry(code: number)
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  await settle(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage || !socket.onclose)
    throw new Error('Expected a group socket');
  const saved = eventRow(4, 'alice', 'Saved while the socket was closed');
  const reads: RequestRecord[] = [];
  let applying = true;
  function historyReply(request: RequestRecord): Response | undefined
  {
    if (request.method !== 'GET' || !request.url.includes('/messages'))
      return undefined;
    reads.push(request);
    if (applying)
      return reply({}, 425);
    return reply({ rows: [eventRow(1, 'bob', 'Hello everyone'), saved],
      position: 4, generation: 1, computerState: computerStateSchema.enum.not_applicable });
  }
  api.override(historyReply);
  api.pauseSocketOpening();
  vi.useFakeTimers();
  const update = { version: 1, topic: 'conversation', type: updates.event,
    conversationId: 'group-chat', position: 4, generation: 1, row: saved };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(update) }));
  await vi.advanceTimersByTimeAsync(0);
  assert.lengthOf(reads, 1);
  socket.onclose(new CloseEvent('close', { code }));
  return { api, fixture, reads, finishApplying(this: void)
  {
    applying = false;
  } };
}

async function stopsHistoryOnSocketClose(code: number): Promise<void>
{
  const { fixture, reads } = await closeDuringHistoryRetry(code);
  assert.strictEqual(reads[0]?.signal?.aborted, true);
  await vi.advanceTimersByTimeAsync(1_000);
  fixture.detectChanges();
  assert.lengthOf(reads, 1);
  assert.include(findControl(fixture, '.transcript')?.textContent, 'Hello everyone');
  fixture.destroy();
}

it.each([1000, 1006, 1013])('stops history retries immediately on socket close %i',
  stopsHistoryOnSocketClose);

async function catchesUpAfterClosedRetry(): Promise<void>
{
  const { api, fixture, reads, finishApplying } = await closeDuringHistoryRetry(1013);
  await vi.advanceTimersByTimeAsync(1_000);
  fixture.detectChanges();
  finishApplying();
  const replacement = api.sockets.at(-1);
  assert.lengthOf(api.sockets, 2);
  replacement?.onopen?.(new Event('open'));
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  assert.include(findControl(fixture, '.transcript')?.textContent, 'Saved while the socket was closed');
  assert.lengthOf(reads, 2);
  assert.strictEqual(reads[1]?.signal?.aborted, false);
  assert.lengthOf(api.sentSocketMessages, 2);
  assert.deepInclude(readSubscription(api.sentSocketMessages[1]), { since: 4 });
  fixture.destroy();
}

it('reads saved group messages again after a socket closes during history retries',
  catchesUpAfterClosedRetry);

async function abortsReplacedHistory(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  await settle(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage)
    throw new Error('Expected a group socket');
  const held = deferredReply();
  const reads: RequestRecord[] = [];
  const saved = eventRow(4, 'alice', 'Current saved message');
  function historyReply(request: RequestRecord): Response | Promise<Response> | undefined
  {
    if (request.method !== 'GET' || !request.url.includes('/messages'))
      return undefined;
    reads.push(request);
    if (reads.length === 1)
      return held.promise;
    return reply({ rows: [saved], position: 4, generation: 1,
      computerState: computerStateSchema.enum.not_applicable });
  }
  api.override(historyReply);
  const resync = { version: 1, topic: 'conversation', type: updates.resync,
    conversationId: 'group-chat', position: 4, generation: 1 };
  const incoming = new MessageEvent('message', { data: JSON.stringify(resync) });
  socket.onmessage(incoming);
  await settle(fixture);
  assert.strictEqual(reads[0]?.signal?.aborted, false);
  socket.onmessage(incoming);
  assert.strictEqual(reads[0]?.signal?.aborted, true);
  await waitForText(fixture, 'Current saved message');
  held.release(reply({ rows: [eventRow(3, 'bob', 'Replaced history reply')],
    position: 3, generation: 1, computerState: computerStateSchema.enum.not_applicable }));
  await settle(fixture);
  assert.lengthOf(reads, 2);
  assert.include(findControl(fixture, '.transcript')?.textContent, 'Current saved message');
  assert.notInclude(root(fixture).textContent, 'Replaced history reply');
  fixture.destroy();
}

it('aborts an older history read before replacing it and ignores its late reply',
  abortsReplacedHistory);

function deliverChatRow(socket: SocketLike, conversationId: string,
  row: ReturnType<typeof eventRow>): void
{
  const update = { version: 1, topic: 'conversation', type: updates.event, conversationId,
    position: row.position, generation: 1, row };
  socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(update) }));
}

async function liveMessageDuringGroupRead(continuation?: Response)
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mountWithoutReady(api, 'group-chat');
  await waitForText(fixture, 'Hello everyone');
  await settle(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage)
    throw new Error('Expected a group socket');

  const held = deferredReply();
  const reads: RequestRecord[] = [];
  function holdHistory(request: RequestRecord): Promise<Response> | undefined
  {
    if (request.method !== 'GET' || !request.url.includes('/messages'))
      return undefined;
    reads.push(request);
    if (reads.length === 2 && continuation)
      return Promise.resolve(continuation);
    return held.promise;
  }
  api.override(holdHistory);
  const message = 'Confirm the delivery';
  enterMessage(fixture, message);
  await settle(fixture);
  assert.lengthOf(reads, 1);
  const live = eventRow(3, 'alice', message);
  live.id = String(messagePosts(api)[0]?.body?.['id']);
  deliverChatRow(socket, 'group-chat', live);
  await waitForText(fixture, message);
  const rows = [eventRow(1, 'bob', 'Hello everyone'), eventRow(2, 'carol', '@agent is just text')];
  const earlier = { rows, position: 2, generation: 1, computerState: computerStateSchema.enum.not_applicable };
  return { api, fixture, socket, reads, message, held, earlier };
}

async function keepsLiveGroupMessage(): Promise<void>
{
  const { api, fixture, socket, reads, message, held, earlier } = await liveMessageDuringGroupRead();
  held.release(reply(earlier));
  await settle(fixture);
  const transcript = findControl(fixture, '.transcript');
  if (!transcript)
    throw new Error('Expected the group conversation transcript');
  assert.include(transcript.textContent, message);
  assert.lengthOf(transcript.querySelectorAll('article.own'), 1);
  deliverChatRow(socket, 'group-chat', eventRow(4, 'bob', 'All set'));
  await settle(fixture);
  assert.include(transcript.textContent, 'All set');
  assert.lengthOf(reads, 1);
  assert.lengthOf(messagePosts(api), 1);
  fixture.destroy();
}

it('keeps the sender’s live group message when an older history read finishes',
  keepsLiveGroupMessage);

async function replacesGroupHistory(): Promise<void>
{
  const { fixture, held, earlier, message } = await liveMessageDuringGroupRead();
  held.release(reply({ ...earlier, generation: 2 }));
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Hello everyone');
  assert.notInclude(root(fixture).textContent, message);
  fixture.destroy();
}

it('accepts a new generation even if a live message appeared first', replacesGroupHistory);

async function narrowsGroupHistory(paged: boolean): Promise<void>
{
  const allowed = eventRow(5, 'bob', 'After joining again');
  const current = { rows: [allowed], position: 5, generation: 1, computerState: computerStateSchema.enum.not_applicable };
  const continuation = paged ? reply(current) : undefined;
  const { fixture, held, earlier, message } = await liveMessageDuringGroupRead(continuation);
  const narrowed = { ...earlier, rows: earlier.rows.slice(1) };
  const first = paged ? { ...earlier, position: 3 } : narrowed;
  held.release(reply(first));
  await settle(fixture);
  assert.notInclude(root(fixture).textContent, 'Hello everyone');
  assert.notInclude(root(fixture).textContent, message);
  const visible = paged ? laterText : earlierText;
  assert.include(root(fixture).textContent, visible);
  fixture.destroy();
}

it.each([false, true])('hides earlier group history after rejoining, paged %s', narrowsGroupHistory);

async function refusesGroupHistory(): Promise<void>
{
  const { fixture, held, message } = await liveMessageDuringGroupRead();
  held.release(reply({}, 403));
  await settle(fixture);
  assert.include(root(fixture).textContent, 'You no longer have access');
  assert.notInclude(root(fixture).textContent, message);
  assert.lengthOf(visibleRows(fixture, 'article.message, textarea'), 0);
  fixture.destroy();
}

it('clears live messages when the history read refuses access', refusesGroupHistory);

async function retainsRateLimitedChat(mode: string, viewportWidth: number): Promise<void>
{
  vi.stubGlobal('innerWidth', viewportWidth);
  const api = createFetchFixture();
  let conversationId = 'existing';
  if (mode === ConversationMode.Group) {
    api.addGroupConversation();
    conversationId = 'group-chat';
  }
  const rows = [eventRow(1, 'bob', 'First saved message'),
    eventRow(2, 'alice', 'Second saved message')];
  function savedHistory(request: RequestRecord): Response | undefined
  {
    if (request.method === 'POST' && request.url.includes('/messages'))
      return reply({}, 503);
    if (request.method !== 'GET' || !request.url.includes('/messages'))
      return undefined;
    return reply({ rows, position: rows.length, generation: 1,
      computerState: computerStateSchema.enum.not_applicable });
  }
  api.override(savedHistory);
  const fixture = await mountWithoutReady(api, conversationId);
  await waitForText(fixture, 'Second saved message');
  await settle(fixture);
  enterMessage(fixture, 'An uncertain message');
  await settle(fixture);
  const posts = api.requests.filter(isPost);
  assert.lengthOf(posts, 1);
  typeDraft(fixture, 'Keep this draft');
  const socket = api.sockets.at(-1);
  if (!socket)
    throw new Error('Expected an open chat socket');
  const applied = eventRow(3, 'bob', 'Applied before the close');
  rows.push(applied);
  deliverChatRow(socket, conversationId, applied);
  await settle(fixture);
  api.pauseSocketOpening();
  vi.useFakeTimers();
  socket.onclose?.(new CloseEvent('close', { code: 1013, reason: rateLimit }));
  fixture.detectChanges();
  assert.include(root(fixture).textContent, 'Reconnecting');
  assert.include(root(fixture).textContent, 'Applied before the close');
  assert.strictEqual(messageField(fixture).value, 'Keep this draft');
  assert.strictEqual(fixture.componentInstance['page'].selectedConversationId(), conversationId);
  assert.strictEqual(fixture.componentInstance['page']['history']['position'], 3);
  rows.push(eventRow(4, 'bob', 'Saved while disconnected'));
  await vi.advanceTimersByTimeAsync(500);
  assert.lengthOf(api.sockets, 2);
  const replacement = api.sockets[1];
  if (!replacement)
    throw new Error('Expected a replacement socket');
  replacement.onopen?.(new Event('open'));
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  function hasResumedSubscription(): void
  {
    fixture.detectChanges();
    assert.lengthOf(api.sentSocketMessages, 2);
  }
  await vi.waitFor(hasResumedSubscription);
  assert.deepEqual(readSubscription(api.sentSocketMessages[1]), {
    type: expectedSubscription, topic: 'conversation', conversationId, since: 4, generation: 1,
  });
  deliverChatRow(replacement, conversationId, rows[3]!);
  deliverChatRow(replacement, conversationId, eventRow(5, 'bob', 'Live after reconnect'));
  fixture.detectChanges();
  assert.lengthOf(visibleRows(fixture, 'article.message'), 5);
  assert.include(root(fixture).textContent, 'Saved while disconnected');
  assert.include(root(fixture).textContent, 'Live after reconnect');
  assert.strictEqual(messageField(fixture).value, 'Keep this draft');
  assert.lengthOf(api.sentSocketMessages, 2);
  assert.deepEqual(api.requests.filter(isPost), posts);
  assert.deepEqual(api.requestCounts, { turns: 0, models: 0 });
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

async function revokedDuringReconnect(viewportWidth: number): Promise<void>
{
  vi.stubGlobal('innerWidth', viewportWidth);
  const api = createFetchFixture();
  const fixture = await mount(api);
  await openExisting(fixture);
  typeDraft(fixture, 'Private waiting draft');
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage)
    throw new Error('Expected an open chat socket');
  const oldReceive = socket.onmessage;
  const held = deferredReply();
  function holdHistory(request: RequestRecord): Promise<Response> | undefined
  {
    if (request.method === 'GET' && request.url.includes('/messages'))
      return held.promise;
    return undefined;
  }
  api.override(holdHistory);
  api.pauseSocketOpening();
  vi.useFakeTimers();
  socket.onclose?.(new CloseEvent('close', { code: 1013, reason: rateLimit }));
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(500);
  const replacement = api.sockets.at(-1);
  replacement?.onopen?.(new Event('open'));
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  // Represent removal during the wait by the server refusing the replacement connection.
  replacement?.onclose?.(new CloseEvent('close', { code: 1008 }));
  held.release(reply({ rows: [eventRow(3, 'bob', 'Late protected history')],
    position: 3, generation: 1, computerState: computerStateSchema.enum.not_applicable }));
  const late = { version: 1, topic: 'conversation', type: updates.event,
    conversationId: 'existing', position: 4, generation: 1,
    row: eventRow(4, 'bob', 'Late protected socket message') };
  oldReceive(new MessageEvent('message', { data: JSON.stringify(late) }));
  await vi.advanceTimersByTimeAsync(1000);
  fixture.detectChanges();
  assert.include(root(fixture).textContent, 'You no longer have access');
  assert.lengthOf(visibleRows(fixture, 'article.message, textarea'), 0);
  assert.notInclude(root(fixture).textContent, 'Late protected');
  assert.strictEqual(fixture.componentInstance['page']['history']['position'], 0);
  assert.strictEqual(fixture.componentInstance['page'].drafts.draft(), '');
  assert.strictEqual(fixture.componentInstance['page'].selectedConversationId(), '');
  assert.lengthOf(api.sockets, 2);
  fixture.destroy();
}

it.each([390, 1280])(
  'never restores a chat revoked during the rate-limit reconnect wait at %ipx',
  revokedDuringReconnect);
