import { isSignal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { AppPageStore } from './app-page.store';
import { NavigationStore } from '../navigation.store';

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

async function outsideWorkspace() {
  const store = new AppPageStore(vi.fn(), false, false);
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  await store.start();
  expect(request).not.toHaveBeenCalled();
  expect(store.workspaceEntry()).toBe('open');
}

async function keepWorkspace(status: number) {
  const navigate = vi.fn();
  const store = new AppPageStore(navigate, true, false);
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(new Response(null, { status }));
  vi.stubGlobal('fetch', request);
  expect(store.workspaceEntry()).toBe('checking');
  await store.start();
  expect(store.workspaceEntry()).toBe('open');
  expect(navigate).not.toHaveBeenCalled();
}

async function directChatException(next: string, expected: string) {
  const navigate = vi.fn();
  const store = new AppPageStore(navigate, true, true);
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ next }));
  vi.stubGlobal('fetch', request);
  await store.start();
  if (expected) {
    expect(navigate).toHaveBeenCalledExactlyOnceWith(expected);
    expect(store.workspaceEntry()).toBe('checking');
  } else {
    expect(navigate).not.toHaveBeenCalled();
    expect(store.workspaceEntry()).toBe('open');
  }
}

async function leaveBeforeReply() {
  const navigate = vi.fn();
  const store = new AppPageStore(navigate, true, false);
  const reply = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(reply.promise);
  vi.stubGlobal('fetch', request);
  const pending = store.start();
  const signal = request.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  store.close();
  expect(signal?.aborted).toBe(true);
  reply.release(Response.json({ next: 'survey' }));
  await pending;
  expect(navigate).not.toHaveBeenCalled();
}

function separateVisits() {
  const first = new AppPageStore(vi.fn(), false, false);
  const next = new AppPageStore(vi.fn(), false, false);
  const navigation = new NavigationStore();
  const fields = [first.overviewAccessLost, first.overviewPages, first.workspaceEntry,
    navigation.pages];
  for (const field of fields) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
  first.navigationReady(['people']);
  expect(first.overviewPages()).toEqual(['people']);
  first.lostOverviewAccess();
  expect(first.overviewAccessLost()).toBe(true);
  expect(first.overviewPages()).toEqual([]);
  expect(next.overviewAccessLost()).toBe(false);
  next.lostHistoryAccess();
  expect(next.overviewAccessLost()).toBe(true);
  expect(navigation.pages()).toEqual([0]);
  navigation.changePage();
  expect(navigation.pages()).toEqual([1]);
  navigation.changePage();
  expect(navigation.pages()).toEqual([2]);
}

it('leaves non-workspace pages outside the entry check', outsideWorkspace);
it.each([204, 401, 403])('keeps the workspace address after HTTP %i', keepWorkspace);
it.each([
  ['survey', '/welcome/survey'], ['persona', '/welcome/persona'], ['welcome', ''],
])('keeps direct chat available only at the last welcome step %s', directChatException);
it('cancels progress and ignores a late destination on navigation', leaveBeforeReply);
it('isolates page permissions and replaces the page key on navigation', separateVisits);
