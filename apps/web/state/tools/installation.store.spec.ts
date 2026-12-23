import { isSignal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
import { HostedInstallStore } from './hosted-install.store';
import { McpInstallStore } from './mcp-install.store';
import { RegistrySearchStore } from './registry-search.store';

function restore() {
  vi.unstubAllGlobals();
  sessionStorage.removeItem('mcp-registration');
}
afterEach(restore);

function installation() {
  const focus = { address: vi.fn(), status: vi.fn(), access: vi.fn() };
  return new McpInstallStore(focus);
}

function privateDrafts() {
  const first = installation();
  const next = installation();
  first.editAddress('https://clock.example.org');
  expect(next.locator()).toBe('');
  for (const field of [first.locator, first.phase, first.message, first.busy, first.inventory]) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

async function checkOriginalAddress() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  request.mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', request);
  const locator = 'https://clock.example.org';
  const first = installation();
  first.editAddress(locator);
  await first.submit();
  expect(first.phase()).toBe('unknown');
  const next = installation();
  next.start();
  expect(next.locator()).toBe(locator);
  expect(next.phase()).toBe('unknown');
  await next.check();
  expect(next.phase()).toBe('draft');
  expect(request).toHaveBeenCalledTimes(2);
  const url = '/api/org/integrations/discovery?locator=' + encodeURIComponent(locator);
  expect(request.mock.calls[1]).toEqual([url]);
  expect(sessionStorage.getItem('mcp-registration')).toBeNull();
}

async function ignoreLateRefusal() {
  const reply = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(reply.promise);
  vi.stubGlobal('fetch', request);
  const accessLost = vi.fn();
  const store = new RegistrySearchStore(accessLost);
  store.edit('clock');
  const pending = store.search();
  const signal = request.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  store.edit('other');
  expect(signal?.aborted).toBe(true);
  reply.release(new Response(null, { status: 403 }));
  await pending;
  expect(accessLost).not.toHaveBeenCalled();
  expect(store.term()).toBe('other');
  expect(store.busy()).toBe(false);
  expect(store.rows()).toEqual([]);
}

async function checkOriginalPackage() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  request.mockResolvedValueOnce(Response.json({ status: 'applied', serverId: 'clock' }));
  vi.stubGlobal('fetch', request);
  const started = vi.fn();
  const store = new HostedInstallStore(started, vi.fn());
  store.editLocator('registry.example.com/team/clock@sha256:' + 'a'.repeat(64));
  store.editHost('clock.example.org');
  await store.submit();
  expect(started).toHaveBeenCalledOnce();
  expect(store.phase()).toBe('unknown');
  const sent = request.mock.calls[0]?.[1]?.body;
  if (typeof sent !== 'string') throw new Error('Expected a package registration');
  const data: unknown = JSON.parse(sent);
  if (!data || typeof data !== 'object' || !('commandId' in data)
    || typeof data.commandId !== 'string') throw new Error('Missing command ID');
  await store.checkStatus();
  expect(request.mock.calls[1]).toEqual(['/api/org/integrations/changes/' + data.commandId]);
  expect(store.phase()).toBe('queued');
  expect(store.admission()).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
}

it('keeps each remote address private to its visit', privateDrafts);
it('recovers an uncertain remote registration by address alone', checkOriginalAddress);
it('ignores an old registry refusal after the search changes', ignoreLateRefusal);
it('checks the first package submission by ID without resending', checkOriginalPackage);
