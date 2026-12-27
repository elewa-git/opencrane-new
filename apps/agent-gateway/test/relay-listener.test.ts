/** @file Prove the private launcher binds only to loopback and releases a relay on shutdown. */

import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { getEventListeners } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect, Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it, onTestFinished, vi } from 'vitest';

import { history } from '@opencrane/event-store/event-history';
import { natsFixture } from '@opencrane/nats-broker-fixture';

import { createRelayListener, startRelays } from '../src/relay-listener.ts';

const ConnectionFailure = { Refused: 'ECONNREFUSED' } as const;

async function localRelay()
{
  const accepted = Promise.withResolvers<string | undefined>();

  function accept(socket: Socket)
  {
    accepted.resolve(socket.localAddress);
    socket.end();
  }

  const listener = createRelayListener(accept);
  let port: number;
  try
  {
    const destination = await listener.open();
    const [host, portText] = destination.split(':');
    assert.equal(host, '127.0.0.1');
    port = Number(portText);
    assert.ok(port > 0);
    const client = connect(port, host);
    const closed = Promise.withResolvers<void>();
    function disconnected()
    {
      closed.resolve();
    }
    client.once('close', disconnected);
    client.once('error', closed.reject);
    await closed.promise;
    assert.equal(await accepted.promise, host);
  }
  finally
  {
    listener.close();
  }

  const retry = connect(port, '127.0.0.1');
  const connected = Promise.withResolvers<void>();
  retry.once('connect', connected.resolve);
  retry.once('error', connected.reject);
  try
  {
    await assert.rejects(connected.promise, { code: ConnectionFailure.Refused });
  }
  finally
  {
    retry.destroy();
  }
}

it('hands local connections to the relay and stops accepting them on close', localRelay);

const ExpectedClosure = {
  Cancelled: 'unavailable',
  BindFailure: 'failed',
} as const;
const silo = 'test';
const fixtureTimeoutMs = 60_000;
const permitLifetimeMs = 60_000;
const cancellation = 'abort';

/** Keep the private receipt directory and event stream local to one relay owner. */
async function relayFixture()
{
  const nats = await natsFixture();
  const directory = await mkdtemp(join(tmpdir(), 'gateway-relay-'));
  const path = join(directory, 'egress');
  const controller = new AbortController();
  const signal = controller.signal;
  const refused = vi.fn<() => void>();

  /** Register a local permit without ever connecting to the requested destination. */
  function request()
  {
    const expiresAt = Date.now() + permitLifetimeMs;
    return { host: 'registry.npmjs.org', port: 443, permitId: randomUUID(), expiresAt };
  }

  /** No other Gateway operation in this fixture should track the process signal. */
  function listenerCount()
  {
    const listeners = getEventListeners(signal, cancellation);
    return listeners.length;
  }

  /** Use the installed listener with a fresh cancellation signal and private receipt store. */
  function start()
  {
    return startRelays(nats.store, silo, directory, refused, signal);
  }

  /** Release the receipt directory after the last close has been recorded. */
  async function clean()
  {
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
  onTestFinished(clean);
  return { nats, controller, refused, start, request, listenerCount, path };
}

/** Stop new permits on cancellation and save the open relay's final receipt during shutdown. */
async function cancelActiveRelays()
{
  const test = await relayFixture();
  const relays = await test.start();
  const request = test.request();
  try
  {
    assert.equal(test.listenerCount(), 1);
    const address = await relays.registry.register(request);
    assert.match(address, /^127\.0\.0\.1:\d+$/u);
    test.controller.abort();
    assert.equal(test.listenerCount(), 0);
    const replacement = test.request();
    await assert.rejects(relays.registry.register(replacement), /egress_registration_refused/u);
  }
  finally
  {
    relays.stopWatching();
    await relays.close();
  }
  const rows = await history(test.nats.store, `egress-${request.permitId}`, silo);
  assert.equal(rows.length, 1);
  const saved = expect(rows[0]?.event.data);
  const relay = { reason: ExpectedClosure.Cancelled, bytesSent: 0, bytesReceived: 0 };
  saved.toMatchObject({ relay });
  assert.equal(test.refused.mock.calls.length, 0);
}
it('closes active relays and saves one receipt after cancellation', cancelActiveRelays,
  fixtureTimeoutMs);

/** Detach from the signal before the lease owner drains receipts on a normal stop. */
async function detachBeforeClose()
{
  const test = await relayFixture();
  await mkdir(test.path, { mode: 0o700 });
  await writeFile(join(test.path, 'invalid'), 'unreadable');
  const relays = await test.start();
  try
  {
    assert.equal(test.refused.mock.calls.length, 1);
    assert.equal(test.listenerCount(), 1);
    relays.stopWatching();
    assert.equal(test.listenerCount(), 0);
  }
  finally
  {
    await relays.close();
  }
  const late = test.request();
  await assert.rejects(relays.registry.register(late), /egress_registration_refused/u);
}
it('reports refused receipts and detaches the cancellation listener before close',
  detachBeforeClose, fixtureTimeoutMs);

/** A failed recovery must not leave a listener attached to the process signal. */
async function refusesInvalidDirectory()
{
  const test = await relayFixture();
  await writeFile(test.path, 'occupied');
  await assert.rejects(test.start(), /egress_directory_refused/u);
  assert.equal(test.listenerCount(), 0);
}
it('refuses an unusable receipt directory before watching the signal',
  refusesInvalidDirectory, fixtureTimeoutMs);

/** Keep a failed bind distinct from cancellation and release the permit once. */
async function refuseUnavailablePort()
{
  const test = await relayFixture();
  const relays = await test.start();
  const request = test.request();
  const listener = vi.spyOn(Server.prototype, 'listen');

  /** Fail the next local bind without taking another process's port. */
  function failBind(): never
  {
    throw new Error('Port unavailable');
  }

  try
  {
    listener.mockImplementationOnce(failBind);
    await assert.rejects(relays.registry.register(request), /egress_registration_refused/u);
    assert.equal(listener.mock.calls.length, 1);
    test.controller.abort();
  }
  finally
  {
    listener.mockRestore();
    relays.stopWatching();
    await relays.close();
  }
  const rows = await history(test.nats.store, `egress-${request.permitId}`, silo);
  assert.equal(rows.length, 1);
  const saved = expect(rows[0]?.event.data);
  const relay = { reason: ExpectedClosure.BindFailure, bytesSent: 0, bytesReceived: 0 };
  saved.toMatchObject({ relay });
}
it('records failure to open one port before cancellation', refuseUnavailablePort, fixtureTimeoutMs);

/** Reject new permits even if recovery finished after the process was asked to stop. */
async function assertStoppedAtStartup(test: Awaited<ReturnType<typeof relayFixture>>)
{
  const relays = await test.start();
  try
  {
    assert.equal(test.controller.signal.aborted, true);
    const request = test.request();
    await assert.rejects(relays.registry.register(request), /egress_registration_refused/u);
    assert.equal(test.listenerCount(), 0);
  }
  finally
  {
    relays.stopWatching();
    await relays.close();
  }
}

/** A stop requested by the lease owner before recovery must already apply to the registry. */
async function cancelledBeforeRecovery()
{
  const test = await relayFixture();
  test.controller.abort();
  await assertStoppedAtStartup(test);
  assert.equal(test.refused.mock.calls.length, 0);
}
it('refuses permits when cancelled before receipt recovery', cancelledBeforeRecovery,
  fixtureTimeoutMs);

/** Cancel during the actual receipt scan to catch an abort lost between startup and listening. */
async function cancelledDuringRecovery()
{
  const test = await relayFixture();
  await mkdir(test.path, { mode: 0o700 });
  await writeFile(join(test.path, 'invalid'), 'unreadable');

  /** Deliver the stop while the retained receipt is being checked. */
  function cancelOnRefusal()
  {
    test.controller.abort();
  }

  test.refused.mockImplementationOnce(cancelOnRefusal);
  await assertStoppedAtStartup(test);
  assert.equal(test.refused.mock.calls.length, 1);
}
it('refuses permits when cancelled during receipt recovery', cancelledDuringRecovery,
  fixtureTimeoutMs);
