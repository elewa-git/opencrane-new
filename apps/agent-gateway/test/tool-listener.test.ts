/** @file Keep permit consumption on a private socket owned by Agent Gateway. */
import { rejects } from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { assert, it, onTestFinished } from 'vitest';

import { BudgetActor } from '@opencrane/models/budget-actor';
import { toolDispatchServices } from '@opencrane/models/mcp-dispatch';
import { privateChatHistory } from '@opencrane/models/testing/admission';

import { startToolListener } from '../src/tool-listener.ts';

const temporaryPort = 0;

function toolWriterAccess()
{
  const { store, binding } = privateChatHistory();
  const actor = new BudgetActor(store, binding.silo);
  const services = toolDispatchServices(actor);
  const exposed = Reflect.ownKeys(services);
  assert.sameMembers(exposed, ['store', 'silo', 'admitDispatch']);
  assert.strictEqual(services.store, store);
  assert.equal(services.silo, binding.silo);
  assert.equal(typeof services.admitDispatch, 'function');
  assert.notProperty(services, 'state');
  assert.notProperty(services, 'configure');
  assert.notProperty(services, 'beginCall');
  assert.notProperty(services, 'settleRecorded');
}

it('exposes only the silo event log and the tool spending check', toolWriterAccess);

async function privateToolListener()
{
  const { store, binding } = privateChatHistory();
  const actor = new BudgetActor(store, binding.silo);
  await actor.start();
  const services = toolDispatchServices(actor);
  const listener = await startToolListener(services, temporaryPort);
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

/** Only the configured generation may see the pass, even when the receiver redirects. */
async function refusesPreparationRedirect()
{
  const preparationPath = '/mcp/memory/server/prepare';
  const paths: string[] = [];
  const observed: string[] = [];

  /** Use a temporary redirect so following it would resend the original POST and credential. */
  function redirect(request: IncomingMessage, response: ServerResponse)
  {
    paths.push(String(request.url));
    const credential = request.headers['x-memory-context'];
    if (typeof credential === 'string')
      observed.push(credential);
    request.resume();
    if (request.url === preparationPath)
    {
      response.setHeader('Location', '/replacement');
      response.writeHead(307);
    }
    else
      response.writeHead(403);
    response.end();
  }

  const receiver = createServer(redirect);

  /** Close the temporary listener even when a redirect unexpectedly succeeds. */
  async function stopReceiver()
  {
    await receiver[Symbol.asyncDispose]();
  }

  /** Keep the test focused on the request after the leader check. */
  function requireLeader()
  {
    return Promise.resolve();
  }

  onTestFinished(stopReceiver);
  receiver.listen(temporaryPort, '127.0.0.1');
  await once(receiver, 'listening');
  const address = receiver.address();
  if (!address || typeof address === 'string')
    throw new Error('The Memory fixture needs a TCP listener');
  const route = {
    serverId: 'memory', connectionId: 'server', generation: 'original',
    upstream: `127.0.0.1:${address.port}`,
  };
  const { store, binding } = privateChatHistory();
  const actor = new BudgetActor(store, binding.silo);
  await actor.start();
  const options = { routes: [route], requireLeader };
  const listener = await startToolListener(actor, temporaryPort, options);
  onTestFinished(listener.close);
  const bound = listener.permits.preparationRoute();
  route.generation = 'replacement';
  route.upstream = '127.0.0.1:1';
  assert.equal(bound.generation, 'original');
  assert.equal(listener.permits.preparationRoute().generation, 'replacement');
  await rejects(bound.send('recall', '{}', 'test-only'), TypeError);
  assert.deepEqual(paths, [preparationPath]);
  assert.deepEqual(observed, ['test-only']);
}

it('keeps the signed preparation on its original route and refuses redirects',
  refusesPreparationRedirect);
