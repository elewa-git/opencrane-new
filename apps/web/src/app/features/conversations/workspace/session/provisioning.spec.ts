import { assert } from 'vitest';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { useWorkspaceClock } from '../../../../../../test/support/conversations/workspace/workspace-clock';
import type { WorkspaceReadReply } from '../../../../../../test/support/conversations/workspace/workspace-capture.types';
import { emptyApprovalPage } from '../../../../../../test/support/conversations/workspace/workspace-fixture';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import { z } from 'zod';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';
import { WorkspaceComponent } from '../workspace.component';
import { WebSocketStore } from '../../../../../../state/connection/websocket.store';
import { SOCKET_FACTORY } from '../../../../../../state/connection/socket-factory';
import type { SocketLike } from '../../../../../../state/connection/websocket.types';
import { appendedChatResponse, messageCommand } from '../../../../../../test/support/conversations/workspace-message';
import { deferredReply } from '../../../../../../test/support/deferred-reply';

const wire = {
  chat: '/api/chat',
  owner: 'owner',
  member: '/auth/me',
  memberId: 'me',
  context: 'context',
  subscribe: 'subscribe',
  session: 'agent_session',
  ready: 'ready',
  list: '/api/conversations',
  linkedHistory: '/api/conversations/requested/messages?tail=50',
  message: 'message.posted',
  reply: 'agent.message_completed',
  completed: 'agent.turn_completed',
  event: 'event',
  refused: 'refused',
} as const;

let chat: ChatSessionStore;
let socket: SocketLike;
let requests: string[];
let sent = vi.fn();
let closed = vi.fn();
const socketProvider = { provide: SOCKET_FACTORY, useValue: createSocket };
const identity = { authenticated: true, user: { name: 'Alex' } };

function createSocket(): SocketLike
{
  sent = vi.fn();
  closed = vi.fn();
  socket = { readyState: 1, onopen: null, onmessage: null, onclose: null,
    onerror: null, send: sent, close: closed };
  return socket;
}

function requestPath(input: RequestInfo | URL): string
{
  return input instanceof Request ? input.url : String(input);
}

function fetchFixture(input: RequestInfo | URL): Promise<Response>
{
  const path = requestPath(input);
  requests.push(path);
  if (path.endsWith('/approvals'))
    return Promise.resolve(emptyApprovalPage());
  let body: WorkspaceReadReply = { rows: [] };
  if (path === wire.chat)
    body = { memberId: wire.memberId, assistantId: null, role: wire.owner };
  if (path === wire.member)
    body = identity;
  return Promise.resolve(new Response(JSON.stringify(body)));
}

async function setup(): Promise<void>
{
  history.replaceState({}, '', '/workspace');
  requests = [];
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(fetchFixture);
  TestBed.configureTestingModule({ providers: [ChatSessionStore, socketProvider] });
  chat = TestBed.inject(ChatSessionStore);
  await chat.load();
  TestBed.tick();
}

function assignment(memberId: string = wire.memberId): void
{
  const message: ServerMessage = { type: wire.context, topic: 'chat-context',
    data: { memberId, assistantId: 'personal', role: wire.owner } };
  socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
  TestBed.tick();
}

function openAssignmentSocket(): void
{
  socket.onopen?.(new Event('open'));
  TestBed.tick();
  assert.deepInclude(sent.mock.calls, [JSON.stringify({
    type: wire.subscribe, topic: 'chat-context',
  })]);
}

function subscribesToOwnAssignment(): void
{
  const service = TestBed.inject(WebSocketStore);
  assert.strictEqual(service.state(), 'connecting');
  openAssignmentSocket();
  assignment();
  assert.strictEqual(chat.selectedAssistantId(), 'personal');
  assert.strictEqual(chat.role(), wire.owner);
  assert.strictEqual(chat.selected(), '');
  assert.lengthOf(requests.filter(isContextRead), 1);
}

function isContextRead(path: string): boolean
{
  return path === wire.chat;
}

function clearsOnAccessLoss(): void
{
  assert.isDefined(socket);
  socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  TestBed.tick();
  assert.strictEqual(chat.denied(), true);
  assert.isNull(chat.selectedAssistantId());
  assignment();
  assert.isNull(chat.selectedAssistantId());
}

function closesOnDestroy(): void
{
  assert.isDefined(socket);
  chat.ngOnDestroy();
  assert.isAbove(closed.mock.calls.length, 0);
}

function receivesAssignmentAfterNewDraft(): void
{
  socket.onopen?.(new Event('open'));
  TestBed.tick();
  chat.newSession();
  TestBed.tick();
  socket.onopen?.(new Event('open'));
  TestBed.tick();
  assignment();
  assert.strictEqual(chat.selectedAssistantId(), 'personal');
  assert.strictEqual(chat.selected(), '');
  assert.strictEqual(chat.denied(), false);
  assert.lengthOf(requests.filter(isContextRead), 1);
}

function refusesAnotherMemberAssignment(): void
{
  socket.onopen?.(new Event('open'));
  TestBed.tick();
  assignment('another-member');
  assert.strictEqual(chat.memberId(), wire.memberId);
  assert.isNull(chat.selectedAssistantId());
  assert.lengthOf(closed.mock.calls, 0);
  assignment();
  assert.strictEqual(chat.selectedAssistantId(), 'personal');
}

function receivesAssignmentWhileConnecting(): void
{
  chat.newSession();
  TestBed.tick();
  socket.onopen?.(new Event('open'));
  TestBed.tick();
  assignment();
  assert.strictEqual(chat.selectedAssistantId(), 'personal');
}

function loadedWorkspace(): void
{
  beforeEach(setup);
  it('subscribes to its own assignment before a first conversation exists', subscribesToOwnAssignment);
  it('clears provisioning on access loss and ignores later socket messages', clearsOnAccessLoss);
  it('closes the provisioning subscription when the page is destroyed', closesOnDestroy);
  it('receives assignment without reload after opening an unassigned draft',
    receivesAssignmentAfterNewDraft);
  it('ignores another member assignment and keeps listening for its own',
    refusesAnotherMemberAssignment);
  it('receives assignment when a new draft opens before the socket connects',
    receivesAssignmentWhileConnecting);
}

describe('personal assignment after workspace load', loadedWorkspace);

function holdIdentityReply()
{
  const heldReply = deferredReply();
  function fetchWithHeldIdentity(input: RequestInfo | URL): Promise<Response>
  {
    if (input === wire.member) {
      requests.push(input);
      return heldReply.promise;
    }
    return fetchFixture(input);
  }
  function releaseIdentity(): void
  {
    heldReply.release(Response.json(identity));
  }
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(fetchWithHeldIdentity);
  return releaseIdentity;
}

function pressNewSessionShortcut(modifier: KeyboardEventInit): void
{
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ...modifier }));
}

async function draftDuringFirstLoad(): Promise<void>
{
  const releaseIdentity = holdIdentityReply();
  const fixture = mountWorkspace('?initial=1');
  const root = fixtureElement(fixture);
  try {
    function identityRequested(): void
    {
      assert.include(requests, wire.member);
    }
    await vi.waitFor(identityRequested);
    const newSession = root.querySelector<HTMLButtonElement>('button.new-session')!;
    newSession.click();
    pressNewSessionShortcut({ ctrlKey: true });
    pressNewSessionShortcut({ metaKey: true });
    assert.strictEqual(location.search, '?initial=1');
    assert.strictEqual(newSession.disabled, true);

    releaseIdentity();
    function readyForDraft(): void
    {
      fixture.detectChanges();
      assert.strictEqual(newSession.disabled, false);
    }
    await vi.waitFor(readyForDraft);
    newSession.click();
    assert.strictEqual(location.search, '');
    fixture.detectChanges();
    assert.isNull(root.querySelector('.starter'));
    openAssignmentSocket();
    assignment();
    fixture.detectChanges();
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('textarea#message')!.disabled, false);
    assert.lengthOf(root.querySelectorAll('.starter'), 3);
    assert.lengthOf(requests.filter(isContextRead), 1);
  } finally {
    releaseIdentity();
    fixture.destroy();
    vi.unstubAllGlobals();
  }
}

it('waits for identity before opening a draft, then receives its live assignment',
  draftDuringFirstLoad);

const latestSession = {
  conversationId: 'latest', assistantId: 'personal', createdBy: wire.memberId,
  mode: wire.session, title: 'Latest chat', createdAt: '2026-10-04T13:00:00Z',
};
const requestedSession = {
  ...latestSession, conversationId: 'requested', title: 'Requested chat',
};

function mountWorkspace(search: string): ComponentFixture<WorkspaceComponent>
{
  vi.stubGlobal('innerWidth', 1280);
  history.replaceState({}, '', `/workspace${search}`);
  requests = [];
  TestBed.configureTestingModule({ providers: [socketProvider] });
  const fixture = TestBed.createComponent(WorkspaceComponent);
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  const searchDialog = root.querySelector('dialog.search-dialog');
  if (!searchDialog)
    throw new Error('Missing workspace search dialog');
  Object.defineProperty(searchDialog, 'close', { value: closeSearchDialog });
  return fixture;
}

function closeSearchDialog(this: HTMLDialogElement): void
{
  this.removeAttribute('open');
}

function savedSessionReply(path: string): Response | undefined
{
  if (path.endsWith('/approvals'))
    return emptyApprovalPage();
  if (path.startsWith('/api/conversations/')) {
    return Response.json({ rows: [], generation: 1, position: 0, computerState: wire.ready });
  }
  return undefined;
}

async function settlesRetryAfterSelectingSavedSession(): Promise<void>
{
  let identityReads = 0;
  const heldIdentity = deferredReply();

  function read(input: RequestInfo | URL): Promise<Response>
  {
    const path = requestPath(input);
    if (path === wire.member) {
      identityReads += 1;
      if (identityReads === 2)
        return heldIdentity.promise;
    }
    if (path === wire.list) {
      return Promise.resolve(Response.json({ rows: [latestSession] }));
    }
    if (path.startsWith('/api/conversations?')) {
      return Promise.resolve(new Response(null, { status: 503 }));
    }
    const saved = savedSessionReply(path);
    return saved ? Promise.resolve(saved) : fetchFixture(input);
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(read);
  const loads = vi.spyOn(ChatSessionStore.prototype, 'load');
  const fixture = mountWorkspace('?conversation=requested');
  const root = fixtureElement(fixture);
  try {
    await loads.mock.results[0]!.value;
    fixture.detectChanges();
    assert.strictEqual(location.search, '?conversation=requested');
    const retry = root.querySelector<HTMLButtonElement>('.error button')!;
    assert.strictEqual(retry.textContent?.trim(), 'Retry');
    retry.click();

    function retryIsWaitingForIdentity(): void
    {
      fixture.detectChanges();
      assert.strictEqual(identityReads, 2);
      assert.isNotNull(root.querySelector('.rail-loading'));
    }
    await vi.waitFor(retryIsWaitingForIdentity);
    const savedSession = root.querySelector<HTMLButtonElement>('button.session-row')!;
    savedSession.click();

    function savedSessionIsOpen(): void
    {
      fixture.detectChanges();
      assert.strictEqual(location.search, '?conversation=latest');
      assert.strictEqual(savedSession.getAttribute('aria-current'), 'page');
      assert.isNull(root.querySelector('.skeleton'));
    }
    await vi.waitFor(savedSessionIsOpen);
    heldIdentity.release(Response.json(identity));
    await loads.mock.results[1]!.value;
    fixture.detectChanges();
    assert.strictEqual(location.search, '?conversation=latest');
    assert.isNull(root.querySelector('.rail-loading'));

    const newSession = root.querySelector<HTMLButtonElement>('button.new-session')!;
    assert.strictEqual(newSession.disabled, false);
    pressNewSessionShortcut({ ctrlKey: true });
    assert.strictEqual(location.search, '');
    savedSession.click();
    await vi.waitFor(savedSessionIsOpen);
    newSession.click();
    assert.strictEqual(location.search, '');
  } finally {
    heldIdentity.release(Response.json(identity));
    fixture.destroy();
    loads.mockRestore();
    vi.unstubAllGlobals();
  }
}

async function keepsSavedLinkUntilFirstSuccessfulList(): Promise<void>
{
  let listReads = 0;
  function read(input: RequestInfo | URL): Promise<Response>
  {
    const path = requestPath(input);
    if (path === wire.list) {
      listReads += 1;
      if (listReads === 1)
        return Promise.resolve(new Response(null, { status: 503 }));
      return Promise.resolve(Response.json({ rows: [latestSession, requestedSession] }));
    }
    const saved = savedSessionReply(path);
    return saved ? Promise.resolve(saved) : fetchFixture(input);
  }

  useWorkspaceClock();
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(read);
  const loads = vi.spyOn(ChatSessionStore.prototype, 'load');
  const fixture = mountWorkspace('?conversation=requested');
  const root = fixtureElement(fixture);
  try {
    await loads.mock.results[0]!.value;
    fixture.detectChanges();
    assert.include(requests, wire.member);
    assert.strictEqual(listReads, 1);
    assert.include(root.querySelector('.retry-countdown')?.textContent, '6s');
    const newSession = root.querySelector<HTMLButtonElement>('button.new-session')!;
    assert.lengthOf(root.querySelectorAll('.rail button.new-session'), 1);
    function keepsRequestedSession(): void
    {
      const current = expect.soft(location.search);
      current.toBe('?conversation=requested');
    }
    const disabled = expect.soft(newSession.disabled);
    disabled.toBe(true);
    newSession.click();
    keepsRequestedSession();
    pressNewSessionShortcut({ ctrlKey: true });
    keepsRequestedSession();
    pressNewSessionShortcut({ metaKey: true });
    keepsRequestedSession();
    assert.strictEqual(root.querySelector<HTMLTextAreaElement>('textarea#message')?.disabled, true);

    await vi.advanceTimersByTimeAsync(6000);
    await loads.mock.results[1]!.value;
    fixture.detectChanges();
    assert.strictEqual(listReads, 2);
    assert.strictEqual(location.search, '?conversation=requested');
    assert.include(root.querySelector('.session-row[aria-current="page"]')?.textContent, 'Requested chat');
    assert.strictEqual(newSession.disabled, false);
  } finally {
    fixture.destroy();
    loads.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
}

it('settles the rail after selecting a saved session during Retry',
  settlesRetryAfterSelectingSavedSession);
it('preserves the saved link and refuses drafts until the first successful list read',
  keepsSavedLinkUntilFirstSuccessfulList);

const createCommand = z.object({ conversationId: z.string() });
const draftPrompt = 'Send from the draft';

function holdSavedTranscript()
{
  const held = deferredReply();
  const state = { historyRequested: false, conversationId: '', messageId: '' };
  const conversations = [requestedSession];

  function read(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = requestPath(input);
    if (path === wire.linkedHistory) {
      state.historyRequested = true;
      return held.promise;
    }
    if (path === wire.list) {
      if (init?.method === 'POST' && typeof init.body === 'string') {
        const command = createCommand.parse(JSON.parse(init.body));
        state.conversationId = command.conversationId;
        conversations.push({ ...requestedSession, conversationId: state.conversationId });
        return Promise.resolve(appendedChatResponse(1));
      }
      return Promise.resolve(Response.json({ rows: conversations }));
    }
    if (path.endsWith('/messages') && init?.method === 'POST' && typeof init.body === 'string') {
      const command = messageCommand.parse(JSON.parse(init.body));
      state.messageId = command.id;
      return Promise.resolve(appendedChatResponse(2));
    }
    return fetchFixture(input);
  }

  function release(): void
  {
    held.release(Response.json({ rows: [], position: 0, generation: 1, computerState: wire.ready }));
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(read);
  return { state, release };
}

function sendConversationFrame(message: ServerMessage): void
{
  socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
}

function sendReply(conversationId: string, turnId: string): void
{
  const feed = { version: 1, topic: 'conversation', conversationId, generation: 1 } as const;
  const time = '2026-10-04T13:01:00Z';
  const message: ChatRow = { id: turnId, position: 1, type: wire.message, time,
    data: { authorId: wire.memberId, text: draftPrompt } };
  const reply: ChatRow = { id: 'reply', position: 2, type: wire.reply, time,
    data: { turnId, text: 'A new draft reply' } };
  const end: ChatRow = { id: 'end', position: 3, type: wire.completed, time,
    data: { turnId } };
  sendConversationFrame({ ...feed, type: wire.event, position: 1, row: message });
  sendConversationFrame({ ...feed, type: wire.ready, position: 1 });
  sendConversationFrame({ ...feed, type: wire.event, position: 2, row: reply });
  sendConversationFrame({ ...feed, type: wire.event, position: 3, row: end });
}

async function opensDraftWhileSavedTranscriptLoads(): Promise<void>
{
  const saved = holdSavedTranscript();
  const loads = vi.spyOn(ChatSessionStore.prototype, 'load');
  const fixture = mountWorkspace('?conversation=requested');
  const root = fixtureElement(fixture);
  try {
    const newSession = root.querySelector<HTMLButtonElement>('button.new-session')!;
    function savedTranscriptIsPending(): void
    {
      fixture.detectChanges();
      assert.strictEqual(saved.state.historyRequested, true);
      assert.isNotNull(root.querySelector('.skeleton'));
      assert.strictEqual(newSession.disabled, false);
    }
    await vi.waitFor(savedTranscriptIsPending);
    newSession.click();
    assert.strictEqual(location.search, '');
    openAssignmentSocket();
    assignment();
    saved.release();
    await loads.mock.results[0]!.value;
    fixture.detectChanges();

    const composer = root.querySelector<HTMLTextAreaElement>('textarea#message')!;
    assert.strictEqual(composer.disabled, false);
    composer.value = draftPrompt;
    composer.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const send = root.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
    if (!send)
      throw new Error('Expected a Send button');
    send.click();

    function sentDraftIsVisible(): void
    {
      fixture.detectChanges();
      assert.notStrictEqual(saved.state.messageId, '');
      assert.include(root.textContent, draftPrompt);
    }
    await vi.waitFor(sentDraftIsVisible);
    socket.onopen?.(new Event('open'));
    fixture.detectChanges();
    assert.deepInclude(sent.mock.calls, [JSON.stringify({ type: wire.subscribe, topic: 'conversation',
      conversationId: saved.state.conversationId, since: 0, generation: 0 })]);
    sendReply(saved.state.conversationId, saved.state.messageId);
    fixture.detectChanges();
    const agentReply = root.querySelector('article[aria-label="Agent reply"]');
    assert.include(agentReply?.textContent, 'A new draft reply');
    assert.include(agentReply?.textContent, 'Done');
  } finally {
    saved.release();
    fixture.destroy();
    loads.mockRestore();
    vi.unstubAllGlobals();
  }
}

it('shows the live reply after opening a draft before the saved transcript loads',
  opensDraftWhileSavedTranscriptLoads);

async function showsAccessChangedForSignedInNonMember(): Promise<void>
{
  function read(input: RequestInfo | URL): Promise<Response>
  {
    if (requestPath(input) === wire.chat) {
      return Promise.resolve(Response.json({ status: wire.refused }, { status: 403 }));
    }
    return fetchFixture(input);
  }
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  fetchSpy.mockImplementation(read);
  const loads = vi.spyOn(ChatSessionStore.prototype, 'load');
  const fixture = mountWorkspace('');
  try {
    await loads.mock.results[0]!.value;
    fixture.detectChanges();
    const root = fixtureElement(fixture);
    assert.include(root.textContent, 'Conversation access changed');
    const newSession = root.querySelector<HTMLButtonElement>('button.new-session')!;
    assert.strictEqual(newSession.disabled, true);
    assert.include(root.textContent, 'You no longer have access');
  } finally {
    fixture.destroy();
    loads.mockRestore();
    vi.unstubAllGlobals();
  }
}

it('shows access changed and disables New session for a signed-in non-member',
  showsAccessChangedForSignedInNonMember);
