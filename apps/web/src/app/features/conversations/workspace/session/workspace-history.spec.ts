import { chatFeedSchema, chatRowSchema, type ChatRow, type ServerMessage } from '@opencrane/protocol';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { type SocketLike } from '../../../../../../state/connection/socket-factory';
import {
  installWorkspaceBrowser, createCaptureWorkspace, sendConversationRow, screenshotRow,
  runningToolRows, sendConversationReady,
} from '../../../../../../test/support/workspace-capture';

installWorkspaceBrowser();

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
  expect(posts).toHaveLength(1);
  vi.useFakeTimers();
  context.socket.onclose?.(new CloseEvent('close', { code: 1013, reason: 'rate limit' }));
  context.fixture.detectChanges();
  expect(chat.selected()).toBe('chat');
  expect(chat['history']['position']).toBe(3);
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
  expect(chat['history']['position']).toBe(5);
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
  expect(chat['history']['position']).toBe(0);
  expect(chat['pending']).toBeUndefined();
  expect(context.fixture.componentInstance['draft']()).toBe('');
  expect(context.fixture.componentInstance['view'].preview()).toBe('');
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
  context.fixture.componentInstance['chat'].drafts.edit('Private draft during the wait');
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
  expect(chat['history']['position']).toBe(0);
  expect(context.fixture.componentInstance['draft']()).toBe('');
  context.fixture.destroy();
}

it.each([390, 1280])(
  'cancels the pending reconnect when a read reports revocation during the wait at %ipx',
  cancelsReconnectAfterRefusedRead);

function postedRow(position: number): ChatRow {
  return { id: `message-${position}`, position, type: 'message.posted',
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

function savedPosition(row: ChatRow): number {
  return row.position;
}

it('shows the active reply and Stop when a turn has more than 50 reports', async () => {
  const rows: ChatRow[] = [postedRow(1)];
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
    const rows = postedHistory();
    const capture = await createCaptureWorkspace(rows);
    const chat = capture.fixture.componentInstance['chat'];
    const transcript = capture.root.querySelector<HTMLElement>('.transcript');
    if (!transcript) throw new Error('Transcript is missing');
    expect(capture.calls).toContain('GET /api/conversations/chat/messages?tail=50');
    expect(chat.rows().map(savedPosition)).toEqual(expectedPositions(11, 60));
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
    expect(chat.rows().map(savedPosition)).toEqual(expectedPositions(1, 60));
    expect(capture.calls).toContain('GET /api/conversations/chat/messages?before=11&limit=50');
    capture.fixture.destroy();
  });

it.each(['select', 'new'] as const)(
  'clears an older-page loader when a %s conversation replaces the pending one',
  async change => {
    const rows = postedHistory();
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
  const rows = postedHistory();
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
  expect(workspace['scroll'].pending).toMatchObject({ top: 100, height: 3000 });
  height = 3300;
  releasePage(new Response(JSON.stringify({ rows: [postedRow(10)], position: 61,
    generation: 1, computerState: 'ready', before: null })));
  await pending;
  capture.fixture.detectChanges();
  expect(chat.olderFailure()).toBe(false);
  expect(chat.rows().map(savedPosition)).toContain(10);
  await vi.waitFor(() => expect(transcript.scrollTop).toBe(400));
  expect(workspace['scroll'].pending).toBeUndefined();
  capture.fixture.destroy();
});

it('keeps the new chat scroll snapshot when an old chat page finishes first', async () => {
  const rows = postedHistory();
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
  expect(workspace['scroll'].pending).toMatchObject({
    conversationId: 'next-chat', top: 80, height: 3000,
  });
  releaseA(new Response(JSON.stringify({ rows: [postedRow(10)], position: 60,
    generation: 1, computerState: 'ready', before: null })));
  await olderA;
  expect(workspace['scroll'].pending).toMatchObject({
    conversationId: 'next-chat', top: 80, height: 3000,
  });
  height = 3300;
  releaseB(new Response(JSON.stringify({ rows: [postedRow(10)], position: 60,
    generation: 1, computerState: 'ready', before: null })));
  await olderB;
  capture.fixture.detectChanges();
  await vi.waitFor(() => expect(transcript.scrollTop).toBe(380));
  expect(workspace['scroll'].pending).toBeUndefined();
  capture.fixture.destroy();
});

it('discards the scroll snapshot when an older page adds no rendered turn', async () => {
  const rows = postedHistory();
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
  expect(workspace['scroll'].pending).toBeUndefined();
  capture.fixture.destroy();
});

it('clears a checked conversation when an older-page read loses access', async () => {
  const rows = postedHistory();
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

/** Return one saved page at the requested projection generation. */
function historyPage(position: number, generation: number): Response
{
  const rows = [postedRow(position)];
  const page = chatFeedSchema.parse({ rows, position, generation, computerState: 'ready' });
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

  expect(chat.olderBefore()).toBe(11);
  expect(await chat.loadOlder()).toBe(false);
  expect(requests.mock.calls[0]?.[0]).toBe('/api/conversations/chat/messages?before=11&limit=50');
  expect(requests.mock.calls[1]?.[0]).toBe('/api/conversations/chat/messages?tail=50');
  expect(chat.rows().map(savedPosition)).toEqual([9]);
  expect(chat.olderBefore()).toBeNull();
  expect(chat.olderFailure()).toBe(false);
  expect(chat.olderLoading()).toBe(false);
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
  expect(await chat.refresh()).toBe(true);
  expect(chat.rows().map(savedPosition)).toEqual([1, 2]);

  held.release(historyPage(3, 1));
  await earlier;
  expect(chat.rows().map(savedPosition)).toEqual([1, 2]);
  expect(chat.historyFailure()).toBe(false);
  capture.fixture.destroy();
}

it('ignores a late history response when a newer read completed first', keepsLatestHistoryRead);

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
  expect(capture.fixture.componentInstance['view'].preview())
    .toBe('uploads/chat/drawing/drawing.svg');
  capture.fixture.destroy();
}

it('opens a published image link through the file preview and hides unavailable links',
  opensPublishedImageLink);
async function displaysAndClearsPrivateReply(): Promise<void> {
  const question = { id: 'turn', position: 1, type: 'message.posted',
    time: '2026-11-05T10:00:00Z', data: { text: 'Show the plan', authorId: 'me' } };
  const { fixture, root, socket } = await createCaptureWorkspace([question]);
  function send(frame: ServerMessage): void {
    const options = { data: JSON.stringify(frame) };
    socket.onmessage?.(new MessageEvent('message', options));
    fixture.detectChanges();
  }
  socket.onopen?.(new Event('open'));
  await fixture.whenStable();
  const identity = { version: 1, topic: 'conversation', conversationId: 'chat' } as const;
  const ready: ServerMessage = { ...identity, type: 'ready', position: 1, generation: 2 };
  send(ready);
  const started = { id: 'start', position: 2, type: 'agent.turn_started',
    time: '2026-11-05T10:00:00Z', data: { turnId: 'turn' } };
  const start: ServerMessage = { ...identity, type: 'event', position: 2, generation: 2, row: started };
  send(start);
  const binding = { ...identity, turnId: 'turn', threadId: 'thread',
    generation: 7, inputGeneration: 'input' };
  const reply: ServerMessage = { ...binding, type: 'private_reply',
    data: { turnId: 'turn', text: '**Synthetic private reply** <img src=x> [1]' } };
  send(reply);
  expect(root.querySelector('oc-assistant-markdown strong')?.textContent)
    .toBe('Synthetic private reply');
  expect(root.querySelector('oc-assistant-markdown img')).toBeNull();
  send(reply);
  expect(root.querySelectorAll('.agent-turn oc-assistant-markdown')).toHaveLength(1);
  const lost = { ...started, id: 'lost', position: 3, type: 'agent.output_lost' };
  const loss: ServerMessage = { ...identity, type: 'event', position: 3, generation: 2, row: lost };
  send(loss);
  expect(root.textContent).toContain('Synthetic private reply');
  expect(root.textContent).not.toContain("Didn't complete");
  const clearance: ServerMessage = { ...binding, type: 'private_output_cleared' };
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
    const link = context.root.querySelector('oc-personal-connection-notice a');
    expect(link?.textContent).toContain('Connect in My tools');
    expect(link?.getAttribute('href')).toBe('/account/tools?serverId=fixture&conversation=chat');
  }
  await vi.waitFor(noticeIsVisible);
  chat.uploadBatch.start(new File(['draft'], 'notes.txt'), 'chat');
  context.fixture.detectChanges();
  const link = context.root.querySelector('oc-personal-connection-notice a');
  expect(link?.getAttribute('target')).toBe('_blank');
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
    expect(root.querySelector('.current-user small')?.textContent).toBe(expected);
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
