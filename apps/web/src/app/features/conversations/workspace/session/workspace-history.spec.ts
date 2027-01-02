import { assert } from 'vitest';
import { chatFeedSchema, chatRowSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import type { SocketLike } from '../../../../../../state/connection/websocket.types';
import {
  installWorkspaceBrowser, createCaptureWorkspace, sendConversationRow, screenshotRow,
  runningToolRows, sendConversationReady,
} from '../../../../../../test/support/conversations/workspace/workspace-capture';

const missingIdentifier = '';
const wire = {
  event: 'event',
  select: 'select',
  policyClosure: '1008',
  posted: 'message.posted',
  uploaded: 'file.uploaded',
  read: 'read',
  replyFinished: 'agent.message_completed',
  idle: 'idle',
  outputLost: 'agent.output_lost',
  conversationList: '/api/conversations',
  privateCleared: 'private_output_cleared',
  refused: 'refused',
  turnStarted: 'agent.turn_started',
  fileChanged: 'agent.file_changed',
  privateReply: 'private_reply',
  toolFinished: 'agent.tool_call_finished',
  rateLimit: 'rate limit',
  ready: 'ready',
  personalNeeds: '/api/my/tools/needs',
  textDelta: 'agent.message_delta',
  subscribe: 'subscribe',
  appended: 'appended',
  created: 'created',
} as const;

installWorkspaceBrowser();

function replacementChatSocket()
{
  const send = vi.fn();
  const socket: SocketLike = {
    readyState: 1, onopen: null, onclose: null, onerror: null, onmessage: null,
    send, close: vi.fn(),
  };
  return { socket, send };
}

async function retainsRateLimitedSession(viewportWidth: number): Promise<void>
{
  vi.stubGlobal('innerWidth', viewportWidth);
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = context.fixture.componentInstance['chat'];
  context.setMessageStatus(0);
  assert.strictEqual(await chat.send('An uncertain message'), false);
  context.setMessageStatus(200);
  context.fixture.componentInstance['chat'].drafts.edit('Keep my draft');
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
  assert.lengthOf(posts, 1);
  vi.useFakeTimers();
  context.socket.onclose?.(new CloseEvent('close', { code: 1013, reason: wire.rateLimit }));
  context.fixture.detectChanges();
  assert.strictEqual(chat.selected(), 'chat');
  assert.strictEqual(chat['history']['position'], 3);
  assert.lengthOf(chat.rows(), 3);
  assert.strictEqual(context.fixture.componentInstance['draft'](), 'Keep my draft');
  assert.include(context.root.textContent, 'screen.png');
  assert.notInclude(context.root.textContent, 'You no longer have access');
  await vi.advanceTimersByTimeAsync(500);
  replacement.onopen?.(new Event('open'));
  context.fixture.detectChanges();
  const subscription = {
    type: wire.subscribe, topic: 'conversation', conversationId: 'chat', since: 3, generation: 1,
  };
  assert.deepEqual(send.mock.calls, [[JSON.stringify(subscription)]]);
  const finished = { id: 'finished', position: 4, type: wire.toolFinished,
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order' } };
  const completed = { id: 'completed', position: 5, type: wire.replyFinished,
    time: '2026-10-04T10:03:00Z', data: { turnId: 'message', text: 'Order read once' } };
  sendConversationRow(replacement, tool);
  sendConversationRow(replacement, finished);
  sendConversationRow(replacement, completed);
  sendConversationReady(replacement, 'chat', 5);
  context.fixture.detectChanges();
  assert.deepEqual(savedPositions(chat.rows()), [1, 2, 3, 4, 5]);
  assert.include(context.root.textContent, 'Order read once');
  assert.strictEqual(context.fixture.componentInstance['draft'](), 'Keep my draft');
  assert.strictEqual(chat.selected(), 'chat');
  assert.strictEqual(chat['history']['position'], 5);
  assert.deepEqual(context.postBodies, posts);
  assert.lengthOf(send.mock.calls, 1);
  context.fixture.destroy();
}

it.each([390, 1280])(
  'retains a rate-limited session at %ipx and resumes without resending uncertain work',
  retainsRateLimitedSession);

async function purgesRevokedReconnect(refusal: string, viewportWidth: number): Promise<void>
{
  vi.stubGlobal('innerWidth', viewportWidth);
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = context.fixture.componentInstance['chat'];
  context.fixture.componentInstance['chat'].drafts.edit('Private waiting draft');
  context.fixture.componentInstance['view'].previewFile('uploads/chat/screen/screen.png');
  context.setReply(503);
  await context.fixture.componentInstance['capture'].start('chat', []);
  context.setMessageStatus(0);
  await chat.send('Uncertain private message');
  context.setMessageStatus(200);
  const { socket: replacement } = replacementChatSocket();
  context.socketFactory.mockReturnValue(replacement);
  const oldReceive = context.socket.onmessage;
  vi.useFakeTimers();
  context.socket.onclose?.(new CloseEvent('close', { code: 1013, reason: wire.rateLimit }));
  context.fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(500);
  replacement.onopen?.(new Event('open'));
  context.fixture.detectChanges();
  const heldHistory = deferredReply();
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Expected the workspace HTTP fixture');
  function holdHistory(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages') && !init?.method)
      return heldHistory.promise;
    return originalFetch!(input, init);
  }
  http.mockImplementation(holdHistory);
  const refresh = chat.refresh();
  const receive = replacement.onmessage;
  if (refusal === wire.policyClosure) {
    replacement.onclose?.(new CloseEvent('close', { code: 1008 }));
  } else {
    const refused = { version: 1, topic: 'conversation', type: wire.refused,
      conversationId: 'chat', position: 1, generation: 1 };
    receive?.(new MessageEvent('message', { data: JSON.stringify(refused) }));
  }
  heldHistory.release(new Response(JSON.stringify({ rows: [screenshotRow(2)],
    position: 2, generation: 1, computerState: wire.ready })));
  await refresh;
  const late = { version: 1, topic: 'conversation', type: wire.event,
    conversationId: 'chat', position: 3, generation: 1, row: screenshotRow(3) };
  const lateEvent = new MessageEvent('message', { data: JSON.stringify(late) });
  oldReceive?.(lateEvent);
  receive?.(lateEvent);
  await vi.advanceTimersByTimeAsync(1000);
  context.fixture.detectChanges();
  assert.include(context.root.textContent, 'You no longer have access');
  assert.notInclude(context.root.textContent, 'screen.png');
  assert.deepEqual(chat.rows(), []);
  assert.strictEqual(chat.selected(), '');
  assert.strictEqual(chat['history']['position'], 0);
  assert.strictEqual(chat.queuedReference(), '');
  assert.isFalse(chat.queued());
  assert.strictEqual(context.fixture.componentInstance['draft'](), '');
  assert.strictEqual(context.fixture.componentInstance['view'].preview(), '');
  assert.deepEqual(context.fixture.componentInstance['capture'].state(), { phase: wire.idle });
  assert.strictEqual(location.search, '');
  assert.lengthOf(context.socketFactory.mock.calls, 2);
  context.fixture.destroy();
}

const revokedReconnectScenarios = [
  [wire.policyClosure, 390],
  [wire.policyClosure, 1280],
  [wire.refused, 390],
  [wire.refused, 1280],
] as const;

it.each(revokedReconnectScenarios)(
  'purges a session revoked during the rate-limit wait on %s at %ipx and ignores late replies',
  purgesRevokedReconnect);

async function cancelsReconnectAfterRefusedRead(viewportWidth: number): Promise<void>
{
  vi.stubGlobal('innerWidth', viewportWidth);
  const context = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = context.fixture.componentInstance['chat'];
  context.fixture.componentInstance['chat'].drafts.edit('Private draft during the wait');
  context.socket.onopen?.(new Event('open'));
  const oldReceive = context.socket.onmessage;
  vi.useFakeTimers();
  context.socket.onclose?.(new CloseEvent('close', { code: 1013, reason: wire.rateLimit }));
  context.fixture.detectChanges();
  context.denyFeedRead();
  await chat.refresh();
  await vi.advanceTimersByTimeAsync(1000);
  const late = { version: 1, topic: 'conversation', type: wire.event,
    conversationId: 'chat', position: 2, generation: 1, row: screenshotRow(2) };
  oldReceive?.(new MessageEvent('message', { data: JSON.stringify(late) }));
  context.fixture.detectChanges();
  assert.lengthOf(context.socketFactory.mock.calls, 1);
  assert.include(context.root.textContent, 'You no longer have access');
  assert.notInclude(context.root.textContent, 'screen.png');
  assert.deepEqual(chat.rows(), []);
  assert.strictEqual(chat.selected(), '');
  assert.strictEqual(chat['history']['position'], 0);
  assert.strictEqual(context.fixture.componentInstance['draft'](), '');
  context.fixture.destroy();
}

it.each([390, 1280])(
  'cancels the pending reconnect when a read reports revocation during the wait at %ipx',
  cancelsReconnectAfterRefusedRead);

function postedRow(position: number): ChatRow
{
  return { id: `message-${position}`, position, type: wire.posted,
    time: '2026-10-14T10:00:00Z', data: { text: `Saved message ${position}`, authorId: 'me' } };
}

function expectedPositions(first: number, last: number): number[]
{
  const positions: number[] = [];
  for (let position = first; position <= last; position++)
    positions.push(position);
  return positions;
}

function postedHistory(): ChatRow[]
{
  const positions = expectedPositions(1, 60);
  return positions.map(postedRow);
}

function savedPositions(rows: ChatRow[]): number[]
{
  return rows.map(savedPosition);
}

function savedPosition(row: ChatRow): number
{
  return row.position;
}

async function keepsStopOnLongReply(): Promise<void>
{
  const rows: ChatRow[] = [postedRow(1)];
  for (let index = 0; index < 55; index += 1) {
    rows.push({ id: `report-${index}`, position: index + 2, type: wire.textDelta,
      time: '2026-10-14T10:00:01Z',
      data: { turnId: 'message-1', messageId: 'reply', text: 'Working' } });
  }
  const capture = await createCaptureWorkspace(rows);
  assert.strictEqual(capture.fixture.componentInstance['chat'].active()?.id, 'message-1');
  assert.include(capture.root.textContent, 'Working');
  assert.isNotNull(capture.root.querySelector<HTMLButtonElement>('button.stop'));
  capture.fixture.destroy();
}
it('shows the active reply and Stop when a turn has more than 50 reports',
  keepsStopOnLongReply);

async function keepsTheVisibleMessage(viewportWidth: number): Promise<void>
{
  vi.stubGlobal('innerWidth', viewportWidth);
  const rows = postedHistory();
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  const transcript = capture.root.querySelector<HTMLElement>('.transcript');
  if (!transcript)
    throw new Error('Transcript is missing');
  assert.include(capture.calls, 'GET /api/conversations/chat/messages?tail=50');
  assert.deepEqual(savedPositions(chat.rows()), expectedPositions(11, 60));
  let height = 3000;
  function contentHeight(): number
  {
    return height;
  }
  const scrollHeight = { get: contentHeight };
  Object.defineProperty(transcript, 'scrollHeight', scrollHeight);
  transcript.scrollTop = 100;
  transcript.dispatchEvent(new Event('scroll'));
  capture.fixture.detectChanges();
  assert.include(capture.root.textContent, 'Loading older messages');
  height = 3300;
  function hasOldMessages(): void
  {
    assert.lengthOf(chat.rows(), 60);
  }
  await vi.waitFor(hasOldMessages);
  capture.fixture.detectChanges();
  function positionRestored(): void
  {
    assert.strictEqual(transcript?.scrollTop, 400);
  }
  await vi.waitFor(positionRestored);
  assert.deepEqual(savedPositions(chat.rows()), expectedPositions(1, 60));
  assert.include(capture.calls, 'GET /api/conversations/chat/messages?before=11&limit=50');
  capture.fixture.destroy();
}
it.each([390, 1280])('opens the newest messages and preserves scroll on older pages at %ipx',
  keepsTheVisibleMessage);

async function discardsReplacedPage(change: string): Promise<void>
{
  const rows = postedHistory();
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  const delayedPage = deferredReply();
  function holdOlderPage(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages?before='))
      return delayedPage.promise;
    return originalFetch!(input, init);
  }
  http.mockImplementation(holdOlderPage);
  const oldRead = chat.loadOlder();
  assert.strictEqual(chat.olderLoading(), true);
  if (change === wire.select)
    await chat.select('next-chat');
  else
    chat.newSession();
  assert.strictEqual(chat.olderLoading(), false);
  delayedPage.release(new Response(JSON.stringify({ rows: [postedRow(10)], position: 60,
    generation: 1, computerState: wire.ready, before: null })));
  await oldRead;
  assert.strictEqual(chat.olderLoading(), false);
  capture.fixture.destroy();
}
it.each([wire.select, 'new'] as const)(
  'clears an older-page loader when a %s conversation replaces the pending one',
  discardsReplacedPage);

async function preservesScrollThroughUpdate(): Promise<void>
{
  const rows = postedHistory();
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  const workspace = capture.fixture.componentInstance;
  const transcript = capture.root.querySelector<HTMLElement>('.transcript');
  if (!transcript)
    throw new Error('Transcript is missing');
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  const delayedPage = deferredReply();
  function holdOlderPage(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages?before='))
      return delayedPage.promise;
    return originalFetch!(input, init);
  }
  http.mockImplementation(holdOlderPage);
  let height = 3000;
  function contentHeight(): number
  {
    return height;
  }
  const scrollHeight = { get: contentHeight };
  Object.defineProperty(transcript, 'scrollHeight', scrollHeight);
  await new Promise(requestAnimationFrame);
  transcript.scrollTop = 100;
  const pending = workspace['loadOlder'](transcript);
  const liveRow = chatRowSchema.parse(postedRow(61));
  chat.transcript.confirm(liveRow);
  capture.fixture.detectChanges();
  await new Promise(requestAnimationFrame);
  assert.deepInclude(workspace['scroll'].pending, { top: 100, height: 3000 });
  height = 3300;
  delayedPage.release(new Response(JSON.stringify({ rows: [postedRow(10)], position: 61,
    generation: 1, computerState: wire.ready, before: null })));
  await pending;
  capture.fixture.detectChanges();
  assert.strictEqual(chat.olderFailure(), false);
  assert.include(savedPositions(chat.rows()), 10);
  function positionRestored(): void
  {
    assert.strictEqual(transcript?.scrollTop, 400);
  }
  await vi.waitFor(positionRestored);
  assert.isUndefined(workspace['scroll'].pending);
  capture.fixture.destroy();
}
it('keeps the scroll snapshot through a live row until the older page arrives',
  preservesScrollThroughUpdate);

async function retainsCurrentScroll(): Promise<void>
{
  const rows = postedHistory();
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  const workspace = capture.fixture.componentInstance;
  const transcript = capture.root.querySelector<HTMLElement>('.transcript');
  if (!transcript)
    throw new Error('Transcript is missing');
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  const pageA = deferredReply();
  const pageB = deferredReply();
  function holdOlderPages(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/chat/messages?before='))
      return pageA.promise;
    if (path.includes('/next-chat/messages?before='))
      return pageB.promise;
    return originalFetch!(input, init);
  }
  http.mockImplementation(holdOlderPages);
  let height = 3000;
  function contentHeight(): number
  {
    return height;
  }
  const scrollHeight = { get: contentHeight };
  Object.defineProperty(transcript, 'scrollHeight', scrollHeight);
  await new Promise(requestAnimationFrame);
  transcript.scrollTop = 100;
  const olderA = workspace['loadOlder'](transcript);
  await chat.select('next-chat');
  capture.fixture.detectChanges();
  transcript.scrollTop = 80;
  const olderB = workspace['loadOlder'](transcript);
  assert.deepInclude(workspace['scroll'].pending, {
    conversationId: 'next-chat', top: 80, height: 3000,
  });
  pageA.release(new Response(JSON.stringify({ rows: [postedRow(10)], position: 60,
    generation: 1, computerState: wire.ready, before: null })));
  await olderA;
  assert.deepInclude(workspace['scroll'].pending, {
    conversationId: 'next-chat', top: 80, height: 3000,
  });
  height = 3300;
  pageB.release(new Response(JSON.stringify({ rows: [postedRow(10)], position: 60,
    generation: 1, computerState: wire.ready, before: null })));
  await olderB;
  capture.fixture.detectChanges();
  function positionRestored(): void
  {
    assert.strictEqual(transcript?.scrollTop, 380);
  }
  await vi.waitFor(positionRestored);
  assert.isUndefined(workspace['scroll'].pending);
  capture.fixture.destroy();
}
it('keeps the new chat scroll snapshot when an old chat page finishes first',
  retainsCurrentScroll);

async function clearsUnchangedPage(): Promise<void>
{
  const rows = postedHistory();
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  const workspace = capture.fixture.componentInstance;
  const transcript = capture.root.querySelector<HTMLElement>('.transcript');
  if (!transcript)
    throw new Error('Transcript is missing');
  transcript.scrollTop = 100;
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  function orphanPage(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.includes('/messages?before='))
      return originalFetch!(input, init);
    const orphan = { id: 'orphan', position: 10, type: wire.textDelta,
      time: '2026-10-14T10:00:00Z',
      data: { turnId: 'missing', messageId: 'reply', text: 'Working' } };
    return Promise.resolve(new Response(JSON.stringify({ rows: [orphan], position: 60,
      generation: 1, computerState: wire.ready, before: null })));
  }
  http.mockImplementation(orphanPage);
  await workspace['loadOlder'](transcript);
  capture.fixture.detectChanges();
  assert.strictEqual(chat.olderFailure(), false);
  assert.isNull(chat.olderBefore());
  assert.lengthOf(chat.rows(), 51);
  assert.isUndefined(workspace['scroll'].pending);
  capture.fixture.destroy();
}
it('discards the scroll snapshot when an older page adds no rendered turn',
  clearsUnchangedPage);

async function clearsRefusedChat(): Promise<void>
{
  const rows = postedHistory();
  const capture = await createCaptureWorkspace(rows);
  const chat = capture.fixture.componentInstance['chat'];
  capture.denyFeedRead();
  assert.strictEqual(await chat.loadOlder(), false);
  assert.strictEqual(chat.denied(), true);
  assert.deepEqual(chat.rows(), []);
  assert.strictEqual(chat.selected(), '');
  assert.strictEqual(chat.olderLoading(), false);
  capture.fixture.destroy();
}
it('clears a checked conversation when an older-page read loses access',
  clearsRefusedChat);

/** Return one saved page at the requested projection generation. */
function historyPage(position: number, generation: number): Response
{
  const rows = [postedRow(position)];
  const page = chatFeedSchema.parse({ rows, position, generation, computerState: wire.ready });
  return Response.json(page);
}

/** A page from a rebuilt projection cannot be prepended to the old transcript. */
async function replacesHistoryAfterRebuild()
{
  const capture = await createCaptureWorkspace(postedHistory());
  const chat = capture.fixture.componentInstance['chat'];
  const requests = vi.mocked(fetch);
  requests.mockClear();
  requests.mockResolvedValueOnce(historyPage(7, 2));
  requests.mockResolvedValueOnce(historyPage(9, 2));

  assert.strictEqual(chat.olderBefore(), 11);
  assert.strictEqual(await chat.loadOlder(), false);
  assert.strictEqual(requests.mock.calls[0]?.[0], '/api/conversations/chat/messages?before=11&limit=50');
  assert.strictEqual(requests.mock.calls[1]?.[0], '/api/conversations/chat/messages?tail=50');
  assert.deepEqual(savedPositions(chat.rows()), [9]);
  assert.isNull(chat.olderBefore());
  assert.strictEqual(chat.olderFailure(), false);
  assert.strictEqual(chat.olderLoading(), false);
  capture.fixture.destroy();
}

it('replaces the transcript when an older page has a different generation',
  replacesHistoryAfterRebuild);

/** Keep the latest refresh even when an earlier request finishes later in the same session. */
async function keepsLatestHistoryRead()
{
  const capture = await createCaptureWorkspace([postedRow(1)]);
  const chat = capture.fixture.componentInstance['chat'];
  const requests = vi.mocked(fetch);
  const held = deferredReply();
  function delayFirstRequest(): Promise<Response>
  {
    return held.promise;
  }
  requests.mockImplementationOnce(delayFirstRequest);
  requests.mockResolvedValueOnce(historyPage(2, 1));
  const earlier = chat.refresh();
  assert.strictEqual(await chat.refresh(), true);
  assert.deepEqual(savedPositions(chat.rows()), [1, 2]);

  held.release(historyPage(3, 1));
  await earlier;
  assert.deepEqual(savedPositions(chat.rows()), [1, 2]);
  assert.strictEqual(chat.historyFailure(), false);
  capture.fixture.destroy();
}

it('ignores a late history response when a newer read completed first', keepsLatestHistoryRead);

async function ordersHistoryPages(): Promise<void>
{
  const capture = await createCaptureWorkspace([postedRow(1)]);
  const chat = capture.fixture.componentInstance['chat'];
  assert.strictEqual(chat.railLoading(), false);
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  const delayedPage = deferredReply();
  function pagedRead(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.includes('/messages?since='))
      return originalFetch!(input, init);
    const since = Number(new URL(path, location.origin).searchParams.get('since'));
    if (since === 1)
      return delayedPage.promise;
    const row = postedRow(since + 1);
    return Promise.resolve(new Response(JSON.stringify({ rows: [row], position: 4,
      generation: 1, computerState: wire.ready })));
  }
  http.mockImplementation(pagedRead);
  const refresh = chat.refresh();
  sendConversationRow(capture.socket, postedRow(4));
  delayedPage.release(new Response(JSON.stringify({ rows: [postedRow(2)], position: 4,
    generation: 1, computerState: wire.ready })));
  await refresh;
  capture.fixture.detectChanges();
  assert.deepEqual(savedPositions(chat.rows()), [1, 2, 3, 4]);
  assert.lengthOf(capture.root.textContent?.match(/Saved message 4/g) ?? [], 1);
  capture.fixture.destroy();
}
it('applies three history pages and an overlapping socket row once in order',
  ordersHistoryPages);

async function waitsForMissingRows(): Promise<void>
{
  const capture = await createCaptureWorkspace([postedRow(1)]);
  const chat = capture.fixture.componentInstance['chat'];
  capture.socket.onopen?.(new Event('open'));
  const originalOpen = capture.socket.onopen;
  capture.socket.onclose?.(new CloseEvent('close'));
  function usesNewSocket(): void
  {
    assert.notStrictEqual(capture.socket.onopen, originalOpen);
  }
  await vi.waitFor(usesNewSocket);
  capture.socket.onopen?.(new Event('open'));
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  const delayedGap = deferredReply();
  function heldGap(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages?since=1'))
      return delayedGap.promise;
    return originalFetch!(input, init);
  }
  http.mockImplementation(heldGap);
  const refresh = chat.refresh();
  const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
    type: wire.ready, position: 2, generation: 1, computerState: wire.ready };
  capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
  assert.notInclude(chat.announcement(), "You're caught up");
  delayedGap.release(new Response(JSON.stringify({ rows: [postedRow(2)], position: 2,
    generation: 1, computerState: wire.ready })));
  await refresh;
  assert.deepEqual(savedPositions(chat.rows()), [1, 2]);
  assert.include(chat.announcement(), "You're caught up");
  capture.fixture.destroy();
}
it('waits for the reconnect gap to drain before announcing caught up',
  waitsForMissingRows);

async function marksVisibleMessages(): Promise<void>
{
  const capture = await createCaptureWorkspace([postedRow(1), postedRow(2)], [],
    undefined, wire.ready, undefined, true, true);
  const chat = capture.fixture.componentInstance['chat'];
  capture.socket.onopen?.(new Event('open'));
  const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
    type: wire.ready, position: 2, generation: 1, computerState: wire.ready };
  capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
  capture.fixture.detectChanges();
  await chat.markRendered(true);
  function savedRead(): void
  {
    assert.strictEqual(chat['readMarker']['running'], false);
  }
  await vi.waitFor(savedRead);
  assert.lengthOf(capture.postBodies, 1);
  assert.deepInclude(capture.postBodies[0], { action: wire.read, throughPosition: 2,
    throughEventId: 'message-2', joinEventId: 'join-chat' });

  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  const delayedPage = deferredReply();
  function holdPage(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/messages?since=2'))
      return delayedPage.promise;
    return originalFetch!(input, init);
  }
  http.mockImplementation(holdPage);
  const refresh = chat.refresh();
  sendConversationRow(capture.socket, postedRow(3));
  await chat.markRendered(true);
  assert.lengthOf(capture.postBodies, 1);
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  visibility.mockReturnValue('hidden');
  delayedPage.release(new Response(JSON.stringify({ rows: [postedRow(3)], position: 3,
    generation: 1, computerState: wire.ready })));
  await refresh;
  capture.fixture.detectChanges();
  await chat.markRendered(true);
  assert.lengthOf(capture.postBodies, 1);
  visibility.mockReturnValue('visible');
  await chat.markRendered(true);
  assert.lengthOf(capture.postBodies, 2);
  assert.isObject(capture.postBodies[0]);
  assert.deepInclude(capture.postBodies[1], { action: wire.read, throughPosition: 3,
    throughEventId: 'message-3' });
  visibility.mockRestore();
  capture.fixture.destroy();
}
it('marks only the newest rendered session message after paging and while visible',
  marksVisibleMessages);

async function discardsOldJoin(): Promise<void>
{
  const capture = await createCaptureWorkspace([postedRow(1)], [],
    undefined, wire.ready, undefined, true, true);
  const chat = capture.fixture.componentInstance['chat'];
  capture.socket.onopen?.(new Event('open'));
  const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
    type: wire.ready, position: 1, generation: 1, computerState: wire.ready };
  capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
  await chat.markRendered(true);
  function savedRead(): void
  {
    assert.strictEqual(chat['readMarker']['running'], false);
  }
  await vi.waitFor(savedRead);
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  function afterRejoin(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    const url = new URL(path, location.origin);
    if (url.pathname === wire.conversationList) {
      const row = { ...chat.selectedConversation(), joinEventId: 'join-again',
        throughPosition: 0 };
      return Promise.resolve(new Response(JSON.stringify({ rows: [row] })));
    }
    if (url.pathname.endsWith('/messages')) {
      return Promise.resolve(new Response(JSON.stringify({ rows: [postedRow(3)],
        position: 3, generation: 1, computerState: wire.ready })));
    }
    return originalFetch!(input, init);
  }
  http.mockImplementation(afterRejoin);
  await chat['reloadReadRow']();
  assert.deepEqual(savedPositions(chat.rows()), [3]);
  assert.strictEqual(chat.caughtUp(), false);
  assert.lengthOf(capture.postBodies, 1);
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify({
    ...ready, position: 3 }) }));
  capture.fixture.detectChanges();
  await chat.markRendered(true);
  assert.lengthOf(capture.postBodies, 2);
  assert.isObject(capture.postBodies[0]);
  assert.deepInclude(capture.postBodies[1], { action: wire.read, joinEventId: 'join-again',
    throughPosition: 3, throughEventId: 'message-3' });
  capture.fixture.destroy();
}
it('drops an earlier join before marking messages from a new join',
  discardsOldJoin);

async function ignoresLateList(): Promise<void>
{
  const capture = await createCaptureWorkspace([screenshotRow(1)]);
  const chat = capture.fixture.componentInstance['chat'];
  const oldConversation = chat.selectedConversation();
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  let listRequested = false;
  const delayedList = deferredReply();
  function holdList(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (path === wire.conversationList && !init?.method) {
      listRequested = true;
      return delayedList.promise;
    }
    return originalFetch!(input, init);
  }
  http.mockImplementation(holdList);
  const loading = chat.load();
  function requestSent(): void
  {
    assert.strictEqual(listRequested, true);
  }
  await vi.waitFor(requestSent);
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  delayedList.release(new Response(JSON.stringify({ rows: [oldConversation] })));
  await loading;
  assert.deepEqual(chat.conversations(), []);
  assert.deepEqual(chat.rows(), []);
  assert.strictEqual(chat.selected(), '');
  capture.fixture.destroy();
}
it('ignores a list reply that arrives after socket access loss',
  ignoresLateList);

async function ignoresLateStatus(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  capture.setMessageStatus(0);
  assert.strictEqual(await chat.send('Private waiting message'), false);
  capture.setMessageStatus(200);
  const http = vi.mocked(fetch);
  const originalFetch = http.getMockImplementation();
  if (!originalFetch)
    throw new Error('Missing HTTP fixture');
  let statusId = missingIdentifier;
  const delayedStatus = deferredReply();
  function holdStatus(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (path.includes('/changes/') && !init?.method) {
      const segments = path.split('/');
      statusId = segments.at(-1) ?? missingIdentifier;
      return delayedStatus.promise;
    }
    return originalFetch!(input, init);
  }
  http.mockImplementation(holdStatus);
  const retry = chat.send('Private waiting message');
  function statusRequested(): void
  {
    assert.notStrictEqual(statusId, missingIdentifier);
  }
  await vi.waitFor(statusRequested);
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  delayedStatus.release(new Response(JSON.stringify({ status: wire.appended, commandId: statusId })));
  await retry;
  assert.deepEqual(chat.rows(), []);
  assert.strictEqual(chat.selected(), '');
  assert.strictEqual(chat.queuedReference(), '');
  assert.isFalse(chat.queued());
  capture.fixture.destroy();
}
it('ignores a saved-message status reply after socket access loss',
  ignoresLateStatus);

async function rendersAssistantMarkdown()
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: '# My question https://example.test', authorId: 'me' } },
  ]);
  const delta = { id: 'delta', position: 2, type: wire.textDelta,
    time: '2026-10-04T10:00:01Z',
    data: { turnId: 'message', messageId: 'reply', text: '## Answer\n\nSource [1]' } };
  sendConversationRow(capture.socket, delta);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  const inlineLink = capture.root.querySelector('.own .prose a');
  assert.strictEqual(inlineLink?.getAttribute('href'), 'https://example.test');
  assert.strictEqual(capture.root.querySelector('oc-assistant-markdown h2')?.textContent, 'Answer');
  const trigger = capture.root.querySelector<HTMLButtonElement>('oc-assistant-markdown .citation');
  trigger?.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.include(capture.root.querySelector('oc-file-preview')?.textContent, 'Citation [1]');
  capture.fixture.destroy();
}

it('shares inline links with member messages while keeping assistant block formatting',
  rendersAssistantMarkdown);

async function opensPublishedImageLink()
{
  const time = '2026-10-04T10:00:00Z';
  const rows = [
    { id: 'message', position: 1, type: wire.posted, time,
      data: { text: 'Show the drawing', authorId: 'me' } },
    { id: 'upload', position: 2, type: wire.uploaded, time,
      data: { conversationId: 'chat', fileId: 'drawing', turnId: 'message',
        uploadedBy: 'me', name: 'drawing.svg', size: 80, mime: 'image/svg+xml' } },
    { id: 'card', position: 3, type: wire.fileChanged, time,
      data: { turnId: 'message', path: 'uploads/chat/drawing/drawing.svg',
        changeType: wire.created } },
    { id: 'reply', position: 4, type: wire.textDelta, time,
      data: { turnId: 'message', messageId: 'reply',
        text: '[Drawing](/workspace/artifacts/drawing.svg) '
          + '[Private](/workspace/artifacts/private.svg)' } },
  ];
  const capture = await createCaptureWorkspace(rows);
  const card = capture.root.querySelector('oc-conversation-file-card');
  const preview = card?.querySelector('button img');
  assert.include(preview?.getAttribute('src'), 'preview=true');
  const reply = capture.root.querySelector('.agent-turn oc-assistant-markdown');
  assert.include(reply?.textContent, 'private.svg — not shared by the agent.');
  assert.lengthOf(reply?.querySelectorAll('.workspace-file-link') ?? [], 1);
  assert.notInclude(capture.root.textContent, '/workspace/artifacts/');
  const trigger = reply?.querySelector<HTMLButtonElement>('.workspace-file-link');
  trigger?.click();
  capture.fixture.detectChanges();
  assert.strictEqual(capture.fixture.componentInstance['view'].preview(), 'uploads/chat/drawing/drawing.svg');
  capture.fixture.destroy();
}

it('opens a published image link through the file preview and hides unavailable links',
  opensPublishedImageLink);
async function displaysAndClearsPrivateReply(): Promise<void>
{
  const question = { id: 'turn', position: 1, type: wire.posted,
    time: '2026-11-05T10:00:00Z', data: { text: 'Show the plan', authorId: 'me' } };
  const { fixture, root, socket } = await createCaptureWorkspace([question]);
  function send(frame: ServerMessage): void
  {
    const options = { data: JSON.stringify(frame) };
    socket.onmessage?.(new MessageEvent('message', options));
    fixture.detectChanges();
  }
  socket.onopen?.(new Event('open'));
  await fixture.whenStable();
  const identity = { version: 1, topic: 'conversation', conversationId: 'chat' } as const;
  const ready: ServerMessage = { ...identity, type: wire.ready, position: 1, generation: 2 };
  send(ready);
  const started = { id: 'start', position: 2, type: wire.turnStarted,
    time: '2026-11-05T10:00:00Z', data: { turnId: 'turn' } };
  const start: ServerMessage = { ...identity, type: wire.event, position: 2, generation: 2, row: started };
  send(start);
  const binding = { ...identity, turnId: 'turn', threadId: 'thread',
    generation: 7, inputGeneration: 'input' };
  const reply: ServerMessage = { ...binding, type: wire.privateReply,
    data: { turnId: 'turn', text: '**Synthetic private reply** <img src=x> [1]' } };
  send(reply);
  assert.strictEqual(root.querySelector('oc-assistant-markdown strong')?.textContent, 'Synthetic private reply');
  assert.isNull(root.querySelector('oc-assistant-markdown img'));
  send(reply);
  assert.lengthOf(root.querySelectorAll('.agent-turn oc-assistant-markdown'), 1);
  const lost = { ...started, id: 'lost', position: 3, type: wire.outputLost };
  const loss: ServerMessage = { ...identity, type: wire.event, position: 3, generation: 2, row: lost };
  send(loss);
  assert.include(root.textContent, 'Synthetic private reply');
  assert.notInclude(root.textContent, "Didn't complete");
  const clearance: ServerMessage = { ...binding, type: wire.privateCleared };
  send(clearance);
  assert.isNull(root.querySelector('.agent-turn oc-assistant-markdown'));
  assert.notInclude(root.innerHTML, 'Synthetic private reply');
  assert.isNull(root.querySelector('[aria-label="Citation 1"]'));
  assert.include(root.textContent, 'Reply unavailable');
  send(reply);
  assert.isNull(root.querySelector('.agent-turn oc-assistant-markdown'));
}
it('shows a private reply once as safe Markdown and removes its text and labels on clearance',
  displaysAndClearsPrivateReply);

async function keepsOrdinaryPartialReply(): Promise<void>
{
  const time = '2026-11-05T10:00:00Z';
  const question = { id: 'turn', position: 1, type: wire.posted, time,
    data: { text: 'Show a plan.', authorId: 'me' } };
  const delta = { id: 'delta', position: 2, type: wire.textDelta, time,
    data: { text: 'Saved partial answer', turnId: 'turn', messageId: 'reply' } };
  const lost = { id: 'lost', position: 3, type: wire.outputLost, time,
    data: { turnId: 'turn' } };
  const { root } = await createCaptureWorkspace([question, delta, lost]);
  assert.include(root.textContent, 'Saved partial answer');
  assert.include(root.textContent, 'partial reply kept');
  assert.notInclude(root.textContent, 'Reply unavailable');
}
it('keeps the saved partial-reply outcome for ordinary lost output', keepsOrdinaryPartialReply);

async function missingKeyNoticeUsesSelectedAssistant(personalAssistantId: string | null)
{
  const context = await createCaptureWorkspace([], [], 'team');
  const http = vi.mocked(globalThis.fetch);
  const originalFetch = http.getMockImplementation();
  const requested: string[] = [];
  function readFixture(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    const url = new URL(path, location.origin);
    if (url.pathname === wire.personalNeeds) {
      requested.push(url.searchParams.get('assistantId') ?? missingIdentifier);
      const body = { rows: [{ serverId: 'fixture', name: 'Fixture' }] };
      return Promise.resolve(new Response(JSON.stringify(body)));
    }
    if (!originalFetch)
      throw new Error('Missing workspace fixture');
    return originalFetch(input, init);
  }
  http.mockImplementation(readFixture);
  const chat = context.fixture.componentInstance['chat'];
  const assignment = {
    memberId: chat.memberId(), assistantId: personalAssistantId, personalConnections: true,
  };
  chat.assignment.apply(assignment);
  function noticeIsVisible()
  {
    context.fixture.detectChanges();
    const link = context.root.querySelector('oc-personal-connection-notice a');
    assert.include(link?.textContent, 'Connect in My tools');
    assert.strictEqual(link?.getAttribute('href'), '/account/tools?serverId=fixture&conversation=chat');
  }
  await vi.waitFor(noticeIsVisible);
  chat.uploadBatch.start(new File(['draft'], 'notes.txt'), 'chat');
  context.fixture.detectChanges();
  const link = context.root.querySelector('oc-personal-connection-notice a');
  assert.strictEqual(link?.getAttribute('target'), '_blank');
  assert.deepEqual(requested, ['assistant']);
  context.fixture.destroy();
}
it.each([null, 'different-personal-assistant'])(
  'uses the selected shared assistant for the key notice with personal default %s',
  missingKeyNoticeUsesSelectedAssistant);

async function showsInstallationName(name: string, expected: string): Promise<void>
{
  const meta = document.createElement('meta');
  meta.name = 'opencrane-org';
  meta.content = name;
  document.head.append(meta);
  try {
    const { root } = await createCaptureWorkspace();
    assert.strictEqual(root.querySelector('.current-user small')?.textContent, expected);
  } finally {
    meta.remove();
  }
}

it.each([
  ['  Acme & Sons  ', 'Acme & Sons'],
  ['', 'Your organisation'],
  ['   ', 'Your organisation'],
])('shows the installation name %j in the workspace', showsInstallationName);

async function showsPhoneOrganisation(): Promise<void>
{
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 390 });
  const meta = document.createElement('meta');
  meta.name = 'opencrane-org';
  meta.content = 'Acme & Sons';
  document.head.append(meta);
  try {
    const { root, fixture } = await createCaptureWorkspace();
    const trigger = root.querySelector<HTMLButtonElement>('#navigation-toggle');
    trigger?.click();
    fixture.detectChanges();
    assert.include(root.querySelector('#workspace-navigation .rail-footer')?.textContent, 'Acme & Sons');
  } finally {
    meta.remove();
  }
}

it('shows the installation name when a phone user opens session navigation',
  showsPhoneOrganisation);
