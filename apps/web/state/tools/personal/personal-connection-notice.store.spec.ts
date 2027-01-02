import { afterEach, expect, it, vi } from 'vitest';

import { deferredReply } from '../../../test/support/deferred-reply';
import { PersonalConnectionNoticeStore } from './personal-connection-notice.store';

const connection = { serverId: 'erp', name: 'Demo app', reason: 'connection_required' };

function _restoreFetch(): void
{
  vi.unstubAllGlobals();
}

afterEach(_restoreFetch);

/** A delayed answer must never reveal the first assistant's connections under a new name. */
async function _replaceAssistant(): Promise<void>
{
  const first = deferredReply();
  const fetchNeeds = vi.fn<typeof fetch>();
  fetchNeeds.mockReturnValueOnce(first.promise);
  fetchNeeds.mockResolvedValueOnce(Response.json({ rows: [connection] }));
  vi.stubGlobal('fetch', fetchNeeds);
  const store = new PersonalConnectionNoticeStore();
  const earlier = store.select('earlier');
  await store.select('newer');
  expect(fetchNeeds.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  first.release(Response.json({ rows: [] }));
  await earlier;
  expect(store.needs()).toEqual([connection]);
}

/** Keep the last answer on screen during a refresh, then drop it if the reply is invalid. */
async function _refreshNotice(): Promise<void>
{
  const next = deferredReply();
  const fetchNeeds = vi.fn<typeof fetch>();
  fetchNeeds.mockResolvedValueOnce(Response.json({ rows: [connection] }));
  fetchNeeds.mockReturnValueOnce(next.promise);
  vi.stubGlobal('fetch', fetchNeeds);
  const store = new PersonalConnectionNoticeStore();
  await store.select('assistant');
  const refreshed = store.refresh();
  expect(store.needs()).toEqual([connection]);
  expect(fetchNeeds.mock.calls[1]?.[0]).toBe('/api/my/tools/needs?assistantId=assistant');
  expect(fetchNeeds.mock.calls[1]?.[1]?.cache).toBe('no-store');
  const invalid = { ...connection, reason: 'unexpected' };
  next.release(Response.json({ rows: [invalid] }));
  await refreshed;
  expect(store.needs()).toEqual([]);
}

/** Neither a refusal nor a response received after leaving chat may restore private names. */
async function _discardPrivateNames(): Promise<void>
{
  const last = deferredReply();
  const fetchNeeds = vi.fn<typeof fetch>();
  fetchNeeds.mockResolvedValueOnce(Response.json({ rows: [connection] }));
  fetchNeeds.mockResolvedValueOnce(Response.json({ rows: [connection] }, { status: 403 }));
  fetchNeeds.mockReturnValueOnce(last.promise);
  vi.stubGlobal('fetch', fetchNeeds);
  const store = new PersonalConnectionNoticeStore();
  await store.select('assistant');
  expect(store.needs()).toHaveLength(1);
  await store.refresh();
  expect(store.needs()).toEqual([]);
  const pending = store.refresh();
  store.close();
  expect(fetchNeeds.mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
  last.release(Response.json({ rows: [connection] }));
  await pending;
  expect(store.needs()).toEqual([]);
}

it('ignores a late reply for another assistant', _replaceAssistant);
it('checks the saved reason on every refresh', _refreshNotice);
it('clears names after refusal and ignores replies after close', _discardPrivateNames);
