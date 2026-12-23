import { isSignal, signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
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
