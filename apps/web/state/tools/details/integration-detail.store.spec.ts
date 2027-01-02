import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { IntegrationDetailStore } from './integration-detail.store';

const key = 'integration-publication:fixture';
const integration = {
  serverId: 'fixture', name: 'Fixture server', version: '1', accountModel: 'None',
  toolsAllowed: 0, toolsTotal: 0,
  source: { kind: 'remote_url', label: 'Remote URL', detail: 'example.test' },
  status: { kind: 'draft', label: 'Draft', detail: 'Review tools' },
};
const list = { rows: [integration], loadedAt: '2026-10-04T08:40:00.000Z' };

function restore() {
  vi.unstubAllGlobals();
  sessionStorage.removeItem(key);
}
afterEach(restore);

function visit() {
  const events = { accessEnded: vi.fn(), focusAccessHeading: vi.fn(), focusHeaderRefresh: vi.fn() };
  const store = new IntegrationDetailStore(
    signal('fixture'), signal(undefined), signal('changes'), events,
  );
  return { store, events };
}

async function refusalWhileReadingTools() {
  const pending = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(list));
  request.mockReturnValueOnce(pending.promise);
  vi.stubGlobal('fetch', request);
  sessionStorage.setItem(key, 'publication');
  const { store, events } = visit();
  store.start();
  function displayed() {
    expect(store.row()).toEqual(integration);
    expect(request).toHaveBeenCalledTimes(2);
  }
  await vi.waitFor(displayed);
  expect(store.changeRef()).toBe('publication');
  expect(store.policy).not.toHaveProperty('set');
  const refusal = new Response(null, { status: 403 });
  expect(store.isAccessRefusal(refusal)).toBe(true);
  expect(events.accessEnded).toHaveBeenCalledWith(refusal);
  expect(events.focusAccessHeading).toHaveBeenCalledOnce();
  expect(request.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  expect(sessionStorage.getItem(key)).toBeNull();
  pending.release(Response.json({
    serverId: 'fixture', connectionId: 'current', accountMode: 'none',
    published: false, sequence: 3, tools: [],
  }));
  await pending.promise;
  expect(store.state()).toBe('access');
  expect(store.row()).toBeUndefined();
  expect(store.policy()).toBeUndefined();
  expect(store.changeRef()).toBe('');
  expect(request).toHaveBeenCalledTimes(2);
}

async function missingServer() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ ...list, rows: [] }));
  vi.stubGlobal('fetch', request);
  const { store, events } = visit();
  store.start();
  function missing() {
    expect(store.state()).toBe('not-found');
  }
  await vi.waitFor(missing);
  expect(events.focusAccessHeading).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
  expect(store.policy()).toBeUndefined();
}

it('clears the saved publication and ignores a late policy on refusal', refusalWhileReadingTools);
it('skips tool and publication reads when the server is absent', missingServer);

async function malformedPublication()
{
  const policy = {
    serverId: 'fixture', connectionId: 'current', accountMode: 'none',
    published: false, sequence: 3, tools: [],
  };
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(list));
  request.mockResolvedValueOnce(Response.json(policy));
  request.mockResolvedValueOnce(Response.json({ status: 'ready', changeRef: 'publication' }));
  vi.stubGlobal('fetch', request);
  const { store } = visit();
  store.start();
  function settled()
  {
    expect(store.changeState()).toBe('failed');
  }
  await vi.waitFor(settled);
  expect(request).toHaveBeenCalledTimes(3);
  expect(sessionStorage.getItem(key)).toBeNull();
  store.close();
}

it('requires complete evidence before accepting a current publication', malformedPublication);
