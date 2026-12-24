/** @file Protect an unfinished app request when a new suggestion arrives. */

import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { AddonRequestsStore } from './addon-requests.store';

function restore() {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(restore);

async function protectsDraft() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', request);
  const focus = vi.fn();
  const store = new AddonRequestsStore(signal(false), focus);
  store.prepareRequest('Calendar');
  store.markEdited();
  store.prepareRequest('Travel');
  expect(store.suggestion()).toBe('Calendar');
  expect(store.suggestion).not.toHaveProperty('set');
  expect(focus).toHaveBeenCalledTimes(2);
  await store.load();
  expect(store.showForm()).toBe(false);
  expect(store.suggestion()).toBe('');
  expect(store.canRequest()).toBe(false);
  store.prepareRequest('Travel');
  expect(focus).toHaveBeenCalledTimes(2);
}

it('keeps a draft through another suggestion and drops it on refusal', protectsDraft);
