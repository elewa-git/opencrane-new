import { isSignal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { OwnershipStore } from './ownership.store';

function makeStore() {
  const view = {
    forgetOpener: vi.fn(), focusOwnersHeading: vi.fn(), focusAppointmentButton: vi.fn(),
    focusDialogTitle: vi.fn(), buttonHasFocus: vi.fn(), transferSuccessMessage: vi.fn(),
  };
  return new OwnershipStore(view);
}

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

function readonlyOwnership() {
  const store = makeStore();
  const signals = [
    store.state, store.owners, store.viewer, store.sequence, store.ownershipReady,
    store.review, store.successorId, store.statusKind, store.statusMessage, store.statusDetail,
    store.recordedChange, store.checking, store.reading, store.sending,
    store.transferError, store.refusedSuccessorId,
  ];
  for (const field of signals) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

function privateDrafts() {
  const store = makeStore();
  const other = makeStore();
  store.editSuccessor('new-owner');
  expect(store.successorId()).toBe('new-owner');
  expect(other.successorId()).toBe('');
  expect(store.openTransfer()).toBe(false);
  expect(store.openStepDown()).toBe(false);
  expect(store.review()).toBeUndefined();
}

async function stopOwnerRead() {
  const reply = deferredReply();
  const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(reply.promise);
  vi.stubGlobal('fetch', fetcher);
  const store = makeStore();
  const read = store.start();
  const request = fetcher.mock.calls[0];
  expect(request?.[0]).toBe('/api/ownership');
  expect(request?.[1]?.signal?.aborted).toBe(false);
  store.close();
  expect(request?.[1]?.signal?.aborted).toBe(true);
  reply.release(new Response(null, { status: 401 }));
  await read;
  expect(store.state()).toBe('loading');
  expect(store.owners()).toEqual([]);
}

it('publishes only read-only ownership signals', readonlyOwnership);
it('keeps drafts separate and requires a current owner to open a review', privateDrafts);
it('ignores a late reply after leaving the owner list', stopOwnerRead);
