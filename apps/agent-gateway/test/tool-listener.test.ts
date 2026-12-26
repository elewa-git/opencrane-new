/** @file Keep permit consumption on a private socket owned by Agent Gateway. */
import { rejects } from 'node:assert/strict';

import { assert, it, onTestFinished } from 'vitest';

import { BudgetActor } from '@opencrane/models/budget-actor';
import { privateChatHistory } from '@opencrane/models/testing/admission';

import { startToolListener } from '../src/tool-listener.ts';

const temporaryPort = 0;

async function privateToolListener()
{
  const { store, binding } = privateChatHistory();
  const actor = new BudgetActor(store, binding.silo);
  await actor.start();
  const listener = await startToolListener(actor, temporaryPort);
  onTestFinished(listener.close);
  const address = new URL(listener.url);
  assert.equal(address.hostname, '127.0.0.1');
  assert.isAbove(Number(address.port), 0);
  assert.notProperty(listener.permits, 'handle');
  assert.notProperty(listener.permits, 'close');

  const request = { method: 'POST', body: '{}' };
  const dispatch = await fetch(listener.url + '/dispatch/mcp/fixture/installed', request);
  assert.equal(dispatch.status, 403);
  assert.equal(dispatch.headers.get('x-opencrane-decision'), 'refused');
  assert.equal(await dispatch.text(), '{}');

  const authorise = await fetch(listener.url + '/authorize/mcp/fixture/installed', request);
  assert.equal(authorise.status, 404);
  const keys = await fetch(listener.url + '/jwks.json');
  assert.equal(keys.status, 404);
  await listener.close();
  await listener.close();
}

it('consumes permits without exposing permission checks to that socket', privateToolListener);

async function configuredToolPort()
{
  const { store, binding } = privateChatHistory();
  const actor = new BudgetActor(store, binding.silo);
  await actor.start();
  const initial = await startToolListener(actor, temporaryPort);
  onTestFinished(initial.close);
  const address = new URL(initial.url);
  const port = Number(address.port);

  async function bindOccupiedPort()
  {
    const unexpected = await startToolListener(actor, port);
    await unexpected.close();
  }

  const inUse = { code: 'EADDRINUSE' };
  await rejects(bindOccupiedPort, inUse);
  await initial.close();
  const restarted = await startToolListener(actor, port);
  onTestFinished(restarted.close);
  assert.equal(restarted.url, initial.url);
  const response = await fetch(restarted.url + '/jwks.json');
  assert.equal(response.status, 404);
}

it('requires its assigned loopback port and releases it for the next leader', configuredToolPort);
