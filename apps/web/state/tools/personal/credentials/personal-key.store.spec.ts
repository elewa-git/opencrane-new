import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import type { PersonalProfileMetadata } from '@opencrane/protocol/personal-connections';
import { PersonalKeyStore, type PersonalKeyControls } from './personal-key.store';
import { PersonalOAuthStore } from '../oauth/personal-oauth.store';

const settings = {
  serverId: 'fixture', connectionId: 'installed', identityTool: 'who_am_i', selectionRevision: 5,
};

function restore() {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
}
afterEach(restore);

function keyForm(profile: PersonalProfileMetadata | null = null)
{
  const controls = {
    readInput: vi.fn<PersonalKeyControls['readInput']>(),
    clearInput: vi.fn<PersonalKeyControls['clearInput']>(),
    focusInput: vi.fn<PersonalKeyControls['focusInput']>(),
    focusStatus: vi.fn<PersonalKeyControls['focusStatus']>(),
    profileSaved: vi.fn<PersonalKeyControls['profileSaved']>(),
    changed: vi.fn<PersonalKeyControls['changed']>(),
  };
  const store = new PersonalKeyStore(signal('fixture'), signal(profile), controls);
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
  const changed = vi.fn<() => void>();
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

async function malformedSave()
{
  const profileId = crypto.randomUUID();
  const changeRef = crypto.randomUUID();
  const generateId = vi.spyOn(crypto, 'randomUUID');
  generateId.mockReturnValueOnce(profileId);
  generateId.mockReturnValueOnce(changeRef);
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json({ status: 'verified', changeRef, sequence: 0 }));
  request.mockResolvedValueOnce(Response.json({ status: 'selected', changeRef }));
  request.mockResolvedValueOnce(Response.json({ status: 'confirmed', changeRef }));
  const invalidProfile = {
    serverId: 'fixture', profileId, profileRevision: 1, status: 'verified',
    generation: 1, adminBlocked: false, serverAvailable: true, callsAvailable: true,
  };
  request.mockResolvedValueOnce(Response.json(invalidProfile));
  vi.stubGlobal('fetch', request);
  const { store, controls } = keyForm();
  function ready()
  {
    expect(store.settings()).toEqual(settings);
  }
  await vi.waitFor(ready);
  controls.readInput.mockReturnValue('synthetic-only');
  await store.save();
  const pending = { kind: 'key', changeRef, profileId };
  expect(store.pending()).toEqual(pending);
  expect(request).toHaveBeenCalledTimes(2);
  await store.checkStatus();
  expect(store.pending()).toEqual(pending);
  expect(request).toHaveBeenCalledTimes(3);
  await store.checkStatus();
  expect(request).toHaveBeenCalledTimes(5);
  expect(store.pending()).toEqual(pending);
  expect(controls.profileSaved).not.toHaveBeenCalled();
  store.close();
}

async function malformedSelection()
{
  const changeRef = crypto.randomUUID();
  vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce(changeRef);
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(settings));
  request.mockResolvedValueOnce(Response.json({ status: 'confirmed', changeRef }));
  vi.stubGlobal('fetch', request);
  const { store, controls } = keyForm({
    serverId: 'fixture', profileId: 'account', profileRevision: 1, status: 'verified',
    generation: 1, adminBlocked: false, serverAvailable: true, callsAvailable: false,
  });
  function ready()
  {
    expect(store.settings()).toEqual(settings);
  }
  await vi.waitFor(ready);
  await store.use();
  expect(store.pending()).toEqual({ kind: 'selection', changeRef, profileId: 'account' });
  expect(store.returnTo()).toBe('');
  expect(controls.changed).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(2);
  store.close();
}

it('accepts only a positive sequence, confirmed change and valid profile', malformedSave);
it('keeps a selection pending when given a change status in place of a receipt', malformedSelection);
