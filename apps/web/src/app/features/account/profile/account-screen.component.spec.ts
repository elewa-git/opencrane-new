import { TestBed } from '@angular/core/testing';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import { exampleAccount as account, idleAccountSocket } from '../../../../../test/support/shell/account-fixture';
import { deferredReply } from '../../../../../test/support/deferred-reply';
import { AccountScreenComponent } from './account-screen.component';
import { BrowserSessionStore } from '../../../../../state/identity/browser-session.store';
import { SOCKET_FACTORY } from '../../../../../state/connection/socket-factory';

const invalidRole = { ...account, role: 'manager', email: 'stale@example.test' } as const;

function serveAccount(body: typeof account | typeof invalidRole, status = 200)
{
  function serve(path: RequestInfo | URL): Promise<Response> {
    if (path === '/api/account') return Promise.resolve(Response.json(body, { status }));
    return Promise.resolve(Response.json({ status: 'unavailable' }));
  }
  return vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
}

function openAccount() {
  const providers = [{ provide: SOCKET_FACTORY, useValue: idleAccountSocket }];
  TestBed.configureTestingModule({ imports: [AccountScreenComponent], providers });
  const fixture = TestBed.createComponent(AccountScreenComponent);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  return { fixture, element };
}

function showOrganisation(name: string): void {
  const meta = document.createElement('meta');
  meta.name = 'opencrane-org';
  meta.content = name;
  document.head.append(meta);
}

function expectDetail(element: HTMLElement, selector: string, value: string): void {
  expect(element.querySelector(selector)?.textContent?.trim()).toBe(value);
}

describe('Account', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    document.head.querySelector('meta[name=opencrane-org]')?.remove();
  });

  it('reads the account once and shows the signed-in identity and current membership', async () => {
    showOrganisation('Example Studio');
    const fetcher = serveAccount(account);
    const { element } = openAccount();

    await vi.waitFor(() => expectDetail(element, 'dd.profile-name', 'Alex'));
    expectDetail(element, 'dd.profile-email', 'alex@example.test');
    expectDetail(element, 'dd.profile-provider', 'Zitadel');
    expectDetail(element, 'dd.membership-org', 'Example Studio');
    expectDetail(element, 'dd.membership-role', 'Admin');
    expect(element.textContent).toContain('Read-only');
    expect(element.textContent).toContain('Supplied by your identity provider');
    expect(element.textContent).toMatch(/Design\s*Assigned in OpenCrane/);
    expect(element.textContent).toMatch(/Research\s*Supplied by your identity provider/);
    expect(element.textContent).toContain('Personal assistant assigned');
    expect(element.querySelector('a[href="/account/tools"]')).toBeTruthy();
    expect(element.querySelector('oc-account-budget')).toBeTruthy();
    expect(element.querySelector('oc-chatgpt-connection')).toBeTruthy();
    expect(fetcher).toHaveBeenCalledWith('/api/account', expect.objectContaining({
      cache: 'no-store', redirect: 'error',
    }));
    const request = fetcher.mock.calls[0]?.[1];
    expect(request?.signal).toBeInstanceOf(AbortSignal);
    const paths = fetcher.mock.calls.map(([path]) => path);
    expect(paths).toEqual(['/api/account', '/api/me/chatgpt']);
  });

  it('shows that groups are updating alongside the available account details', async () => {
    serveAccount({ ...account, groups: null });
    const { element } = openAccount();

    await vi.waitFor(() => expect(element.textContent).toContain('Group memberships are updating'));
    expect(element.querySelector('.membership-role')?.textContent).toContain('Admin');
    expect(element.textContent).not.toContain('No group memberships');
    expect(element.querySelector('oc-account-budget')).toBeTruthy();
  });

  it('identifies missing values, empty membership and the alternative to an assistant', async () => {
    serveAccount({ ...account, name: null, email: null, groups: [], assistant: 'not_requested' });
    const { element } = openAccount();

    await vi.waitFor(() => expectDetail(element, 'dd.profile-name', 'Not provided'));
    expectDetail(element, 'dd.profile-email', 'Not provided');
    expectDetail(element, 'dd.membership-org', 'Not provided');
    expect(element.textContent).toContain('No group memberships');
    expect(element.textContent).toContain('No personal assistant was requested');
    expect(element.querySelector('a[href="/workspace"]')?.textContent).toContain('Back to workspace');
    expect(element.querySelector('a[href="/welcome/persona"]')).toBeNull();
  });

  it.each<[NonNullable<typeof account.next>, string, string]>([
    ['survey', '/welcome/survey', 'Continue welcome survey'],
    ['persona', '/welcome/persona', 'Review your persona'],
  ])('shows only the %s next step when the server returns it', async (next, path, label) => {
    serveAccount({ ...account, next });
    const { element } = openAccount();

    await vi.waitFor(() => expect(element.querySelector(`a[href="${path}"]`)?.textContent?.trim())
      .toBe(label));
    expect(element.querySelectorAll('a[href^="/welcome/"]')).toHaveLength(1);
  });

  it('shows setup in progress without a welcome link when no next step is available', async () => {
    serveAccount({ ...account, assistant: 'provisioning' });
    const { element } = openAccount();

    await vi.waitFor(() => expect(element.textContent).toContain('Personal assistant setup in progress'));
    expect(element.querySelector('a[href^="/welcome/"]')).toBeNull();
    expect(element.textContent).not.toContain('Ready to chat');
  });

  it.each([
    [401, 'Your session expired'],
    [403, 'You cannot access this account'],
  ])('keeps details and related panels hidden on HTTP %s', async (status, message) => {
    const fetcher = serveAccount(account, status);
    const { element } = openAccount();

    await vi.waitFor(() => expect(element.textContent).toContain(message));
    expect(element.textContent).not.toContain('alex@example.test');
    expect(element.querySelector('oc-account-budget')).toBeNull();
    expect(element.querySelector('oc-chatgpt-connection')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(Boolean(element.querySelector('a[href="/"]'))).toBe(status === 401);
  });

  it('rejects an invalid response and reads fresh values when retried', async () => {
    const fetcher = serveAccount(invalidRole);
    const { element } = openAccount();

    await vi.waitFor(() => expect(element.textContent).toContain("Couldn't load your account"));
    expect(element.textContent).not.toContain('stale@example.test');
    fetcher.mockResolvedValueOnce(Response.json(account));
    element.querySelector('button')?.click();
    await vi.waitFor(() => expect(element.textContent).toContain('alex@example.test'));
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/account', expect.anything());
    expect(element.querySelector('[role="status"]')?.textContent).not.toContain('Alex');
  });

  it('aborts the read when leaving Account and ignores a response that still arrives', async () => {
    const pending = deferredReply();
    const fetcher = vi.spyOn(globalThis, 'fetch').mockReturnValue(pending.promise);
    const { fixture, element } = openAccount();
    const options = fetcher.mock.calls[0]?.[1];

    expect(fetcher).toHaveBeenCalledWith('/api/account', expect.anything());
    fixture.destroy();
    expect(options?.signal?.aborted).toBe(true);
    pending.release(Response.json(account));
    await pending.promise;
    expect(element.textContent).not.toContain('alex@example.test');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('loss of account access after loading', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('clears Account and the budget when ChatGPT returns an expired session', async () => {
    const fetcher = serveAccount(account);
    fetcher.mockResolvedValueOnce(Response.json(account));
    fetcher.mockResolvedValueOnce(Response.json({ status: 'refused' }, { status: 401 }));
    const { element } = openAccount();

    await vi.waitFor(() => expect(element.textContent).toContain('Your session expired'));
    expect(element.textContent).not.toContain('alex@example.test');
    expect(element.querySelector('oc-account-budget')).toBeNull();
    expect(element.querySelector('oc-chatgpt-connection')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('rechecks membership after a ChatGPT refusal and keeps the failed connection mounted', async () => {
    const fetcher = serveAccount(account);
    fetcher.mockResolvedValueOnce(Response.json(account));
    fetcher.mockResolvedValueOnce(Response.json({ status: 'refused' }, { status: 403 }));
    const pending = deferredReply();
    fetcher.mockReturnValueOnce(pending.promise);
    const { element } = openAccount();

    await vi.waitFor(() => expect(fetcher).toHaveBeenNthCalledWith(3, '/api/account', expect.anything()));
    const connection = element.querySelector('oc-chatgpt-connection');
    expect(connection?.textContent).toContain('We couldn’t confirm your connection.');
    pending.release(Response.json({ ...account, email: 'new@example.test' }));
    await vi.waitFor(() => expect(element.textContent).toContain('new@example.test'));
    expect(element.querySelector('oc-chatgpt-connection')).toBe(connection);
    expect(element.textContent).not.toContain('alex@example.test');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('clears all account data when the recheck confirms loss of membership', async () => {
    const fetcher = serveAccount(account);
    fetcher.mockResolvedValueOnce(Response.json(account));
    const pending = deferredReply();
    fetcher.mockReturnValueOnce(pending.promise);
    fetcher.mockResolvedValueOnce(Response.json({ status: 'refused' }, { status: 403 }));
    const { element } = openAccount();

    await vi.waitFor(() => expect(element.textContent).toContain('alex@example.test'));
    pending.release(Response.json({ status: 'refused' }, { status: 403 }));
    await vi.waitFor(() => expect(element.textContent).toContain('You cannot access this account'));
    expect(element.textContent).not.toContain('alex@example.test');
    expect(element.querySelector('oc-account-budget')).toBeNull();
    expect(element.querySelector('oc-chatgpt-connection')).toBeNull();
    expect(fetcher).toHaveBeenNthCalledWith(3, '/api/account', expect.anything());
  });

  it('clears account details until a page restored by Back confirms membership again', async () => {
    const pending = deferredReply();
    let firstRead = true;
    function serveRestoredAccount(path: RequestInfo | URL): Promise<Response> {
      if (path === '/auth/me') return Promise.resolve(Response.json({ authenticated: true }));
      if (path !== '/api/account') return Promise.resolve(Response.json({ status: 'unavailable' }));
      if (!firstRead) return pending.promise;
      firstRead = false;
      return Promise.resolve(Response.json(account));
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serveRestoredAccount);
    const { element } = openAccount();

    await vi.waitFor(() => expect(element.textContent).toContain('alex@example.test'));
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    expect(element.textContent).not.toContain('alex@example.test');
    expect(element.querySelector('oc-account-budget')).toBeNull();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(element.textContent).not.toContain('alex@example.test');
    pending.release(Response.json({ status: 'refused' }, { status: 403 }));
    await vi.waitFor(() => expect(element.textContent).toContain('You cannot access this account'));
  });

  it('ignores a successful account reply sent before the browser session ends', async () => {
    const pending = deferredReply();
    const fetcher = vi.spyOn(globalThis, 'fetch').mockReturnValue(pending.promise);
    const { element } = openAccount();
    const options = fetcher.mock.calls[0]?.[1];

    TestBed.inject(BrowserSessionStore).signOut();
    expect(options?.signal?.aborted).toBe(true);
    pending.release(Response.json(account));
    await vi.waitFor(() => expect(element.textContent).toContain('Your session expired'));
    expect(element.textContent).not.toContain('alex@example.test');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  async function signsOutDuringBodyRead()
  {
    function endSession(): Promise<typeof account>
    {
      TestBed.inject(BrowserSessionStore).signOut();
      return Promise.resolve(account);
    }

    const response = Response.json(account);
    const reader = vi.spyOn(response, 'json').mockImplementation(endSession);
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    const { element } = openAccount();

    function signedOut()
    {
      expect(element.textContent).toContain('Your session expired');
    }

    await vi.waitFor(signedOut);
    expect(reader).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(element.textContent).not.toContain('alex@example.test');
    expect(element.querySelector('oc-account-budget')).toBeNull();
    expect(element.querySelector('oc-chatgpt-connection')).toBeNull();
  }

  it('keeps details hidden if the session ends while reading the account body',
    signsOutDuringBodyRead);
});
