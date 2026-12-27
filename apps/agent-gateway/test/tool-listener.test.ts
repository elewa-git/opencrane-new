/** @file Keep permit consumption on a private socket owned by Agent Gateway. */
import { rejects } from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { assert, it, onTestFinished } from 'vitest';

import { BudgetActor } from '@opencrane/models/budget-actor';
import { EgressRelayRegistry } from '@opencrane/models/egress-relay';
import { toolDispatchServices } from '@opencrane/models/mcp-dispatch';
import type { McpDispatchOptions } from '@opencrane/models/mcp-dispatch.types';
import { privateChatHistory } from '@opencrane/models/testing/admission';

import { installedApproverSettings } from '../../../infra/dev-stack/private-gateway.ts';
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


/** Make any use of the private broker or an unrelated service fail during permission checks. */
function unexpectedAccess(): never
{
  throw new Error('Access outside personal account preparation');
}

/** Keep the installed listener and its real permit issuer in the permission test. */
async function permissionSettings(options: McpDispatchOptions)
{
  const { store, binding } = privateChatHistory();
  const actor = new BudgetActor(store, binding.silo);
  await actor.start();
  const services = toolDispatchServices(actor);
  const listener = await startToolListener(services, temporaryPort, options);
  onTestFinished(listener.close);
  const identity = { issuer: 'test', jwks: { keys: [] }, conversationHistory: unexpectedAccess };
  const relay = { createListener: unexpectedAccess };
  const egress = new EgressRelayRegistry(unexpectedAccess, relay);
  const approval = {
    actor, identity, binding, port: temporaryPort, providers: undefined, egress,
    privateOperation: unexpectedAccess,
  };
  const settings = installedApproverSettings(approval, listener);
  const fields = [
    'actor', 'identity', 'binding', 'port', 'providers', 'egress', 'permits', 'personalPreparation',
  ];
  assert.sameMembers(Reflect.ownKeys(settings), fields);
  assert.strictEqual(settings.permits, listener.permits);
  assert.notProperty(settings.permits, 'receive');
  return settings.personalPreparation;
}

/** Make accidental spreads of the credential broker detectable even without a real database. */
function privateCredentials()
{
  function loadConfiguration(serverId: string)
  {
    return Promise.resolve({ serverId });
  }

  const extra = { readAccessMaterial: unexpectedAccess };
  return {
    get db(): never
    {
      return unexpectedAccess();
    },
    get custody(): never
    {
      return unexpectedAccess();
    },
    loadConfiguration: Object.assign(loadConfiguration, extra),
  };
}

/** Observe the same account and server identifiers through both allowed operations. */
async function limitedPreparation()
{
  const server = 'example-server';
  const member = 'example-member';
  const calls: string[][] = [];

  function preparePersonalOAuth(userId: string, serverId: string)
  {
    calls.push([userId, serverId]);
    return Promise.resolve();
  }

  const credentials = privateCredentials();
  const extra = { readAccessMaterial: unexpectedAccess };
  Object.assign(preparePersonalOAuth, extra);
  const credentialDispatch = Object.assign(credentials, { preparePersonalOAuth });
  const options = { routes: [], credentialDispatch, requireLeader: unexpectedAccess };
  const readPreparation = await permissionSettings(options);
  const preparation = readPreparation();
  if (!preparation?.preparePersonalOAuth)
    throw new Error('Gateway did not provide personal account preparation');

  const operations = ['loadConfiguration', 'preparePersonalOAuth'];
  assert.sameMembers(Reflect.ownKeys(preparation), operations);
  assert.notStrictEqual(preparation.loadConfiguration, credentials.loadConfiguration);
  assert.notStrictEqual(preparation.preparePersonalOAuth, preparePersonalOAuth);
  assert.notProperty(preparation.loadConfiguration, 'readAccessMaterial');
  assert.notProperty(preparation.preparePersonalOAuth, 'readAccessMaterial');
  await preparation.preparePersonalOAuth(member, server);
  assert.deepEqual(calls, [[member, server]]);
  const metadata = await preparation.loadConfiguration(server);
  assert.deepEqual(metadata, { serverId: server });
}

it('supplies only public sign-in metadata and scoped renewal to Approver', limitedPreparation);

async function optionalPreparation()
{
  const options: McpDispatchOptions = { routes: [], requireLeader: unexpectedAccess };
  const readPreparation = await permissionSettings(options);
  assert.isUndefined(readPreparation());
  options.credentialDispatch = privateCredentials();
  const preparation = readPreparation();
  if (!preparation)
    throw new Error('Gateway lost the metadata reader');
  assert.deepEqual(Reflect.ownKeys(preparation), ['loadConfiguration']);
  const server = 'example-server';
  assert.deepEqual(await preparation.loadConfiguration(server), { serverId: server });
  assert.notStrictEqual(preparation, readPreparation());
  delete options.credentialDispatch;
  assert.isUndefined(readPreparation());
}

it('keeps renewal optional and cannot invent a missing credential service', optionalPreparation);
