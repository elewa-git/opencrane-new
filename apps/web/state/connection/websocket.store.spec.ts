import { assert } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  PAGE_LOCATION,
  RANDOM_SOURCE,
  SOCKET_FACTORY,
  SOCKET_OPEN,
  type PageLocation,
  type SocketLike,
} from './socket-factory';
import { WebSocketStore } from './websocket.store';
import type { SocketMessage } from './websocket.types';

// A fake socket the tests drive by hand: no real connection is opened, and
// every open, message and close is triggered explicitly.
class FakeSocket implements SocketLike
{
  readyState = 0; // CONNECTING
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: SocketMessage) => void) | null = null;
  readonly sent: string[] = [];
  readonly url: string;

  constructor(url: string)
  {
    this.url = url;
  }

  send(data: string): void
  {
    this.sent.push(data);
  }

  close(): void
  {
    this.readyState = 3; // CLOSED
    this.onclose?.(new CloseEvent('close'));
  }

  // Test-only helpers; not part of the SocketLike contract.
  triggerOpen(): void
  {
    this.readyState = SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }

  triggerMessage(data: SocketMessage['data']): void
  {
    this.onmessage?.(new MessageEvent('message', { data }));
  }

  triggerClose(code = 1000): void
  {
    this.readyState = 3;
    this.onclose?.(new CloseEvent('close', { code }));
  }
}

// A real socket delivers `close` on a later turn, not inside `close()`.
// FakeSocket fires it at once, which hides bugs that need the delay; this
// one holds the event back until `deliverPendingClose()`.
class AsyncCloseFakeSocket extends FakeSocket
{
  private pendingClose: (() => void) | undefined;

  override close(): void
  {
    this.readyState = 2; // CLOSING
    this.pendingClose = this.finishClose.bind(this);
  }

  private finishClose(): void
  {
    this.readyState = 3; // CLOSED
    this.onclose?.(new CloseEvent('close'));
  }

  deliverPendingClose(): void
  {
    const close = this.pendingClose;
    this.pendingClose = undefined;
    close?.();
  }
}

let sockets: FakeSocket[];

function halfway(): number
{
  return 0.5;
}

function quarterDelay(): number
{
  return 0.25;
}

function setup(
  random: () => number = halfway,
  socketCtor: new (url: string) => FakeSocket = FakeSocket,
  pageLocation: PageLocation = { protocol: 'http:', host: 'example.test:4200' },
): WebSocketStore
{
  sockets = [];
  function createSocket(url: string): SocketLike
  {
    const socket = new socketCtor(url);
    sockets.push(socket);
    return socket;
  }

  TestBed.configureTestingModule({
    providers: [
      { provide: SOCKET_FACTORY, useValue: createSocket },
      { provide: RANDOM_SOURCE, useValue: random },
      { provide: PAGE_LOCATION, useValue: pageLocation },
    ],
  });
  return TestBed.inject(WebSocketStore);
}

function restoreTimers()
{
  vi.useRealTimers();
}

afterEach(restoreTimers);

function connects()
{
  const service = setup();
  assert.strictEqual(service.state(), 'idle');

  service.connect('/ws');
  assert.strictEqual(service.state(), 'connecting');
  assert.lengthOf(sockets, 1);
  assert.strictEqual(service.isConnected(), false);

  sockets[0]?.triggerOpen();
  assert.strictEqual(service.state(), 'open');
  assert.strictEqual(service.isConnected(), true);
}

it('starts idle, then moves to connecting and open', connects);

// Send independent wire examples through the socket before checking the store.
const hello = 'hello';
const greeting = { type: hello, text: 'hi' } as const;
const expectedGreeting = '{"type":"hello","text":"hi"}';
const serverError = 'error';
const validationReply = 'eventValidationResult';
const unrecognisedEvent = 'unknown type';
const invalidFrame = 'not-a-real-type';
const conversationReady = 'ready';
const postedMessage = 'message.posted';
const conversationEvent = 'event';

const messages = [
  ['hello echo', { type: greeting.type, text: 'hi', echoedAt: '2026-09-30T10:00:00.000Z' }],
  ['error', { type: serverError, message: 'nope' }],
  ['event validation result', { type: validationReply, valid: false, reason: unrecognisedEvent }],
] as const;

function receivesMessage(_name: string, message: typeof messages[number][1])
{
  const service = setup();
  service.connect('/ws');
  sockets[0]?.triggerOpen();

  sockets[0]?.triggerMessage(JSON.stringify(message));

  assert.deepEqual(service.lastMessage(), message);
  assert.deepEqual(service.messages(), [message]);
}

it.each(messages)('parses the %s message into lastMessage and the message history',
  receivesMessage);

const pages = [
  ['http:', 'example.test:4200', 'ws://example.test:4200/ws'],
  ['https:', 'example.test', 'wss://example.test/ws'],
] as const;

function usesPageHost(protocol: string, host: string, expected: string)
{
  const service = setup(undefined, undefined, { protocol, host });

  service.connect();

  assert.strictEqual(sockets[0]?.url, expected);
}

it.each(pages)('connects to /ws on the page host when given no address (%s page)', usesPageHost);

function ignoresUnexpectedTypes()
{
  const service = setup();
  service.connect('/ws');
  sockets[0]?.triggerOpen();

  function sendUnexpectedType()
  {
    sockets[0]?.triggerMessage(JSON.stringify({ type: invalidFrame }));
  }
  assert.doesNotThrow(sendUnexpectedType);
  assert.isUndefined(service.lastMessage());
}

it('ignores a message that matches none of the known schemas, without throwing',
  ignoresUnexpectedTypes);

function ignoresInvalidJson()
{
  const service = setup();
  service.connect('/ws');
  sockets[0]?.triggerOpen();

  function sendInvalidJson()
  {
    sockets[0]?.triggerMessage('{not json');
  }
  assert.doesNotThrow(sendInvalidJson);
  assert.isUndefined(service.lastMessage());
}

it('ignores a message that is not valid JSON, without throwing', ignoresInvalidJson);

function discardsInvalidConversationRows()
{
  const service = setup();
  service.connect('/ws');
  const socket = sockets[0];
  if (!socket)
    throw new Error('Expected a socket');
  socket.triggerOpen();
  const ready = {
    type: conversationReady, version: 1, topic: 'conversation', conversationId: 'direct',
    generation: 1, position: 10,
  } as const;
  const received = vi.fn();
  const subscription = service.received.subscribe(received);
  socket.triggerMessage(JSON.stringify(ready));
  const row = {
    type: postedMessage, id: 'message', time: '2026-09-30T10:00:00.000Z',
    position: 11, data: { text: 3 },
  } as const;
  const event = { ...ready, type: conversationEvent, position: 11, row } as const;
  socket.triggerMessage(JSON.stringify(event));
  socket.triggerMessage('{not json');
  assert.deepEqual(service.lastMessage(), ready);
  assert.deepEqual(service.messages(), [ready]);
  assert.lengthOf(received.mock.calls, 1);
  assert.strictEqual(service.isConnected(), true);
  const valid = { ...event, row: { ...row, data: { text: 'Hello' } } };
  const text = JSON.stringify(valid);
  const binary = new TextEncoder().encode(text);
  socket.triggerMessage(new Blob([text]));
  socket.triggerMessage(binary.buffer);
  assert.lengthOf(received.mock.calls, 1);
  assert.deepEqual(service.messages(), [ready]);
  socket.triggerMessage(text);
  const delivery = expect(received);
  delivery.toHaveBeenLastCalledWith(valid);
  assert.deepEqual(service.messages(), [ready, valid]);
  subscription.unsubscribe();
}

it('drops malformed rows and keeps delivering valid conversation updates',
  discardsInvalidConversationRows);

function staysDisconnected()
{
  vi.useFakeTimers();
  const service = setup();
  service.connect('/ws');
  sockets[0]?.triggerOpen();

  service.disconnect();
  assert.strictEqual(service.state(), 'closed');

  vi.advanceTimersByTime(60_000);
  assert.lengthOf(sockets, 1);
}

it('does not reconnect after an explicit disconnect', staysDisconnected);

function endsOnPolicyClose()
{
  vi.useFakeTimers();
  const service = setup();
  const accessLost = vi.fn();
  service.accessLost.subscribe(accessLost);
  service.connect('/ws');
  sockets[0]?.triggerOpen();

  sockets[0]?.triggerClose(1008);

  assert.lengthOf(accessLost.mock.calls, 1);
  assert.strictEqual(service.state(), 'closed');
  vi.advanceTimersByTime(60_000);
  assert.lengthOf(sockets, 1);
}

it('reports a bare policy close and never reconnects', endsOnPolicyClose);

function maximumRandomValue(): number
{
  return 1;
}

function reconnectsWithoutAccessLoss(code: number): void
{
  vi.useFakeTimers();
  const service = setup(maximumRandomValue);
  const accessLost = vi.fn();
  service.accessLost.subscribe(accessLost);
  service.connect('/ws');
  sockets[0]?.triggerOpen();

  sockets[0]?.triggerClose(code);

  assert.strictEqual(service.state(), 'reconnecting');
  vi.advanceTimersByTime(499);
  assert.lengthOf(sockets, 1);
  vi.advanceTimersByTime(1);
  assert.lengthOf(sockets, 2);
  assert.lengthOf(accessLost.mock.calls, 0);
  assert.deepEqual(sockets[1]?.sent, []);
}

it.each([1011, 1013])(
  'reconnects after close %i without reporting access loss', reconnectsWithoutAccessLoss);

function resetsBackoff()
{
  vi.useFakeTimers();
  const service = setup(maximumRandomValue);
  service.connect('/ws');
  sockets[0]?.triggerOpen();
  sockets[0]?.triggerClose();

  vi.advanceTimersByTime(500);
  assert.lengthOf(sockets, 2);
  sockets[1]?.triggerOpen();
  assert.strictEqual(service.state(), 'open');

  sockets[1]?.triggerClose();
  vi.advanceTimersByTime(499);
  assert.lengthOf(sockets, 2);
  vi.advanceTimersByTime(1);
  assert.lengthOf(sockets, 3); // back to the first attempt's delay, not a doubled one
}

it('resets the backoff once a reconnect succeeds', resetsBackoff);

function spreadsRetries()
{
  vi.useFakeTimers();
  // random() = 0.25 on a 500ms cap waits 125ms; using the cap would wait 500ms.
  const service = setup(quarterDelay);
  service.connect('/ws');
  sockets[0]?.triggerOpen();
  sockets[0]?.triggerClose();

  vi.advanceTimersByTime(124);
  assert.lengthOf(sockets, 1);
  vi.advanceTimersByTime(1);
  assert.lengthOf(sockets, 2);
}

it('jitters the delay within the cap, instead of always waiting the full cap', spreadsRetries);

function capsRetryDelay()
{
  vi.useFakeTimers();
  const service = setup(maximumRandomValue);
  service.connect('/ws');
  sockets[0]?.triggerOpen();

  // The wait doubles each time, then holds at 30s (twice, to show a ceiling).
  const expectedCapsMs = [500, 1000, 2000, 4000, 8000, 16000, 30_000, 30_000];
  for (const [attempt, capMs] of expectedCapsMs.entries()) {
    sockets[attempt]?.triggerClose();
    assert.strictEqual(service.state(), 'reconnecting');
    vi.advanceTimersByTime(capMs - 1);
    assert.lengthOf(sockets, attempt + 1);
    vi.advanceTimersByTime(1);
    assert.lengthOf(sockets, attempt + 2);
  }
}

it('stops the wait from growing past a 30 second ceiling', capsRetryDelay);

function sendsOnlyWhileOpen()
{
  const service = setup();
  service.connect('/ws');

  assert.strictEqual(service.send(greeting), false);

  sockets[0]?.triggerOpen();
  assert.strictEqual(service.send(greeting), true);
  assert.deepEqual(sockets[0]?.sent, [expectedGreeting]);
}

it('send() only delivers a message while the socket is open', sendsOnlyWhileOpen);

// The three duplicate-socket cases a real browser hit: connect() again
// while open, while a reconnect is pending, and right after disconnect().
function reconnecting()
{
  function replacesSocket()
  {
    const service = setup();
    service.connect('/ws');
    sockets[0]?.triggerOpen();

    service.connect('/ws');

    assert.lengthOf(sockets, 2);
    assert.strictEqual(sockets[0]?.readyState, 3); // the old socket was actually closed
    assert.strictEqual(service.state(), 'connecting');

    sockets[1]?.triggerOpen();
    assert.strictEqual(service.send(greeting), true);
    assert.deepEqual(sockets[0]?.sent, []); // nothing was ever sent on the stale socket
  }

  it('closes the open socket and leaves exactly the new one in charge',
    replacesSocket);

  function cancelsOldRetry()
  {
    vi.useFakeTimers();
    const service = setup(maximumRandomValue);
    service.connect('/ws');
    sockets[0]?.triggerOpen();
    sockets[0]?.triggerClose();
    assert.strictEqual(service.state(), 'reconnecting');

    service.connect('/ws');

    // The scheduled reconnect must not fire a third socket later.
    vi.advanceTimersByTime(60_000);
    assert.lengthOf(sockets, 2);
    assert.strictEqual(service.state(), 'connecting');
  }

  it('cancels a pending reconnect instead of leaving it to open a third socket',
    cancelsOldRetry);

  function ignoresLateClose()
  {
    vi.useFakeTimers();
    const service = setup(halfway, AsyncCloseFakeSocket);
    service.connect('/ws');
    const first = sockets[0];
    if (!(first instanceof AsyncCloseFakeSocket))
      throw new Error('expected an async-close socket');
    first.triggerOpen();

    service.disconnect();
    assert.strictEqual(service.state(), 'closed');

    service.connect('/ws');
    const second = sockets[1];
    if (!(second instanceof AsyncCloseFakeSocket))
      throw new Error('expected an async-close socket');
    second.triggerOpen();
    assert.strictEqual(service.state(), 'open');

    // The first socket's close event finally arrives.
    first.deliverPendingClose();

    assert.strictEqual(service.state(), 'open'); // unchanged by the stale event
    assert.lengthOf(sockets, 2); // no reconnect was scheduled off it
    assert.strictEqual(service.send(greeting), true);
    assert.deepEqual(second.sent, [expectedGreeting]);
  }

  it('ignores a disconnected socket whose close event arrives late, after connect() already moved on',
    ignoresLateClose);
}

describe('connect() while a socket already exists', reconnecting);
