/** @file Check shutdown order when a private service fails to release its resources. */
import assert from 'node:assert/strict';

import { it } from 'vitest';

import { closeServices } from '../src/shutdown.ts';

/** Finish the gateway and drain the installer before reporting an egress failure. */
async function drainsAfterFailure()
{
  const failure = new Error('Egress failed');
  const calls: number[] = [];

  function egress()
  {
    calls.push(1);
    throw failure;
  }

  async function gateway()
  {
    await Promise.resolve();
    calls.push(2);
  }

  function installer()
  {
    calls.push(3);
  }

  const closing = closeServices([egress, gateway, installer]);
  await assert.rejects(closing, failure);
  assert.deepEqual(calls, [1, 2, 3]);
}

/** Keep both causes if the socket and the poller fail during the same shutdown. */
async function keepsBothFailures()
{
  const socketFailure = new Error('Socket failed');
  const workerFailure = new Error('Worker failed');

  function socket()
  {
    return Promise.reject(socketFailure);
  }

  function worker()
  {
    return Promise.reject(workerFailure);
  }

  function checksCauses(cause: Error)
  {
    assert(cause instanceof AggregateError);
    assert.deepEqual(cause.errors, [socketFailure, workerFailure]);
    return true;
  }

  await assert.rejects(closeServices([socket, worker]), checksCauses);
}

it('drains all services in order after a failure', drainsAfterFailure);
it('reports all shutdown failures in service order', keepsBothFailures);
