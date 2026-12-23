import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { Claim } from './claim.component';

afterEach(() => vi.restoreAllMocks());

it('offers model setup and the workspace after ownership is saved', async () => {
  const session = { authenticated: true, user: { name: 'Alex' } };
  const claim = { status: 'claimed' };
  const request = vi.spyOn(globalThis, 'fetch');
  request.mockResolvedValueOnce(Response.json(session));
  request.mockResolvedValueOnce(Response.json(claim, { status: 201 }));
  const fixture = TestBed.createComponent(Claim);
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
