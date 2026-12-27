/** @file Check how the private gateway drains work and closes failed responses. */
import nodeAssert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Server } from 'node:net';

import { assert, it, onTestFinished, vi } from 'vitest';

import type { PrepareNight } from '@opencrane/memory-preparation/types';

import { identities } from '../../../infra/dev-stack/test/key-check.ts';
import { startCommands } from '../src/commands/listener.ts';
import { startPrivateHttp, startPrivateHttps } from '../src/private-http.ts';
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

/** Run all four signed routes without a writer, an issuer or account credentials on the listener. */
async function commandOperations()
{
  const childPath = '/child-start';
  const calls: string[] = [];

  /** Record the owner of every command to catch a request sent to the wrong handler. */
  function record(name: string)
  {
    function receive(_request: IncomingMessage, response: ServerResponse)
    {
      calls.push(name);
      response.end('{}');
      return Promise.resolve();
    }

    return receive;
  }

  /** The child handler owns its path check and allows the listener to reject all other requests. */
  function childStart(request: IncomingMessage, response: ServerResponse)
  {
    if (request.url !== childPath)
      return Promise.resolve(false);
    calls.push(childPath);
    response.end('{}');
    return Promise.resolve(true);
  }

  const budget = record('/budgets');
  const verifyProvider = record('/providers/verify');
  const personalPlan = record('/personal-plan');
  const routes = { budget, verifyProvider, personalPlan, childStart };
  const listener = await startCommands(routes, 0);
  try
  {
    const expected = ['/budgets', '/providers/verify', '/personal-plan', childPath];
    const submit = { method: 'POST' };
    for (const path of expected)
    {
      const result = await fetch(listener.url + path, submit);
      assert.equal(result.status, 200);
      assert.equal(result.headers.get('content-type'), 'application/json');
      assert.equal(await result.text(), '{}');
    }
    const wrongMethod = await fetch(listener.url + '/budgets');
    assert.equal(wrongMethod.status, 404);
    const denied = await fetch(listener.url + '/authorize/mcp/fixture/installed', submit);
    assert.equal(denied.status, 404);
    assert.deepEqual(calls, expected);
  }
  finally
  {
    await listener.close();
  }
}

it('routes signed commands with only the four operations from their owners', commandOperations);

/** Record the actual listen addresses independently of the URLs shown to other services. */
async function privateLoopback()
{
  const { gateway } = await identities();
  const sockets: { listen(port: number, address: string): Server } = Server.prototype;
  const calls = vi.spyOn(sockets, 'listen');
  function unused()
  {
    return Promise.resolve();
  }

  try
  {
    const command = await startPrivateHttp(0, unused);
    onTestFinished(command.close);
    const keys = await startPrivateHttps(0, unused, gateway);
    onTestFinished(keys.close);
    const loopback = '127.0.0.1';
    const expected: [number, string][] = [[0, loopback], [0, loopback]];
    assert.deepEqual(calls.mock.calls, expected);
    assert.equal(new URL(command.url).hostname, loopback);
    assert.equal(new URL(keys.url).hostname, loopback);
  }
  finally
  {
    calls.mockRestore();
  }
}

it('binds the existing command and key check listeners only to loopback', privateLoopback);
