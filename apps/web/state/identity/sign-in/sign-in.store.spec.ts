import { isSignal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { SignInStore } from './sign-in.store';

function reset() {
  vi.unstubAllGlobals();
  vi.useRealTimers();
}
afterEach(reset);

async function malformedSession() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ authenticated: 'yes' }));
  request.mockResolvedValueOnce(Response.json({ authenticated: true }, { status: 503 }));
  vi.stubGlobal('fetch', request);
  const focus = vi.fn();
  const navigate = vi.fn();
  const store = new SignInStore(navigate, focus);
  await store.checkSession();
  await store.checkSession();
  expect(request).toHaveBeenCalledTimes(2);
  expect(focus).toHaveBeenCalledTimes(2);
  expect(store.authenticatedAt()).toBeUndefined();
  expect(store.authenticated()).toBe(false);
  expect(store.error()).toBe('');
  expect(navigate).not.toHaveBeenCalled();
}

async function disabledEntry() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ authenticated: true }));
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', request);
  const navigate = vi.fn();
  const first = new SignInStore(navigate, vi.fn());
  const next = new SignInStore(navigate, vi.fn());
  await first.checkSession();
  expect(first.authenticated()).toBe(true);
  expect(first.authenticatedAt()).toBeDefined();
  expect(next.authenticated()).toBe(false);
  expect(next.authenticatedAt()).toBeUndefined();
  expect(navigate).not.toHaveBeenCalled();
  for (const field of [first.authenticated, first.authenticatedAt, first.checkingEntry,
    first.accessDenied, first.entryFailed, first.error]) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

async function ignoreLateSession() {
  const reply = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(reply.promise);
  vi.stubGlobal('fetch', request);
  const focus = vi.fn();
  const store = new SignInStore(vi.fn(), focus);
  const pending = store.checkSession();
  store.close();
  reply.release(Response.json({ authenticated: true }));
  await pending;
  expect(request).toHaveBeenCalledOnce();
  expect(store.authenticatedAt()).toBeUndefined();
  expect(focus).not.toHaveBeenCalled();
}

async function leaveBeforeEntry() {
  const reply = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(reply.promise);
  vi.stubGlobal('fetch', request);
  const navigate = vi.fn();
  const store = new SignInStore(navigate, vi.fn());
  const pending = store.openEntry();
  await store.openEntry();
  expect(request).toHaveBeenCalledOnce();
  expect(store.checkingEntry()).toBe(true);
  const entry = request.mock.calls[0];
  expect(entry?.[0]).toBe('/api/onboarding/entry');
  expect(entry?.[1]?.signal?.aborted).toBe(false);
  store.close();
  expect(entry?.[1]?.signal?.aborted).toBe(true);
  reply.release(Response.json({ next: 'workspace' }));
  await pending;
  expect(navigate).not.toHaveBeenCalled();
}

function stopHandoff() {
  vi.useFakeTimers();
  const navigate = vi.fn();
  const store = new SignInStore(navigate, vi.fn());
  store.startHandoff();
  vi.advanceTimersByTime(2499);
  store.close();
  vi.advanceTimersByTime(1);
  expect(navigate).not.toHaveBeenCalled();
}

it('focuses sign-in without opening entry for unreadable or unsuccessful checks', malformedSession);
it('keeps a disabled welcome check local to the authenticated visit', disabledEntry);
it('ignores a late session reply when the visit ends', ignoreLateSession);
it('avoids duplicate checks and cancels entry on departure', leaveBeforeEntry);
it('drops the handoff timer when leaving sign-in', stopHandoff);

/** Retain the failure category for support without exposing reply or exception text. */
async function privateEntryFailure(failure: Error | string | Response, cause: string | number)
{
  const request = vi.fn<typeof fetch>();
  if (failure instanceof Response)
    request.mockResolvedValueOnce(failure);
  else
    request.mockRejectedValueOnce(failure);
  vi.stubGlobal('fetch', request);
  const navigate = vi.fn();
  const store = new SignInStore(navigate, vi.fn());
  const warning = vi.spyOn(console, 'warn');
  warning.mockImplementation(vi.fn());
  try {
    await store.openEntry();
    expect(store.entryFailed()).toBe(true);
    expect(store.checkingEntry()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      'Could not check welcome progress', { page: 'sign-in', cause },
    );
  } finally {
    warning.mockRestore();
  }
}

it.each([
  [new DOMException('private', 'TimeoutError'), 'timeout'],
  [new TypeError('private'), 'network'],
  ['private', 'unexpected'],
  [new Response('private', { status: 503 }), 503],
  [new Response('private'), 'invalid JSON'],
  [Response.json({ next: 'private' }), 'invalid response'],
])('reports the entry failure as %s without private data', privateEntryFailure);
