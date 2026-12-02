import { TestBed } from '@angular/core/testing';
import { ApprovalCards } from './approvals';

const approvalId = 'a'.repeat(64);
const choiceCases = [
  { label: 'Allow once', decision: 'approved', mode: undefined },
  { label: 'Deny', decision: 'rejected', mode: undefined },
  { label: 'Block', decision: 'rejected', mode: 'block' },
  { label: 'Allow always', decision: 'approved', mode: 'allow' },
];

async function openPrompt(canAllowAlways = true, saveStatus = 200) {
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  const card = { approvalId, conversationId: 'chat', requesterId: 'me',
    expiresAt: '2099-01-01T00:00:00Z', state: 'requested', stepUp: false, canDecide: true,
    personalChoice: { serverId: 'delivery', sequence: 12, canAllowAlways },
    review: { action: 'Change delivery', tool: 'change_delivery_slot', target: 'Order 1',
      data: '{}', destination: 'Delivery service', account: 'No account', consequence: 'Changes it.' } };
  function respond(input: RequestInfo | URL, options?: RequestInit) {
    if (options?.method === 'POST') {
      const body = JSON.parse(String(options.body)) as Record<string, unknown>;
      const url = String(input);
      posts.push({ url, body });
      if (url.endsWith('/permissions')) {
        const receipt = { status: 'appended', sequence: 13 };
        return Promise.resolve(Response.json(receipt, { status: saveStatus }));
      }
      card.state = body['decision'] === 'approved' ? 'approved' : 'denied';
      return Promise.resolve(Response.json({ status: 'appended' }));
    }
    return Promise.resolve(Response.json({ cards: [card], csrf: 'token' }));
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(respond);
  const fixture = TestBed.createComponent(ApprovalCards);
  fixture.componentRef.setInput('conversationId', 'chat');
  fixture.componentRef.setInput('viewerId', 'me');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  function button(label: string) {
    for (const element of root.querySelectorAll('button')) {
      if (element.textContent?.trim() === label) return element;
    }
    throw new Error(`Missing ${label} button`);
  }
  return { fixture, root, button, posts };
}

async function choosesAction(choice: typeof choiceCases[number]) {
  const view = await openPrompt();
  view.button(choice.label).click();
  await view.fixture.whenStable();
  view.fixture.detectChanges();
  const approval = view.posts.at(-1);
  expect(approval?.url).toBe('/api/conversations/chat/approvals');
  expect(approval?.body).toEqual({ approvalId, decision: choice.decision });
  expect(view.posts).toHaveLength(choice.mode ? 2 : 1);
  if (choice.mode) {
    expect(view.posts[0]?.url).toBe('/api/my/tools/delivery/permissions');
    expect(view.posts[0]?.body).toEqual({ toolName: 'change_delivery_slot', mode: choice.mode,
      expectedSequence: 12, commandId: expect.any(String) });
  }
  view.fixture.destroy();
}

async function hidesAlways() {
  const view = await openPrompt(false);
  expect(view.root.textContent).not.toContain('Allow always');
  expect(view.button('Allow once')).toBeDefined();
  expect(view.button('Block')).toBeDefined();
  view.fixture.destroy();
}

async function unconfirmedSave() {
  const view = await openPrompt(true, 503);
  view.button('Allow always').click();
  await view.fixture.whenStable();
  view.fixture.detectChanges();
  expect(view.posts).toHaveLength(1);
  expect(view.root.textContent).toContain('Decision not confirmed');
  expect(view.button('Block').disabled).toBe(true);
  view.fixture.destroy();
}

afterEach(function cleanup() {
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
});
it.each(choiceCases)('sends only the requested commands for $label', choosesAction);
it('does not offer Allow always when the admin rule requires Ask', hidesAlways);
it('does not approve after an unconfirmed personal choice save', unconfirmedSave);
