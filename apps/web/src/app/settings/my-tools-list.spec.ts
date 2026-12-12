import { TestBed } from '@angular/core/testing';
import { MyTools } from './my-tools';

const personal = { serverId: 'personal-tool', name: 'Orders', status: 'needs_account',
  canManageConnection: true };
const ready = { serverId: 'shared-tool', name: 'Calendar', status: 'ready',
  canManageConnection: false };
const unavailable = { serverId: 'other-tool', name: 'Stock', status: 'unavailable',
  canManageConnection: false };

function response(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function view(serverId = '') {
  const fixture = TestBed.createComponent(MyTools);
  fixture.componentRef.setInput('serverId', serverId);
  fixture.detectChanges();
  const element: unknown = fixture.nativeElement;
  if (!(element instanceof HTMLElement)) {
    throw new Error('Missing My tools screen');
  }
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
      return response({}, 404);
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
    expect(document.activeElement?.querySelector('oc-addon-requests button')?.textContent)
      .toContain('Request an add-on');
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
      return response({}, 404);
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
}

describe('The My tools list', myToolsList);

async function refreshAfterKeySelection() {
  let selected = false;
  function serve(url: RequestInfo | URL, request?: RequestInit) {
    if (url === '/api/my/tools') {
      const tool = { ...personal, status: selected ? 'ready' : 'needs_account' };
      return response({ rows: [tool] });
    }
    if (typeof url !== 'string') {
      return response({}, 404);
    }
    if (url.endsWith('/profiles?limit=20')) {
      return response({ rows: [], next: null, complete: true });
    }
    if (url.endsWith('/connection')) {
      return response({ serverId: 'personal-tool', connectionId: 'installed',
        identityTool: 'who_am_i', selectionRevision: selected ? 1 : 0 });
    }
    if (request?.method === 'POST' && typeof request.body === 'string') {
      const changeRef = /"changeRef":"([a-z0-9-]+)"/u.exec(request.body)?.[1];
      if (url.endsWith('/selection')) {
        selected = true;
        return response({ status: 'selected', changeRef });
      }
      if (url.endsWith('/key')) {
        return response({ status: 'verified', sequence: 1, changeRef });
      }
    }
    const profileId = url.split('/').at(-1);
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
