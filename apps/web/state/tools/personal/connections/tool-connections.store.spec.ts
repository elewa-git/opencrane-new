import { afterEach, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { deferredReply } from '../../../../test/support/deferred-reply';
import { MyToolsStore } from '../my-tools.store';
import { ToolConnectionsStore } from './tool-connections.store';

const row = {
  serverId: 'app', profileId: 'alex', profileRevision: 3, status: 'verified',
  generation: 1, adminBlocked: false, serverAvailable: true, callsAvailable: false,
  ownerKind: 'personal', selected: true,
} as const;
const page = { rows: [row], next: null, complete: true };

/** Restore the tab and network after testing a single visit. */
function _restore()
{
  vi.unstubAllGlobals();
  sessionStorage.clear();
}
afterEach(_restore);

/** Wait for the list before the person can open a saved profile. */
async function _openConnections()
{
  const changed = vi.fn();
  const close = vi.fn();
  const store = new ToolConnectionsStore(signal('app'), signal(false), changed, close);
  store.start();
  /** Give the three profile actions the same starting revision. */
  function _loaded()
  {
    expect(store.rows()).toEqual([row]);
  }
  await vi.waitFor(_loaded);
  return { store, changed, close };
}

/** A missing receipt or a different reference cannot authorise another revocation. */
async function _lostRevoke()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(page));
  request.mockResolvedValueOnce(Response.json(row));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', request);
  const first = await _openConnections();
  await first.store.openDetail(row);
  await first.store.revoke();
  const changeRef = first.store.pendingReference();
  expect(changeRef).toBeTruthy();
  const pending = { profileId: 'alex', changeRef };
  expect(sessionStorage.getItem('my-tools-revoke:app')).toBe(JSON.stringify(pending));
  first.store.close();
  const change = {
    status: 'confirmed', action: 'revoke', eventType: 'connection.revoked', changeRef,
  };
  request.mockResolvedValueOnce(Response.json(page));
  request.mockResolvedValueOnce(Response.json(row));
  request.mockResolvedValueOnce(new Response(null, { status: 404 }));
  request.mockResolvedValueOnce(Response.json({ ...change, changeRef: 'other' }));
  request.mockResolvedValueOnce(Response.json(change));
  request.mockResolvedValueOnce(Response.json({ ...row, status: 'unavailable' }));
  request.mockResolvedValueOnce(Response.json({ ...page, rows: [] }));
  const next = await _openConnections();
  await next.store.openDetail(row);
  await next.store.checkStatus();
  expect(next.store.pendingReference()).toBe(changeRef);
  await next.store.revoke();
  await next.store.checkStatus();
  expect(next.store.pendingReference()).toBe(changeRef);
  await next.store.checkStatus();
  expect(next.changed).toHaveBeenCalledOnce();
  expect(next.store.pendingReference()).toBeNull();
  expect(next.store.detail()?.status).toBe('unavailable');
  expect(sessionStorage.length).toBe(0);
  const statusUrl = '/api/my/tools/app/profiles/alex/changes/' + changeRef;
  for (const call of request.mock.calls.slice(5, 8))
  {
    expect(call[0]).toBe(statusUrl);
    expect(call[1]?.method).toBeUndefined();
  }
  const methods: string[] = [];
  for (const call of request.mock.calls)
  {
    methods.push(call[1]?.method ?? 'GET');
  }
  expect(methods).toEqual([
    'GET', 'GET', 'POST', 'GET', 'GET', 'GET', 'GET', 'GET', 'GET', 'GET',
  ]);
  next.store.close();
}

/** Access loss must close the dialog and stop a late profile from restoring private details. */
async function _lateDetail()
{
  const held = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(page));
  request.mockReturnValueOnce(held.promise);
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', request);
  const { store, close } = await _openConnections();
  const late = store.openDetail(row);
  store.refresh();
  /** Let the refusal invalidate the pending detail read before it completes. */
  function _refused()
  {
    expect(store.loadState()).toBe('access');
  }
  await vi.waitFor(_refused);
  held.release(Response.json(row));
  await late;
  expect(store.rows()).toEqual([]);
  expect(store.detail()).toBeNull();
  expect(close).toHaveBeenCalledOnce();
  expect(request.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  store.close();
}

/** A superseded catalogue request must leave the latest successful list alone. */
async function _catalogueRefresh()
{
  const held = deferredReply();
  const request = vi.fn<typeof fetch>();
  const tool = { name: 'Odoo', serverId: 'app', status: 'ready', canManageConnection: true };
  request.mockReturnValueOnce(held.promise);
  request.mockResolvedValueOnce(Response.json({ rows: [tool] }));
  vi.stubGlobal('fetch', request);
  const store = new MyToolsStore(signal('app'));
  store.start();
  store.refresh();
  /** Check the response is visible before releasing the superseded one. */
  function _loaded()
  {
    expect(store.tools()).toEqual([tool]);
  }
  await vi.waitFor(_loaded);
  held.release(new Response(null, { status: 401 }));
  await held.promise;
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(store.activeServerId()).toBe('app');
  expect(store.tools()).toEqual([tool]);
  store.close();
}

it('checks a missing revocation by its reference until confirmed', _lostRevoke);
it('clears profile details on refusal and ignores a late reply', _lateDetail);
it('ignores a cancelled catalogue response after a newer refresh', _catalogueRefresh);


async function malformedDetail()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(page));
  request.mockResolvedValueOnce(Response.json({ ...row, callsAvailable: true }));
  vi.stubGlobal('fetch', request);
  const { store, changed } = await _openConnections();
  await store.openDetail(row);
  expect(store.detail()).toBeNull();
  await store.revoke();
  expect(changed).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(2);
  store.close();
}

it('never offers a revocation for a malformed personal profile', malformedDetail);
