import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { PersonalOAuth } from './personal-oauth';

afterEach(function restore() { vi.unstubAllGlobals(); sessionStorage.clear(); });

it('shows the exact requested scopes before offering provider sign-in', async function consent() {
  function respond(_url: string | URL | Request) {
    return Promise.resolve(new Response(JSON.stringify({ consentUrl: 'https://provider.example.test/authorize',
      scopes: ['openid', 'records.read'] })));
  }
  const send = vi.fn(respond);
  vi.stubGlobal('fetch', send);
  const fixture = TestBed.createComponent(PersonalOAuth);
  fixture.componentRef.setInput('serverId', 'local');
  fixture.detectChanges();
  const element: unknown = fixture.nativeElement;
  if (!(element instanceof HTMLElement)) throw new Error('Missing OAuth form');
  element.querySelector<HTMLButtonElement>('button')!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(element.textContent).toContain('records.read');
  expect(element.querySelector('a')?.href).toBe('https://provider.example.test/authorize');
  expect(send).toHaveBeenCalledTimes(1);
});

it('checks an earlier completion on reload without starting another consent', async function reload() {
  sessionStorage.setItem('personal-oauth:local', 'pending');
  function respond(_url: string | URL | Request) {
    return Promise.resolve(new Response(JSON.stringify({ status: 'connected', serverId: 'local', profileId: 'p' })));
  }
  const send = vi.fn(respond);
  vi.stubGlobal('fetch', send);
  const fixture = TestBed.createComponent(PersonalOAuth);
  fixture.componentRef.setInput('serverId', 'local');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const element: unknown = fixture.nativeElement;
  if (!(element instanceof HTMLElement)) throw new Error('Missing OAuth form');
  const root = element;
  function connected() {
    fixture.detectChanges();
    expect(root.textContent).toContain('Connected');
  }
  await vi.waitFor(connected);
  expect(send.mock.calls[0]?.[0]).toBe('/api/my/tools/oauth/completion');
  expect(send).toHaveBeenCalledTimes(1);
});

function oauthForm() {
  const fixture = TestBed.createComponent(PersonalOAuth);
  fixture.componentRef.setInput('serverId', 'local');
  fixture.detectChanges();
  const element: unknown = fixture.nativeElement;
  if (!(element instanceof HTMLElement)) {
    throw new Error('Missing OAuth form');
  }
  return { fixture, element };
}

async function retainsReviewedConsent() {
  function respond(url: string | URL | Request) {
    if (url === '/api/my/tools/oauth/completion') {
      return Promise.resolve(Response.json({ status: 'unknown' }));
    }
    return Promise.resolve(Response.json({
      consentUrl: 'https://provider.example.test/authorize?state=original',
      scopes: ['openid', 'records.read'],
    }));
  }
  const send = vi.fn(respond);
  vi.stubGlobal('fetch', send);
  const first = oauthForm();
  first.element.querySelector<HTMLButtonElement>('button')!.click();
  await first.fixture.whenStable();
  first.fixture.detectChanges();
  expect(first.element.textContent).toContain('records.read');
  first.fixture.destroy();
  const reloaded = oauthForm();
  await reloaded.fixture.whenStable();
  reloaded.fixture.detectChanges();
  expect(reloaded.element.textContent).toContain('records.read');
  expect(reloaded.element.querySelector('a')?.href)
    .toBe('https://provider.example.test/authorize?state=original');
  expect(send).toHaveBeenCalledTimes(2);
}
it('retains reviewed permissions and the original sign-in link across reload',
  retainsReviewedConsent);

async function restartsRefusedConsent() {
  const send = vi.fn();
  send.mockResolvedValueOnce(Response.json({ status: 'refused' }, { status: 403 }));
  send.mockResolvedValueOnce(Response.json({
    consentUrl: 'https://provider.example.test/authorize', scopes: ['records.read'],
  }));
  vi.stubGlobal('fetch', send);
  const { fixture, element } = oauthForm();
  element.querySelector<HTMLButtonElement>('button')!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(sessionStorage.getItem('personal-oauth:local')).toBeNull();
  const restart = element.querySelector<HTMLButtonElement>('button');
  expect(restart?.textContent).toContain('Review sign-in permissions');
  restart!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(element.querySelector('a')?.href).toBe('https://provider.example.test/authorize');
  expect(send).toHaveBeenCalledTimes(2);
}
it('allows another consent start after a definitive refusal', restartsRefusedConsent);

async function retainsUncertainConsent() {
  const send = vi.fn();
  send.mockResolvedValueOnce(Response.json({ status: 'unknown' }, { status: 409 }));
  vi.stubGlobal('fetch', send);
  const { fixture, element } = oauthForm();
  element.querySelector<HTMLButtonElement>('button')!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(sessionStorage.getItem('personal-oauth:local')).toBe('pending');
  expect(element.querySelector('button')?.textContent).toContain('Check connection');
  expect(send).toHaveBeenCalledTimes(1);
}
it('keeps the original connection check after an uncertain consent reply', retainsUncertainConsent);
