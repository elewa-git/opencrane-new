import { computed, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { addonRequestsSchema } from '@opencrane/protocol/addon-requests';
import { myToolsSchema } from '@opencrane/protocol/personal-connections';
import type { IntegrationRow, IntegrationsResponse } from '@opencrane/protocol-tools-register/types';
import { egressDomainsStateSchema } from '@opencrane/protocol-computers-destinations';
import { accountResponseSchema } from '@opencrane/protocol-people-members';
import { groupsResponseSchema } from '@opencrane/protocol-people-groups';
import type { ToolAccessExplanation } from '@opencrane/protocol-people-inventory/types';
import type { AppReply } from '../../test/support/shell/app-reply.types';
import { exampleAccount, idleAccountSocket } from '../../test/support/shell/account-fixture';
import { deferredReply } from '../../test/support/deferred-reply';
import { fixtureElement as root } from '../../test/support/fixture-element';
import { AppComponent } from './app.component';
import { NAVIGATE } from './core/navigate';
import { SOCKET_FACTORY } from '../../state/connection/socket-factory';
import { WebSocketStore } from '../../state/connection/websocket.store';

const row = (serverId: string, kind: IntegrationRow['status']['kind'], detail: string): IntegrationRow => ({
  serverId, name: serverId[0]!.toUpperCase() + serverId.slice(1),
  source: { kind: 'remote_url', label: 'Remote URL', detail: `${serverId}.example.test` },
  version: 'Version not provided', accountModel: 'Not provided', toolsAllowed: 2, toolsTotal: 3,
  status: { kind, label: kind === 'ready' ? 'Ready' : kind === 'needs_input' ? 'Needs input' : 'Failed', detail },
});
const loaded: IntegrationsResponse = { loadedAt: '2026-10-01T09:40:00.000Z', rows: [
  row('odoo', 'ready', 'Published'), row('pricing', 'needs_input', 'Pending review · tools changed'), row('broken', 'failed', 'Validation failed'),
] };

// Each panel makes a separate read. Give it its own response with the same shape as the server's.
const webSettings = egressDomainsStateSchema.parse({ domains: [], sequence: 0 });
const organisationRequests = addonRequestsSchema.parse({ rows: [], tools: [] });
const pendingAddon = {
  requestId: '00000000-0000-4000-8000-000000000002',
  name: 'Support desk',
  purpose: 'Review customer questions',
  requestedBy: 'alex',
  requesterName: 'Alex',
  requestedAt: '2026-10-01T09:40:00.000Z',
  decision: null,
};
const memberRequests = addonRequestsSchema.parse({ rows: [pendingAddon], tools: [] });
const noGroups = groupsResponseSchema.parse({ rows: [] });
const noTools = myToolsSchema.parse({ rows: [] });
const account = accountResponseSchema.parse(exampleAccount);

/** Serve the selected page's reply, including the malformed success used by the access test. */
function response(body: AppReply, status = 200): Response
{
  const headers = { 'content-type': 'application/json' };
  return new Response(JSON.stringify(body), { status, headers });
}

let fetchSpy: MockInstance<typeof fetch>;

function isIntegrationRegisterRead(call: Parameters<typeof fetch>) {
  return call[0] === '/api/org/integrations';
}


function webSocketIsConnected(): boolean {
  return false;
}

function configureAppTestBed(): void {
  const state = signal<'idle'>('idle');
  const webSocketService = {
    state: state.asReadonly(),
    isConnected: computed(webSocketIsConnected),
    messages: signal([]).asReadonly(),
    lastMessage: signal(undefined).asReadonly(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    send: vi.fn(),
  };
  const providers = [
    { provide: NAVIGATE, useValue: vi.fn() },
    { provide: SOCKET_FACTORY, useValue: idleAccountSocket },
    { provide: WebSocketStore, useValue: webSocketService },
  ];
  const testModule = { imports: [AppComponent], providers };
  TestBed.configureTestingModule(testModule);
}

/** Keep the scenario's primary reply separate from each settings panel's own requests. */
async function create(reply: Response = response(loaded)): Promise<ComponentFixture<AppComponent>>
{
  /** Create an unread body for each panel, including a new panel after the list recovers. */
  function serve(url: RequestInfo | URL): Promise<Response>
  {
    if (url === '/api/me/chatgpt')
      return Promise.resolve(response({ status: 'unavailable' }));
    if (url === '/api/org/addon-requests')
      return Promise.resolve(response(organisationRequests));
    if (url === '/api/my/addon-requests')
      return Promise.resolve(response(memberRequests));
    if (url === '/api/org/egress/domains')
      return Promise.resolve(response(webSettings));
    return Promise.resolve(reply);
  }
  fetchSpy = vi.spyOn(globalThis, 'fetch');
  fetchSpy.mockImplementation(serve);
  return renderApp();
}

async function renderApp(): Promise<ComponentFixture<AppComponent>> {
  configureAppTestBed();
  await TestBed.compileComponents();
  const fixture = TestBed.createComponent(AppComponent);
  fixture.detectChanges();
  return fixture;
}

function button(rootElement: HTMLElement, label: string): HTMLButtonElement {
  const buttons = [...rootElement.querySelectorAll('button')];
  const found = buttons.find((item) => item.textContent?.trim() === label);
  if (!(found instanceof HTMLButtonElement)) throw new Error(`Missing button ${label}`);
  return found;
}

describe('opening a workspace address directly', function workspaceRoutes() {
  function restoreBrowser() {
    vi.restoreAllMocks();
    globalThis.history.replaceState({}, '', '/');
  }
  afterEach(restoreBrowser);

  async function opensNextWelcomeStep(path: string, next: string, destination: string) {
    globalThis.history.replaceState({}, '', path);
    const savedProgress = { next };
    const progress = Response.json(savedProgress);
    const request = vi.spyOn(globalThis, 'fetch');
    request.mockResolvedValue(progress);
    const fixture = await renderApp();
    const navigate = TestBed.inject(NAVIGATE);
    const page = root(fixture);
    const workspacePages = 'oc-workspace, oc-conversations, oc-direct-chat, '
      + 'oc-shared-assistant-picker';
    function redirectsBeforeOpeningWorkspace() {
      expect(navigate).toHaveBeenCalledWith(destination);
      expect(page.querySelector(workspacePages)).toBeNull();
    }
    await vi.waitFor(redirectsBeforeOpeningWorkspace);
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/onboarding/entry', expect.anything());
  }

  it.each([
    ['/workspace/', 'survey', '/welcome/survey'],
    ['/workspace/conversations', 'survey', '/welcome/survey'],
    ['/workspace/direct?conversation=saved', 'survey', '/welcome/survey'],
    ['/workspace/shared', 'survey', '/welcome/survey'],
    ['/workspace/future-page', 'survey', '/welcome/survey'],
    ['/workspace/conversations', 'persona', '/welcome/persona'],
    ['/workspace/conversations', 'welcome', '/welcome'],
    ['/workspace/direct', 'persona', '/welcome/persona'],
    ['/workspace', 'welcome', '/welcome'],
  ])('sends %s to the %s step before opening the workspace', opensNextWelcomeStep);

  async function canContactColleagueDuringModelSetup() {
    globalThis.history.replaceState({}, '', '/workspace/direct');
    const progress = Response.json({ next: 'welcome' });
    const request = vi.spyOn(globalThis, 'fetch');
    request.mockResolvedValueOnce(progress);
    request.mockResolvedValue(new Response(null, { status: 403 }));
    const fixture = await renderApp();
    const page = root(fixture);
    const navigate = TestBed.inject(NAVIGATE);
    function directChatOpened() {
      fixture.detectChanges();
      expect(navigate).not.toHaveBeenCalled();
      expect(page.querySelector('oc-direct-chat')).not.toBeNull();
      expect(page.querySelector('oc-workspace')).toBeNull();
    }
    await vi.waitFor(directChatOpened);
    expect(request).toHaveBeenNthCalledWith(1, '/api/onboarding/entry', expect.anything());
  }
  it('allows colleague messages while waiting for a chat model', canContactColleagueDuringModelSetup);

  async function keepsRequestedPage(progress: Response) {
    const path = '/workspace/conversations?section=archived';
    globalThis.history.replaceState({}, '', path);
    const conversations = { rows: [], nextCursor: null };
    function readWorkspace(input: RequestInfo | URL) {
      if (input === '/api/onboarding/entry') {
        return Promise.resolve(progress);
      }
      if (typeof input === 'string' && input.startsWith('/api/conversations?section=archived&')) {
        const reply = Response.json(conversations);
        return Promise.resolve(reply);
      }
      throw new Error('Unexpected request while opening archived conversations');
    }
    const request = vi.spyOn(globalThis, 'fetch');
    request.mockImplementation(readWorkspace);
    const fixture = await renderApp();
    const navigate = TestBed.inject(NAVIGATE);
    const page = root(fixture);
    function showsArchivedConversations() {
      expect(page.querySelector('oc-conversations h1')?.textContent).toBe('Conversations');
      expect(page.querySelector('oc-conversations button[aria-current="page"]')?.textContent)
        .toBe('Archived');
    }
    await vi.waitFor(showsArchivedConversations);
    expect(request).toHaveBeenNthCalledWith(1, '/api/onboarding/entry', expect.anything());
    expect(navigate).not.toHaveBeenCalled();
    expect(globalThis.location.pathname + globalThis.location.search).toBe(path);
  }

  async function keepsPageAfterSetup() {
    // Finished and skipped members receive the same destination from the server.
    const savedProgress = { next: 'workspace' };
    const progress = Response.json(savedProgress);
    await keepsRequestedPage(progress);
  }
  it('keeps the requested page after finishing or skipping welcome setup', keepsPageAfterSetup);

  async function keepsPageWhenWelcomeIsOff() {
    const progress = new Response(null, { status: 204 });
    await keepsRequestedPage(progress);
  }
  it('keeps the requested page when welcome setup is off', keepsPageWhenWelcomeIsOff);

  async function checksAgainAfterFailure() {
    globalThis.history.replaceState({}, '', '/workspace/conversations');
    const unavailable = new Response(null, { status: 503 });
    const savedProgress = { next: 'survey' };
    const survey = Response.json(savedProgress);
    const request = vi.spyOn(globalThis, 'fetch');
    const pending = deferredReply();
    request.mockReturnValueOnce(pending.promise);
    request.mockResolvedValueOnce(survey);
    const fixture = await renderApp();
    const navigate = TestBed.inject(NAVIGATE);
    const page = root(fixture);
    expect(page.textContent).toContain('Checking your welcome progress');
    expect(page.querySelector('oc-conversations')).toBeNull();
    pending.release(unavailable);

    function showsFailure() {
      expect(page.textContent).toContain('We could not check your welcome progress.');
    }
    await vi.waitFor(showsFailure);
    expect(page.querySelector('oc-conversations')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    const retry = button(page, 'Try again');
    retry.click();

    function opensSurvey() {
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/welcome/survey');
    }
    await vi.waitFor(opensSurvey);
    expect(page.querySelector('oc-conversations')).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  }
  it('keeps the workspace closed until the progress check succeeds', checksAgainAfterFailure);
});

async function showsInstallationName(name: string, expected: string): Promise<void> {
  const meta = document.createElement('meta');
  meta.name = 'opencrane-org';
  meta.content = name;
  document.head.append(meta);
  try {
    const fixture = await create();
    expect(root(fixture).querySelector('oc-organisation-shell .organisation strong')?.textContent?.trim())
      .toBe(expected);
  } finally {
    meta.remove();
  }
}

async function keepsSearchAfterEnter() {
  const fixture = await create();
  function rowsLoaded() {
    expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3);
  }
  await vi.waitFor(rowsLoaded);
  const search = root(fixture).querySelector<HTMLInputElement>('#integration-search');
  if (!search) throw new Error('Missing integration search');
  search.value = 'pricing';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  fixture.detectChanges();
  expect(search.value).toBe('pricing');
  expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1);
  const registerReads = fetchSpy.mock.calls.filter(isIntegrationRegisterRead);
  expect(registerReads).toHaveLength(1);
  expect(fetchSpy).toHaveBeenCalledTimes(3);
}

describe('MCP register', () => {
  beforeEach(() => globalThis.history.replaceState({}, '', '/org/integrations'));
  afterEach(() => { fetchSpy?.mockRestore(); globalThis.history.replaceState({}, '', '/'); });

  it.each([
    ['  Acme & Sons  ', 'Acme & Sons'],
    ['', 'Your organisation'],
    ['   ', 'Your organisation'],
  ])('shows the installation name %j in the organisation shell', showsInstallationName);

  it('loads typed rows and filters the counted tabs', async () => {
    const fixture = await create();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3));
    expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3);
    /** The list and web settings use separate reads and may finish in either order. */
    function webSettingsLoaded()
    {
      const status = root(fixture).querySelector('oc-web-domains [role="status"]');
      expect(status?.textContent).toContain('Every domain is allowed.');
    }
    await vi.waitFor(webSettingsLoaded);
    expect(root(fixture).textContent).toContain('All · 3');
    expect(root(fixture).textContent).toContain('Needs attention · 2');
    expect(root(fixture).textContent).toContain('Pending review · 1');
    button(root(fixture), 'Pending review · 1').click();
    await fixture.whenStable();
    expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1);
    expect(root(fixture).textContent).toContain('Pricing');
  });

  it('shows the specified empty state', async () => {
    const fixture = await create(response({ rows: [], loadedAt: loaded.loadedAt } satisfies IntegrationsResponse));
    await vi.waitFor(() => expect(root(fixture).querySelector('.empty')).not.toBeNull());
    expect(root(fixture).querySelector('.empty')?.textContent).toContain('No integrations yet');
    expect(root(fixture).querySelector('.empty')?.textContent)
      .toContain('Find an app in the MCP Registry');
    expect(root(fixture).querySelector('.empty [data-state]')?.getAttribute('data-state'))
      .toBe('not_configured');
    expect(root(fixture).querySelectorAll('.empty .message')).toHaveLength(1);
    expect(root(fixture).querySelector('.empty .message')?.textContent).toBe('No integrations yet');
  });

  it('distinguishes an empty filter from an empty register', async () => {
    const fixture = await create(response({ rows: [row('odoo', 'ready', 'Published')], loadedAt: loaded.loadedAt } satisfies IntegrationsResponse));
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1));
    button(root(fixture), 'Pending review · 0').click();
    await fixture.whenStable();
    expect(root(fixture).querySelector('.empty')?.textContent)
      .toContain('No servers are pending review');
    expect(root(fixture).textContent).not.toContain('Find an app in the MCP Registry');
  });

  it('shows a no-match message only after a search was entered', async () => {
    const fixture = await create(response({
      rows: [row('odoo', 'ready', 'Published')], loadedAt: loaded.loadedAt,
    } satisfies IntegrationsResponse));
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1));
    button(root(fixture), 'Pending review · 0').click();
    await fixture.whenStable();
    const search = root(fixture).querySelector<HTMLInputElement>('#integration-search');
    if (!search) throw new Error('Missing integration search');
    search.value = 'missing';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain('No integrations match “missing”.');
  });

  it('returns focus to Search integrations after Clear search', async () => {
    const fixture = await create(response({
      rows: [row('odoo', 'ready', 'Published')], loadedAt: loaded.loadedAt,
    } satisfies IntegrationsResponse));
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1));
    const search = root(fixture).querySelector<HTMLInputElement>('#integration-search');
    if (!search) throw new Error('Missing integration search');
    search.value = 'missing';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    const clear = button(root(fixture), 'Clear search');
    clear.focus();
    clear.click();
    fixture.detectChanges();
    expect(globalThis.document.activeElement).toBe(search);
    expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1);
    fixture.destroy();
  });

  it('shows a failure, not an empty-organisation claim, when the first read is unavailable', async () => {
    const fixture = await create(response({ status: 'unavailable' }, 503));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain("Couldn't load the integrations list"));
    expect(root(fixture).textContent).toContain('The organisation register is unavailable');
    expect(root(fixture).textContent).not.toContain('No integrations yet');
    expect(root(fixture).textContent).not.toContain('0 integrations');
    expect(root(fixture).textContent).not.toContain('· 0');
    expect(root(fixture).textContent?.match(/Couldn't load the integrations list\./gu))
      .toHaveLength(1);
    expect(root(fixture).querySelector('.register')?.getAttribute('tabindex')).toBeNull();
  });

  it('keeps old rows after a read failure and names when they were loaded', async () => {
    const fixture = await create();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3));
    fetchSpy.mockResolvedValueOnce(response({ status: 'unavailable' }, 503));
    button(root(fixture), 'Refresh list').click();
    await vi.waitFor(() => expect(root(fixture).querySelector('.refresh-notice')?.textContent).toContain('Showing what we loaded at 09:40'));
    const notice = root(fixture).querySelector('.refresh-notice');
    expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3);
    expect(notice?.querySelector('.notice-glyph')).not.toBeNull();
    expect(notice?.getAttribute('aria-hidden')).toBe('true');
    expect(root(fixture).querySelector('[role="status"]')?.textContent)
      .toContain("We couldn't refresh the list.");
    expect(notice?.textContent).toContain('Showing what we loaded at 09:40');
    expect(button(root(fixture), 'Refresh list')).toBeTruthy();
  });

  it('replaces failure with readable announced retry progress', async () => {
    const fixture = await create(response({ status: 'unavailable' }, 503));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain("Couldn't load the integrations list"));
    let finish!: (value: Response) => void;
    fetchSpy.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    button(root(fixture), 'Refresh list').click();
    await fixture.whenStable();
    const notice = root(fixture).querySelector('.refresh-notice');
    const retry = button(root(fixture), 'Refreshing list…');
    expect(notice?.getAttribute('aria-hidden')).toBe('true');
    expect(root(fixture).querySelector('[role="status"]')?.textContent)
      .toContain('Waiting for the list to load.');
    expect(notice?.textContent).toContain('Refreshing the integrations list…');
    expect(root(fixture).textContent).not.toContain('No integrations yet');
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    finish(response(loaded));
    await fixture.whenStable();
  });

  it('keeps the first-load failure from looking empty while its retry is pending', async () => {
    const fixture = await create(response({ status: 'unavailable' }, 503));
    await vi.waitFor(() => expect(root(fixture).textContent)
      .toContain("Couldn't load the integrations list"));
    let finishRetry!: (value: Response) => void;
    fetchSpy.mockImplementationOnce(() => new Promise<Response>((resolve) => {
      finishRetry = resolve;
    }));
    button(root(fixture), 'Refresh list').click();
    fixture.detectChanges();
    expect(root(fixture).querySelector('.register-row')).toBeNull();
    expect(root(fixture).textContent).not.toContain('No integrations yet');
    expect(root(fixture).textContent).not.toContain('0 integrations');
    expect(root(fixture).textContent).toContain('Waiting for the list to load.');
    finishRetry(response(loaded));
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row'))
      .toHaveLength(3));
  });

  it('keeps healthy rows and announces no failure during a refresh', async () => {
    const fixture = await create();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row'))
      .toHaveLength(3));
    let finishRefresh!: (value: Response) => void;
    fetchSpy.mockImplementationOnce(() => new Promise<Response>((resolve) => {
      finishRefresh = resolve;
    }));
    button(root(fixture), 'Refresh list').click();
    fixture.detectChanges();
    expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3);
    expect(root(fixture).querySelector('[role="status"]')?.textContent)
      .toContain('Refreshing the integrations list…');
    expect(root(fixture).textContent).not.toContain("Couldn't load the integrations list");
    expect(root(fixture).textContent).not.toContain("We couldn't refresh the list");
    finishRefresh(response(loaded));
    await vi.waitFor(() => expect(root(fixture).textContent)
      .toContain('All · 3'));
  });

  it('labels unsupported actions instead of rendering inert row controls', async () => {
    const fixture = await create();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3));
    expect(root(fixture).querySelector<HTMLAnchorElement>('.row-link')?.getAttribute('href'))
      .toBe('/org/integrations/odoo');
    expect(root(fixture).textContent).not.toContain('Set up again');
    expect(root(fixture).querySelector('a[href="/org/integrations/new?source=catalogue"]')?.textContent)
      .toBe('Add an integration');
  });

  it('names the role needed when the server refuses a non-admin', async () => {
    const fixture = await create(response({ status: 'refused', reason: 'admin_required', requiredRole: 'Owner or Admin' }, 403));
    await vi.waitFor(() => expect(root(fixture).querySelector('.access-state')).not.toBeNull());
    expect(root(fixture).querySelector('.access-state')?.textContent)
      .toContain('Owner or Admin role');
    expect(root(fixture).querySelector('.access-state')?.textContent)
      .toContain('Ask an Owner or');
    // Show guidance without a button because people cannot request access yet.
    expect(root(fixture).querySelector('.access-state button')).toBeNull();
    expect(root(fixture).querySelector('.register')).toBeNull();
    expect(root(fixture).querySelector('a[href="/org/integrations/new?source=catalogue"]')).toBeNull();
    expect(root(fixture).querySelector('#refresh-integrations')).toBeNull();
  });

  it('clears protected rows after an authority refusal and offers no way to reload them', async () => {
    const fixture = await create();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3));
    // A refused response may have no JSON body. Still clear the earlier protected data.
    const refusedWithoutBody = new Response(null, { status: 403 });
    fetchSpy.mockResolvedValueOnce(refusedWithoutBody);
    button(root(fixture), 'Refresh list').click();
    await vi.waitFor(() => expect(root(fixture).querySelector('.access-state')).not.toBeNull());
    expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(0);
    expect(root(fixture).querySelector('#integration-access-heading'))
      .toBe(globalThis.document.activeElement);
    expect(root(fixture).querySelector('[role="tablist"]')).toBeNull();
    expect(root(fixture).querySelector('#integration-search')).toBeNull();
    expect(root(fixture).querySelector('a[href="/org/integrations/new?source=catalogue"]')).toBeNull();
    expect(root(fixture).querySelector('#refresh-integrations')).toBeNull();
  });

  it('searches by name and host, keeps tab counts unfiltered and announces visible results',
    async () => {
      const fixture = await create();
      await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(3));
      const search = root(fixture).querySelector<HTMLInputElement>('#integration-search');
      if (!search) throw new Error('Missing integration search');
      search.value = 'pricing';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
      expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1);
      expect(root(fixture).querySelector('[role="status"]')?.textContent)
        .toContain('1 integration');
      expect(root(fixture).textContent).toContain('All · 3');
      search.value = 'broken.example.test';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
      expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1);
      search.value = 'nothing';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
      expect(root(fixture).textContent).toContain('No integrations match “nothing”.');
      expect(root(fixture).textContent).toContain('Clear the search to see every row.');
    });

  it('keeps the search text and current results when Enter is pressed in the search field',
    keepsSearchAfterEnter);

  it('gives each integration a detail link and only offers review for pending review', async () => {
    const connection = row('protected', 'needs_input',
      'A scoped validation connection is required. Protected discovery is not available yet.');
    const fixture = await create(response({
      rows: [...loaded.rows, connection], loadedAt: loaded.loadedAt,
    } satisfies IntegrationsResponse));
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(4));
    const links = [...root(fixture).querySelectorAll<HTMLAnchorElement>('.row-link')];
    expect(links[0]?.getAttribute('href')).toBe('/org/integrations/odoo');
    expect(links[0]?.textContent).not.toContain('Server:');
    expect(root(fixture).querySelectorAll('.row-action')).toHaveLength(1);
    expect(root(fixture).querySelector('.row-action')?.getAttribute('aria-label'))
      .toBe('Continue review for Pricing');
    expect(root(fixture).textContent).not.toContain('Continue review for Protected');
  });

  it('announces one integration in the attention tab with singular wording', async () => {
    const fixture = await create(response({
      rows: [row('pricing', 'needs_input', 'Pending review')], loadedAt: loaded.loadedAt,
    } satisfies IntegrationsResponse));
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('.register-row')).toHaveLength(1));
    button(root(fixture), 'Needs attention · 1').click();
    fixture.detectChanges();
    expect(root(fixture).querySelector('[role="status"]')?.textContent)
      .toContain('1 integration needs attention');
  });

  it('does not move focus on a first-load access refusal', async () => {
    const fixture = await create(new Response(null, { status: 403 }));
    const startingFocus = globalThis.document.activeElement;
    await vi.waitFor(() => expect(root(fixture).querySelector('.access-state')).not.toBeNull());
    expect(globalThis.document.activeElement).toBe(startingFocus);
  });

  it('keeps the add route on the existing discovery screen', async () => {
    globalThis.history.replaceState({}, '', '/org/integrations/new');
    const fixture = await create();
    expect(root(fixture).querySelector('oc-mcp-install')).not.toBeNull();
  });

  it('keeps the server retry fact in the status cell', async () => {
    const failedRow = row('safe-failure', 'failed', 'Validation stopped');
    failedRow.status.safeToRetry = true;
    const reply = { rows: [failedRow], loadedAt: loaded.loadedAt };
    const fixture = await create(response(reply));
    function safeFailureIsVisible(): void {
      expect(root(fixture).querySelector('.register-row .message')?.textContent)
        .toBe('Failed — nothing changed');
    }
    await vi.waitFor(safeFailureIsVisible);
  });

  async function checkUnavailablePage(pathname: string): Promise<void> {
    globalThis.history.replaceState({}, '', pathname);
    const fixture = await create();
    const element = root(fixture);
    if (pathname === '/org/missing') {
      expect(element.textContent).toContain('Page not found');
      expect(element.textContent).not.toContain('Not available yet');
      expect(element.textContent).not.toContain('not been built yet');
    } else {
      expect(element.textContent).toContain('Not available yet');
    }
    expect(element.querySelectorAll('.sidebar nav a')).toHaveLength(7);
    expect(element.querySelector('a[href="/workspace"]')).not.toBeNull();
    expect(element.textContent).not.toContain('Skills & workflows');
    expect(fetchSpy).not.toHaveBeenCalled();
    const selected = element.querySelector('.sidebar [aria-current="page"]');
    if (pathname !== '/org/missing') {
      expect(selected?.getAttribute('href')).toBe(pathname);
    } else {
      expect(selected).toBeNull();
    }
  }

  const unavailablePaths = ['/org/routines', '/org/missing'];
  it.each(unavailablePaths)('shows truthful availability at %s', checkUnavailablePage);

  it.each(['/org/people', '/org/people/groups/sales-team'])(
    'mounts People & groups at %s', async (pathname) => {
      globalThis.history.replaceState({}, '', pathname);
      const fixture = await create(response(noGroups));
      await fixture.whenStable();
      const element = root(fixture);
      expect(element.querySelector('.sidebar [aria-current="page"]')?.getAttribute('href'))
        .toBe('/org/people');
      expect(element.querySelector('oc-people-screen, oc-group-detail-screen')).not.toBeNull();
      fixture.destroy();
    });

  it('keeps the existing sign-in shell outside /org routes', async () => {
    globalThis.history.replaceState({}, '', '/');
    const fixture = await create();
    expect(root(fixture).textContent).toContain('OpenCrane');
    expect(button(root(fixture), 'Continue with single sign-on')).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledExactlyOnceWith('/auth/me');
  });
});

it('opens the member detail page inside the organisation shell', async () => {
  globalThis.history.replaceState({}, '', '/org/people/members/alex-kim');
  const fixture = await create(new Response(null, { status: 404 }));
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain('Member not found');
  });
  expect(root(fixture).textContent).not.toContain('Search members');
  fixture.destroy();
  fetchSpy.mockRestore();
  globalThis.history.replaceState({}, '', '/');
});

describe('tool access explanation route', () => {
  beforeEach(() => globalThis.history.replaceState({}, '',
    '/org/integrations/odoo/access/explanation?requester=alex&assistant=helper&tool=orders.read'));
  afterEach(() => { fetchSpy?.mockRestore(); globalThis.history.replaceState({}, '', '/'); });

  it('sends only the API query names and shows a checked missing grant', async () => {
    const missing: ToolAccessExplanation = {
      serverId: 'odoo', requesterId: 'alex', assistantId: 'helper',
      toolName: 'orders.read', checkedAt: '2026-10-04T08:40:00.000Z',
      person: 'allowed', assistant: 'denied', actsFor: 'allowed',
      reasons: ['missing_assistant_grant'], complete: false, availability: 'unavailable',
    };
    const fixture = await create(response(missing));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('Missing'));
    const firstUrl = fetchSpy.mock.calls[0]?.[0];
    expect(firstUrl).toBe('/api/org/integrations/odoo/access/explanation?' +
      'requesterId=alex&assistantId=helper&toolName=orders.read');
    expect(root(fixture).textContent).toContain('Checked 4 Oct 2026, 08:40 UTC');
    expect(root(fixture).textContent).not.toContain('missing_assistant_grant');
    expect(root(fixture).textContent).not.toContain('Publishing');
  });

  it('does not send an invalid address', async () => {
    globalThis.history.replaceState({}, '',
      '/org/integrations/odoo/access/explanation?requester=alex&assistant=helper&tool=bad%20tool');
    const fixture = await create();
    expect(root(fixture).textContent).toContain('The link is incomplete');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shows an incomplete link for an oversized server id', async () => {
    globalThis.history.replaceState({}, '', '/org/integrations/' + 'x'.repeat(201) +
      '/access/explanation?requester=alex&assistant=helper&tool=orders.read');
    const fixture = await create();
    expect(root(fixture).textContent).toContain('The link is incomplete');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shows grant sources and plain reasons without promising a call', async () => {
    const detailed: ToolAccessExplanation = {
      serverId: 'odoo', requesterId: 'alex', assistantId: 'helper',
      toolName: 'orders.read', checkedAt: '2026-10-04T08:40:00.000Z',
      person: 'allowed', assistant: 'allowed', actsFor: 'allowed',
      profile: 'absent_on_version', mode: 'ask', review: 'current',
      publication: 'unavailable', freshness: 'current', policySequence: 1,
      policyRevision: 1, catalogueCheckedAt: null, catalogueExpiresAt: null,
      availability: 'unavailable', complete: false, unavailableSections: [],
      reviewRevision: 'rev', reasons: ['unrecognised_check'],
      sources: [
        { kind: 'group', groupName: 'Sales', eventId: 'one', sequence: 1 },
        { kind: 'assistant', eventId: 'two', sequence: 2 },
      ],
    };
    const fixture = await create(response(detailed));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('Via Sales'));
    expect(root(fixture).textContent).toContain('Direct grant');
    expect(root(fixture).textContent).toContain('Not connected');
    expect(root(fixture).textContent).toContain('Only this person can connect it');
    expect(root(fixture).textContent).toContain("Another check didn't pass");
    expect(root(fixture).textContent).not.toContain('unrecognised_check');
    expect(root(fixture).textContent).toContain('Works now: Not available yet');
  });

  it('treats malformed success and a server outage as unknown', async () => {
    const fixture = await create(response({ checkedAt: 'invalid' }));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain("We couldn't check access"));
    expect(root(fixture).textContent).not.toContain('Missing');
    fetchSpy.mockResolvedValueOnce(response({ status: 'unavailable' }, 503));
    button(root(fixture), 'Try again').click();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    expect(root(fixture).textContent).toContain("This doesn't mean access is missing");
  });

  it('clears the tool and rows as soon as a refresh is refused', async () => {
    const missing: ToolAccessExplanation = {
      serverId: 'odoo', requesterId: 'alex', assistantId: 'helper',
      toolName: 'orders.read', checkedAt: '2026-10-04T08:40:00.000Z',
      person: 'allowed', assistant: 'denied', actsFor: 'allowed',
      reasons: ['missing_assistant_grant'], complete: false, availability: 'unavailable',
    };
    const fixture = await create(response(missing));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('orders.read'));
    fetchSpy.mockResolvedValueOnce(response({ status: 'refused' }, 403));
    button(root(fixture), 'Refresh').click();
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('Access refused'));
    expect(root(fixture).textContent).not.toContain('orders.read');
    expect(root(fixture).textContent).not.toContain('Missing');
    expect(root(fixture).textContent).not.toContain('This person');
    expect(root(fixture).querySelector('#tool-access-refusal')).toBeTruthy();
  });

  it('keeps dated rows dimmed after a failed refresh', async () => {
    const missing: ToolAccessExplanation = {
      serverId: 'odoo', requesterId: 'alex', assistantId: 'helper',
      toolName: 'orders.read', checkedAt: '2026-10-04T08:40:00.000Z',
      person: 'denied', assistant: 'denied', actsFor: 'allowed',
      reasons: ['missing_requester_grant'], complete: false, availability: 'unavailable',
    };
    const fixture = await create(response(missing));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('Missing'));
    fetchSpy.mockResolvedValueOnce(response({ status: 'unavailable' }, 503));
    button(root(fixture), 'Refresh').click();
    await vi.waitFor(() => expect(root(fixture).textContent)
      .toContain('Showing what we checked at 08:40 UTC'));
    expect(root(fixture).querySelector('.dimmed')).toBeTruthy();
  });
});

describe('personal settings shell', () => {
  beforeEach(() => globalThis.history.replaceState({}, '', '/account'));
  afterEach(() => {
    fetchSpy?.mockRestore();
    globalThis.history.replaceState({}, '', '/');
  });

  it('opens Account in its settings shell and reads the two independent panels', async () => {
    const fixture = await create(response(exampleAccount));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('alex@example.test'));
    expect(root(fixture).querySelectorAll('.sidebar nav a')).toHaveLength(4);
    expect(root(fixture).querySelector('[aria-current="page"]')?.getAttribute('href')).toBe('/account');
    expect(fetchSpy).toHaveBeenCalledWith('/api/account', expect.objectContaining({ cache: 'no-store' }));
    expect(fetchSpy).toHaveBeenCalledWith('/api/me/chatgpt', expect.objectContaining({
      cache: 'no-store', redirect: 'error',
    }));
  });

  it('opens My tools from settings and reads the member’s tools', async () => {
    globalThis.history.replaceState({}, '', '/account/tools');
    const fixture = await create(response(noTools));
    const element = root(fixture);
    expect(element.querySelector('h1')?.textContent).toBe('My tools');
    await vi.waitFor(() => expect(element.textContent).toContain('No tools have been added yet.'));
    expect(element.querySelectorAll('.sidebar nav a')).toHaveLength(4);
    expect(element.querySelector('.sidebar a.back[href="/workspace"]')?.textContent)
      .toContain('Back to workspace');
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/my/tools');
    /** Pending requests remain visible while no tool has been added. */
    function pendingRequestVisible()
    {
      const title = element.querySelector('oc-addon-requests h3');
      expect(title?.textContent).toBe('Support desk');
    }
    await vi.waitFor(pendingRequestVisible);
    expect(fetchSpy).toHaveBeenCalledWith('/api/my/addon-requests', expect.anything());
  });

  async function checkSettingsDestination(pathname: string, expectedHeading: string): Promise<void> {
    globalThis.history.replaceState({}, '', pathname);
    let body: AppReply = {};
    if (pathname === '/account')
      body = account;
    if (pathname === '/account/tools')
      body = noTools;
    const fixture = await create(response(body));
    const element = root(fixture);
    expect(element.querySelector('h1')?.textContent).toBe(expectedHeading);
    expect(element.querySelectorAll('.sidebar nav a')).toHaveLength(4);
    expect(element.querySelector('.sidebar nav a[aria-current="page"]')?.getAttribute('href'))
      .toBe(pathname);
    expect(element.querySelector('.sidebar .back')?.getAttribute('href')).toBe('/workspace');
    expect(element.querySelector('oc-composer')).toBeNull();
    if (pathname === '/account')
    {
      /** Confirm that the account panel can read its own reply inside the selected page. */
      function accountLoaded()
      {
        expect(element.textContent).toContain('alex@example.test');
      }
      await vi.waitFor(accountLoaded);
    }
  }

  it.each([
    ['/account', 'Account'],
    ['/account/preferences', 'Preferences'],
    ['/account/assistant', 'Assistant'],
    ['/account/tools', 'My tools'],
  ])('opens settings destination %s', checkSettingsDestination);

  it('links to persona review without claiming an assignment', async () => {
    globalThis.history.replaceState({}, '', '/account/assistant');
    const fixture = await create(response({}));
    const element = root(fixture);
    expect(element.textContent).toContain('Assistant settings are not available yet.');
    expect(element.querySelector('a[href="/welcome/persona"]')).not.toBeNull();
    expect(element.textContent).not.toContain('Your assistant is assigned');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  async function checkUnknownAccountRoute(pathname: string): Promise<void> {
    globalThis.history.replaceState({}, '', pathname);
    const fixture = await create(response({}));
    const element = root(fixture);
    expect(element.textContent).toContain('Page not found');
    expect(element.textContent)
      .toContain('This address does not match a personal settings page.');
    expect(element.querySelector('.sidebar nav')).not.toBeNull();
    expect(element.querySelector('oc-sign-in')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  }

  const unknownSettingsPaths = ['/account/unknown', '/account/tools/extra'];
  it.each(unknownSettingsPaths)(
    'shows an unknown settings route inside its shell at %s', checkUnknownAccountRoute,
  );

  async function checkServerErrorCanBeRetried(): Promise<void> {
    const fixture = await create(response({ error: 'unavailable' }, 500));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain("Couldn't load your account"));
    expect(root(fixture).querySelector('oc-shared-state .state')?.getAttribute('data-state'))
      .toBe('failed');
    expect(button(root(fixture), 'Try again')).toBeTruthy();
    expect(root(fixture).textContent).not.toContain('Sign in again');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockResolvedValueOnce(response(exampleAccount));
    button(root(fixture), 'Try again').click();
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('alex@example.test'));
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(3));
    expect(fetchSpy).toHaveBeenNthCalledWith(2, '/api/account', expect.anything());
    expect(fetchSpy).toHaveBeenCalledWith('/api/me/chatgpt', expect.anything());
    expect(globalThis.document.activeElement).toBe(root(fixture).querySelector('h1'));
    expect(root(fixture).querySelector('.sr-only')?.textContent?.trim())
      .toContain('Account details loaded.');
  }

  it('offers a retry after a server error and repeats the account read',
    checkServerErrorCanBeRetried);

  async function checkInvalidJsonUsesFailedState(): Promise<void> {
    const invalidJson = new Response('{not json', { status: 200 });
    const fixture = await create(invalidJson);
    await vi.waitFor(() => expect(root(fixture).textContent).toContain("Couldn't load your account"));
    expect(button(root(fixture), 'Try again')).toBeTruthy();
    expect(root(fixture).textContent).not.toContain('Sign in again');
    expect(root(fixture).querySelector('.sr-only')?.textContent?.trim())
      .toBe("Couldn't load your account.");
  }

  it('uses the failed state when the account response is not valid JSON',
    checkInvalidJsonUsesFailedState);
});
