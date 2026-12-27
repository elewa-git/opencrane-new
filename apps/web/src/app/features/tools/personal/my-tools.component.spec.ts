import { TestBed } from '@angular/core/testing';
import { addonSubmission } from '@opencrane/protocol-tools-addons';
import {
  connectionSelectionBodySchema,
  personalKeyCommandSchema,
} from '@opencrane/protocol-tools-personal';
import type { MyTool } from '@opencrane/protocol-tools-personal/types';
import type { MyToolsReply } from '../../../../../test/support/tools/personal-tool-replies.types';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import { MyToolsComponent } from './my-tools.component';

const personal: MyTool = { serverId: 'personal-tool', name: 'Orders', status: 'needs_account',
  canManageConnection: true };
const ready: MyTool = { serverId: 'shared-tool', name: 'Calendar', status: 'ready',
  canManageConnection: false };
const unavailable: MyTool = { serverId: 'other-tool', name: 'Stock', status: 'unavailable',
  canManageConnection: false };

/** Reply with the app catalogue, an account detail or a saved change. */
function response(body: MyToolsReply | undefined, status = 200): Promise<Response>
{
  return Promise.resolve(new Response(JSON.stringify(body ?? {}), { status }));
}

function view(serverId = '') {
  const fixture = TestBed.createComponent(MyToolsComponent);
  fixture.componentRef.setInput('serverId', serverId);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  return { fixture, element };
}

function restoreTestState() {
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
}

function myToolsList() {
  afterEach(restoreTestState);

  async function emptyState() {
    const fetchTools = vi.spyOn(globalThis, 'fetch');
    fetchTools.mockReturnValue(response({ rows: [] }));
    const { fixture, element } = view();
    function emptyList() {
      fixture.detectChanges();
      expect(element.textContent).toContain('No tools have been added yet.');
    }
    await vi.waitFor(emptyList);
    expect(fetchTools.mock.calls[0]?.[0]).toBe('/api/my/tools');
    expect(element.querySelector('input')).toBeNull();
  }

  it('shows the empty state without asking for an ID', emptyState);

  async function toolStatusesAndKeyForm() {
    function read(url: RequestInfo | URL) {
      if (url === '/api/my/tools') {
        return response({ rows: [personal, ready, unavailable] });
      }
      if (url === '/api/my/tools/personal-tool/profiles?limit=20') {
        return response({ rows: [], next: null, complete: true });
      }
      if (url === '/api/my/tools/personal-tool/connection') {
        return response({ serverId: 'personal-tool', connectionId: 'registered',
          identityTool: 'who_am_i', selectionRevision: 0 });
      }
      return response(undefined, 404);
    }
    const fetchTools = vi.spyOn(globalThis, 'fetch');
    fetchTools.mockImplementation(read);
    const { fixture, element } = view();
    function readyTool() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Ready for you');
    }
    await vi.waitFor(readyTool);
    expect(element.textContent).toContain('Needs your account');
    expect(element.textContent).toContain('Not available to you');
    expect(element.textContent).toContain('owner or admin');
    const rows = element.querySelectorAll('li');
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('Orders');
    expect(rows[1]?.textContent).toContain('Calendar');
    expect(rows[2]?.textContent).toContain('Stock');
    expect(rows[1]?.querySelector('button')).toBeNull();
    expect(rows[2]?.querySelector('button')).toBeNull();
    const connect = rows[0]?.querySelector('button');
    expect(connect?.textContent?.trim()).toBe('Connect');
    connect?.click();
    function keyForm() {
      fixture.detectChanges();
      expect(element.querySelector('input[type="password"]')).not.toBeNull();
    }
    await vi.waitFor(keyForm);
  }

  it('names all tools, shows the three statuses and opens the existing key form',
    toolStatusesAndKeyForm);

  async function appSearch() {
    function read(url: RequestInfo | URL) {
      return response({ rows: url === '/api/my/tools' ? [personal, ready, unavailable] : [] });
    }
    const send = vi.spyOn(globalThis, 'fetch').mockImplementation(read);
    const { fixture, element } = view();
    function loaded() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Calendar');
    }
    await vi.waitFor(loaded);
    function search(value: string) {
      const input = element.querySelector<HTMLInputElement>('#app-search');
      if (!input) throw new Error('Missing app search');
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      return element.querySelectorAll('.tools > li');
    }
    expect(search('  ALeN  ')).toHaveLength(1);
    expect(element.querySelector('li h2')?.textContent).toBe('Calendar');
    expect(search('nothing')).toHaveLength(0);
    expect(element.textContent).toContain('No matching apps');
    element.querySelector<HTMLButtonElement>('.request')?.click();
    fixture.detectChanges();
    expect(document.activeElement?.id).toBe('addon-name');
    expect(search('')).toHaveLength(3);
    expect(send).toHaveBeenCalledTimes(2);
  }
  it('searches by app name locally and still offers a request when nothing matches', appSearch);

  async function reconnectsOAuth() {
    const tool = { ...personal, reconnect: true };
    function read(url: RequestInfo | URL) {
      if (url === '/api/my/tools') return response({ rows: [tool] });
      if (url === '/api/my/tools/personal-tool/profiles?limit=20') {
        return response({ rows: [], next: null, complete: true });
      }
      if (url === '/api/my/tools/personal-tool/connection') {
        return response({ serverId: 'personal-tool', connectionId: 'registered',
          identityTool: 'who_am_i', selectionRevision: 7, authentication: 'oauth' });
      }
      return response(undefined, 404);
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(read);
    const { fixture, element } = view();
    function needsAttention() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Needs your attention');
      const button = element.querySelector('li button');
      expect(button?.textContent?.trim()).toBe('Reconnect');
      return button;
    }
    await vi.waitFor(needsAttention);
    needsAttention()?.dispatchEvent(new MouseEvent('click'));
    function consentForm() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Review sign-in permissions');
    }
    await vi.waitFor(consentForm);
  }
  it('offers Reconnect and opens consent for an OAuth account needing attention', reconnectsOAuth);

  async function chatLinks() {
    const fetchTools = vi.spyOn(globalThis, 'fetch');
    function read(url: RequestInfo | URL) {
      if (url === '/api/my/tools') {
        const page = { rows: [personal, unavailable] };
        return response(page);
      }
      const emptyPage = { rows: [] };
      return response(emptyPage);
    }
    fetchTools.mockImplementation(read);
    const { fixture, element } = view('other-tool');
    function unavailableTool() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Not available to you');
    }
    await vi.waitFor(unavailableTool);
    function requestUrl([url]: Parameters<typeof fetch>) {
      return url;
    }
    const requestedUrls = fetchTools.mock.calls.map(requestUrl);
    expect(requestedUrls).toEqual(['/api/my/tools', '/api/my/addon-requests']);
    expect(element.querySelectorAll('summary')).toHaveLength(1);
    const choices = element.querySelector('details');
    if (!choices) throw new Error('Missing tool permissions');
    choices.open = true;
    choices.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    expect(fetchTools.mock.calls.map(requestUrl)).toEqual([...requestedUrls,
      '/api/my/tools/personal-tool/permissions']);
  }

  it('only opens chat links for tools the member can connect', chatLinks);

  async function missingApp() {
    function read(url: RequestInfo | URL) {
      if (url === '/api/my/tools') return response({ rows: [personal] });
      return response({ rows: [], tools: [] });
    }
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(read);
    const { fixture, element } = view('retired-tool');
    function loaded() {
      fixture.detectChanges();
      expect(element.querySelector('li h2')?.textContent).toBe('Orders');
    }
    await vi.waitFor(loaded);
    expect(element.textContent).toContain('We couldn’t find the app in that link.');
    expect(element.textContent).not.toContain('retired-tool');
    expect(element.querySelector('oc-tool-connections')).toBeNull();
    expect(requests).toHaveBeenCalledTimes(2);
  }

  it('explains missing chat links without opening another app or repeating the id', missingApp);

  async function expiredSession() {
    for (const status of [401, 403]) {
      const requests = vi.spyOn(globalThis, 'fetch');
      requests.mockReturnValueOnce(response(undefined, status));
      const { fixture, element } = view('retired-tool');
      function refused() {
        fixture.detectChanges();
        expect(element.textContent).toContain('Sign in again');
      }
      await vi.waitFor(refused);
      expect(element.querySelector('a[href="/"]')?.textContent).toBe('Sign in again');
      expect(element.textContent).not.toContain('We couldn’t find the app');
      expect(element.querySelector('button')).toBeNull();
      fixture.destroy();
    }
  }

  it('links back to sign-in when the app list is refused', expiredSession);

  async function unconfirmedSignIn() {
    const previousUrl = location.href;
    try {
      history.replaceState({}, '', '/account/tools?signIn=unconfirmed');
      for (const status of [200, 403]) {
        function read(url: RequestInfo | URL) {
          if (url === '/api/my/tools') return response({ rows: [personal] }, status);
          return response({ rows: [], tools: [] });
        }
        const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(read);
        const { fixture, element } = view();
        function readyOrRefused() {
          fixture.detectChanges();
          expect(element.textContent).toContain(status === 200 ? 'Orders' : 'Sign in again');
        }
        await vi.waitFor(readyOrRefused);
        const notice = 'We couldn’t confirm sign-in.';
        expect(element.textContent?.includes(notice)).toBe(status === 200);
        expect(element.querySelector('oc-tool-connections')).toBeNull();
        expect(requests).toHaveBeenCalledTimes(status === 200 ? 2 : 1);
        requests.mockRestore();
        fixture.destroy();
      }
    } finally {
      history.replaceState({}, '', previousUrl);
    }
  }

  it('explains an unconfirmed return without retrying or revealing it after refusal',
    unconfirmedSignIn);
}

describe('The My tools list', myToolsList);

async function refreshAfterKeySelection() {
  let selected = false;
  function serve(url: RequestInfo | URL, request?: RequestInit) {
    if (url === '/api/my/tools') {
      const tool: MyTool = { ...personal, status: selected ? 'ready' : 'needs_account' };
      return response({ rows: [tool] });
    }
    if (typeof url !== 'string') {
      return response(undefined, 404);
    }
    if (url.endsWith('/profiles?limit=20')) {
      return response({ rows: [], next: null, complete: true });
    }
    if (url.endsWith('/connection')) {
      return response({ serverId: 'personal-tool', connectionId: 'installed',
        identityTool: 'who_am_i', selectionRevision: selected ? 1 : 0 });
    }
    if (request?.method === 'POST' && typeof request.body === 'string') {
      if (url.endsWith('/selection'))
      {
        const command = connectionSelectionBodySchema.parse(JSON.parse(request.body));
        if (command.action !== 'select')
          throw new Error('Expected a profile selection');
        selected = true;
        return response({ status: 'selected', changeRef: command.changeRef });
      }
      if (url.endsWith('/key'))
      {
        const command = personalKeyCommandSchema.parse(JSON.parse(request.body));
        return response({ status: 'verified', sequence: 1, changeRef: command.changeRef });
      }
    }
    const profileId = url.split('/').at(-1);
    if (!profileId)
      throw new Error('Expected a profile id');
    return response({ serverId: 'personal-tool', profileId, profileRevision: 1,
      status: 'verified', generation: 1, adminBlocked: false, serverAvailable: true,
      callsAvailable: false });
  }
  const fetchTools = vi.spyOn(globalThis, 'fetch');
  fetchTools.mockImplementation(serve);
  const previousUrl = location.href;
  try {
    history.replaceState({}, '', '/account/tools?serverId=personal-tool&conversation=thread-B');
    const { fixture, element } = view('personal-tool');
    function keyInput() {
      fixture.detectChanges();
      const input = element.querySelector<HTMLInputElement>('input[type="password"]');
      if (!input) {
        throw new Error('Missing key form');
      }
      return input;
    }
    const input = await vi.waitFor(keyInput);
    input.value = 'synthetic-fixture-key';
    input.form?.dispatchEvent(new Event('submit', { cancelable: true }));
    function chooseKey() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Needs your account');
      for (const button of element.querySelectorAll('button')) {
        if (button.textContent?.trim() === 'Use this key') {
          return button;
        }
      }
      throw new Error('Missing key choice');
    }
    const choice = await vi.waitFor(chooseKey);
    choice.click();
    function readyStatus() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Ready for you');
      expect(element.textContent).not.toContain('Needs your account');
      expect(element.querySelector('oc-personal-key a')?.getAttribute('href'))
        .toBe('/workspace?conversation=thread-B');
    }
    await vi.waitFor(readyStatus);
  } finally {
    history.replaceState({}, '', previousUrl);
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  }
}

it('refreshes the list when the member selects their verified key', refreshAfterKeySelection);

function highlightedApps() {
  afterEach(restoreTestState);

  async function catalogue(rows: MyTool[])
  {
    function read(url: RequestInfo | URL) {
      if (url === '/api/my/tools') return response({ rows });
      return response({ rows: [], tools: [] });
    }
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(read);
    const { fixture, element } = view();
    function loaded() {
      fixture.detectChanges();
      expect(element.querySelector('oc-addon-requests')).not.toBeNull();
    }
    await vi.waitFor(loaded);
    function search(value: string) {
      const input = element.querySelector<HTMLInputElement>('#app-search');
      if (!input) throw new Error('Missing search');
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      return element.querySelectorAll('.tools > li');
    }
    function pick(label: string) {
      const control = element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      if (!control) throw new Error(`Missing ${label}`);
      control.click();
      fixture.detectChanges();
    }
    return { fixture, element, requests, pick, search };
  }

  function expectLogo(parent: Element | undefined, file: string) {
    const logo = parent?.querySelector('oc-app-logo');
    expect(logo?.getAttribute('aria-hidden')).toBe('true');
    const image = logo?.querySelector('img');
    expect(image?.alt).toBe('');
    expect(image?.getAttribute('src')).toBe('/app-logos/' + file + '.svg');
  }

  async function showLogos() {
    const { element, pick, requests } = await catalogue([{ ...personal, name: 'Outlook' }]);
    const buttons = element.querySelectorAll('.shortcuts button');
    const files = ['microsoft', 'odoo', 'google', 'slack', 'notion', 'github', 'linear'];
    expect(buttons).toHaveLength(files.length + 1);
    for (const [index, file] of files.entries()) expectLogo(buttons[index], file);
    expect(element.querySelector('.shortcuts .request img')).toBeNull();
    pick('View Microsoft 365 matches');
    expectLogo(element.querySelector('.shortcuts .filtering') ?? undefined, 'microsoft');
    expectLogo(element.querySelector('.tools li') ?? undefined, 'outlook');
    expect(requests).toHaveBeenCalledTimes(2);
  }
  it('uses decorative local logos in both available and requested shortcuts', showLogos);

  async function recogniseProducts() {
    const examples = [
      ['Office 365', 'microsoft'], ['M365', 'microsoft'], ['G Suite', 'google'],
      ['Microsoft Teams', 'teams'], ['OneDrive', 'onedrive'], ['SharePoint', 'sharepoint'],
      ['Google Drive', 'drive'], ['Gmail', 'gmail'], ['Google Calendar', 'google-calendar'],
      ['Odoo Sales', 'odoo-sales'], ['Odoo Accounting', 'odoo-accounting'],
      ['OpenCrane Odoo', 'odoo'], ['GitHub', 'github'], ['Slack', 'slack'],
      ['Linear', 'linear'], ['Notion', 'notion'],
    ] as const;
    function product([name]: typeof examples[number], index: number) {
      return { ...ready, serverId: 'app-' + index, name };
    }
    const { element } = await catalogue(examples.map(product));
    const rows = element.querySelectorAll('.tool-summary');
    expect(rows).toHaveLength(examples.length);
    for (const [index, [, file]] of examples.entries()) expectLogo(rows[index], file);
  }
  it('distinguishes suite names and individual product logos', recogniseProducts);

  async function keepInitials() {
    const rows = [{ ...ready, name: 'Voodoo' }, { ...unavailable, name: 'Nonlinear' },
      { ...personal, name: 'https://example.test/slack.svg' }];
    const { element } = await catalogue(rows);
    expect(element.querySelector('.tools img')).toBeNull();
    const marks = element.querySelectorAll('.tools oc-app-logo');
    expect(marks).toHaveLength(3);
    expect(marks[0]?.textContent?.trim()).toBe('V');
  }
  it('keeps initials for unrelated names and never uses a supplied address', keepInitials);

  async function findSuites() {
    const microsoft = { ...personal, name: 'Microsoft 365' };
    const google = { ...ready, name: 'Google Workspace' };
    const { element, search, requests } = await catalogue([microsoft, google, unavailable]);
    for (const alias of ['Office365', 'Office 365', 'M365', 'Outlook', 'Teams', 'OneDrive',
      'SharePoint']) {
      const results = search(alias);
      expect(results).toHaveLength(1);
      expect(results[0]?.textContent).toContain('Microsoft 365');
      expect(results[0]?.textContent).toContain('Needs your account');
    }
    for (const alias of ['Gmail', 'Drive', 'Calendar']) {
      const results = search(alias);
      expect(results).toHaveLength(1);
      expect(results[0]?.textContent).toContain('Google Workspace');
    }
    expect(element.querySelector('oc-tool-connections')).toBeNull();
    expect(requests).toHaveBeenCalledTimes(2);
  }

  it('finds a suite by familiar names without connecting or searching remotely', findSuites);

  async function findOdoo() {
    const sales = { ...personal, name: 'OpenCrane Odoo' };
    const accounting = { ...unavailable, name: 'Odoo Accounting' };
    const unrelated = { ...ready, name: 'Voodoo' };
    const { fixture, element, pick, requests, search } = await catalogue([sales, unrelated, accounting]);
    expect(element.querySelector('.shortcuts button:nth-child(2)')?.textContent).toContain('Odoo');
    pick('View Odoo matches');
    await fixture.whenStable();
    const results = element.querySelectorAll('.tools > li');
    expect(results).toHaveLength(2);
    expect(document.activeElement).toBe(results[0]?.querySelector('h2'));
    expect(results[0]?.querySelector('button')?.textContent?.trim()).toBe('Connect');
    expect(results[1]?.textContent).toContain('Not available to you');
    expect(results[1]?.querySelector('button')).toBeNull();
    expect(search('  oDOO  ')).toHaveLength(2);
    expect(requests).toHaveBeenCalledTimes(2);
  }
  it('highlights Odoo and preserves separate access for each server', findOdoo);

  async function compactOdooProducts() {
    const sales = { ...ready, name: 'OdooSales' };
    const accounts = { ...personal, name: 'OdooAccounting' };
    const { element, pick } = await catalogue([sales, accounts]);
    pick('View Odoo matches');
    const rows = element.querySelectorAll('.tool-summary');
    expect(rows).toHaveLength(2);
    expectLogo(rows[0], 'odoo-sales');
    expectLogo(rows[1], 'odoo-accounting');
  }
  it('keeps compact Odoo names in the same shortcut as their logos', compactOdooProducts);

  async function requestOdoo() {
    const { element, pick, requests } = await catalogue([{ ...ready, name: 'Voodoo' }]);
    pick('Request Odoo');
    expect(element.querySelector<HTMLInputElement>('#addon-name')?.value).toBe('Odoo');
    expect(document.activeElement?.id).toBe('addon-purpose');
    pick('Request another app');
    expect(element.querySelector<HTMLInputElement>('#addon-name')?.value).toBe('');
    expect(document.activeElement?.id).toBe('addon-name');
    expect(requests).toHaveBeenCalledTimes(2);
  }
  it('offers an editable Odoo request and focuses the first empty field', requestOdoo);

  async function waitingForSetup() {
    const sales: MyTool = { ...unavailable, name: 'Odoo Sales', setupRequired: true };
    const mail: MyTool = { ...personal, name: 'Outlook', status: 'unavailable', setupRequired: true };
    const { element, requests } = await catalogue([sales, mail]);
    const rows = element.querySelectorAll('.tools > li');
    expect(rows[0]?.textContent).toContain('Waiting for setup');
    expect(rows[0]?.textContent).not.toContain('for access');
    expect(rows[0]?.querySelector('button')).toBeNull();
    expect(rows[1]?.querySelector('button')?.textContent).toContain('Manage connection');
    expect(element.querySelector('oc-personal-key')).toBeNull();
    expect(requests).toHaveBeenCalledTimes(2);
  }
  it('separates missing setup from denied access and retains saved account management',
    waitingForSetup);

  async function filterApps() {
    const outlook = { ...personal, name: 'Outlook' };
    const teams = { ...unavailable, name: 'Microsoft Teams', connected: true };
    const { element, fixture, pick, search, requests } = await catalogue([outlook, teams, ready]);
    pick('View Microsoft 365 matches');
    await fixture.whenStable();
    expect(document.activeElement).toBe(element.querySelector('.tools h2'));
    const results = element.querySelectorAll('.tools > li');
    expect(results).toHaveLength(2);
    expect(results[0]?.textContent).toContain('Outlook');
    expect(results[1]?.textContent).toContain('Not available to you');
    expect(results[1]?.textContent).not.toContain('Connected');
    expect(element.querySelector('oc-tool-connections')).toBeNull();
    expect(search('Outlook')).toHaveLength(1);
    expect(search('')).toHaveLength(3);
    expect(requests).toHaveBeenCalledTimes(2);
  }

  it('filters the actual organisation apps and respects each app’s access', filterApps);

  async function prepareRequest() {
    const { fixture, element, pick, requests } = await catalogue([]);
    pick('Request Microsoft 365');
    const name = element.querySelector<HTMLInputElement>('#addon-name');
    const purpose = element.querySelector<HTMLTextAreaElement>('#addon-purpose');
    expect(name?.value).toBe('Microsoft 365');
    if (!name || !purpose) throw new Error('Missing request fields');
    expect(purpose.value).toBe('');
    expect(document.activeElement).toBe(purpose);
    name.value = 'Outlook';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    purpose.value = 'Prepare a meeting';
    purpose.dispatchEvent(new Event('input', { bubbles: true }));
    pick('Request GitHub');
    expect(name.value).toBe('Outlook');
    expect(purpose.value).toBe('Prepare a meeting');
    expect(requests).toHaveBeenCalledTimes(2);
    expect(element.querySelector('.tools > li')).toBeNull();
    function accept() {
      return response({ status: 'appended' }, 201);
    }
    requests.mockImplementation(accept);
    purpose.form?.dispatchEvent(new Event('submit', { cancelable: true }));
    function saved() {
      fixture.detectChanges();
      expect(element.querySelector('#addon-purpose')).toBeNull();
    }
    await vi.waitFor(saved);
    const [url, options] = requests.mock.calls.at(-1) ?? [];
    expect(url).toBe('/api/my/addon-requests');
    expect(options?.method).toBe('POST');
    if (typeof options?.body !== 'string')
      throw new Error('Expected an add-on request');
    const submitted = addonSubmission.input.parse(JSON.parse(options.body));
    expect(submitted).toMatchObject({ name: 'Outlook', purpose: 'Prepare a meeting' });
    pick('Request Slack');
    expect(element.querySelector<HTMLInputElement>('#addon-name')?.value).toBe('Slack');
    expect(element.textContent).not.toContain('Saved.');
  }

  async function cancelDraft() {
    const { fixture, element, pick, requests } = await catalogue([]);
    pick('Request Microsoft 365');
    const purpose = element.querySelector<HTMLTextAreaElement>('#addon-purpose');
    if (!purpose) throw new Error('Missing purpose');
    purpose.value = 'Draft';
    purpose.dispatchEvent(new Event('input', { bubbles: true }));
    pick('Request Slack');
    expect(element.textContent).toContain('Your draft is still here');
    element.querySelector<HTMLButtonElement>('oc-addon-requests [aria-expanded="true"]')?.click();
    fixture.detectChanges();
    expect(element.querySelector('#addon-purpose')).toBeNull();
    expect(element.textContent).not.toContain('Your draft is still here');
    expect(requests).toHaveBeenCalledTimes(2);
  }

  it('clears the draft notice on cancellation without sending a request', cancelDraft);

  async function lostRequestAccess() {
    function read(url: RequestInfo | URL) {
      if (url === '/api/my/tools') return response({ rows: [personal] });
      return response(undefined, 403);
    }
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(read);
    const { fixture, element } = view();
    function refused() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Access refused.');
    }
    await vi.waitFor(refused);
    const shortcut = element.querySelector<HTMLButtonElement>('[aria-label="Request Microsoft 365"]');
    expect(shortcut?.disabled).toBe(true);
    expectLogo(shortcut ?? undefined, 'microsoft');
    shortcut?.click();
    fixture.detectChanges();
    expect(element.querySelector('form')).toBeNull();
    expect(requests).toHaveBeenCalledTimes(2);
  }

  it('disables shortcuts for missing apps after request access is refused', lostRequestAccess);

  it('offers an editable request, protects a draft and only submits on Send', prepareRequest);
}

describe('Highlighted apps', highlightedApps);
