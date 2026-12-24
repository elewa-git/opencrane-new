import { isSignal, signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../../test/support/deferred-reply';
import { InvitationJoinStore } from './invitation-join.store';

const invitation = { memberId: 'member-one', invitationId: 'invite-one' };

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

function checkPublicSignals() {
  const store = new InvitationJoinStore(signal(invitation), vi.fn());
  for (const field of [store.state, store.sending, store.message]) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

async function checkSeparateVisits() {
  const first = new InvitationJoinStore(signal(invitation), vi.fn());
  const next = new InvitationJoinStore(signal(invitation), vi.fn());
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ authenticated: true }));
  vi.stubGlobal('fetch', request);
  await first.start();
  await first.accept('   ');
  expect(first.state()).toBe('ready');
  expect(first.message()).toContain('display name');
  expect(next.state()).toBe('loading');
  expect(next.message()).toBe('');
  expect(request).toHaveBeenCalledOnce();
}

async function cancelEntry() {
  const navigate = vi.fn();
  const store = new InvitationJoinStore(signal(invitation), navigate);
  const waiting = deferredReply();
  const request = vi.fn<typeof fetch>().mockReturnValueOnce(waiting.promise);
  vi.stubGlobal('fetch', request);
  const result = store.openEntry();
  const entry = request.mock.calls[0];
  expect(entry?.[0]).toBe('/api/onboarding/entry');
  expect(entry?.[1]?.signal?.aborted).toBe(false);
  store.close();
  expect(entry?.[1]?.signal?.aborted).toBe(true);
  waiting.release(Response.json({ next: 'workspace' }));
  await result;
  expect(navigate).not.toHaveBeenCalled();
}

it('keeps the result and pending request signals read-only', checkPublicSignals);
it('keeps validation separate for each invitation visit', checkSeparateVisits);
it('cancels entry and skips navigation after the invitation closes', cancelEntry);

/** A refused or unconfirmed invitation must never trigger the workspace check. */
async function stopBeforeEntry(
  status: string, reason: string | undefined, state: string, message: string,
)
{
  const navigate = vi.fn();
  const store = new InvitationJoinStore(signal(invitation), navigate);
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ authenticated: true }));
  request.mockResolvedValueOnce(Response.json({ status, reason }, { status: 409 }));
  vi.stubGlobal('fetch', request);
  await store.start();
  await store.accept('Pilot member');
  expect(store.state()).toBe(state);
  expect(store.message()).toBe(message);
  expect(store.sending()).toBe(false);
  expect(navigate).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(2);
}

const uncertain = 'We could not confirm your request. Try again with the same display name.';
const refused = 'This invitation could not be accepted. Ask the person who invited you to check it.';
const expired = 'This invitation has expired. Ask for a new invitation.';
const signedOut = 'Your session has expired. Sign in again to continue.';

it.each([
  ['refused', 'no_session', 'signin', signedOut],
  ['refused', 'wrong_silo', 'wrong-account', ''],
  ['refused', 'wrong_identity', 'wrong-account', ''],
  ['refused', 'expired_invitation', 'ready', expired],
  ['refused', 'sign_in_again', 'fresh-signin', ''],
  ['refused', 'unrecognised', 'ready', refused],
  ['refused', undefined, 'ready', refused],
  ['unavailable', undefined, 'ready', uncertain],
  ['already_joined', undefined, 'ready', uncertain],
  ['joined', undefined, 'ready', uncertain],
])('keeps the workspace closed for HTTP 409 with %s and %s', stopBeforeEntry);

/** Open the joined view only after acceptance and a disabled welcome check. */
async function disabledWelcome(status: string)
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ authenticated: true }));
  request.mockResolvedValueOnce(Response.json({ status }));
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', request);
  const navigate = vi.fn();
  const store = new InvitationJoinStore(signal(invitation), navigate);
  await store.start();
  await store.accept('Pilot member');
  expect(store.state()).toBe('joined');
  expect(store.message()).toBe('');
  expect(request.mock.calls[2]?.[0]).toBe('/api/onboarding/entry');
  expect(request).toHaveBeenCalledTimes(3);
  expect(navigate).not.toHaveBeenCalled();
}

it.each(['joined', 'already_joined'])('shows the joined page for %s with setup off', disabledWelcome);

/** Enforce the input length when the browser submits a value outside its control. */
async function oversizedDisplayName()
{
  const store = new InvitationJoinStore(signal(invitation), vi.fn());
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ authenticated: true }));
  vi.stubGlobal('fetch', request);
  await store.start();
  await store.accept('a'.repeat(201));
  expect(store.message()).toBe('Enter a display name of up to 200 characters.');
  expect(request).toHaveBeenCalledOnce();
}

it('keeps an oversized display name out of the request', oversizedDisplayName);
