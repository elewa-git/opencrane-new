import { assert } from 'vitest';
import type { PrivateReplyFixtureResponse } from '../../../test/support/conversations/workspace/workspace-capture.types';
import { deferredReply } from '../../../test/support/deferred-reply';
import { readWorkspacePost } from '../../../test/support/conversations/workspace/workspace-command.validator';
import { appendedChatResponse, savedFileReceipt } from '../../../test/support/conversations/workspace-message';
import { TestBed } from '@angular/core/testing';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import { ChatSessionStore } from '../session/chat-session.store';
import type { PrivateFrame, PrivateReply } from '../../connection/websocket.types';
import { WebSocketStore } from '../../connection/websocket.store';
import { SOCKET_FACTORY } from '../../connection/socket-factory';
import type { SocketLike } from '../../connection/websocket.types';

const wire = {
  reply: 'private_reply',
  cleared: 'private_output_cleared',
  appended: 'appended',
  chat: '/api/chat',
  member: '/auth/me',
  list: '/api/conversations',
  session: 'agent_session',
  ready: 'ready',
  event: 'event',
  stop: 'Stop',
  disconnect: 'disconnect',
  replacement: 'replacement',
  loss: 'loss',
  access: 'access',
  navigation: 'navigation',
  destroy: 'destroy',
  resync: 'resync',
  team: 'team',
  direct: 'direct',
} as const;

const identity = { version: 1, topic: 'conversation', conversationId: 'chat',
  turnId: 'turn', threadId: 'thread', generation: 7, inputGeneration: 'input' } as const;
const reply: PrivateReply = { ...identity, type: wire.reply, data: { text: 'Synthetic reply', turnId: 'turn' } };
const nextTurn = { turnId: 'next' };
const nextReply = { ...reply, turnId: 'next', inputGeneration: 'next-input',
  data: { turnId: 'next', text: 'Next synthetic reply' } };
const duplicateReply = { ...reply, data: { text: 'Duplicate', turnId: 'turn' } };
const clearance = { ...identity, type: wire.cleared } satisfies PrivateFrame;
let sockets: SocketLike[];
let chat: ChatSessionStore;
let service: WebSocketStore;
let position: number;
let feedRows: ChatRow[];
let status: number;
let posts: number;
let heldFeed: Promise<Response> | undefined;
let authenticated: boolean;
let heldAuthentication: Promise<Response> | undefined;

function response(body: PrivateReplyFixtureResponse): Promise<Response>
{
  const options = { status };
  return Promise.resolve(new Response(JSON.stringify(body), options));
}
function fetchFixture(input: RequestInfo | URL, options?: RequestInit): Promise<Response>
{
  const path = input instanceof Request ? input.url : String(input);
  if (options?.method === 'POST') {
    posts += 1;
    const receipt = { status: wire.appended } as const;
    return response(receipt);
  }
  if (path === wire.chat) {
    const context = { memberId: 'me', assistantId: 'assistant' };
    return response(context);
  }
  if (path === wire.member) {
    if (heldAuthentication)
      return heldAuthentication;
    const authentication = { authenticated, user: { name: 'Alex' } };
    return response(authentication);
  }
  if (path === wire.list) {
    const conversation = { conversationId: 'chat', assistantId: 'assistant',
      mode: wire.session, createdBy: 'me', createdAt: '2026-11-05T00:00:00Z' } as const;
    const list = { rows: [conversation] };
    return response(list);
  }
  if (heldFeed)
    return heldFeed;
  const feed = { rows: feedRows, position, generation: 2, computerState: wire.ready } as const;
  return response(feed);
}
function createSocket(): SocketLike
{
  const socket: SocketLike = { readyState: 1, onopen: null, onmessage: null,
    onclose: null, onerror: null, send: vi.fn(), close: vi.fn() };
  sockets.push(socket);
  return socket;
}
function send(frame: ServerMessage): void
{
  const options = { data: JSON.stringify(frame) };
  const activeSocket = sockets.at(-1);
  activeSocket?.onmessage?.(new MessageEvent('message', options));
}
function row(type: string, data: ChatRow['data'] = { turnId: 'turn' }): ChatRow
{
  position += 1;
  return { id: `row-${position}`, position, type, data, time: '2026-11-05T00:00:00Z' };
}
function event(type: string, data?: ChatRow['data']): void
{
  const saved = row(type, data);
  const frame: ServerMessage = { version: 1, topic: 'conversation', conversationId: 'chat', type: wire.event,
    position, generation: 2, row: saved };
  send(frame);
}
async function setup(): Promise<void>
{
  history.replaceState({}, '', '/workspace?conversation=chat');
  sockets = [];
  feedRows = [];
  position = 0;
  status = 200;
  posts = 0;
  heldFeed = undefined;
  authenticated = true;
  heldAuthentication = undefined;
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(fetchFixture);
  const warnMock = vi.spyOn(console, 'warn');
  warnMock.mockImplementation(ignoreWarning);
  const socketProvider = { provide: SOCKET_FACTORY, useValue: createSocket };
  const configuration = { providers: [ChatSessionStore, socketProvider] };
  TestBed.configureTestingModule(configuration);
  chat = TestBed.inject(ChatSessionStore);
  service = TestBed.inject(WebSocketStore);
  await chat.load();
  const activeSocket = sockets.at(-1);
  activeSocket?.onopen?.(new Event('open'));
  TestBed.tick();
  const ready: ServerMessage = { version: 1, topic: 'conversation', conversationId: 'chat', type: wire.ready,
    position, generation: 2 };
  send(ready);
  event('agent.turn_started');
}
function ignoreWarning(): void
{
  // Keep expected invalid-frame warnings out of the test output.
}
beforeEach(setup);

const localFixtureKey = 'private-reply-test-preference';
const sessionFixtureKey = 'private-reply-test-pending';
function removeFixtureStorage(): void
{
  localStorage.removeItem(localFixtureKey);
  sessionStorage.removeItem(sessionFixtureKey);
}
afterEach(removeFixtureStorage);

function storedEntries(storage: Storage): Map<string, string | null>
{
  const entries = new Map<string, string | null>();
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key !== null) {
      entries.set(key, storage.getItem(key));
    }
  }
  return entries;
}

function deliverOnce(): void
{
  localStorage.setItem(localFixtureKey, 'compact');
  sessionStorage.setItem(sessionFixtureKey, 'pending-action');
  // Preserve unrelated settings while checking that private output writes nothing to storage.
  const localBefore = storedEntries(localStorage);
  const sessionBefore = storedEntries(sessionStorage);
  const received = vi.fn();
  const subscription = service.received.subscribe(received);
  send(reply);
  assert.deepEqual(chat.privateReply(), reply);
  assert.notDeepInclude(service.messages(), reply);
  assert.notDeepEqual(service.lastMessage(), reply);
  assert.lengthOf(received.mock.calls, 0);
  assert.notInclude(JSON.stringify(chat.rows()), 'Synthetic reply');
  assert.notInclude(JSON.stringify(chat.conversations()), 'Synthetic reply');
  assert.notInclude(chat.announcement(), 'Synthetic reply');
  assert.deepEqual(storedEntries(localStorage), localBefore);
  assert.deepEqual(storedEntries(sessionStorage), sessionBefore);
  send(duplicateReply);
  assert.deepEqual(chat.privateReply(), reply);
  assert.deepEqual(storedEntries(localStorage), localBefore);
  assert.deepEqual(storedEntries(sessionStorage), sessionBefore);
  subscription.unsubscribe();
}
it('delivers once outside history, rows, titles, announcements and browser storage', deliverOnce);

function refuseFrame(change: (typeof invalidFrames)[number]): void
{
  const changedReply = { ...reply, ...change };
  send(changedReply);
  assert.isNull(chat.privateReply());
}
const invalidFrames = [{ conversationId: 'other' }, { turnId: 'other' }, { generation: 0 },
  { data: { text: 'Synthetic reply', turnId: 'other' } }, { position: 9 },
  { inputGeneration: '' }, { threadId: '' }];
it.each(invalidFrames)('refuses invalid or unrelated frames %j', refuseFrame);

function preserveForOtherClearance(change: (typeof otherClearances)[number]): void
{
  send(reply);
  const changedClearance = { ...clearance, ...change };
  send(changedClearance);
  assert.deepEqual(chat.privateReply(), reply);
  send(clearance);
  assert.isNull(chat.privateReply());
  send(reply);
  assert.isNull(chat.privateReply());
}
const otherClearances = [{ conversationId: 'other' }, { turnId: 'other' }, { threadId: 'other' },
  { generation: 2 }, { inputGeneration: 'other' }];
it.each(otherClearances)(
  'clears only the exact identity, independent of projection generation %j',
  preserveForOtherClearance);

function clearanceBeforeReply(): void
{
  send(clearance);
  send(reply);
  assert.isNull(chat.privateReply());
}
it('cannot restore text after clearance arrives first', clearanceBeforeReply);

function preserveForOrdinaryEvent(type: string): void
{
  send(reply);
  event(type);
  assert.deepEqual(chat.privateReply(), reply);
}
it.each(['message.posted', 'file.uploaded', 'memory.corrected', 'agent.output_lost',
  'agent.turn_completed'])('retains a live reply after %s', preserveForOrdinaryEvent);

function outputLostBeforeReply(): void
{
  event('agent.output_lost');
  send(reply);
  assert.deepEqual(chat.privateReply(), reply);
  send(clearance);
  event('agent.output_lost');
  send(reply);
  assert.isNull(chat.privateReply());
}
it('output loss neither suppresses live delivery nor restores cleared text', outputLostBeforeReply);

function clearForTerminal(type: string): void
{
  send(reply);
  event(type);
  assert.isNull(chat.privateReply());
  send(reply);
  assert.isNull(chat.privateReply());
}
it.each(['agent.turn_stop_requested', 'agent.turn_failed', 'conversation.closed'])(
  'clears and refuses late delivery after %s', clearForTerminal);

async function clearOnLifecycle(action: string): Promise<void>
{
  send(reply);
  const stale = sockets.at(-1)?.onmessage;
  if (action === wire.stop)
    await chat.stop();
  if (action === wire.disconnect)
    service.disconnect();
  if (action === wire.replacement)
    service.connect();
  if (action === wire.loss || action === wire.access) {
    const code = action === wire.access ? 1008 : 1013;
    const closeOptions = { code };
    const activeSocket = sockets.at(-1);
    activeSocket?.onclose?.(new CloseEvent('close', closeOptions));
  }
  if (action === wire.navigation)
    chat.newSession();
  if (action === wire.destroy)
    chat.ngOnDestroy();
  if (action === wire.resync) {
    const resync: ServerMessage = { version: 1, topic: 'conversation', conversationId: 'chat', type: wire.resync,
      position, generation: 3 };
    send(resync);
  }
  assert.isNull(chat.privateReply());
  const options = { data: JSON.stringify(reply) };
  stale?.(new MessageEvent('message', options));
  assert.isNull(chat.privateReply());
}
it.each([wire.stop, wire.disconnect, wire.replacement, wire.loss, wire.access, wire.navigation, wire.destroy, wire.resync])(
  'clears synchronously on %s and ignores late frames', clearOnLifecycle);

async function clearsBeforeStopReceipt()
{
  const held = deferredReply();
  let stoppedTurn: string | undefined;
  function holdStop(input: RequestInfo | URL, options?: RequestInit)
  {
    if (options?.method !== 'POST')
      return fetchFixture(input, options);
    posts += 1;
    const path = input instanceof Request ? input.url : String(input);
    if (typeof options.body !== 'string')
      throw new Error('Missing stop body');
    const command = readWorkspacePost(path, options.body);
    if (!('stopTurnId' in command))
      throw new Error('Missing stop command');
    stoppedTurn = command.stopTurnId;
    return held.promise;
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(holdStop);
  event('message.posted', { authorId: 'me', text: 'Ask privately' });
  const active = chat.active();
  if (!active)
    throw new Error('Missing active message');
  const turnId = active.id;
  event('agent.turn_started', { turnId });
  const currentReply = { ...reply, turnId, data: { ...reply.data, turnId } };
  send(currentReply);
  assert.deepEqual(chat.privateReply(), currentReply);

  const stopping = chat.stop();
  assert.isNull(chat.privateReply());
  assert.strictEqual(posts, 1);
  assert.strictEqual(stoppedTurn, turnId);
  send(currentReply);
  assert.isNull(chat.privateReply());

  held.release(appendedChatResponse(position + 1));
  await stopping;
  event('agent.turn_stop_requested', { turnId });
  send(currentReply);
  assert.isNull(chat.privateReply());
  assert.strictEqual(posts, 1);
}

it('clears the live reply before the original stop is confirmed', clearsBeforeStopReceipt);

async function refusedRead(code: number): Promise<void>
{
  send(reply);
  status = code;
  await chat.refresh();
  assert.isNull(chat.privateReply());
  send(reply);
  assert.isNull(chat.privateReply());
}
it.each([401, 403])('clears after a refused HTTP read (%i)', refusedRead);

function completionBeforeReply(): void
{
  event('agent.turn_completed');
  send(reply);
  assert.isNull(chat.privateReply());
}
it('refuses a first reply after completion', completionBeforeReply);

async function reconnectDoesNotReplay(): Promise<void>
{
  send(reply);
  service.connect();
  const activeSocket = sockets.at(-1);
  activeSocket?.onopen?.(new Event('open'));
  TestBed.tick();
  event('agent.turn_started');
  send(reply);
  assert.isNull(chat.privateReply());
  assert.strictEqual(posts, 0);
  await chat.select('chat');
  assert.isNull(chat.privateReply());
}
it('does not revive old turns from catch-up after reconnect or reload', reconnectDoesNotReplay);

function newTurn(): void
{
  send(reply);
  event('agent.turn_started', nextTurn);
  assert.isNull(chat.privateReply());
  send(reply);
  assert.isNull(chat.privateReply());
  send(nextReply);
  assert.strictEqual(chat.privateReply()?.turnId, 'next');
}
it('replaces the previous turn without accepting its late reply', newTurn);

function excludeShared(): void
{
  const conversations = [{ conversationId: 'chat', mode: wire.session,
    assistantId: 'team-assistant', assistantKind: wire.team, payingGroupId: wire.team,
    createdBy: 'me', createdAt: '2026-11-05T00:00:00Z' }];
  chat.sessions.showSessions(conversations);
  send(reply);
  assert.isNull(chat.privateReply());
}
it('excludes shared assistant sessions', excludeShared);

async function lateReadCannotRestore(): Promise<void>
{
  send(reply);
  let finish!: (response: Response) => void;
  function hold(resolve: (response: Response) => void): void
  {
    finish = resolve;
  }
  heldFeed = new Promise(hold);
  const refreshing = chat.refresh();
  send(clearance);
  const data = { rows: [row('agent.turn_started')], position, generation: 2,
    computerState: wire.ready };
  finish(new Response(JSON.stringify(data)));
  await refreshing;
  send(reply);
  assert.isNull(chat.privateReply());
}
it('late HTTP history cannot restore a cleared reply', lateReadCannotRestore);

async function projectionReplacement(): Promise<void>
{
  send(reply);
  const data = { rows: [], position: 0, generation: 3, computerState: wire.ready };
  heldFeed = Promise.resolve(new Response(JSON.stringify(data)));
  await chat.refresh();
  assert.isNull(chat.privateReply());
  send(reply);
  assert.isNull(chat.privateReply());
}
it('a replacement HTTP projection clears a reply', projectionReplacement);

function directSession(): void
{
  const conversations = [{ conversationId: 'chat', mode: wire.direct,
    participantIds: ['me', 'colleague'], createdBy: 'me', createdAt: '2026-11-05T00:00:00Z' }];
  chat.sessions.showSessions(conversations);
  send(reply);
  assert.isNull(chat.privateReply());
}
it('excludes direct sessions', directSession);

async function uploadRetainsReply(): Promise<void>
{
  send(reply);
  const openMock = vi.spyOn(XMLHttpRequest.prototype, 'open');
  openMock.mockImplementation(ignoreRequest);
  const setRequestHeaderMock = vi.spyOn(XMLHttpRequest.prototype, 'setRequestHeader');
  setRequestHeaderMock.mockImplementation(ignoreRequest);
  const sendMock = vi.spyOn(XMLHttpRequest.prototype, 'send');
  sendMock.mockImplementation(completeUpload);
  const connections = sockets.length;
  await chat.upload(new File(['fixture'], 'fixture.txt'));
  assert.strictEqual(chat.uploadBatch.pendingDelivery(), 'file');
  assert.lengthOf(sockets, connections);
  assert.deepEqual(chat.privateReply(), reply);
}
it('uploading retains the reply and the current socket', uploadRetainsReply);

function ignoreRequest(): void
{
  // Keep this browser-state check away from the network.
}
function completeUpload(this: XMLHttpRequest): void
{
  const savedStatus = { value: 201 };
  const file = savedFileReceipt('file', 1);
  const savedBody = { value: JSON.stringify(file) };
  Object.defineProperty(this, 'status', savedStatus);
  Object.defineProperty(this, 'responseText', savedBody);
  this.onload?.(new ProgressEvent('load'));
}

async function historyReplacesTurn(): Promise<void>
{
  send(reply);
  feedRows = [row('agent.turn_started', nextTurn)];
  await chat.refresh();
  assert.isNull(chat.privateReply());
  const next = { ...reply, turnId: 'next', data: { turnId: 'next', text: 'Next fixture' } };
  send(next);
  assert.isNull(chat.privateReply());
}
it('a replacement turn in HTTP history clears text without enabling delivery', historyReplacesTurn);

async function returningSignedOut(): Promise<void>
{
  send(reply);
  assert.deepEqual(chat.privateReply(), reply);
  authenticated = false;
  window.dispatchEvent(new Event('focus'));
  function cleared(): void
  {
    assert.isNull(chat.privateReply());
    assert.strictEqual(service.isConnected(), false);
  }
  await vi.waitFor(cleared);
  event('agent.turn_started', nextTurn);
  send(nextReply);
  assert.isNull(chat.privateReply());
}
it('clears private output when a returning tab finds its session has ended', returningSignedOut);

async function checkBeforePrivateDelivery(): Promise<void>
{
  let finish!: (response: Response) => void;
  function hold(resolve: (response: Response) => void): void
  {
    finish = resolve;
  }
  heldAuthentication = new Promise(hold);
  window.dispatchEvent(new Event('focus'));
  send(reply);
  assert.isNull(chat.privateReply());
  const signedOut = { authenticated: false, user: null };
  finish(new Response(JSON.stringify(signedOut)));
  function disconnected(): void
  {
    assert.strictEqual(service.isConnected(), false);
  }
  await vi.waitFor(disconnected);
  send(reply);
  assert.isNull(chat.privateReply());
}
it('blocks private frames while a returning tab checks its session', checkBeforePrivateDelivery);

async function clearanceDuringSessionCheck(): Promise<void>
{
  send(reply);
  let finish!: (response: Response) => void;
  function hold(resolve: (response: Response) => void): void
  {
    finish = resolve;
  }
  heldAuthentication = new Promise(hold);
  window.dispatchEvent(new Event('focus'));
  try {
    send(clearance);
    assert.isNull(chat.privateReply());
    send(reply);
    assert.isNull(chat.privateReply());
  } finally {
    const signedIn = { authenticated: true, user: { name: 'Alex' } };
    finish(new Response(JSON.stringify(signedIn)));
  }
  await heldAuthentication;
}
it('honours private clearance while the returning tab checks its session',
  clearanceDuringSessionCheck);

function startDuringCatchUp(): void
{
  service.connect();
  const activeSocket = sockets.at(-1);
  activeSocket?.onopen?.(new Event('open'));
  TestBed.tick();
  event('agent.turn_started', nextTurn);
  const ready: ServerMessage = { version: 1, topic: 'conversation', conversationId: 'chat', type: wire.ready,
    position, generation: 2 };
  send(ready);
  send(nextReply);
  assert.isNull(chat.privateReply());
  assert.strictEqual(posts, 0);
}
it('never enables a turn start received during subscription catch-up', startDuringCatchUp);
