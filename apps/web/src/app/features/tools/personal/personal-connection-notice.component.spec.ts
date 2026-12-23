import { TestBed } from '@angular/core/testing';
import { PersonalConnectionNotice } from './personal-connection-notice.component';

async function explainsConsentRefusal() {
  function readNeeds() {
    return Promise.resolve(new Response(JSON.stringify({ rows: [{
      serverId: 'fixture', name: 'Demo server', reason: 'assistant_not_allowed',
    }] })));
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(readNeeds);
  const fixture = TestBed.createComponent(PersonalConnectionNotice);
  fixture.componentRef.setInput('assistantId', 'own');
  fixture.detectChanges();
  const rendered: unknown = fixture.nativeElement;
  if (!(rendered instanceof HTMLElement)) throw new Error('Missing connection notice');
  const element = rendered;
  function refusalShown() {
    fixture.detectChanges();
    expect(element.textContent).toContain('This assistant can’t use your connection');
  }
  await vi.waitFor(refusalShown);
  expect(element.querySelector('a')?.getAttribute('href')).toBe('/account/tools?serverId=fixture');
  expect(element.querySelector('a')?.textContent).toContain('My tools');
  expect(element.textContent).not.toContain('Connect your key');
  expect(element.textContent).not.toContain('Demo server');
  fixture.destroy();
  vi.restoreAllMocks();
}
it('explains a refused assistant without naming an account and links to My tools',
  explainsConsentRefusal);

async function linksToApp() {
  const rows = [{ serverId: 'fixture', name: 'Demo server', reason: 'connection_required' }];
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ rows }));
  const fixture = TestBed.createComponent(PersonalConnectionNotice);
  try {
    fixture.componentRef.setInput('assistantId', 'own');
    fixture.componentRef.setInput('conversationId', 'thread-7');
    const element: unknown = fixture.nativeElement;
    if (!(element instanceof HTMLElement)) throw new Error('Missing connection notice');
    const root = element;
    function loaded() {
      fixture.detectChanges();
      expect(root.textContent).toContain('Demo server');
    }
    await vi.waitFor(loaded);
    const link = root.querySelector('a');
    expect(link?.textContent).toContain('Connect in My tools');
    expect(link?.getAttribute('href')).toBe('/account/tools?serverId=fixture&conversation=thread-7');
    expect(root.textContent).not.toContain('key');
    expect(link?.getAttribute('target')).toBeNull();
    fixture.componentRef.setInput('hasDraft', true);
    fixture.detectChanges();
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toContain('noopener');
    fixture.componentRef.setInput('conversationId', 'https://other.example/?text=private');
    fixture.detectChanges();
    expect(link?.getAttribute('href')).toBe('/account/tools?serverId=fixture');
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('links to the named app without assuming a key or forwarding arbitrary text', linksToApp);

async function pendingSetup() {
  const rows = [{ serverId: 'outlook', name: 'Outlook', reason: 'setup_required' }];
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ rows }));
  const fixture = TestBed.createComponent(PersonalConnectionNotice);
  try {
    fixture.componentRef.setInput('assistantId', 'own');
    const element: unknown = fixture.nativeElement;
    if (!(element instanceof HTMLElement)) throw new Error('Missing connection notice');
    const root = element;
    function loaded() {
      fixture.detectChanges();
      expect(root.textContent).toContain('Outlook');
    }
    await vi.waitFor(loaded);
    expect(root.textContent).toContain('admin');
    expect(root.textContent).not.toContain('Connect');
    expect(root.querySelector('a')?.textContent).toContain('View in My tools');
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
}
it('keeps the app visible without offering sign-in while setup is missing', pendingSetup);
