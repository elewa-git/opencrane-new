import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { KeyAssistantsStore } from './key-assistants.store';
import { ToolPermissionsStore } from '../../tool-permissions.store';

const settings = {
  serverId: 'fixture', connectionId: 'installed', identityTool: 'who_am_i',
  selectedProfileId: 'account', selectionRevision: 5,
};
const member = { memberId: 'alice', assistantId: 'own' };
const shared = { rows: [{ assistantId: 'team', canStartSession: true }] };

function restore()
{
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
}
afterEach(restore);

async function open()
{
  const store = new KeyAssistantsStore(
    signal('fixture'), signal('account'), signal(3), signal(true), vi.fn<() => void>(),
  );
  store.start();
  function ready()
  {
    expect(store.currentKey()).toBe(true);
  }
  await vi.waitFor(ready);
  return store;
}

async function lostReply()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json(member));
  request.mockResolvedValueOnce(Response.json(shared));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = await open();
  const reset = vi.fn<(saved: boolean) => void>();
  await store.toggle('team', true, reset);
  expect(reset).toHaveBeenCalledWith(false);
  expect(store.allowed()).toEqual(['own']);
  const changeRef = store.pending();
  expect(console.warn).toHaveBeenCalledOnce();
  expect(changeRef).toBeTruthy();
  const change = { changeRef };
  expect(sessionStorage.getItem('key-assistants:fixture')).toBe(JSON.stringify(change));
  await store.toggle('team', true, reset);
  expect(request).toHaveBeenCalledTimes(4);
  store.close();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json(member));
  request.mockResolvedValueOnce(Response.json(shared));
  request.mockResolvedValueOnce(Response.json({ changeRef, sequence: 6 }));
  const saved = { ...settings, selectionRevision: 6, allowedAssistantIds: ['own', 'team'] };
  request.mockResolvedValueOnce(Response.json(saved));
  request.mockResolvedValueOnce(Response.json(member));
  request.mockResolvedValueOnce(Response.json(shared));
  const next = await open();
  expect(next.pending()).toBe(changeRef);
  await next.checkStatus();
  const target = '/api/my/tools/fixture/selection/changes/' + changeRef;
  expect(request.mock.calls[7]?.[0]).toBe(target);
  expect(next.pending()).toBeNull();
  expect(next.allowed()).toEqual(['own', 'team']);
  expect(sessionStorage.length).toBe(0);
  const methods: string[] = [];
  for (const call of request.mock.calls)
  {
    methods.push(call[1]?.method ?? 'GET');
  }
  expect(methods).toEqual([
    'GET', 'GET', 'GET', 'POST', 'GET', 'GET', 'GET', 'GET', 'GET', 'GET', 'GET',
  ]);
  next.close();
}

async function refusedChange()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json(member));
  request.mockResolvedValueOnce(Response.json(shared));
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', request);
  const store = await open();
  await store.toggle('team', true, vi.fn<(saved: boolean) => void>());
  expect(store.assistants()).toEqual([]);
  expect(store.allowed()).toEqual([]);
  expect(store.settings()).toBeNull();
  expect(store.pending()).toBeNull();
  expect(sessionStorage.length).toBe(0);
  store.close();
}

async function unknownMode()
{
  const row = { toolName: 'search', mode: 'ask', sequence: 2 } as const;
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ rows: [row] }));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = new ToolPermissionsStore(signal('fixture'));
  store.start();
  function ready()
  {
    expect(store.rows()).toEqual([row]);
  }
  await vi.waitFor(ready);
  await store.save(row, 'block');
  expect(store.rows()).toEqual([]);
  expect(store.message()).toContain('Reload');
  expect(console.warn).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledTimes(2);
}

it('checks a lost assistant change after reload without a second save', lostReply);
it('drops private assistant choices on a refused selection', refusedChange);
it('asks for a reload after an uncertain tool permission save', unknownMode);

async function malformedReceipts()
{
  const changeRef = crypto.randomUUID();
  vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce(changeRef);
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json(member));
  request.mockResolvedValueOnce(Response.json(shared));
  request.mockResolvedValueOnce(Response.json({ changeRef, sequence: 0 }));
  request.mockResolvedValueOnce(Response.json({ changeRef, sequence: '6' }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = await open();
  await store.toggle('team', true, vi.fn<(saved: boolean) => void>());
  expect(store.pending()).toBe(changeRef);
  expect(store.allowed()).toEqual(['own']);
  await store.checkStatus();
  expect(store.pending()).toBe(changeRef);
  expect(store.allowed()).toEqual(['own']);
  expect(store.settings()).toEqual(settings);
  expect(request).toHaveBeenCalledTimes(5);
  expect(console.warn).toHaveBeenLastCalledWith('Personal key assistant choices failed', {
    component: 'key-assistants', operation: 'status', category: 'validation',
  });
  store.close();
}

async function closedDuringLoad()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json(member));
  request.mockResolvedValueOnce(Response.json({ rows: [{ assistantId: 'team' }] }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = new KeyAssistantsStore(
    signal('fixture'), signal('account'), signal(3), signal(true), vi.fn<() => void>(),
  );
  const loading = store.load();
  expect(request).toHaveBeenCalledTimes(3);
  store.close();
  await loading;
  expect(store.settings()).toBeNull();
  expect(store.assistants()).toEqual([]);
  expect(console.warn).not.toHaveBeenCalled();
}

it('keeps the last selection after invalid save and status receipts', malformedReceipts);
it('ignores invalid assistant rows if the panel closed during its reads', closedDuringLoad);

async function malformedSharedAssistant()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json(member));
  request.mockResolvedValueOnce(Response.json({ rows: [{ assistantId: 'team' }] }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = new KeyAssistantsStore(
    signal('fixture'), signal('account'), signal(3), signal(true), vi.fn<() => void>(),
  );
  await store.load();
  expect(store.settings()).toBeNull();
  expect(store.assistants()).toEqual([]);
  expect(store.allowed()).toEqual([]);
  expect(console.warn).toHaveBeenCalledWith('Personal key assistant choices failed', {
    component: 'key-assistants', operation: 'load', category: 'validation',
  });
  store.close();
}

it('discards every choice when a shared row omits permission to start', malformedSharedAssistant);
