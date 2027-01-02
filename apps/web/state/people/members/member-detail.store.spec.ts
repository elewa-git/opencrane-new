import { isSignal, signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { MemberDetailStore } from './member-detail.store';

const header = {
  memberId: 'alex-kim', displayName: 'Alex Kim', role: 'member',
  permissions: { changeRole: false, remove: false, manageOwnership: false },
};

function restore() {
  vi.unstubAllGlobals();
  vi.useRealTimers();
}
afterEach(restore);

function readonlySignals() {
  const store = new MemberDetailStore(signal(header.memberId), vi.fn());
  const fields = [
    store.member, store.detail, store.access, store.name, store.state, store.accessState,
    store.memberLoadedAt, store.accessLoadedAt, store.denialStatus, store.drawerOpen,
    store.departure, store.departureState, store.removalState, store.removalNotice,
    store.removalReceipt, store.checkingStatus, store.lostAfterRemoval,
    store.roleOpen, store.chosenRole, store.roleState, store.roleNotice, store.roleChecking,
    store.rolePending, store.removalPending, store.canRemove,
  ];
  for (const field of fields) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

async function independentVisits() {
  const first = new MemberDetailStore(signal(header.memberId), vi.fn());
  const second = new MemberDetailStore(signal('sam'), vi.fn());
  const fetcher = vi.fn().mockResolvedValue(Response.json(header));
  vi.stubGlobal('fetch', fetcher);
  await first.refresh();
  expect(first.name()).toBe('Alex Kim');
  expect(first.state()).toBe('ready');
  expect(second.member()).toBeUndefined();
  expect(second.state()).toBe('loading');
  expect(fetcher).toHaveBeenCalledOnce();
}

async function cancelRead() {
  const reply = deferredReply();
  const store = new MemberDetailStore(signal(header.memberId), vi.fn());
  let request: AbortSignal | null | undefined;
  function hold(_url: string, options: RequestInit) {
    request = options.signal;
    return reply.promise;
  }
  vi.stubGlobal('fetch', hold);
  const read = store.refresh();
  expect(request?.aborted).toBe(false);
  store.close();
  expect(request?.aborted).toBe(true);
  reply.release(Response.json(header));
  await read;
  expect(store.member()).toBeUndefined();
}

async function cancelFocus() {
  vi.useFakeTimers();
  const focus = vi.fn();
  const store = new MemberDetailStore(signal(header.memberId), focus);
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', fetcher);
  await store.refresh();
  expect(store.state()).toBe('access');
  store.close();
  await vi.advanceTimersByTimeAsync(0);
  expect(focus).not.toHaveBeenCalled();
}

it('exposes read-only member details and review state', readonlySignals);
it('keeps separate member visits independent', independentVisits);
it('cancels outstanding reads and ignores a late reply on close', cancelRead);
it('leaves focus alone if the access notice has been closed', cancelFocus);
