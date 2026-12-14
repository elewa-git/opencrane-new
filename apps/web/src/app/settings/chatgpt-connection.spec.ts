import { TestBed } from '@angular/core/testing';
import { ChatGptConnection, openChatGpt } from './chatgpt-connection';

afterEach(() => {
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
  history.replaceState(null, '', '/');
});

async function mount(status: string, response?: unknown, returnTo: 'spending' | 'account' = 'account') {
  const navigate = vi.fn();
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, options) => {
    if (options?.method === 'POST') return Promise.resolve(Response.json(response));
    if (status === 'connected') return Promise.resolve(Response.json({ status, email: 'alex@example.org' }));
    return Promise.resolve(Response.json({ status }));
  });
  TestBed.configureTestingModule({ providers: [{ provide: openChatGpt, useValue: navigate }] });
  const fixture = TestBed.createComponent(ChatGptConnection);
  fixture.componentRef.setInput('returnTo', returnTo);
  fixture.detectChanges();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Missing account control');
  const element = root;
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(element.querySelector('button')).not.toBeNull();
  });
  function click(label: string) {
    const button = Array.from(element.querySelectorAll('button')).find(item => item.textContent?.trim() === label);
    if (!button) throw new Error('Missing button ' + label);
    button.click();
    fixture.detectChanges();
  }
  return { fixture, element, click, navigate, fetcher };
}

it.each(['spending', 'account'] as const)('starts personal consent once from %s', async returnTo => {
  const url = 'https://auth.openai.com/api/accounts/authorize?state=example';
  const { click, navigate, fetcher, element } = await mount('ready', { status: 'redirect', url }, returnTo);
  expect(element.querySelector('[data-oai-siwc-button]')).not.toBeNull();
  click('Continue with ChatGPT');
  click('Continue with ChatGPT');
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(url));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher).toHaveBeenLastCalledWith('/api/me/chatgpt', expect.objectContaining({
    body: JSON.stringify({ action: 'start', returnTo }), method: 'POST',
  }));
});

async function showsUnconfirmedLimits(returnTo: 'account' | 'spending') {
  const { element, fetcher } = await mount('connected', undefined, returnTo);
  const status = element.querySelector('[role="status"]');
  expect(status?.textContent).toContain('Chats use the organisation budget.');
  expect(status?.textContent).toContain('Limits unavailable');
  expect(status?.textContent).not.toMatch(/%|€/u);
  expect(element.querySelector('meter')).toBeNull();
  const usage = element.querySelector<HTMLAnchorElement>('[role="status"] a');
  expect(usage?.textContent).toContain('Manage usage in ChatGPT');
  expect(usage?.href).toBe('https://chatgpt.com/settings/usage');
  expect(usage?.rel).toContain('noreferrer');
  expect(fetcher).toHaveBeenCalledOnce();
}

it.each(['account', 'spending'] as const)(
  'keeps missing plan limits separate from the organisation budget on %s', showsUnconfirmedLimits);

it('shows verified personal details and asks before unlinking', async () => {
  const { click, fetcher, element, fixture } = await mount('connected', { status: 'ready' });
  expect(element.textContent).toContain('alex@example.org');
  click('Disconnect');
  click('Keep linked');
  expect(fetcher).toHaveBeenCalledOnce();
  click('Disconnect');
  click('Confirm disconnect');
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(element.textContent).toContain('ChatGPT disconnected');
  });
  expect(element.textContent).not.toContain('alex@example.org');
  expect(element.textContent).not.toContain('Limits unavailable');
  expect(element.querySelector('[role="status"] a')).toBeNull();
  expect(fetcher.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ action: 'disconnect' }));
});

it('explains missing setup without offering a broken sign-in or trusting the return URL', async () => {
  history.replaceState(null, '', '/account?chatgpt=connected');
  const { click, fetcher, element } = await mount('unavailable');
  expect(element.textContent).not.toContain('Linked');
  expect(element.querySelector('[data-oai-siwc-button]')).toBeNull();
  click('How to enable');
  expect(element.querySelector<HTMLElement>('#chatgpt-help')?.hidden).toBe(false);
  expect(fetcher).toHaveBeenCalledOnce();
});

it('allows removal when a saved connection can no longer be opened', async () => {
  const { click, fetcher } = await mount('failed', { status: 'ready' });
  click('Disconnect');
  click('Confirm disconnect');
  expect(fetcher.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ action: 'disconnect' }));
});

it.each(['https://other.example/api/accounts/authorize', 'https://auth.openai.com/elsewhere'])(
  'refuses a redirect outside the registered sign-in endpoint %s', async url => {
    const { click, navigate, element, fixture } = await mount('expired', { status: 'redirect', url });
    click('Continue with ChatGPT');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Check again');
    });
    expect(navigate).not.toHaveBeenCalled();
  });

it('explains a cancelled callback without losing a previous link', async () => {
  history.replaceState(null, '', '/account?chatgpt=cancelled');
  const { element } = await mount('connected');
  expect(element.textContent).toContain('cancelled sign-in');
  expect(element.textContent).toContain('alex@example.org');
});
