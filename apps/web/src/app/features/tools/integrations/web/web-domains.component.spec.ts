import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { egressDomainsCommandSchema } from '@opencrane/protocol-computers-destinations';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { WebDomainsComponent } from './web-domains.component';

async function savesAndClearsDomains() {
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
  const fixture = TestBed.createComponent(WebDomainsComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  const field = element.querySelector('textarea');
  if (!field) {
    throw new Error('Missing domain list');
  }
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
  if (!form) {
    throw new Error('Missing settings form');
  }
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

function cleanup() {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  TestBed.resetTestingModule();
}
afterEach(cleanup);

/** Require a complete settings command before checking the previous list version. */
function savedCommand(options: RequestInit | undefined)
{
  const body = options?.body;
  if (typeof body !== 'string') {
    throw new Error('Missing settings command');
  }
  return egressDomainsCommandSchema.parse(JSON.parse(body));
}

async function refusesNonAdminSettings() {
  function refused() {
    return Promise.resolve(new Response('{}', { status: 403 }));
  }
  vi.stubGlobal('fetch', refused);
  const fixture = TestBed.createComponent(WebDomainsComponent);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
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

/** Keep all arguments available for the private-text check without logging test failures. */
function watchWarnings()
{
  const diagnostic = vi.fn<(message: string, details: {
    operation: 'load' | 'save'; cause: string | number;
  }) => void>();
  vi.spyOn(console, 'warn').mockImplementation(diagnostic);
  return diagnostic;
}

async function recordsReadFailureWithoutPrivateText() {
  const diagnostic = watchWarnings();
  function unavailable() {
    return Promise.reject(new TypeError('private-settings-canary'));
  }
  vi.stubGlobal('fetch', unavailable);
  const fixture = TestBed.createComponent(WebDomainsComponent);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  function failed() {
    fixture.detectChanges();
    expect(element.textContent).toContain('Could not load web access settings.');
    expect(diagnostic).toHaveBeenCalledWith('Web access settings failed', {
      operation: 'load', cause: 'network',
    });
  }
  await vi.waitFor(failed);
  expect(JSON.stringify(diagnostic.mock.calls)).not.toContain('private-settings-canary');
}
it('keeps a safe diagnostic cause when the domain list cannot load',
  recordsReadFailureWithoutPrivateText);

async function recordsUnknownSaveOutcome() {
  const diagnostic = watchWarnings();
  function settings(_url: string, options?: RequestInit) {
    if (options?.method === 'POST') {
      return Promise.resolve(new Response('private-settings-canary', { status: 503 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ domains: [], sequence: 0 })));
  }
  vi.stubGlobal('fetch', settings);
  const fixture = TestBed.createComponent(WebDomainsComponent);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  function ready() {
    fixture.detectChanges();
    expect(element.querySelector('textarea')?.disabled).toBe(false);
  }
  await vi.waitFor(ready);
  element.querySelector('form')?.dispatchEvent(new Event('submit'));
  function failed() {
    fixture.detectChanges();
    expect(element.textContent).toContain('Save outcome unknown. Reload the saved list');
    expect(element.querySelector('textarea')?.disabled).toBe(true);
    expect(diagnostic).toHaveBeenCalledWith('Web access settings failed', {
      operation: 'save', cause: 503,
    });
  }
  await vi.waitFor(failed);
  expect(JSON.stringify(diagnostic.mock.calls)).not.toContain('private-settings-canary');
}
it('keeps the HTTP cause and requires a reload after an uncertain save', recordsUnknownSaveOutcome);
