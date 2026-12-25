/** @file Keep the last checked register while refreshing and clear it when access ends. */

import { afterEach, assert, it, vi } from 'vitest';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import { deferredReply } from '../../../test/support/deferred-reply';
import { IntegrationRegisterStore } from './integration-register.store';

function restore(): void
{
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(restore);

const loadedAt = '2026-10-01T09:40:00.000Z';
const remoteAddress = 'remote_url';
const waitingForInput = 'needs_input';
const row: IntegrationRow = {
  serverId: 'calendar', name: 'Calendar',
  source: { kind: remoteAddress, label: 'Remote URL', detail: 'calendar.example.test' },
  version: 'Version not provided', accountModel: 'Not provided', toolsAllowed: 2, toolsTotal: 3,
  status: { kind: waitingForInput, label: 'Needs input', detail: 'Pending review' },
};

async function losesAccessAfterLoad(): Promise<void>
{
  const request = vi.fn<typeof fetch>();
  const list = Response.json({ rows: [row], loadedAt });
  request.mockResolvedValueOnce(list);
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', request);
  const moveFocus = vi.fn<() => void>();
  const store = new IntegrationRegisterStore(moveFocus);
  await store.load();
  store.select('review');
  store.searchFor('calendar');
  assert.deepEqual(store.visibleRows(), [row]);
  assert.notProperty(store.rows, 'set');
  await store.load();
  assert.strictEqual(store.loadState(), 'failed');
  assert.strictEqual(store.loadedAt(), loadedAt);
  assert.deepEqual(store.visibleRows(), [row]);
  assert.lengthOf(moveFocus.mock.calls, 0);
  await store.load();
  assert.strictEqual(store.loadState(), 'access');
  assert.isUndefined(store.loadedAt());
  assert.deepEqual(store.rows(), []);
  assert.strictEqual(store.search(), '');
  assert.lengthOf(moveFocus.mock.calls, 1);
}

async function ignoresClosedRegister(): Promise<void>
{
  const read = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(read.promise);
  vi.stubGlobal('fetch', request);
  const moveFocus = vi.fn<() => void>();
  const store = new IntegrationRegisterStore(moveFocus);
  const pending = store.load();
  store.close();
  assert.strictEqual(request.mock.calls[0]?.[1]?.signal?.aborted, true);
  const list = Response.json({ rows: [row], loadedAt });
  read.release(list);
  await pending;
  assert.deepEqual(store.rows(), []);
  assert.isUndefined(store.loadedAt());
}

async function rejectsMalformedList(): Promise<void>
{
  const request = vi.fn<typeof fetch>();
  const list = Response.json({ rows: [row], loadedAt });
  const invalid = Response.json({ rows: [{ ...row, toolsAllowed: '2' }], loadedAt });
  request.mockResolvedValueOnce(list);
  request.mockResolvedValueOnce(invalid);
  vi.stubGlobal('fetch', request);
  const moveFocus = vi.fn<() => void>();
  const store = new IntegrationRegisterStore(moveFocus);
  await store.load();
  await store.load();
  const [address, options] = request.mock.calls[1] ?? [];
  assert.strictEqual(address, '/api/org/integrations');
  assert.deepEqual(options?.headers, { accept: 'application/json' });
  assert.strictEqual(store.loadState(), 'failed');
  assert.deepEqual(store.rows(), [row]);
  assert.strictEqual(store.loadedAt(), loadedAt);
  assert.lengthOf(moveFocus.mock.calls, 0);
  store.close();
}

it('keeps the checked list when a refresh contains an invalid tool count', rejectsMalformedList);
it('keeps dated register rows on failure and clears them on refusal', losesAccessAfterLoad);
it('discards late register reads when a visit ends', ignoresClosedRegister);
