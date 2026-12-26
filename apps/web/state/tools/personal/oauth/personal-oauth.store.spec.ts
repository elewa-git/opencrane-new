import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { PersonalOAuthStore } from './personal-oauth.store';

const consent = { consentUrl: 'https://example.test/start', scopes: ['email'] };
const storageKey = 'personal-oauth:fixture';

function restore()
{
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
}
afterEach(restore);

async function malformedConsent()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ ...consent, scopes: [7] }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = new PersonalOAuthStore(signal('fixture'), vi.fn<() => void>());
  await store.prepare();
  expect(store.review()).toBeUndefined();
  expect(store.pending()).toBe(true);
  expect(sessionStorage.getItem(storageKey)).not.toContain(consent.consentUrl);
  expect(console.warn).toHaveBeenCalledWith('Personal sign-in could not finish', {
    category: 'invalid_reply',
  });
  store.close();
}

async function consentWithPassword()
{
  const destination = 'https://member:fixture@example.test/start';
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ ...consent, consentUrl: destination }));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const store = new PersonalOAuthStore(signal('fixture'), vi.fn<() => void>());
  await store.prepare();
  expect(store.review()).toBeUndefined();
  expect(sessionStorage.getItem(storageKey)).not.toContain(destination);
  expect(console.warn).toHaveBeenCalledWith('Personal sign-in could not finish', {
    category: 'unavailable',
  });
  store.close();
}

async function confirmOriginalAttempt()
{
  const profileId = crypto.randomUUID();
  vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce(profileId);
  const completion = { status: 'connected', serverId: 'fixture', profileId };
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(consent));
  request.mockResolvedValueOnce(Response.json({ ...completion, extra: 'private' }));
  request.mockResolvedValueOnce(Response.json(completion));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const changed = vi.fn<() => void>();
  const store = new PersonalOAuthStore(signal('fixture'), changed);
  await store.prepare();
  expect(store.review()?.href).toBe(consent.consentUrl);
  await store.check(false);
  expect(store.checked()).toBe(true);
  expect(store.pending()).toBe(true);
  expect(store.connected()).toBe(false);
  expect(changed).not.toHaveBeenCalled();
  expect(console.warn).toHaveBeenCalledWith('Personal sign-in could not finish', {
    category: 'invalid_reply',
  });
  await store.check(true);
  expect(request.mock.calls[1]?.[1]?.method).toBeUndefined();
  const resume = request.mock.calls[2]?.[1];
  expect(resume?.method).toBe('POST');
  expect(resume?.headers).toEqual({
    'content-type': 'application/json',
    'x-opencrane-oauth-server': 'fixture',
    'x-opencrane-oauth-profile': profileId,
  });
  expect(store.connected()).toBe(true);
  expect(changed).toHaveBeenCalledOnce();
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  store.close();
}

async function replacementAttempt()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(consent));
  const completion = { status: 'connected', serverId: 'other', profileId: crypto.randomUUID() };
  request.mockResolvedValueOnce(Response.json(completion));
  vi.stubGlobal('fetch', request);
  const changed = vi.fn<() => void>();
  const store = new PersonalOAuthStore(signal('fixture'), changed);
  await store.prepare();
  await store.check(false);
  expect(store.message()).toContain('another tab');
  expect(store.connected()).toBe(false);
  expect(store.pending()).toBe(false);
  expect(store.review()).toBeUndefined();
  expect(changed).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  store.close();
}

it('keeps the reference but hides an invalid consent reply', malformedConsent);
it('hides a valid URL that contains credentials', consentWithPassword);
it('requires a precise completion for the same profile before resuming', confirmOriginalAttempt);
it('clears the original attempt when a different account connects', replacementAttempt);
