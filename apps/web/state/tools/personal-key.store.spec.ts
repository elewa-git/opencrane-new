import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { PersonalKeyStore } from './personal-key.store';
import { PersonalOAuthStore } from './personal-oauth.store';

const settings = {
  serverId: 'fixture', connectionId: 'installed', identityTool: 'who_am_i', selectionRevision: 5,
};

function restore() {
  vi.unstubAllGlobals();
  sessionStorage.clear();
}
afterEach(restore);

function keyForm() {
  const controls = {
    readInput: vi.fn(), clearInput: vi.fn(), focusInput: vi.fn(), focusStatus: vi.fn(),
    profileSaved: vi.fn(), changed: vi.fn(),
  };
  const store = new PersonalKeyStore(signal('fixture'), signal(null), controls);
  store.start();
  return { controls, store };
}

async function lostKeyReply() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', request);
  const { store, controls } = keyForm();
  function ready() {
    expect(store.settings()).toEqual(settings);
  }
  await vi.waitFor(ready);
  controls.readInput.mockReturnValue('synthetic-only');
  await store.save();
  const pending = store.pending();
  if (!pending) throw new Error('Missing change reference');
  const saveTime = request.mock.invocationCallOrder[1]!;
  expect(controls.clearInput.mock.invocationCallOrder[0]).toBeLessThan(saveTime);
  expect(sessionStorage.getItem('personal-key:fixture')).toBe(JSON.stringify(pending));
  expect(sessionStorage.getItem('personal-key:fixture')).not.toContain('synthetic-only');
  store.close();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json({ status: 'confirmed', changeRef: pending.changeRef }));
  const profile = {
    serverId: 'fixture', profileId: pending.profileId, profileRevision: 1, status: 'verified',
    generation: 1, adminBlocked: false, serverAvailable: true, callsAvailable: false,
  };
  request.mockResolvedValueOnce(Response.json(profile));
  const next = keyForm();
  function restored() {
    expect(next.store.settings()).toEqual(settings);
    expect(next.store.pending()).toEqual(pending);
  }
  await vi.waitFor(restored);
  await next.store.checkStatus();
  expect(next.controls.profileSaved).toHaveBeenCalledWith(profile);
  expect(sessionStorage.getItem('personal-key:fixture')).toBeNull();
  const path = '/api/my/tools/fixture/profiles/' + pending.profileId;
  expect(request.mock.calls[3]?.[0]).toBe(path + '/changes/' + pending.changeRef);
  const methods: string[] = [];
  for (const call of request.mock.calls) methods.push(call[1]?.method ?? 'GET');
  expect(methods).toEqual(['GET', 'POST', 'GET', 'GET', 'GET']);
  next.store.close();
}

async function rejectedKey() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', request);
  const { store, controls } = keyForm();
  function ready() {
    expect(store.settings()).toEqual(settings);
  }
  await vi.waitFor(ready);
  controls.readInput.mockReturnValueOnce('contains spaces');
  await store.save();
  expect(controls.clearInput).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledOnce();
  controls.readInput.mockReturnValueOnce('synthetic-only');
  await store.save();
  expect(store.settings()).toBeNull();
  expect(store.pending()).toBeNull();
  expect(store.message()).toContain('Access changed');
  expect(sessionStorage.length).toBe(0);
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  store.close();
}

async function refusedSignIn() {
  const profileId = crypto.randomUUID();
  sessionStorage.setItem('personal-oauth:fixture', JSON.stringify({ profileId }));
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', request);
  const changed = vi.fn();
  const store = new PersonalOAuthStore(signal('fixture'), changed);
  store.start();
  function cleared() {
    expect(store.pending()).toBe(false);
    expect(store.message()).toContain('access changed');
  }
  await vi.waitFor(cleared);
  expect(request).toHaveBeenCalledOnce();
  const options = request.mock.calls[0]?.[1];
  expect(options?.method).toBeUndefined();
  expect(options?.headers).toEqual({
    'x-opencrane-oauth-server': 'fixture', 'x-opencrane-oauth-profile': profileId,
  });
  expect(changed).toHaveBeenCalledOnce();
  expect(store.connected()).toBe(false);
  expect(sessionStorage.length).toBe(0);
  store.close();
  expect(options?.signal?.aborted).toBe(true);
}

it('checks a lost key save by its original reference after reload', lostKeyReply);
it('clears the input before validation and drops protected details on refusal', rejectedKey);
it('checks the original sign-in on return and clears it on refusal', refusedSignIn);
