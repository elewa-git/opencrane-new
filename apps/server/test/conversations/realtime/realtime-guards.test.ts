/** @file Check that the member feed withholds directory rows once its permission expires. */

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, it, vi } from 'vitest';
import { WebSocket } from 'ws';

import type { SessionData } from '@opencrane/auth-sessions';
import { loadAuthConfig } from '@opencrane/auth/config';
import type { Binding } from '@opencrane/authz/client';
import { EventStore } from '@opencrane/event-store/jetstream';
import { createLogger } from '@opencrane/observability';
import { realtimeMessageSchema } from '@opencrane/protocol-people-updates';
import type { RealtimeMessage } from '@opencrane/protocol-people-updates/types';

import { memberSubscription } from '../../../src/realtime/realtime.ts';
import type { RealtimeOptions } from '../../../src/realtime/realtime.types.ts';
import { TEST_OIDC_ENV } from '../../support/process/process.ts';
import { AccessRole, ActorId } from '../examples.ts';

/** Control the duration of the authority check separately from the feed read. */
function membershipCheck()
{
  return vi.fn<() => Promise<void>>();
}
const readActiveMember = vi.hoisted(membershipCheck);

/** Preserve real access failures and replace only the active membership read. */
async function peopleModule(
  importOriginal: () => Promise<typeof import('@opencrane/people-access/member-authority')>,
)
{
  const people = await importOriginal();
  return { ...people, readActiveMember };
}
vi.mock('@opencrane/people-access/member-authority', peopleModule);

const config = loadAuthConfig({ ...TEST_OIDC_ENV, OIDC_EXPECTED_ORG_ID: 'org-acme' });
const leaseMs = 1500;
const readMs = 200;
const recheckMs = 1400;
const unavailable = 1013;
const changed = 'member';
const joined = 'joined';

/** Record validated frames without starting a TCP listener or connecting to a browser. */
function testSocket()
{
  const socket = vi.mockObject(WebSocket.prototype);
  const events = new EventEmitter();
  const messages: RealtimeMessage[] = [];
  let closeCode: number | undefined;

  /** Expose the same state transition to the handler and to its close listener. */
  function state()
  {
    return closeCode === undefined ? WebSocket.OPEN : WebSocket.CLOSED;
  }
  const properties = {
    OPEN: { value: WebSocket.OPEN },
    readyState: { get: state },
    bufferedAmount: { value: 0 },
    once: { value: events.once.bind(events) },
  };
  Object.defineProperties(socket, properties);

  /** Reject an invalid wire message before checking whether a row was disclosed. */
  function record(frame: string | number | object)
  {
    if (typeof frame !== 'string')
      throw new Error('Expected a text frame');
    messages.push(realtimeMessageSchema.parse(JSON.parse(frame)));
  }
  /** Notify the real subscription that its listener and timer can be released. */
  function close(code?: number)
  {
    closeCode = code;
    events.emit('close');
  }
  /** Read the close code after the simulated clock advances. */
  function code()
  {
    return closeCode;
  }
  const sendFrame = vi.spyOn(socket, 'send');
  const endSession = vi.spyOn(socket, 'close');
  sendFrame.mockImplementation(record);
  endSession.mockImplementation(close);
  return { socket, code, messages };
}

/** Restore the actual clock and isolate the next membership check. */
function restore()
{
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  readActiveMember.mockReset();
}
afterEach(restore);

/** Keep sign-in valid while the short delivery lease expires. */
function testSession(): SessionData
{
  const authTime = Math.floor(Date.now() / 1000);
  return { sub: 'oidc-alice', orgId: 'org-acme', roles: [AccessRole.Owner],
    authTime, exp: authTime + 60 };
}

/** Provide an idle projection with a caller-selected read delay. */
function testOptions(read: RealtimeOptions['feed']['read']): RealtimeOptions
{
  const feed = { memberId, generation: initialPosition, head: initialPosition,
    listen, read, close: closeFeed };
  const store = vi.mockObject(EventStore.prototype);
  const binding: Binding = { silo: 'test', apiUrl: 'https://iam.invalid', storeId: 'store',
    authorizationModelId: 'model' };
  return { store, feed, binding };
}

/** Resolve the signed-in member without querying a database. */
function memberId()
{
  return Promise.resolve(ActorId.Alice);
}

/** Begin at the first generation and position of an empty directory. */
function initialPosition()
{
  return Promise.resolve(0);
}

/** Return a disposer for the idle member feed. */
function listen()
{
  return noAction;
}

/** A test feed owns no persistent handles. */
function closeFeed()
{
  return Promise.resolve();
}

/** Delay a read or check on the same simulated clock as the watchdog. */
function wait(milliseconds: number)
{
  const elapsed = Promise.withResolvers<void>();
  setTimeout(elapsed.resolve, milliseconds);
  return elapsed.promise;
}

/** Suppress periodic polls so only the checks under test run. */
function intervalHandle()
{
  return { unref: noAction };
}

/** The simulated timer and subscription have no external resources to release. */
function noAction()
{
  // Deliberately idle.
}

/** Exercise the watchdog when the authority service never answers. */
async function closesWhenAuthorityCheckStaysPending()
{
  vi.useFakeTimers();
  vi.stubGlobal('setInterval', intervalHandle);
  const pending = Promise.withResolvers<void>();
  readActiveMember.mockReturnValue(pending.promise);
  const client = testSocket();
  const logger = createLogger('realtime-guard-test');
  const subscribe = memberSubscription(client.socket, testSession(), config, logger,
    testOptions(emptyRead));

  void subscribe(0);
  await vi.advanceTimersByTimeAsync(leaseMs);
  assert.equal(client.code(), unavailable);
  assert.deepEqual(client.messages, []);
}

/** No member row should be necessary for a timed-out initial check. */
function emptyRead(): ReturnType<RealtimeOptions['feed']['read']>
{
  return Promise.resolve([]);
}

it('closes the members socket when its authority check stays pending',
  closesWhenAuthorityCheckStaysPending);

/** Use most of the lease on the second check and the remainder on the projection read. */
async function withholdsContentAfterTheDeliveryLeaseExpires()
{
  vi.useFakeTimers();
  vi.stubGlobal('setInterval', intervalHandle);
  let checkCount = 0;
  const drainCheck = Promise.withResolvers<void>();
  /** Signal the start of the recheck before consuming simulated time. */
  async function checkAccess()
  {
    checkCount++;
    if (checkCount === 2) {
      drainCheck.resolve();
      await wait(recheckMs);
    }
  }
  readActiveMember.mockImplementation(checkAccess);
  const client = testSocket();
  const logger = createLogger('realtime-guard-test');
  const subscribe = memberSubscription(client.socket, testSession(), config, logger,
    testOptions(delayedMemberRead));

  await subscribe(0);
  await drainCheck.promise;
  await vi.advanceTimersByTimeAsync(recheckMs);
  await vi.advanceTimersByTimeAsync(readMs);

  for (const message of client.messages)
    assert.notEqual(message.type, changed);
  assert.equal(client.code(), undefined);
}

/** Return a real directory row after the current lease has expired. */
async function delayedMemberRead(): ReturnType<RealtimeOptions['feed']['read']>
{
  await wait(readMs);
  return [{ position: 1, member: { memberId: ActorId.Bob, email: 'bob@example.test',
    displayName: 'Bob', role: AccessRole.Member, status: joined } }];
}

it('does not send a member row after the delivery lease expires',
  withholdsContentAfterTheDeliveryLeaseExpires);
