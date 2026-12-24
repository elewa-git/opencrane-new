/** @file Protect an unfinished app request when a new suggestion arrives. */

import { signal } from '@angular/core';
import { afterEach, assert, it, vi } from 'vitest';
import { AddonRequestsStore } from './addon-requests.store';

function restore(): void
{
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(restore);

async function protectsDraft(): Promise<void>
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', request);
  const focus = vi.fn<() => void>();
  const store = new AddonRequestsStore(signal(false), focus);
  store.prepareRequest('Calendar');
  store.markEdited();
  store.prepareRequest('Travel');
  assert.strictEqual(store.suggestion(), 'Calendar');
  assert.notProperty(store.suggestion, 'set');
  assert.lengthOf(focus.mock.calls, 2);
  await store.load();
  assert.strictEqual(store.showForm(), false);
  assert.strictEqual(store.suggestion(), '');
  assert.strictEqual(store.canRequest(), false);
  store.prepareRequest('Travel');
  assert.lengthOf(focus.mock.calls, 2);
}

it('keeps a draft through another suggestion and drops it on refusal', protectsDraft);
