import { TestBed } from '@angular/core/testing';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import type { ChatGptResult } from '@opencrane/protocol-models-chatgpt';
import { ChatGptConnectionComponent, openChatGpt } from './chatgpt-connection.component';

afterEach(() => {
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
  vi.useRealTimers();
  history.replaceState(null, '', '/');
});

async function mount(
  status: ChatGptResult['status'] | ChatGptResult,
  response?: ChatGptResult,
  returnTo: 'spending' | 'account' = 'account',
)
{
  const navigate = vi.fn();
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, options) => {
    if (options?.method === 'POST') return Promise.resolve(Response.json(response));
    if (typeof status === 'object') return Promise.resolve(Response.json(status));
    if (status === 'connected') {
      return Promise.resolve(Response.json({ status, email: 'alex@example.org' }));
    }
    return Promise.resolve(Response.json({ status }));
  });
  TestBed.configureTestingModule({ providers: [{ provide: openChatGpt, useValue: navigate }] });
  const fixture = TestBed.createComponent(ChatGptConnectionComponent);
  fixture.componentRef.setInput('returnTo', returnTo);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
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
  expect(element.textContent).toContain('Link your own plan. Your organisation pays by default.');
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
  expect(status?.textContent).toContain('Your organisation pays by default.');
  expect(status?.textContent).toContain('Choose a model marked ChatGPT in private chat to use your plan.');
  expect(status?.textContent).toContain('Limits unavailable');
  expect(status?.textContent).toContain('We don’t read usage from your Codex app.');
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

const checkedAt = 1_800_000_000;
const reportedUsage = {
  checkedAt,
  windows: [
    { windowDurationMins: 300, usedPercent: 27, resetsAt: 1_800_003_600 },
    { windowDurationMins: 10_080, usedPercent: 100, resetsAt: 1_800_086_400 },
  ],
};

async function showsConfirmedLimits(returnTo: 'account' | 'spending') {
  vi.spyOn(Date, 'now').mockReturnValue(checkedAt * 1000);
  const { element } = await mount({ status: 'connected', usage: reportedUsage }, undefined, returnTo);
  const short = element.querySelector<HTMLMeterElement>('meter[aria-label="5-hour limit"]');
  const long = element.querySelector<HTMLMeterElement>('meter[aria-label="7-day limit"]');
  expect(short?.getAttribute('value')).toBe('73');
  expect(long?.getAttribute('value')).toBe('0');
  expect(element.textContent).toContain('73% remaining');
  expect(element.textContent).toContain('0% remaining');
  expect(element.textContent).toContain('Your organisation pays by default.');
  expect(element.textContent).toContain('Choose a model marked ChatGPT in private chat to use your plan.');
  expect(element.textContent).not.toContain('Limits unavailable');
  expect(element.querySelector('[aria-label="Manual resets"]')).toBeNull();
  expect(element.querySelector('time[datetime="2027-01-15T09:00:00.000Z"]')).not.toBeNull();
  expect(element.querySelector('time[datetime="2027-01-16T08:00:00.000Z"]')).not.toBeNull();
  expect(element.querySelector('time[datetime="2027-01-15T08:00:00.000Z"]')).not.toBeNull();
  expect(element.textContent).toContain('Last checked');
  for (const time of element.querySelectorAll('time')) {
    expect(time.textContent?.trim()).toMatch(/GMT(?:[+-]\d+(:\d+)?)?$/u);
  }
}

it.each(['account', 'spending'] as const)(
  'shows independently labelled and confirmed plan limits on %s', showsConfirmedLimits);

it.each([
  { availableCount: 0, expiresAt: [] },
  { availableCount: 3, expiresAt: [1_800_086_400] },
])('shows $availableCount reported manual resets without confirmed windows', async manualResets => {
  vi.spyOn(Date, 'now').mockReturnValue(checkedAt * 1000);
  const usage = { checkedAt, windows: [], manualResets };
  const { element } = await mount({ status: 'connected', usage });
  const resets = element.querySelector('[aria-label="Manual resets"]');
  expect(resets?.textContent ?? '').toContain(`${manualResets.availableCount} available`);
  expect(resets?.querySelectorAll('time')).toHaveLength(manualResets.expiresAt.length);
  if (manualResets.expiresAt.length) {
    expect(resets?.textContent).toContain('Expiry dates reported for 1 of 3');
    expect(resets?.querySelector('time')?.textContent).toContain('GMT');
    expect(resets?.querySelector('time')?.getAttribute('datetime'))
      .toBe('2027-01-16T08:00:00.000Z');
  }
  expect(resets?.querySelector('button, a')).toBeNull();
  expect(element.textContent).toContain('Limits unavailable');
});

it('retires reset windows and manual credits on time without making another request', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(checkedAt * 1000);
  const shortWindow = { windowDurationMins: 300, usedPercent: 27, resetsAt: checkedAt + 10 };
  const longWindow = { windowDurationMins: 10_080, usedPercent: 50, resetsAt: checkedAt + 1200 };
  const usage = {
    checkedAt,
    windows: [shortWindow, longWindow],
    manualResets: { availableCount: 2, expiresAt: [checkedAt + 20] },
  };
  const { fixture, element, fetcher } = await mount({ status: 'connected', usage });
  const manualResets = '[aria-label="Manual resets"]';
  expect(element.querySelectorAll('meter')).toHaveLength(2);
  expect(element.querySelector(manualResets)).not.toBeNull();

  await vi.advanceTimersByTimeAsync(shortWindow.resetsAt * 1000 - Date.now());
  fixture.detectChanges();
  expect(element.querySelector('meter[aria-label="5-hour limit"]')).toBeNull();
  expect(element.querySelector('meter[aria-label="7-day limit"]')).not.toBeNull();
  expect(element.querySelector(manualResets)).not.toBeNull();

  await vi.advanceTimersByTimeAsync(10_000);
  fixture.detectChanges();
  expect(element.querySelector(manualResets)).toBeNull();
  expect(element.querySelector('meter[aria-label="7-day limit"]')).not.toBeNull();

  await vi.advanceTimersByTimeAsync(280_000);
  fixture.detectChanges();
  expect(element.querySelector('meter')).toBeNull();
  expect(element.textContent).toContain('Limits unavailable');
  expect(element.textContent).not.toContain('Last checked');
  expect(element.querySelector('a[href="https://chatgpt.com/settings/usage"]')).not.toBeNull();
  expect(fetcher).toHaveBeenCalledOnce();
});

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

async function ignoresLateConsent()
{
  const { fixture, fetcher, click, navigate } = await mount('ready');
  const pending = deferredReply();
  fetcher.mockReturnValueOnce(pending.promise);
  click('Continue with ChatGPT');
  const request = fetcher.mock.calls[1]?.[1];
  expect(request?.signal?.aborted).toBe(false);
  fixture.destroy();
  expect(request?.signal?.aborted).toBe(true);

  const url = 'https://auth.openai.com/api/accounts/authorize?state=late';
  const response = Response.json({ status: 'redirect', url });
  const read = vi.spyOn(response, 'json');
  pending.release(response);
  await pending.promise;
  expect(read).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(2);
}

it('ignores a late consent redirect when the member has left', ignoresLateConsent);
