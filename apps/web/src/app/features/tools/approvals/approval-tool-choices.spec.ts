import { TestBed } from '@angular/core/testing';
import { ApprovalsComponent } from './approvals.component';
import { personalToolChoiceSchema } from '@opencrane/protocol-tools-permissions';
import {
  approvalDecisionSchema,
} from '@opencrane/protocol-tools-approvals';
import type { ApprovalDecision } from '@opencrane/protocol-tools-approvals/types';
import { fixtureElement } from '../../../../../test/support/fixture-element';

type PermissionCommand = ReturnType<typeof personalToolChoiceSchema.parse>;
type PostedCommand = { url: string; body: PermissionCommand | ApprovalDecision };

const approvalId = 'a'.repeat(64);
const choiceCases = [
  { label: 'Allow once', decision: 'approved', mode: undefined },
  { label: 'Deny', decision: 'rejected', mode: undefined },
  { label: 'Block', decision: 'rejected', mode: 'block' },
  { label: 'Allow always', decision: 'approved', mode: 'allow' },
];

async function openPrompt(canAllowAlways = true, saveStatus = 200) {
  const posts: PostedCommand[] = [];
  const card = { approvalId, conversationId: 'chat', requesterId: 'me',
    expiresAt: '2099-01-01T00:00:00Z', state: 'requested', stepUp: false, canDecide: true,
    personalChoice: { serverId: 'delivery', sequence: 12, canAllowAlways },
    review: { action: 'Change delivery', tool: 'change_delivery_slot', target: 'Order 1',
      data: '{}', destination: 'Delivery service', account: 'No account', consequence: 'Changes it.' } };
  function respond(input: RequestInfo | URL, options?: RequestInit) {
    if (options?.method === 'POST') {
      if (typeof options.body !== 'string') {
        throw new Error('Expected a JSON command');
      }
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith('/permissions'))
      {
        const body = personalToolChoiceSchema.parse(JSON.parse(options.body));
        const post = { url, body };
        posts.push(post);
        const receipt = { status: 'appended', sequence: 13 };
        const responseOptions = { status: saveStatus };
        const response = Response.json(receipt, responseOptions);
        return Promise.resolve(response);
      }
      const body = approvalDecisionSchema.parse(JSON.parse(options.body));
      const post = { url, body };
      posts.push(post);
      card.state = body.decision === 'approved' ? 'approved' : 'denied';
      const receipt = { status: 'appended' };
      const response = Response.json(receipt);
      return Promise.resolve(response);
    }
    const page = { cards: [card], csrf: 'token' };
    const response = Response.json(page);
    return Promise.resolve(response);
  }
  const fetchChoices = vi.spyOn(globalThis, 'fetch');
  fetchChoices.mockImplementation(respond);
  const fixture = TestBed.createComponent(ApprovalsComponent);
  fixture.componentRef.setInput('conversationId', 'chat');
  fixture.componentRef.setInput('viewerId', 'me');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  function loaded() {
    fixture.detectChanges();
    expect(root.getAttribute('aria-busy')).toBe('false');
  }
  await vi.waitFor(loaded);
  function button(label: string): HTMLButtonElement {
    for (const element of root.querySelectorAll('button')) {
      if (element.textContent?.trim() === label) {
        return element;
      }
    }
    throw new Error(`Missing ${label} button`);
  }
  return { fixture, root, button, posts };
}

async function choosesAction(choice: typeof choiceCases[number]) {
  const view = await openPrompt();
  const choiceButton = view.button(choice.label);
  choiceButton.click();
  function decided() {
    expect(view.posts.at(-1)?.url).toBe('/api/conversations/chat/approvals');
  }
  await vi.waitFor(decided);
  const approval = view.posts.at(-1);
  expect(approval?.url).toBe('/api/conversations/chat/approvals');
  expect(approval?.body).toEqual({ approvalId, decision: choice.decision });
  expect(view.posts).toHaveLength(choice.mode ? 2 : 1);
  if (choice.mode) {
    expect(view.posts[0]?.url).toBe('/api/my/tools/delivery/permissions');
    const command = personalToolChoiceSchema.parse(view.posts[0]?.body);
    expect(command).toMatchObject({ toolName: 'change_delivery_slot', mode: choice.mode,
      expectedSequence: 12 });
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
  const allowAlwaysButton = view.button('Allow always');
  allowAlwaysButton.click();
  function decisionIsUnconfirmed() {
    view.fixture.detectChanges();
    expect(view.root.textContent).toContain('Decision not confirmed');
  }
  await vi.waitFor(decisionIsUnconfirmed);
  expect(view.posts).toHaveLength(1);
  expect(view.root.textContent).toContain('Decision not confirmed');
  expect(view.button('Block').disabled).toBe(true);
  view.fixture.destroy();
}

function cleanup() {
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
}
afterEach(cleanup);
it.each(choiceCases)('sends only the requested commands for $label', choosesAction);
it('does not offer Allow always when the admin rule requires Ask', hidesAlways);
it('does not approve after an unconfirmed personal choice save', unconfirmedSave);
