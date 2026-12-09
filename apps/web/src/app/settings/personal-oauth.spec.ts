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
