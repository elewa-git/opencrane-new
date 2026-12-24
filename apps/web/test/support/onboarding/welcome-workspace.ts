import type { WelcomeWorkspaceReply } from '../conversations/workspace/workspace-capture.types';
import { TestBed } from '@angular/core/testing';
import { chatContextSchema, type ChatContext, type ChatRow, type ServerMessage } from '@opencrane/protocol';
import { readPostedMessage, readSessionCreation } from '../conversations/workspace/workspace-command.validator';
import { expect, vi } from 'vitest';
import { SOCKET_FACTORY, type SocketLike } from '../../../state/connection/socket-factory';
import { ChatSessionStore } from '../../../state/conversations/session/chat-session.store';
import { mountWorkspaceFixture } from '../conversations/workspace/workspace-fixture';
import { typeWorkspaceMessage } from '../conversations/workspace-message';

const planOfferSchema = chatContextSchema.shape.chatGptPlan.unwrap();

export function chooseModel(root: HTMLElement, choice: 'test' | 'plan' | 'organisation') {
  const picker = root.querySelector<HTMLSelectElement>('#chat-model-choice')!;
  picker.value = choice;
  picker.dispatchEvent(new Event('change'));
}

export const fixtureTrialOfferId = 'a'.repeat(64);
export const fixturePlanOfferId = 'b'.repeat(64);

function liveSocket(): SocketLike {
  const socket: SocketLike = { readyState: 1, onopen: null, onclose: null,
    onerror: null, onmessage: null, send: vi.fn(), close: vi.fn() };
  function opened() {
    socket.onopen?.(new Event('open'));
  }
  queueMicrotask(opened);
  return socket;
}

/** Only accept the serialised command the workspace actually sent. */
function messageBody(options: RequestInit): string
{
  if (typeof options.body !== 'string')
    throw new Error('Missing message body');
  return options.body;
}

export async function mountWelcomeWorkspace(context: Partial<ChatContext> = {}) {
  const original = { conversationId: 'chat', assistantId: 'assistant',
    assistantKind: 'personal' as const, createdBy: 'me', createdAt: '2026-12-07T10:00:00Z',
    mode: 'agent_session' as const, title: 'Personal chat', status: 'open' as const };
  const conversations = [original];
  const sent: ReturnType<typeof readPostedMessage>[] = [];
  let completed = false;
  let offline = false;
  let historyStatus = 200;
  function setHistoryStatus(status: number) {
    historyStatus = status;
  }
  function interruptPlan() {
    offline = true;
  }
  function completeWelcome() {
    completed = true;
  }
  /** Read the latest offer on each request, including a check after a test reply. */
  function readSetup() {
    return Promise.resolve(Response.json({ memberId: 'me', assistantId: 'assistant', ...context }));
  }
  const setup = vi.fn(readSetup);
  function fetchWorkspace(input: RequestInfo | URL, options?: RequestInit) {
    const address = input instanceof Request ? input.url : input.toString();
    const path = new URL(address, location.origin).pathname;
    let result: WelcomeWorkspaceReply = {};
    if (path === '/auth/me') result = { authenticated: true, user: { name: 'Alex' } };
    if (path === '/api/chat') return setup();
    if (path === '/api/conversations') {
      if (options?.method === 'POST') {
        const body = messageBody(options);
        const { conversationId, assistantId } = readSessionCreation(body);
        const created = { ...original, conversationId, assistantId };
        conversations.push(created);
        result = { status: 'appended', sequence: 1 };
      } else {
        result = { rows: conversations };
      }
    }
    if (path.endsWith('/approvals')) result = { cards: [], csrf: 'fixture' };
    if (path.includes('/changes/')) return Promise.resolve(new Response(null, { status: 404 }));
    if (path.endsWith('/messages')) {
      if (options?.method === 'POST') {
        const body = messageBody(options);
        const message = readPostedMessage(body);
        sent.push(message);
        const current = planOfferSchema.safeParse(context.chatGptPlan ?? context.chatGptTrial);
        if (message.useChatGptPlan
          && (!current.success || message.chatGptPlanOfferId !== current.data.offerId)) {
          const refusal = { status: 'refused', reason: 'personal_plan_refused' };
          return Promise.resolve(Response.json(refusal, { status: 403 }));
        }
        if (offline) {
          offline = false;
          const failure = { status: 'unavailable', reason: 'personal_plan_unavailable' };
          return Promise.resolve(Response.json(failure, { status: 503 }));
        }
        if (!completed) {
          const refusal = JSON.stringify({ status: 'refused', reason: 'welcome_required' });
          const responseOptions = { status: 409 };
          return Promise.resolve(new Response(refusal, responseOptions));
        }
        result = { status: 'appended', sequence: 1 };
      } else {
        if (historyStatus !== 200) {
          return Promise.resolve(new Response(null, { status: historyStatus }));
        }
        result = { rows: [], position: 0, generation: 1, computerState: 'ready' };
      }
    }
    return Promise.resolve(new Response(JSON.stringify(result)));
  }
  let socket: SocketLike;
  /** Follow the replacement socket opened after each send. */
  function connect() {
    socket = liveSocket();
    return socket;
  }
  /** Deliver saved rows through the workspace's normal conversation feed. */
  function receive(row: ChatRow, conversationId = original.conversationId) {
    const event: ServerMessage = { type: 'event', version: 1, topic: 'conversation', conversationId,
      generation: 1, position: row.position, row };
    const options = { data: JSON.stringify(event) };
    socket.onmessage?.(new MessageEvent('message', options));
  }
  const provider = { useValue: connect };
  TestBed.overrideProvider(SOCKET_FACTORY, provider);
  const capture = await mountWorkspaceFixture(fetchWorkspace);
  /** Wait for the setup response as well as the render that requested it. */
  async function waitForSetup() {
    const chat = capture.fixture.debugElement.injector.get(ChatSessionStore);
    function finished() {
      capture.fixture.detectChanges();
      expect(chat.assignment.checking()).toBe(false);
    }
    await vi.waitFor(finished);
  }
  return { ...capture, sent, completeWelcome, interruptPlan, setHistoryStatus, setup, receive, waitForSetup };
}

/** Send a single trial and let the test control its saved outcome and setup response. */
export async function sendPlanTrial() {
  const account = { organisationLimitReached: true, offerId: fixtureTrialOfferId };
  const screen = await mountWelcomeWorkspace({ chatGptTrial: account });
  const { fixture, root, sent, receive } = screen;
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  function loaded() {
    expect(chat.loading()).toBe(false);
  }
  await vi.waitFor(loaded);
  screen.completeWelcome();
  fixture.detectChanges();
  chooseModel(root, 'test');
  expect(await chat.send('Test my plan')).toBe(true);
  const turnId = sent[0]!.id;
  const time = '2026-12-14T08:00:00Z';
  const data = { authorId: 'me', text: 'Test my plan' };
  receive({ id: turnId, time, position: 1, type: 'message.posted', data });
  const end = { id: 'end', time, position: 2, type: 'agent.turn_completed', data: { turnId } };
  const chatGptPlan = { ...account, offerId: fixturePlanOfferId };
  const eligible = { memberId: 'me', assistantId: 'assistant', chatGptPlan };
  return { ...screen, end, chat, eligible };
}

/** Disconnect after the member chooses a plan and before they press Send. */
export async function sendAfterDisconnect(historyStatus = 200, memberId = 'me', atLimit = false,
  reconnect = false) {
  const account = { email: 'fixture@example.com', organisationLimitReached: atLimit,
    offerId: fixturePlanOfferId };
  const context: Partial<ChatContext> = { chatGptPlan: account };
  const screen = await mountWelcomeWorkspace(context);
  const { fixture, root } = screen;
  const chat = fixture.debugElement.injector.get(ChatSessionStore);
  function loaded() {
    expect(chat.loading()).toBe(false);
  }
  await vi.waitFor(loaded);
  screen.completeWelcome();
  fixture.detectChanges();
  chooseModel(root, 'plan');
  fixture.detectChanges();
  const text = 'Keep this private draft';
  typeWorkspaceMessage(screen, text);
  delete context.chatGptPlan;
  context.memberId = memberId;
  if (reconnect) {
    context.chatGptTrial = { ...account, offerId: fixtureTrialOfferId };
  } else if (atLimit) {
    context.personalChatIssue = 'spending';
  }
  screen.setHistoryStatus(historyStatus);
  root.querySelector<HTMLButtonElement>('button.send')?.click();
  await fixture.whenStable();
  fixture.detectChanges();
  return { ...screen, chat, account, context, text };
}
