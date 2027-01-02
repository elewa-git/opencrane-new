import { assert } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import {
  AccountEndpoint, exampleAccount as account, idleAccountSocket, waitForAccountText,
} from '../../../../../test/support/shell/account-fixture';
import { deferredReply } from '../../../../../test/support/deferred-reply';
import { AccountScreenComponent } from './account-screen.component';
import { PlanStatus } from '../../../../../state/account/plan/chatgpt-connection.types';
import { AccountStage } from '../../../../../state/account/account.types';
import { BrowserSessionStore } from '../../../../../state/identity/browser-session.store';
import { SOCKET_FACTORY } from '../../../../../state/connection/socket-factory';

const unsupportedMembership = 'manager';
const refusedReply = { status: AccountStage.Refused };
const invalidRole = { ...account, role: unsupportedMembership, email: 'stale@example.test' } as const;

function serveAccount(body: typeof account | typeof invalidRole, status = 200)
{
  function serve(path: RequestInfo | URL): Promise<Response>
  {
    if (path === AccountEndpoint.Profile)
      return Promise.resolve(Response.json(body, { status }));
    return Promise.resolve(Response.json({ status: PlanStatus.Unavailable }));
  }
  const request = vi.spyOn(globalThis, 'fetch');
  return request.mockImplementation(serve);
}

function openAccount()
{
  const providers = [{ provide: SOCKET_FACTORY, useValue: idleAccountSocket }];
  TestBed.configureTestingModule({ imports: [AccountScreenComponent], providers });
  const fixture = TestBed.createComponent(AccountScreenComponent);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  return { fixture, element };
}

function showOrganisation(name: string): void
{
  const meta = document.createElement('meta');
  meta.name = 'opencrane-org';
  meta.content = name;
  document.head.append(meta);
}

function expectDetail(element: HTMLElement, selector: string, value: string): void
{
  const field = element.querySelector(selector);
  assert.strictEqual(field?.textContent?.trim(), value);
}

function accountDetails()
{
  function restore()
  {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    const organisation = document.head.querySelector('meta[name=opencrane-org]');
    organisation?.remove();
  }
  afterEach(restore);

  async function showsMember()
  {
    showOrganisation('Example Studio');
    const fetcher = serveAccount(account);
    const { element } = openAccount();

    await vi.waitFor(expectDetail.bind(null, element, 'dd.profile-name', 'Alex'));
    expectDetail(element, 'dd.profile-email', 'alex@example.test');
    expectDetail(element, 'dd.profile-provider', 'Zitadel');
    expectDetail(element, 'dd.membership-org', 'Example Studio');
    expectDetail(element, 'dd.membership-role', 'Admin');
    assert.include(element.textContent, 'Read-only');
    assert.include(element.textContent, 'Supplied by your identity provider');
    assert.match(element.textContent, /Design\s*Assigned in OpenCrane/);
    assert.match(element.textContent, /Research\s*Supplied by your identity provider/);
    assert.include(element.textContent, 'Personal assistant assigned');
    assert.isOk(element.querySelector('a[href="/account/tools"]'));
    assert.isOk(element.querySelector('oc-account-budget'));
    assert.isOk(element.querySelector('oc-chatgpt-connection'));
    const requests = expect(fetcher);
    requests.toHaveBeenCalledWith('/api/account', expect.objectContaining({
      cache: 'no-store', redirect: 'error',
    }));
    const request = fetcher.mock.calls[0]?.[1];
    assert.instanceOf(request?.signal, AbortSignal);
    function firstArgument([path]: Parameters<typeof fetch>)
    {
      return path;
    }
    const paths = fetcher.mock.calls.map(firstArgument);
    assert.deepEqual(paths, ['/api/account', '/api/me/chatgpt']);
  }

  it('reads the account once and shows the signed-in identity and current membership',
    showsMember);

  async function showsPendingGroups()
  {
    serveAccount({ ...account, groups: null });
    const { element } = openAccount();

    await waitForAccountText(element, 'Group memberships are updating');
    assert.include(element.querySelector('.membership-role')?.textContent, 'Admin');
    assert.notInclude(element.textContent, 'No group memberships');
    assert.isOk(element.querySelector('oc-account-budget'));
  }

  it('shows that groups are updating alongside the available account details',
    showsPendingGroups);

  async function showsEmptyDetails()
  {
    serveAccount({ ...account, name: null, email: null, groups: [], assistant: 'not_requested' });
    const { element } = openAccount();

    await vi.waitFor(expectDetail.bind(null, element, 'dd.profile-name', 'Not provided'));
    expectDetail(element, 'dd.profile-email', 'Not provided');
    expectDetail(element, 'dd.membership-org', 'Not provided');
    assert.include(element.textContent, 'No group memberships');
    assert.include(element.textContent, 'No personal assistant was requested');
    assert.include(element.querySelector('a[href="/workspace"]')?.textContent, 'Back to workspace');
    assert.isNull(element.querySelector('a[href="/welcome/persona"]'));
  }

  it('identifies missing values, empty membership and the alternative to an assistant',
    showsEmptyDetails);

  const welcomeSteps: [NonNullable<typeof account.next>, string, string][] = [
    ['survey', '/welcome/survey', 'Continue welcome survey'],
    ['persona', '/welcome/persona', 'Review your persona'],
  ];

  async function showsNextStep(next: NonNullable<typeof account.next>, path: string, label: string)
  {
    serveAccount({ ...account, next });
    const { element } = openAccount();

    await vi.waitFor(expectDetail.bind(null, element, `a[href="${path}"]`, label));
    assert.lengthOf(element.querySelectorAll('a[href^="/welcome/"]'), 1);
  }

  it.each(welcomeSteps)('shows only the %s next step when the server returns it', showsNextStep);

  async function showsPendingSetup()
  {
    serveAccount({ ...account, assistant: 'provisioning' });
    const { element } = openAccount();

    await waitForAccountText(element, 'Personal assistant setup in progress');
    assert.isNull(element.querySelector('a[href^="/welcome/"]'));
    assert.notInclude(element.textContent, 'Ready to chat');
  }

  it('shows setup in progress without a welcome link when no next step is available',
    showsPendingSetup);

  const errors: [number, string][] = [
    [401, 'Your session expired'],
    [403, 'You cannot access this account'],
  ];

  async function hidesDetails(status: number, message: string)
  {
    const fetcher = serveAccount(account, status);
    const { element } = openAccount();

    await waitForAccountText(element, message);
    assert.notInclude(element.textContent, 'alex@example.test');
    assert.isNull(element.querySelector('oc-account-budget'));
    assert.isNull(element.querySelector('oc-chatgpt-connection'));
    assert.lengthOf(fetcher.mock.calls, 1);
    assert.strictEqual(Boolean(element.querySelector('a[href="/"]')), status === 401);
  }

  it.each(errors)('keeps details and related panels hidden on HTTP %s', hidesDetails);

  async function retriesInvalidAccount()
  {
    const fetcher = serveAccount(invalidRole);
    const { element } = openAccount();

    await waitForAccountText(element, "Couldn't load your account");
    assert.notInclude(element.textContent, 'stale@example.test');
    fetcher.mockResolvedValueOnce(Response.json(account));
    const retry = element.querySelector('button');
    retry?.click();
    await waitForAccountText(element, 'alex@example.test');
    const requests = expect(fetcher);
    requests.toHaveBeenNthCalledWith(2, '/api/account', expect.anything());
    assert.notInclude(element.querySelector('[role="status"]')?.textContent, 'Alex');
  }

  it('rejects an invalid response and reads fresh values when retried',
    retriesInvalidAccount);

  async function abortsOnExit()
  {
    const pending = deferredReply();
    const fetcher = vi.spyOn(globalThis, 'fetch');
    fetcher.mockReturnValue(pending.promise);
    const { fixture, element } = openAccount();
    const options = fetcher.mock.calls[0]?.[1];

    const requests = expect(fetcher);
    requests.toHaveBeenCalledWith('/api/account', expect.anything());
    fixture.destroy();
    assert.strictEqual(options?.signal?.aborted, true);
    pending.release(Response.json(account));
    await pending.promise;
    assert.notInclude(element.textContent, 'alex@example.test');
    assert.lengthOf(fetcher.mock.calls, 1);
  }

  it('aborts the read when leaving Account and ignores a response that still arrives',
    abortsOnExit);
}

describe('Account', accountDetails);

function accessChanges()
{
  function restore()
  {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  }
  afterEach(restore);

  async function expiresSession()
  {
    const fetcher = serveAccount(account);
    fetcher.mockResolvedValueOnce(Response.json(account));
    fetcher.mockResolvedValueOnce(Response.json(refusedReply, { status: 401 }));
    const { element } = openAccount();

    await waitForAccountText(element, 'Your session expired');
    assert.notInclude(element.textContent, 'alex@example.test');
    assert.isNull(element.querySelector('oc-account-budget'));
    assert.isNull(element.querySelector('oc-chatgpt-connection'));
    assert.lengthOf(fetcher.mock.calls, 2);
  }

  it('clears Account and the budget when ChatGPT returns an expired session',
    expiresSession);

  async function rechecksRefusedConnection()
  {
    const fetcher = serveAccount(account);
    fetcher.mockResolvedValueOnce(Response.json(account));
    fetcher.mockResolvedValueOnce(Response.json(refusedReply, { status: 403 }));
    const pending = deferredReply();
    fetcher.mockReturnValueOnce(pending.promise);
    const { element } = openAccount();

    function rechecking()
    {
      const requests = expect(fetcher);
      requests.toHaveBeenNthCalledWith(3, '/api/account', expect.anything());
    }
    await vi.waitFor(rechecking);
    const connection = element.querySelector('oc-chatgpt-connection');
    assert.include(connection?.textContent, 'We couldn’t confirm your connection.');
    pending.release(Response.json({ ...account, email: 'new@example.test' }));
    await waitForAccountText(element, 'new@example.test');
    assert.strictEqual(element.querySelector('oc-chatgpt-connection'), connection);
    assert.notInclude(element.textContent, 'alex@example.test');
    assert.lengthOf(fetcher.mock.calls, 3);
  }

  it('rechecks membership after a ChatGPT refusal and keeps the failed connection mounted',
    rechecksRefusedConnection);

  async function removesRevokedMembership()
  {
    const fetcher = serveAccount(account);
    fetcher.mockResolvedValueOnce(Response.json(account));
    const pending = deferredReply();
    fetcher.mockReturnValueOnce(pending.promise);
    fetcher.mockResolvedValueOnce(Response.json(refusedReply, { status: 403 }));
    const { element } = openAccount();

    await waitForAccountText(element, 'alex@example.test');
    pending.release(Response.json(refusedReply, { status: 403 }));
    await waitForAccountText(element, 'You cannot access this account');
    assert.notInclude(element.textContent, 'alex@example.test');
    assert.isNull(element.querySelector('oc-account-budget'));
    assert.isNull(element.querySelector('oc-chatgpt-connection'));
    const requests = expect(fetcher);
    requests.toHaveBeenNthCalledWith(3, '/api/account', expect.anything());
  }

  it('clears all account data when the recheck confirms loss of membership',
    removesRevokedMembership);

  async function rechecksRestoredPage()
  {
    const pending = deferredReply();
    let firstRead = true;
    function serveRestoredAccount(path: RequestInfo | URL): Promise<Response>
    {
      if (path === AccountEndpoint.Session)
        return Promise.resolve(Response.json({ authenticated: true }));
      if (path !== AccountEndpoint.Profile)
        return Promise.resolve(Response.json({ status: PlanStatus.Unavailable }));
      if (!firstRead)
        return pending.promise;
      firstRead = false;
      return Promise.resolve(Response.json(account));
    }
    const request = vi.spyOn(globalThis, 'fetch');
    request.mockImplementation(serveRestoredAccount);
    const { element } = openAccount();

    await waitForAccountText(element, 'alex@example.test');
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    assert.notInclude(element.textContent, 'alex@example.test');
    assert.isNull(element.querySelector('oc-account-budget'));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    assert.notInclude(element.textContent, 'alex@example.test');
    pending.release(Response.json(refusedReply, { status: 403 }));
    await waitForAccountText(element, 'You cannot access this account');
  }

  it('clears account details until a page restored by Back confirms membership again',
    rechecksRestoredPage);

  async function ignoresLateReply()
  {
    const pending = deferredReply();
    const fetcher = vi.spyOn(globalThis, 'fetch');
    fetcher.mockReturnValue(pending.promise);
    const { element } = openAccount();
    const options = fetcher.mock.calls[0]?.[1];

    const session = TestBed.inject(BrowserSessionStore);
    session.signOut();
    assert.strictEqual(options?.signal?.aborted, true);
    pending.release(Response.json(account));
    await waitForAccountText(element, 'Your session expired');
    assert.notInclude(element.textContent, 'alex@example.test');
    assert.lengthOf(fetcher.mock.calls, 1);
  }

  it('ignores a successful account reply sent before the browser session ends',
    ignoresLateReply);

  async function signsOutDuringBodyRead()
  {
    function endSession(): Promise<typeof account>
    {
      const session = TestBed.inject(BrowserSessionStore);
      session.signOut();
      return Promise.resolve(account);
    }

    const response = Response.json(account);
    const reader = vi.spyOn(response, 'json');
    reader.mockImplementation(endSession);
    const fetcher = vi.spyOn(globalThis, 'fetch');
    fetcher.mockResolvedValue(response);
    const { element } = openAccount();

    function signedOut()
    {
      assert.include(element.textContent, 'Your session expired');
    }

    await vi.waitFor(signedOut);
    assert.lengthOf(reader.mock.calls, 1);
    assert.lengthOf(fetcher.mock.calls, 1);
    assert.notInclude(element.textContent, 'alex@example.test');
    assert.isNull(element.querySelector('oc-account-budget'));
    assert.isNull(element.querySelector('oc-chatgpt-connection'));
  }

  it('keeps details hidden if the session ends while reading the account body',
    signsOutDuringBodyRead);
}

describe('loss of account access after loading', accessChanges);
