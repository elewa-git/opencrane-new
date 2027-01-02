/** @file Check that a domain setting cannot be saved from an uncertain or invalid revision. */

import { afterEach, assert, it, vi } from 'vitest';
import { WebDomainsStore } from './web-domains.store';

const expectedSave = 'save';
const expectedRead = 'load';
const validationFailure = 'validation';
const failedRequest = 'Web access settings failed';

function restore(): void
{
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(restore);

async function uncertainDomainChange(): Promise<void>
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ domains: ['example.com'], sequence: 12 }));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', request);
  const warning = vi.spyOn(console, 'warn');
  warning.mockReturnValue(undefined);
  const store = new WebDomainsStore();
  await store.load();
  store.edit('calendar.example.com');
  await store.save();
  assert.strictEqual(store.loaded(), false);
  assert.notProperty(store.text, 'set');
  assert.include(store.message(), 'Save outcome unknown');
  const diagnostic = { operation: expectedSave, cause: 503 };
  assert.deepInclude(warning.mock.calls, [failedRequest, diagnostic]);
  await store.save();
  assert.lengthOf(request.mock.calls, 2);
}

it('blocks another domain save until the outcome is checked', uncertainDomainChange);

async function invalidRevision(): Promise<void>
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ domains: ['example.com'], sequence: '12' }));
  vi.stubGlobal('fetch', request);
  const warning = vi.spyOn(console, 'warn');
  warning.mockReturnValue(undefined);
  const store = new WebDomainsStore();
  await store.load();
  assert.strictEqual(store.loaded(), false);
  assert.strictEqual(store.text(), '');
  const diagnostic = { operation: expectedRead, cause: validationFailure };
  assert.deepInclude(warning.mock.calls, [failedRequest, diagnostic]);
  await store.save();
  assert.lengthOf(request.mock.calls, 1);
  store.close();
}

it('refuses to save from a malformed web domain revision', invalidRevision);
