/** @file Prove the private launcher binds only to loopback and releases a relay on shutdown. */

import { strict as assert } from 'node:assert';
import { connect, type Socket } from 'node:net';

import { it } from 'vitest';

import { createRelayListener } from '../../src/gateway/relay-listener.ts';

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
