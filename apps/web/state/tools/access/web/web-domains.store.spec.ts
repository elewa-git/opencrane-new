/** @file Check that a domain setting cannot be saved from an uncertain or invalid revision. */

import { afterEach, expect, it, vi } from 'vitest';
import { WebDomainsStore } from './web-domains.store';

function restore() {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(restore);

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

it('blocks another domain save until the outcome is checked', uncertainDomainChange);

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
