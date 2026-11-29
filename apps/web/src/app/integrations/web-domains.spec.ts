import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';

async function savesAndClearsDomains() {
  const { WebDomains } = await import('./web-domains');
  const replies = [
    new Response(JSON.stringify({ domains: [], sequence: 0 })),
    new Response(JSON.stringify({ domains: ['example.com'], sequence: 12 })),
    new Response(JSON.stringify({ domains: [], sequence: 13 })),
  ];
  const calls: RequestInit[] = [];
  function fetchSetting(_url: string, options?: RequestInit) {
    calls.push(options ?? {});
    return Promise.resolve(replies.shift()!);
  }
  vi.stubGlobal('fetch', fetchSetting);
  const fixture = TestBed.createComponent(WebDomains);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const element = settingsElement(fixture.nativeElement);
  const field = element.querySelector('textarea');
  if (!field) throw new Error('Missing domain list');
  const textarea = field;
  function ready() {
    fixture.detectChanges();
    expect(textarea.disabled).toBe(false);
  }
  await vi.waitFor(ready);
  expect(textarea.value).toBe('');
  textarea.value = 'example.com';
  textarea.dispatchEvent(new Event('input'));
  const form = element.querySelector('form');
  if (!form) throw new Error('Missing settings form');
  form.dispatchEvent(new Event('submit'));
  await fixture.whenStable();
  fixture.detectChanges();
  await vi.waitFor(ready);
  expect(savedCommand(calls[1])).toMatchObject({
    domains: ['example.com'], expectedSequence: 0,
  });
  textarea.value = '';
  textarea.dispatchEvent(new Event('input'));
  form.dispatchEvent(new Event('submit'));
  await fixture.whenStable();
  fixture.detectChanges();
  await vi.waitFor(ready);
  expect(savedCommand(calls[2])).toMatchObject({ domains: [], expectedSequence: 12 });
  expect(element.textContent).toContain('Every domain is allowed');
}
it('saves a list and clears it to allow every domain', savesAndClearsDomains);

afterEach(function cleanup() {
  vi.unstubAllGlobals();
  TestBed.resetTestingModule();
});

function savedCommand(options: RequestInit | undefined): unknown {
  const body = options?.body;
  if (typeof body !== 'string') throw new Error('Missing settings command');
  return JSON.parse(body);
}

async function refusesNonAdminSettings() {
  const { WebDomains } = await import('./web-domains');
  function refused() {
    return Promise.resolve(new Response('{}', { status: 403 }));
  }
  vi.stubGlobal('fetch', refused);
  const fixture = TestBed.createComponent(WebDomains);
  fixture.detectChanges();
  const element = settingsElement(fixture.nativeElement);
  function accessRefused() {
    fixture.detectChanges();
    expect(element.textContent).toContain('Web access settings require an owner or admin.');
    const textarea = element.querySelector('textarea');
    expect(textarea?.disabled).toBe(true);
    expect(textarea?.value).toBe('');
  }
  await vi.waitFor(accessRefused);
}
it('clears and disables the domain setting when admin access is refused', refusesNonAdminSettings);

function settingsElement(value: unknown) {
  if (!(value instanceof HTMLElement)) throw new Error('Missing web access settings');
  return value;
}
