import { TestBed } from '@angular/core/testing';
import { ToolPolicyComponent } from './tool-policy.component';

it.each([true, false])('reads the audience with publication set to %s', async published => {
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 240_000).toISOString();
  const policy = { silo: 'test', serverId: 'fixture', sequence: 3, policyRevision: 2,
    connectionId: 'connection', accountMode: 'none', published, checkedAt, expiresAt,
    catalogue: { serverId: 'fixture', toolCount: 0, schemaDigest: 'b'.repeat(64),
      checkedAt, expiresAt, tools: [] }, tools: [] };
  const paths: string[] = [];
  function read(input: RequestInfo | URL) {
    const path = input instanceof Request ? input.url : input.toString();
    paths.push(path);
    if (path.endsWith('/tools')) return Promise.resolve(new Response(JSON.stringify(policy)));
    return Promise.resolve(new Response('{}', { status: 503 }));
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(read);
  const fixture = TestBed.createComponent(ToolPolicyComponent);
  fixture.componentRef.setInput('serverId', 'fixture');
  fixture.detectChanges();
  function audienceRead() {
    expect(paths).toContain('/api/org/integrations/fixture/access');
  }
  try {
    await vi.waitFor(audienceRead);
    const root: unknown = fixture.nativeElement;
    if (!(root instanceof HTMLElement)) throw new Error('Expected a screen');
    if (published) {
      expect(root.textContent).toContain('This app is published');
      expect(root.querySelector('.review-action')).toBeNull();
      expect(root.querySelector('oc-add-flow-steps')).toBeNull();
    } else {
      expect(root.textContent).toContain('Draft grants');
    }
  } finally {
    fixture.destroy();
    vi.restoreAllMocks();
  }
});
