import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { PersonalOAuthComponent } from './personal-oauth.component';

afterEach(function restore() { vi.unstubAllGlobals(); sessionStorage.clear(); });

it('shows the exact requested scopes before offering provider sign-in', async function consent() {
  function respond(_url: string | URL | Request) {
    return Promise.resolve(new Response(JSON.stringify({ consentUrl: 'https://provider.example.test/authorize',
      scopes: ['openid', 'records.read'] })));
  }
  const send = vi.fn(respond);
  vi.stubGlobal('fetch', send);
  const fixture = TestBed.createComponent(PersonalOAuthComponent);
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
  const profileId = crypto.randomUUID();
  sessionStorage.setItem('personal-oauth:local', JSON.stringify({ profileId }));
  function respond(_url: string | URL | Request) {
    return Promise.resolve(new Response(JSON.stringify({ status: 'connected', serverId: 'local', profileId })));
  }
  const send = vi.fn(respond);
  vi.stubGlobal('fetch', send);
  const fixture = TestBed.createComponent(PersonalOAuthComponent);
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
  const fixture = TestBed.createComponent(PersonalOAuthComponent);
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
  expect(reloaded.element.textContent).toContain('Check connection');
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
  expect(sessionStorage.getItem('personal-oauth:local')).toContain('profileId');
  expect(element.querySelector('button')?.textContent).toContain('Check connection');
  expect(send).toHaveBeenCalledTimes(1);
}
it('keeps the original connection check after an uncertain consent reply', retainsUncertainConsent);

async function chatReturn(conversation: string, sameProfile: boolean, destination: string) {
  const previousUrl = location.href;
  const send = vi.fn<typeof fetch>();
  send.mockResolvedValueOnce(Response.json({
    consentUrl: 'https://provider.example.test/authorize', scopes: ['records.read'],
  }));
  vi.stubGlobal('fetch', send);
  try {
    history.replaceState({}, '', '/account/tools?serverId=local&conversation=' + conversation);
    const first = oauthForm();
    first.element.querySelector<HTMLButtonElement>('button')!.click();
    await first.fixture.whenStable();
    first.fixture.detectChanges();
    const scopeLink = first.element.querySelector('a');
    expect(scopeLink?.getAttribute('rel')).toContain('noreferrer');
    expect(scopeLink?.href).toBe('https://provider.example.test/authorize');
    const body = send.mock.calls[0]?.[1]?.body;
    if (typeof body !== 'string') throw new Error('Missing consent request');
    expect(body).not.toContain('conversation');
    const profileId = /"profileId":"([a-z0-9-]+)"/u.exec(body)?.[1];
    expect(profileId).toBeDefined();
    first.fixture.destroy();
    history.replaceState({}, '', '/account/tools?serverId=local');
    send.mockResolvedValueOnce(Response.json({ status: 'connected', serverId: 'local',
      profileId: sameProfile ? profileId : 'unrelated' }));
    const callback = oauthForm();
    function connected() {
      callback.fixture.detectChanges();
      if (!sameProfile) {
        expect(callback.element.textContent).toContain('Start again');
        expect(callback.element.querySelector('a')).toBeNull();
        expect(callback.element.textContent).not.toContain('Connected.');
        return;
      }
      expect(callback.element.textContent).toContain('Connected.');
      expect(callback.element.querySelector('a')?.getAttribute('href')).toBe(destination);
    }
    await vi.waitFor(connected);
    expect(send.mock.calls[1]?.[1]?.headers).toMatchObject({
      'x-opencrane-oauth-server': 'local', 'x-opencrane-oauth-profile': profileId,
    });
    expect(sessionStorage.getItem('personal-oauth:local')).toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
    callback.fixture.destroy();
  } finally {
    history.replaceState({}, '', previousUrl);
  }
}
it.each([
  ['thread-7', true, '/workspace?conversation=thread-7'],
  ['thread-7', false, '/workspace'],
  ['https://other.example', true, '/workspace'],
  ['thread-7&conversation=thread-8', true, '/workspace'],
  ['thread-7&serverId=other', true, '/workspace'],
] as const)('returns only to the originating chat for %s after matching sign-in (%s)', chatReturn);

async function expiredChatReturn() {
  const profileId = crypto.randomUUID();
  const consent = {
    consentUrl: 'https://provider.example.test/authorize', scopes: ['records.read'],
    profileId, chat: { conversation: 'thread-2', profileId, expiresAt: Date.now() - 1 },
  };
  sessionStorage.setItem('personal-oauth:local', JSON.stringify(consent));
  const send = vi.fn<typeof fetch>();
  send.mockResolvedValueOnce(Response.json({ status: 'connected', serverId: 'local', profileId }));
  vi.stubGlobal('fetch', send);
  const { fixture, element } = oauthForm();
  function connected() {
    fixture.detectChanges();
    expect(element.textContent).toContain('Connected.');
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/workspace');
  }
  await vi.waitFor(connected);
  expect(sessionStorage.getItem('personal-oauth:local')).toBeNull();
}
it('drops an expired chat reference even for a confirmed account', expiredChatReturn);

async function expiredSignIn() {
  const expired = { profileId: crypto.randomUUID(), consentUrl: 'https://provider.example.test/expired', scopes: ['read'],
    expiresAt: Date.now() - 1 };
  sessionStorage.setItem('personal-oauth:local', JSON.stringify(expired));
  const send = vi.fn<typeof fetch>();
  const unavailable = { status: 409 };
  send.mockResolvedValueOnce(Response.json({ status: 'unknown' }, unavailable));
  vi.stubGlobal('fetch', send);
  const { fixture, element } = oauthForm();
  function checked() {
    fixture.detectChanges();
    expect(element.textContent).toContain('Start again');
  }
  await vi.waitFor(checked);
  expect(element.querySelector('a')).toBeNull();
  expect(element.textContent).toContain('Check connection');
  element.querySelector<HTMLButtonElement>('[data-action="restart"]')!.click();
  fixture.detectChanges();
  expect(element.textContent).toContain('Review sign-in permissions');
  expect(send).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('personal-oauth:local')).toBeNull();
}
it('retires the expired sign-in link and checks the attempt before manual restart', expiredSignIn);

async function otherTab() {
  const profileId = crypto.randomUUID();
  sessionStorage.setItem('personal-oauth:local', JSON.stringify({ profileId }));
  const send = vi.fn<typeof fetch>();
  send.mockResolvedValueOnce(Response.json({ status: 'unknown' }));
  send.mockResolvedValueOnce(Response.json({ status: 'unknown' }, { status: 412 }));
  vi.stubGlobal('fetch', send);
  const { fixture, element } = oauthForm();
  function checked() {
    fixture.detectChanges();
    expect(element.textContent).toContain('Start again');
  }
  await vi.waitFor(checked);
  element.querySelector<HTMLButtonElement>('button')!.click();
  function changed() {
    fixture.detectChanges();
    expect(element.textContent).toContain('another tab');
    expect(element.textContent).not.toContain('Connected.');
  }
  await vi.waitFor(changed);
  expect(send.mock.calls[1]?.[1]).toMatchObject({ method: 'POST',
    headers: { 'x-opencrane-oauth-server': 'local', 'x-opencrane-oauth-profile': profileId } });
}
it('resumes only the sign-in opened in this tab', otherTab);

async function reviewScopes(host: string, scopes: string[]) {
  const send = vi.fn<typeof fetch>();
  const consentUrl = `https://${host}/tenant/oauth2/v2.0/authorize?state=private-value`;
  send.mockResolvedValueOnce(Response.json({ consentUrl, scopes }));
  vi.stubGlobal('fetch', send);
  const { element, fixture } = oauthForm();
  element.querySelector<HTMLButtonElement>('button')!.click();
  function reviewed() {
    fixture.detectChanges();
    expect(element.querySelector('a')?.href).toBe(consentUrl);
  }
  await vi.waitFor(reviewed);
  expect(element.textContent).toContain(host);
  expect(element.textContent).not.toContain('private-value');
  const exact: (string | null)[] = [];
  for (const code of element.querySelectorAll('li code')) exact.push(code.textContent);
  expect(exact).toEqual(scopes);
  expect(send).toHaveBeenCalledOnce();
  return element;
}

async function microsoftScopes() {
  const scopes = ['openid', 'Mail.Read', 'Calendars.Read', 'offline_access', 'Mail.ReadWrite',
    'Mail.Send', 'Calendars.ReadWrite', 'Mail.ReadWrite.Other'];
  const screen = await reviewScopes('login.microsoftonline.com', scopes);
  expect(screen.textContent).toContain('Confirm your identity');
  expect(screen.textContent).toContain('Read your email');
  expect(screen.textContent).toContain('Read your calendar events');
  expect(screen.textContent).toContain('Keep access when you’re away');
  expect(screen.textContent).toContain('Create, read, change and delete email');
  expect(screen.textContent).toContain('Send email as you');
  expect(screen.textContent).toContain('Create, read, change and delete calendar events');
  expect(screen.querySelector('li:last-child')?.textContent).toContain('Check with the app');
}
it('shows what each exact Microsoft permission requests, including sending and deletion',
  microsoftScopes);

async function differentOrigin() {
  const scopes = ['Mail.Read', 'Calendars.Read', 'https://graph.microsoft.com/Mail.Read',
    'https://graph.microsoft.com.invalid/Calendars.Read', 'toString'];
  const screen = await reviewScopes('login.microsoftonline.com.example.test', scopes);
  const rows = screen.querySelectorAll('li');
  expect(rows[0]?.textContent).not.toContain('Read your email');
  expect(rows[1]?.textContent).not.toContain('Read your calendar');
  expect(rows[2]?.textContent).toContain('Read your email');
  expect(rows[3]?.textContent).not.toContain('Read your calendar');
  expect(rows[4]?.textContent).toContain('Check with the app');
}
it('keeps unknown scopes visible without trusting similar names or domains', differentOrigin);
