import { afterEach, expect, it, vi } from 'vitest';
import { appendedChatResponse } from '../../../../test/support/conversations/workspace-message';
import { closeConversation, fetchDirectConversations, fetchDirectHistory } from './chat-api';

const row = {
  id: 'saved-group-row', position: 2, type: 'message.posted',
  time: '2026-10-22T09:00:00Z', data: { authorId: 'alice', text: 'Saved group message' },
};
const feed = { rows: [row], position: 2, generation: 1, computerState: 'not_applicable' };
const list = { rows: [{ conversationId: 'group', mode: 'group', createdBy: 'alice',
  createdAt: '2026-10-22T09:00:00Z', participantIds: ['alice', 'bob', 'carol'] }] };

function reply(status: number, value: typeof feed | typeof list | Record<string, never>): Response {
  return new Response(JSON.stringify(value), { status });
}

function fakeServer(status: number, value: typeof feed | typeof list, staysApplying = false) {
  let reads = 0;
  function fetchReply(): Promise<Response> {
    reads += 1;
    if (staysApplying || reads === 1) return Promise.resolve(reply(status, {}));
    return Promise.resolve(reply(200, value));
  }
  const fetcher = vi.fn(fetchReply);
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

function restoreClockAndServer() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

async function loadsHistory(status: number): Promise<void> {
  vi.useFakeTimers();
  fakeServer(status, feed);
  const loading = fetchDirectHistory('group', new AbortController().signal);
  await vi.advanceTimersByTimeAsync(200);
  const result = await loading;
  expect(result).toMatchObject({ kind: 'ok', value: { rows: [row] } });
}

async function loadsList(status: number): Promise<void> {
  vi.useFakeTimers();
  fakeServer(status, list);
  const loading = fetchDirectConversations(new AbortController().signal);
  await vi.advanceTimersByTimeAsync(200);
  expect(await loading).toMatchObject({ kind: 'ok', value: list });
}

async function returnsFailure(status: number): Promise<void> {
  vi.useFakeTimers();
  const server = fakeServer(status, feed);
  const result = await fetchDirectHistory('group', new AbortController().signal);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(result.kind).not.toBe('ok');
  expect(server).toHaveBeenCalledTimes(1);
}

async function stopsRetrying(): Promise<void> {
  vi.useFakeTimers();
  const server = fakeServer(425, feed, true);
  const loading = fetchDirectHistory('group', new AbortController().signal);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await loading).toMatchObject({ kind: 'access_applying' });
  const reads = server.mock.calls.length;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(server).toHaveBeenCalledTimes(reads);
}

async function cancelsRetry(): Promise<void> {
  vi.useFakeTimers();
  const server = fakeServer(425, feed);
  const request = new AbortController();
  const loading = fetchDirectHistory('group', request.signal);
  await vi.advanceTimersByTimeAsync(0);
  request.abort();
  await vi.advanceTimersByTimeAsync(10_000);
  expect((await loading).kind).not.toBe('ok');
  expect(server).toHaveBeenCalledTimes(1);
}


afterEach(restoreClockAndServer);
it.each([425, 409])('loads saved group history after a temporary HTTP %i', loadsHistory);
it.each([425, 409])('loads the group list after a temporary HTTP %i', loadsList);
it.each([403, 404, 503])('returns HTTP %i without retrying', returnsFailure);
it('stops when the projection stays unavailable', stopsRetrying);
it('cancels a delayed retry before it can read another conversation', cancelsRetry);

function stalledServer() {
  const signals: AbortSignal[] = [];
  function fetchUntilAborted(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const signal = init?.signal;
    if (!signal) throw new Error('Expected a cancellable history request');
    signals.push(signal);
    return new Promise<Response>(holdFetch);

    function holdFetch(_resolve: (response: Response) => void, reject: (reason: DOMException) => void) {
      if (!signal) throw new Error('Expected a cancellable history request');
      signal.addEventListener('abort', rejectOnAbort, { once: true });
      function rejectOnAbort(): void {
        reject(new DOMException('History request aborted', 'AbortError'));
      }
    }
  }
  const fetcher = vi.fn(fetchUntilAborted);
  vi.stubGlobal('fetch', fetcher);
  return { fetcher, signals };
}

async function cancelsRunningFetch(): Promise<void> {
  const { fetcher, signals } = stalledServer();
  const request = new AbortController();
  const loading = fetchDirectHistory('group', request.signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(signals[0]?.aborted).toBe(false);
  request.abort();
  expect(await loading).toEqual({ kind: 'unavailable' });
  expect(signals[0]?.aborted).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
}

it('cancels a history fetch that is already waiting for a response', cancelsRunningFetch);

async function timesOutRunningFetch(): Promise<void> {
  const { fetcher, signals } = stalledServer();
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  try {
    const loading = fetchDirectHistory('group', new AbortController().signal);
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(signals[0]?.aborted).toBe(false);
    expect(await loading).toEqual({ kind: 'unavailable' });
    expect(signals[0]?.aborted).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    timeout.mockRestore();
  }
}

it('aborts a stalled history fetch after ten seconds', timesOutRunningFetch, 15_000);

function messageAt(position: number) {
  return { ...row, id: 'event-' + position, position };
}

function firstPage() {
  const rows: ReturnType<typeof messageAt>[] = [];
  for (let position = 1; position <= 100; position++) rows.push(messageAt(position));
  return { ...feed, rows, position: 101 };
}

type HistoryPage = ReturnType<typeof firstPage>;

async function loadPages(...pages: HistoryPage[]) {
  const cursors: string[] = [];
  function nextPage(input: RequestInfo | URL): Promise<Response> {
    const address = input instanceof Request ? input.url : input;
    const url = new URL(address, 'https://opencrane.invalid');
    cursors.push(url.searchParams.get('since') ?? '');
    const page = pages.shift();
    // Bound a broken reader without a timer or a real network.
    if (!page) return Promise.resolve(reply(503, {}));
    return Promise.resolve(reply(200, page));
  }
  vi.stubGlobal('fetch', nextPage);
  const result = await fetchDirectHistory('group', new AbortController().signal);
  return { result, cursors };
}

it('drops earlier history pages if a new join has no visible rows yet', async () => {
  const empty = { ...feed, rows: [], position: 101 };
  const { result, cursors } = await loadPages(firstPage(), empty);
  expect(result).toMatchObject({ kind: 'ok', value: { rows: [], position: 0 } });
  expect(cursors).toHaveLength(2);
});

it('uses only the new join when later history pages start beyond the old target', async () => {
  const allowed = messageAt(104);
  const rejoined = { ...feed, rows: [allowed], position: 104 };
  const { result, cursors } = await loadPages(firstPage(), rejoined);
  expect(cursors).toHaveLength(2);
  expect(result).toMatchObject({ kind: 'ok', value: { rows: [allowed], position: 104 } });
});

it('accepts an empty history on the first read', async () => {
  const empty = { ...feed, rows: [], position: 0 };
  const { result, cursors } = await loadPages(empty);
  expect(result).toMatchObject({ kind: 'ok', value: { rows: [], position: 0 } });
  expect(cursors).toEqual(['0']);
});

it('uses one overlapping row between history pages and stops at the original end', async () => {
  const start = firstPage();
  const next = { ...feed, rows: [messageAt(100), messageAt(101), messageAt(102)], position: 102 };
  const { result, cursors } = await loadPages(start, next);
  expect(cursors).toEqual(['0', '99']);
  const rows = [...start.rows, messageAt(101)];
  expect(result).toMatchObject({ kind: 'ok', value: { rows, position: 101 } });
});

it('stops when the only visible continuation is the repeated boundary', async () => {
  const start = firstPage();
  const boundary = { ...start, rows: [messageAt(100)] };
  const { result, cursors } = await loadPages(start, boundary);
  expect(cursors).toEqual(['0', '99']);
  expect(result).toMatchObject({ kind: 'ok', value: { rows: start.rows, position: 100 } });
});

it('replaces all history pages after a rebuild and starts again from zero', async () => {
  const rebuilt = { ...feed, generation: 2 };
  const { result, cursors } = await loadPages(firstPage(), rebuilt, rebuilt);
  expect(cursors).toEqual(['0', '99', '0']);
  expect(result).toMatchObject({ kind: 'ok', value: rebuilt });
});

it('stops after a second rebuild during the same read', async () => {
  const { result, cursors } = await loadPages(
    firstPage(), { ...feed, generation: 2 }, { ...feed, generation: 3 });
  expect(cursors).toEqual(['0', '99', '0']);
  expect(result.kind).toBe('unavailable');
});

it('clears earlier history pages when a second join interrupts the replacement', async () => {
  const changed = { ...feed, rows: [messageAt(108)], position: 109 };
  const later = { ...feed, rows: [messageAt(113)], position: 113 };
  const { result, cursors } = await loadPages(firstPage(), changed, later);
  expect(cursors).toEqual(['0', '99', '107']);
  expect(result.kind).toBe('access_changed');
});

it('refuses a different event at the same boundary position', async () => {
  const changed = { ...messageAt(100), id: 'another-message' };
  const { result, cursors } = await loadPages(firstPage(), { ...feed, rows: [changed], position: 101 });
  expect(cursors).toEqual(['0', '99']);
  expect(result.kind).toBe('access_changed');
});

it('clears old history if loading the replacement fails', async () => {
  const changed = { ...feed, rows: [messageAt(108)], position: 109 };
  const { result, cursors } = await loadPages(firstPage(), changed);
  expect(cursors).toEqual(['0', '99', '107']);
  expect(result.kind).toBe('access_changed');
});

async function refusesUnusableResponse()
{
  const signal = new AbortController().signal;
  const payloads = ['{', '{"status":"appended","sequence":0}', '{"rows":false}'];
  for (const body of payloads)
  {
    function malformedReply(): Promise<Response>
    {
      return Promise.resolve(new Response(body));
    }

    vi.stubGlobal('fetch', malformedReply);
    expect(await fetchDirectConversations(signal)).toEqual({ kind: 'unavailable' });
    expect(await closeConversation('group', { id: 'close' }, signal)).toEqual({ kind: 'unavailable' });
  }
}

it('refuses invalid JSON, receipts and lists before the screen can use them',
  refusesUnusableResponse);

async function checksStatusBeforeContent(status: number, kind: string)
{
  const signal = new AbortController().signal;
  const response = new Response('{', { status });
  function refusedRequest(): Promise<Response>
  {
    return Promise.resolve(response);
  }

  const fetcher = vi.fn(refusedRequest);
  const outcome = await closeConversation('group', { id: 'close' }, signal, fetcher);
  expect(outcome).toEqual({ kind, status });
  expect(response.bodyUsed).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
}

it.each<[number, string]>([
  [400, 'invalid'],
  [401, 'access_changed'],
  [403, 'access_changed'],
  [404, 'not_found'],
  [409, 'conflict'],
  [425, 'access_applying'],
  [503, 'unavailable'],
])('handles HTTP %i as %s without parsing or repeating a command', checksStatusBeforeContent);

async function keepsTheCloseRequest()
{
  const signal = new AbortController().signal;
  function confirmRequest(): Promise<Response>
  {
    return Promise.resolve(appendedChatResponse(17));
  }

  const fetcher = vi.fn(confirmRequest);
  const result = await closeConversation('group/1', { id: 'close' }, signal, fetcher);
  expect(fetcher).toHaveBeenCalledWith('/api/conversations/group%2F1/close', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: '{"id":"close"}', signal,
  });
  expect(result).toEqual({ kind: 'ok', value: { status: 'appended', sequence: 17 } });
}

it('sends the command once with its original id and reads the checked receipt', keepsTheCloseRequest);
