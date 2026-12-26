/** @file Check how the private gateway drains work and closes failed responses. */
import nodeAssert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { assert, it } from 'vitest';

import type { PrepareNight } from '@opencrane/memory-preparation/types';

import { startPrivateHttp } from '../src/private-http.ts';
import { startMaintenance } from '../src/maintenance-listener.ts';

const prepared = 'prepared';
const requestTimeoutMs = 3_000;

/** A second shutdown request must wait for the same accepted work. */
async function drainsAcceptedNight()
{
  const accepted = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  async function prepare(scope: string, night: string): ReturnType<PrepareNight>
  {
    assert.equal(scope, 'team');
    assert.equal(night, 'night');
    accepted.resolve();
    await finish.promise;
    return { outcome: prepared };
  }

  const listener = await startMaintenance(prepare, 0);
  try
  {
    const method = 'POST';
    const body = JSON.stringify({ scopeId: 'team', nightId: 'night' });
    const request = { method, body };
    const wrong = await fetch(listener.url + '/providers/verify', request);
    assert.equal(wrong.status, 404);
    await wrong.body?.cancel();
    const result = fetch(listener.url + '/maintenance/prepare', request);
    await accepted.promise;
    const stopped = listener.close();
    assert.strictEqual(listener.close(), stopped);
    finish.resolve();
    const response = await result;
    assert.equal(response.status, 200);
    const reply = await response.text();
    assert.equal(reply, '{}');
    await stopped;
  }
  finally
  {
    finish.resolve();
    await listener.close();
  }
}

it('drains accepted nightly work without accepting service commands', drainsAcceptedNight);

/** An uncaught handler failure must finish the request without leaking the private cause. */
async function failedCommand()
{
  function fail(): Promise<void>
  {
    return Promise.reject(new Error('private provider diagnostic'));
  }

  const listener = await startPrivateHttp(0, fail);
  try
  {
    const signal = AbortSignal.timeout(requestTimeoutMs);
    const response = await fetch(listener.url, { signal });
    assert.equal(response.status, 503);
    const message = await response.text();
    assert.equal(message, '');
  }
  finally
  {
    await listener.close();
  }
}

/** A response that has already started must never be completed with a false success. */
async function partialReply()
{
  const received = Promise.withResolvers<void>();
  async function interrupt(_request: IncomingMessage, response: ServerResponse): Promise<void>
  {
    response.write('partial');
    await received.promise;
    throw new Error('private writer diagnostic');
  }

  const listener = await startPrivateHttp(0, interrupt);
  try
  {
    const signal = AbortSignal.timeout(requestTimeoutMs);
    const response = await fetch(listener.url, { signal });
    const result = response.text();
    received.resolve();
    await nodeAssert.rejects(result, TypeError);
    assert.isFalse(signal.aborted);
  }
  finally
  {
    received.resolve();
    await listener.close();
  }
}

it('returns an empty service failure when the handler rejects', failedCommand);
it('interrupts a partial reply and drains after the handler rejects', partialReply);
