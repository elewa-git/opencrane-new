import { isSignal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
import { ClaimStore } from './claim.store';

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

async function separateVisits() {
  const active = new ClaimStore();
  const next = new ClaimStore();
  for (const field of [active.state, active.pending, active.message, active.name]) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
  const request = vi.fn<typeof fetch>();
  const account = { authenticated: true, user: { name: 'Alex' } };
  request.mockResolvedValueOnce(Response.json(account));
  vi.stubGlobal('fetch', request);
  await active.session();
  expect(request).toHaveBeenCalledExactlyOnceWith('/auth/me', { cache: 'no-store' });
  expect(active.name()).toBe('Alex');
  expect(active.state()).toBe('ready');
  expect(next.name()).toBe('');
  expect(next.state()).toBe('loading');
}

async function refuseUnreadableSession() {
  const request = vi.fn<typeof fetch>();
  const signedOut = { authenticated: false, user: null };
  request.mockResolvedValueOnce(Response.json(signedOut));
  request.mockResolvedValueOnce(Response.json({ authenticated: true }));
  request.mockResolvedValueOnce(Response.json(signedOut, { status: 503 }));
  vi.stubGlobal('fetch', request);
  const store = new ClaimStore();
  await store.session();
  expect(store.state()).toBe('signin');
  await store.session();
  expect(store.state()).toBe('unavailable');
  await store.session();
  expect(store.state()).toBe('unavailable');
}

async function handleExpiredSession() {
  const store = new ClaimStore();
  const held = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(held.promise);
  vi.stubGlobal('fetch', request);
  const result = store.claim('example', 'A', 'a@example.org');
  expect(store.pending()).toBe(true);
  const payload = { token: 'example', displayName: 'A', email: 'a@example.org' };
  const options = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  };
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/silo/claim', options);
  held.release(Response.json({ status: 'refused', reason: 'no_session' }, { status: 401 }));
  await result;
  expect(store.pending()).toBe(false);
  expect(store.state()).toBe('signin');
  expect(store.message()).toContain('session has expired');
}

async function requireCreatedStatus() {
  const store = new ClaimStore();
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ status: 'claimed' }));
  request.mockResolvedValueOnce(Response.json({ status: 'claimed' }, { status: 201 }));
  vi.stubGlobal('fetch', request);
  await store.claim('example', null, null);
  expect(store.state()).not.toBe('claimed');
  expect(store.message()).toContain('could not confirm');
  await store.claim('example', null, null);
  expect(store.state()).toBe('claimed');
  expect(store.message()).toBe('');
}

it('keeps each suggested name and read-only result separate', separateVisits);
it('distinguishes a missing session from unreadable replies', refuseUnreadableSession);
it('requires another sign-in when a submitted claim loses its session', handleExpiredSession);
it('needs HTTP 201 and a matching reply before confirming ownership', requireCreatedStatus);
