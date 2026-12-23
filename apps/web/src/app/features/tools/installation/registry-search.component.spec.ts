import { TestBed } from '@angular/core/testing';
import { McpInstallComponent } from './mcp-install.component';

const app = {
  name: 'app.linear/linear',
  version: '1.0.2',
  description: 'Find issues',
  locator: 'https://mcp.linear.app/mcp',
};

function catalogue() {
  history.replaceState({}, '', '/org/integrations/new?source=catalogue');
  const fixture = TestBed.createComponent(McpInstallComponent);
  fixture.detectChanges();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Missing install page');
  const field = root.querySelector<HTMLInputElement>('#registry-search');
  if (!field) throw new Error('Missing catalogue search');
  function change(value: string) {
    if (!field) throw new Error('Missing search input');
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
  }
  function search(value: string) {
    change(value);
    field?.form?.requestSubmit();
    fixture.detectChanges();
  }
  return { root, fixture, change, search };
}

function resetPendingRegistration() {
  sessionStorage.removeItem('mcp-registration');
}
beforeEach(resetPendingRegistration);

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  history.replaceState({}, '', '/');
});

it('searches only on request and confirms the exact address before registration', async () => {
  const readOnly = { ...app, locator: app.locator + '/readonly' };
  const request = vi.spyOn(globalThis, 'fetch');
  const other = { ...app, name: 'com.example/collinear', locator: 'https://other.example/mcp' };
  request.mockResolvedValueOnce(Response.json({ rows: [other, app, readOnly] }));
  request.mockResolvedValueOnce(new Response(null, { status: 400 }));
  const { root, change, search, fixture } = catalogue();
  change('linear');
  expect(request).not.toHaveBeenCalled();
  search(' linear ');
  await vi.waitFor(() => expect(root.querySelectorAll('.registry-result')).toHaveLength(3));
  expect(request.mock.calls[0]?.[0]).toBe('/api/org/integrations/registry?search=linear');
  const choices = root.querySelectorAll<HTMLButtonElement>('.registry-result button');
  expect(choices[0]?.getAttribute('aria-label')).toBe('Use address ' + app.locator);
  choices[1]?.click();
  fixture.detectChanges();
  const address = root.querySelector<HTMLInputElement>('#remote-url');
  expect(address?.value).toBe(readOnly.locator);
  expect(request).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('mcp-registration')).toBeNull();
  address?.form?.requestSubmit();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ locator: readOnly.locator }));
  await vi.waitFor(() => expect(root.textContent).toContain('This address was refused.'));
  root.querySelector<HTMLInputElement>('[aria-describedby="catalogue-source-detail"]')?.click();
  fixture.detectChanges();
  expect(root.querySelector('#registry-search')).not.toBeNull();
});

it('drops an old answer after editing and clears the form on access loss', async () => {
  let finish!: (response: Response) => void;
  function remember(resolve: (response: Response) => void) { finish = resolve; }
  const pending = new Promise<Response>(remember);
  const request = vi.spyOn(globalThis, 'fetch');
  request.mockReturnValueOnce(pending);
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  const { root, change, search, fixture } = catalogue();
  search('linear');
  change('drive');
  finish(Response.json({ rows: [app] }));
  await fixture.whenStable();
  expect(root.textContent).not.toContain(app.locator);
  search('drive');
  await vi.waitFor(() => expect(root.querySelector('#integration-access-heading')).not.toBeNull());
  expect(root.querySelector('#registry-search')).toBeNull();
  expect(root.querySelector('#remote-url')).toBeNull();
});

it('distinguishes an empty search from a failed lookup and keeps manual entry', async () => {
  const request = vi.spyOn(globalThis, 'fetch');
  request.mockResolvedValueOnce(Response.json({ rows: [] }));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  const { root, search, fixture } = catalogue();
  search('  ');
  expect(request).not.toHaveBeenCalled();
  search('none');
  await vi.waitFor(() => expect(root.textContent).toContain('No remote apps found'));
  search('another');
  await vi.waitFor(() => expect(root.textContent).toContain('couldn’t reach the registry'));
  root.querySelector<HTMLInputElement>('[aria-describedby="remote-source-detail"]')?.click();
  fixture.detectChanges();
  expect(root.querySelector('#remote-url')).not.toBeNull();
});

it('resumes an uncertain registration before offering another search', () => {
  sessionStorage.setItem('mcp-registration', app.locator);
  history.replaceState({}, '', '/org/integrations/new?source=catalogue');
  const fixture = TestBed.createComponent(McpInstallComponent);
  fixture.detectChanges();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Missing install page');
  expect(root.querySelector('#registry-search')).toBeNull();
  expect(root.querySelector<HTMLInputElement>('#remote-url')?.value).toBe(app.locator);
  expect(root.textContent).toContain('Check status');
});
