import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../../../test/support/deferred-reply';
import { ClaimComponent } from './claim.component';

afterEach(() => vi.restoreAllMocks());

it('offers model setup and the workspace after ownership is saved', async () => {
  const session = { authenticated: true, user: { name: 'Alex' } };
  const claim = { status: 'claimed' };
  const request = vi.spyOn(globalThis, 'fetch');
  request.mockResolvedValueOnce(Response.json(session));
  request.mockResolvedValueOnce(Response.json(claim, { status: 201 }));
  const fixture = TestBed.createComponent(ClaimComponent);
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Expected a screen');
  fixture.detectChanges();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.querySelector('form')).not.toBeNull();
  });
  expect(root.querySelector('a[href="/org/models"]')).toBeNull();
  const form = root.querySelector('form');
  const submit = new Event('submit', { bubbles: true, cancelable: true });
  form?.dispatchEvent(submit);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.querySelector('h1')?.textContent).toContain('You are the silo owner');
  });
  expect(root.querySelector('section a')?.getAttribute('href')).toBe('/org/models');
  expect(root.querySelector('a[href="/workspace"]')).not.toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

async function clearCodeOnSubmission() {
  const session = { authenticated: true, user: { name: 'Alex' } };
  const held = deferredReply();
  const request = vi.spyOn(globalThis, 'fetch');
  request.mockResolvedValueOnce(Response.json(session));
  request.mockReturnValueOnce(held.promise);
  const fixture = TestBed.createComponent(ClaimComponent);
  const element: unknown = fixture.nativeElement;
  if (!(element instanceof HTMLElement)) throw new Error('Expected a screen');
  const root = element;
  function ready() {
    fixture.detectChanges();
    expect(root.querySelector('form')).not.toBeNull();
  }
  fixture.detectChanges();
  await vi.waitFor(ready);
  const form = root.querySelector('form');
  const code = root.querySelector('#bootstrap-token');
  if (!form || !(code instanceof HTMLInputElement)) throw new Error('Missing form or code');
  code.value = 'example';
  const first = new Event('submit', { cancelable: true });
  form.dispatchEvent(first);
  expect(first.defaultPrevented).toBe(true);
  expect(code.value).toBe('');
  code.value = 'unused';
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  expect(request).toHaveBeenCalledTimes(2);
  expect(code.value).toBe('unused');
  held.release(Response.json({ status: 'refused', reason: 'no_session' }, { status: 401 }));
  function showSignIn() {
    fixture.detectChanges();
    expect(root.querySelector('form')).toBeNull();
    expect(root.textContent).toContain('Your session has expired');
  }
  await vi.waitFor(showSignIn);
}

it('clears the code once and offers sign-in after session expiry', clearCodeOnSubmission);
