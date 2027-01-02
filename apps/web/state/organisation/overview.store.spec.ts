import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
import { OverviewStore } from './overview.store';

const task = {
  id: 'first', source: 'people', priority: 'needs_input', eventAt: null,
  action: 'view_invitation_links', href: '/org/people',
};

const page = {
  rows: [task], sources: [], next: 'old', allClear: false,
  viewer: { role: 'owner' }, capabilities: { providers: { read: true } },
};

/** Keep each request and mock separate from later visits. */
function _restore()
{
  vi.unstubAllGlobals();
}
afterEach(_restore);

/** Record the menu and focus requests without mounting the frame. */
function _visit()
{
  const controls = {
    accessLost: vi.fn<() => void>(),
    navigationReady: vi.fn<(pages: readonly string[]) => void>(),
    refreshHadFocus: vi.fn<() => boolean>().mockReturnValue(false),
    focusStaleRefresh: vi.fn<() => void>(),
  };
  const store = new OverviewStore(controls);
  return { controls, store };
}

/** Keep the last authorised page after a failed refresh, and clear every row on a refusal. */
async function _loseAccess()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(page));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', request);
  const { controls, store } = _visit();
  await store.refresh();
  expect(controls.navigationReady).toHaveBeenCalledWith(['overview', 'models']);
  expect(store.rows()).toEqual([task]);
  expect(store.next()).toBe('old');
  const checked = store.loadedAt();
  await store.refresh();
  expect(store.state()).toBe('stale');
  expect(store.loadedAt()).toBe(checked);
  expect(store.rows()).toEqual([task]);
  expect(store.next()).toBe('old');
  await store.more();
  expect(controls.accessLost).toHaveBeenCalledOnce();
  expect(store.state()).toBe('access');
  expect(store.rows()).toEqual([]);
  expect(store.loadedAt()).toBeNull();
  expect(store.next()).toBeNull();
  await store.refresh();
  expect(request).toHaveBeenCalledTimes(3);
  store.close();
}

/** The cursor retry cannot keep retrying if page one also fails. */
async function _restartOnce()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(page));
  request.mockResolvedValueOnce(new Response(null, { status: 400 }));
  request.mockResolvedValueOnce(new Response(null, { status: 400 }));
  vi.stubGlobal('fetch', request);
  const { store } = _visit();
  await store.refresh();
  await store.more();
  expect(store.next()).toBeNull();
  expect(store.rows()).toEqual([task]);
  expect(store.state()).toBe('stale');
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[1]?.[0]).toBe('/api/org/overview?cursor=old');
  expect(request.mock.calls[2]?.[0]).toBe('/api/org/overview');
  store.close();
}

/** Ignore a reply from a previous visit even if the request finishes after cancellation. */
async function _cancelRead()
{
  const held = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(held.promise);
  vi.stubGlobal('fetch', request);
  const { store, controls } = _visit();
  const reading = store.refresh();
  store.close();
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  held.release(Response.json(page));
  await reading;
  expect(store.rows()).toEqual([]);
  expect(controls.navigationReady).not.toHaveBeenCalled();
  expect(controls.accessLost).not.toHaveBeenCalled();
}

it('keeps dated tasks on refresh failure and clears the page on a refusal', _loseAccess);
it('only starts again once after a cursor fails', _restartOnce);
it('stops old requests before the menu can receive a late result', _cancelRead);

/** Follow the usual refresh failure path if a listed task cannot be displayed safely. */
async function _malformedTask()
{
  const request = vi.fn<typeof fetch>();
  const unreadable = {
    ...page, rows: [{ ...task, source: 'unsupported' }], next: null, capabilities: {},
  };
  request.mockResolvedValueOnce(Response.json(page));
  request.mockResolvedValueOnce(Response.json(unreadable));
  vi.stubGlobal('fetch', request);
  const { controls, store } = _visit();
  await store.refresh();
  await store.refresh();
  expect(store.state()).toBe('stale');
  expect(store.rows()).toEqual([task]);
  expect(store.next()).toBe('old');
  expect(controls.navigationReady).toHaveBeenCalledOnce();
  expect(controls.accessLost).not.toHaveBeenCalled();
  store.close();
}

it('keeps the last checked list and links on an unsupported task', _malformedTask);
