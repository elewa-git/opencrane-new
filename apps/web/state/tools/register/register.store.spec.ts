import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { AddonRequestsStore } from './requests/addon-requests.store';
import { IntegrationRegisterStore } from './integration-register.store';
import { WebDomainsStore } from '../access/web/web-domains.store';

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

async function uncertainDomainChange() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ domains: ['example.com'], sequence: 12 }));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = new WebDomainsStore();
  await store.load();
  store.edit('calendar.example.com');
  await store.save();
  expect(store.loaded()).toBe(false);
  expect(store.text).not.toHaveProperty('set');
  expect(store.message()).toContain('Save outcome unknown');
  expect(console.warn).toHaveBeenCalledWith('Web access settings failed', { operation: 'save', cause: 503 });
  await store.save();
  expect(request).toHaveBeenCalledTimes(2);
}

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

it('keeps dated register rows on failure and clears them on refusal', losesAccessAfterLoad);
it('discards late register reads when a visit ends', ignoresClosedRegister);
it('blocks another domain save until the outcome is checked', uncertainDomainChange);
it('keeps a draft through another suggestion and drops it on refusal', protectsDraft);


async function invalidRevision()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ domains: ['example.com'], sequence: '12' }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = new WebDomainsStore();
  await store.load();
  expect(store.loaded()).toBe(false);
  expect(store.text()).toBe('');
  expect(console.warn).toHaveBeenCalledWith('Web access settings failed', {
    operation: 'load', cause: 'validation',
  });
  await store.save();
  expect(request).toHaveBeenCalledOnce();
  store.close();
}

it('refuses to save from a malformed web domain revision', invalidRevision);
