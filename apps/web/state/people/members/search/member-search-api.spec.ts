import { afterEach, expect, it, vi } from 'vitest';
import { controlledTimeout } from '../../../../test/support/controlled-timeout';
import { searchMembers } from './member-search-api';
import { fetchMember } from '../members-api';

function restore() {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}
afterEach(restore);

it('sends a bounded name search and checks status before reading the body', async () => {
  const denied = new Response('No access', { status: 403 });
  const read = vi.spyOn(denied, 'json');
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(denied);
  vi.stubGlobal('fetch', fetcher);
  const query = 'x'.repeat(120);
  const result = await searchMembers(query, '', new AbortController().signal);
  expect(result).toEqual({ kind: 'access_changed', status: 403 });
  expect(read).not.toHaveBeenCalled();
  const input = fetcher.mock.calls[0]?.[0];
  if (typeof input !== 'string') throw new Error('Expected a member search URL');
  const url = new URL(input, 'https://example.test');
  expect(url.searchParams.get('q')).toHaveLength(100);
  expect(url.searchParams.get('after')).toBe('');
  expect(url.searchParams.get('limit')).toBe('20');
});

function applying(): Promise<Response> {
  const body = JSON.stringify({ status: 'access_applying' });
  return Promise.resolve(new Response(body, { status: 425 }));
}

async function retriesAtIntervalsAndStops() {
  vi.useFakeTimers();
  const fetcher = vi.fn(applying);
  vi.stubGlobal('fetch', fetcher);
  const request = new AbortController();
  const loading = searchMembers('', '', request.signal);
  await vi.advanceTimersByTimeAsync(499);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(4_500);
  expect(fetcher).toHaveBeenCalledTimes(11);
  expect(await loading).toEqual({ kind: 'access_applying' });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(fetcher).toHaveBeenCalledTimes(11);
}
it('waits between reads and stops after eleven applying replies', retriesAtIntervalsAndStops);

async function doesNotCarryApplyingStatusToLaterFailure() {
  vi.useFakeTimers();
  const retry = new Response('Too Early', { status: 425 });
  const fetcher = vi.fn();
  fetcher.mockImplementationOnce(applying);
  fetcher.mockResolvedValueOnce(retry);
  vi.stubGlobal('fetch', fetcher);
  const request = new AbortController();
  const loading = searchMembers('', '', request.signal);
  await vi.advanceTimersByTimeAsync(500);
  expect(await loading).toEqual({ kind: 'unavailable', status: 425 });
  expect(fetcher).toHaveBeenCalledTimes(2);
}
it('reports an unrelated 425 after an applying reply as unavailable',
  doesNotCarryApplyingStatusToLaterFailure);

function stalledFetch(_url: string, request: RequestInit): Promise<Response> {
  const signal = request.signal;
  if (!signal) {
    throw new Error('Expected a cancellable member read');
  }
  return new Promise<Response>(waitForAbort);

  function waitForAbort(
    _resolve: (response: Response) => void,
    reject: (cause: DOMException) => void,
  )
  {
    function abort()
    {
      if (!(signal?.reason instanceof DOMException))
        throw new Error('Expected a timeout or cancellation');
      reject(signal.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
  }
}

async function abortsStalledDetail() {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(controlledTimeout);
  const fetcher = vi.fn(stalledFetch);
  vi.stubGlobal('fetch', fetcher);
  const request = new AbortController();
  const loading = fetchMember('alice', request.signal);
  const signal = fetcher.mock.calls[0]?.[1].signal;
  expect(signal).toBeDefined();
  await vi.advanceTimersByTimeAsync(9_999);
  expect(signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(signal?.aborted).toBe(true);
  expect(await loading).toEqual({ kind: 'failed' });
  expect(fetcher).toHaveBeenCalledTimes(1);
}
it('aborts a stalled member detail read at ten seconds', abortsStalledDetail);

async function cancelsApplyingDetail() {
  vi.useFakeTimers();
  const fetcher = vi.fn(applying);
  vi.stubGlobal('fetch', fetcher);
  const request = new AbortController();
  const loading = fetchMember('alice', request.signal);
  await vi.advanceTimersByTimeAsync(0);
  request.abort();
  await vi.advanceTimersByTimeAsync(500);
  expect(await loading).toEqual({ kind: 'failed' });
  expect(fetcher).toHaveBeenCalledTimes(1);
}
it('cancels a delayed member detail retry', cancelsApplyingDetail);

async function ignoresOther425(body: string) {
  vi.useFakeTimers();
  const intermediary = new Response(body, { status: 425 });
  const fetcher = vi.fn().mockResolvedValueOnce(intermediary).mockImplementation(applying);
  vi.stubGlobal('fetch', fetcher);
  const request = new AbortController();
  const loading = fetchMember('alice', request.signal);
  await vi.advanceTimersByTimeAsync(500);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await loading).toEqual({ kind: 'failed' });
}
it.each([
  'Too Early',
  '{"status":"try_later"}',
  '{"status":"access_applying","unexpected":true}',
])('does not retry an unrelated 425 (%s)',
  ignoresOther425);

async function readsDetailAfterExact425() {
  vi.useFakeTimers();
  const header = { memberId: 'alice', displayName: 'Alice', role: 'member',
    permissions: { changeRole: false, remove: false, manageOwnership: false } };
  const body = JSON.stringify(header);
  const success = new Response(body, { status: 200 });
  const applyingReply = await applying();
  const fetcher = vi.fn<typeof fetch>();
  fetcher.mockResolvedValueOnce(applyingReply);
  fetcher.mockResolvedValueOnce(success);
  vi.stubGlobal('fetch', fetcher);
  const request = new AbortController();
  const loading = fetchMember('alice', request.signal);
  await vi.advanceTimersByTimeAsync(500);
  expect(await loading).toEqual({ kind: 'ok', value: header });
  const urls = fetcher.mock.calls.map(readUrl);
  expect(urls).toEqual(['/api/members/alice', '/api/members/alice']);
}

function readUrl(call: Parameters<typeof fetch>)
{
  return call[0];
}
it('reads member details again after a documented applying reply', readsDetailAfterExact425);

async function rejectIncompleteDirectory()
{
  const fetcher = vi.fn<typeof fetch>();
  fetcher.mockResolvedValue(Response.json({ rows: [], next: null }));
  vi.stubGlobal('fetch', fetcher);
  const result = await searchMembers('', '', new AbortController().signal);
  expect(result).toEqual({ kind: 'unavailable' });
  expect(fetcher).toHaveBeenCalledOnce();
}
it('does not offer rows from a directory without checked permissions', rejectIncompleteDirectory);
