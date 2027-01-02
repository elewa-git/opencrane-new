import { isSignal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
import { ClaimStore } from './claim.store';

/** Remove the intercepted request before opening another claim page. */
function _restore()
{
  vi.unstubAllGlobals();
}
afterEach(_restore);

/** Keep the suggested name and pending state local to each form. */
async function _separateVisits()
{
  const active = new ClaimStore();
  const next = new ClaimStore();
  for (const field of [active.state, active.pending, active.message, active.name])
  {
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

/** Distinguish a signed-out person from a failed session check. */
async function _refuseUnreadableSession()
{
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

/** Ensure that an expired session returns to sign-in after the pending request. */
async function _handleExpiredSession()
{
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

/** Check that the same reply only grants access to setup when HTTP confirms it. */
async function _requireCreatedStatus()
{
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

/**
 * Pin the visible result separately from the page's own list of states. A response
 * can be lost after the server saved the claim, so keep the outcome uncertain until confirmed.
 */
async function _checkUnconfirmedOutcomes()
{
  const request = vi.fn<typeof fetch>();
  const signedIn = { authenticated: true, user: { name: 'Alex' } };
  request.mockResolvedValueOnce(Response.json(signedIn));
  request.mockResolvedValueOnce(Response.json({ status: 'claimed' }));
  request.mockResolvedValueOnce(Response.json({ status: 'unavailable' }, { status: 201 }));
  request.mockResolvedValueOnce(Response.json({ status: 'unexpected' }, { status: 201 }));
  request.mockRejectedValueOnce(new TypeError('Lost reply'));
  request.mockResolvedValueOnce(Response.json({ status: 'claimed' }, { status: 201 }));
  vi.stubGlobal('fetch', request);
  const store = new ClaimStore();
  expect(store.state()).toBe('loading');
  await store.session();
  expect(store.state()).toBe('ready');
  const expected = 'We could not confirm your claim. A later attempt will check whether an owner exists.';
  for (let index = 0; index < 4; index++)
  {
    await store.claim('example', null, null);
    expect(store.state()).toBe('ready');
    expect(store.message()).toBe(expected);
    expect(store.pending()).toBe(false);
  }
  await store.claim('example', null, null);
  expect(store.state()).toBe('claimed');
  expect(store.pending()).toBe(false);
  expect(store.message()).toBe('');
  expect(request).toHaveBeenCalledTimes(6);
}

/** Keep a mistyped code distinct from an expired session, even when HTTP says Created. */
async function _checkRefusals()
{
  const request = vi.fn<typeof fetch>();
  const signedIn = { authenticated: true, user: { name: 'Alex' } };
  const wrongCode = { status: 'refused', reason: 'wrong_token' };
  const expired = { status: 'refused', reason: 'no_session' };
  request.mockResolvedValueOnce(Response.json(signedIn));
  request.mockResolvedValueOnce(Response.json(wrongCode, { status: 201 }));
  request.mockResolvedValueOnce(Response.json({ status: 'refused' }, { status: 403 }));
  request.mockResolvedValueOnce(Response.json(expired, { status: 401 }));
  vi.stubGlobal('fetch', request);
  const store = new ClaimStore();
  await store.session();
  await store.claim('example', null, null);
  expect(store.state()).toBe('ready');
  expect(store.message()).toBe('That token is incorrect. Check it with the installer.');
  await store.claim('example', null, null);
  expect(store.state()).toBe('ready');
  expect(store.message()).toBe('This claim was refused. Check with the installer.');
  await store.claim('example', null, null);
  expect(store.state()).toBe('signin');
  expect(store.message()).toBe('Your session has expired. Sign in again to claim.');
}

/** Never display an inherited JavaScript property as a reason supplied by the server. */
async function _checkUnknownReasons()
{
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  const store = new ClaimStore();
  for (const reason of ['constructor', '__proto__', 'new_server_reason'])
  {
    const reply = { status: 'refused', reason };
    request.mockResolvedValueOnce(Response.json(reply, { status: 403 }));
    await store.claim('example', null, null);
    expect(store.message()).toBe('This claim was refused. Check with the installer.');
    expect(store.pending()).toBe(false);
  }
}

it('uses the refusal message for unknown reasons including inherited names', _checkUnknownReasons);
it('keeps the form and a single message until ownership is confirmed', _checkUnconfirmedOutcomes);
it('offers sign-in again only when an expired session is reported', _checkRefusals);
it('keeps each suggested name and read-only result separate', _separateVisits);
it('distinguishes a missing session from unreadable replies', _refuseUnreadableSession);
it('requires another sign-in when a submitted claim loses its session', _handleExpiredSession);
it('needs HTTP 201 and a matching reply before confirming ownership', _requireCreatedStatus);
