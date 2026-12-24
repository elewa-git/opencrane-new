/** @file Keep the last checked register while refreshing and clear it when access ends. */

import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { IntegrationRegisterStore } from './integration-register.store';

function restore() {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(restore);

const loadedAt = '2026-10-01T09:40:00.000Z';
const row = {
  serverId: 'calendar', name: 'Calendar',
  source: { kind: 'remote_url', label: 'Remote URL', detail: 'calendar.example.test' },
  version: 'Version not provided', accountModel: 'Not provided', toolsAllowed: 2, toolsTotal: 3,
  status: { kind: 'needs_input', label: 'Needs input', detail: 'Pending review' },
};

async function losesAccessAfterLoad() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ rows: [row], loadedAt }));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', request);
  const moveFocus = vi.fn();
  const store = new IntegrationRegisterStore(moveFocus);
  await store.load();
  store.select('review');
  store.searchFor('calendar');
  expect(store.visibleRows()).toEqual([row]);
  expect(store.rows).not.toHaveProperty('set');
  await store.load();
  expect(store.loadState()).toBe('failed');
  expect(store.loadedAt()).toBe(loadedAt);
  expect(store.visibleRows()).toEqual([row]);
  expect(moveFocus).not.toHaveBeenCalled();
  await store.load();
  expect(store.loadState()).toBe('access');
  expect(store.loadedAt()).toBeUndefined();
  expect(store.rows()).toEqual([]);
  expect(store.search()).toBe('');
  expect(moveFocus).toHaveBeenCalledOnce();
}

async function ignoresClosedRegister() {
  const read = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(read.promise);
  vi.stubGlobal('fetch', request);
  const store = new IntegrationRegisterStore(vi.fn());
  const pending = store.load();
  store.close();
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  read.release(Response.json({ rows: [row], loadedAt }));
  await pending;
  expect(store.rows()).toEqual([]);
  expect(store.loadedAt()).toBeUndefined();
}

it('keeps dated register rows on failure and clears them on refusal', losesAccessAfterLoad);
it('discards late register reads when a visit ends', ignoresClosedRegister);
