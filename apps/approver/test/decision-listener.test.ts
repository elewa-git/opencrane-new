/** @file Verify the loopback listener, conflicting ports and shutdown during a request. */
import { once } from 'node:events';
import { request, Server } from 'node:http';
import { assert, expect, it, onTestFinished, vi } from 'vitest';
import { BudgetActor } from '@opencrane/budgets-actor';
import type { DecisionServiceIdentity } from '@opencrane/models-decisions-contracts';
import type { DecisionConversationReader } from '@opencrane/models-decisions-conversation';
import { privateChatHistory } from '@opencrane/models-requests-fixture/admission';

import { startDecision } from '../src/main.ts';

type SignEgress = NonNullable<DecisionServiceIdentity['egress']>['egress'];

/** Keep the first listener serving the silo when a second process tries to bind the same port. */
async function refusesOccupiedPort()
{
  const { store, binding } = privateChatHistory();
  const actor = new BudgetActor(store, binding.silo);
  await actor.start();
  const conversationHistory = vi.fn<DecisionConversationReader>();
  const identity = { issuer: 'test', jwks: { keys: [] }, conversationHistory };
  const settings = { actor, identity, binding };
  const first = await startDecision(settings);
  onTestFinished(first.close);
  const port = Number(new URL(first.url).port);
  const occupied = { ...settings, port };
  const other = startDecision(occupied);
  await expect(other).rejects.toMatchObject({ code: 'EADDRINUSE' });

  const keys = await fetch(first.url + '/jwks.json');
  expect(keys.status).toBe(200);
  expect(await keys.text()).toBe('{"keys":[]}');
  expect(conversationHistory).not.toHaveBeenCalled();
}

it('refuses a second bind without displacing the first listener', refusesOccupiedPort);

/** Check the real socket without starting the gateway or using a provider. */
async function closePrivateListener()
{
  const { store, binding } = privateChatHistory();
  /** Restore the socket and permission spies after closing the listener. */
  function restoreSpies(): void
  {
    vi.restoreAllMocks();
  }
  onTestFinished(restoreSpies);
  const actor = new BudgetActor(store, binding.silo);
  await actor.start();
  const conversationHistory = vi.fn<DecisionConversationReader>();
  const sign = vi.fn<SignEgress>();
  const egress = { egress: sign };
  const identity = { issuer: 'test', jwks: { keys: [] }, conversationHistory, egress };
  const listen = vi.spyOn(Server.prototype, 'listen');
  const settings = { actor, identity, binding };
  const listener = await startDecision(settings);
  onTestFinished(listener.close);
  expect(listen).toHaveBeenCalledExactlyOnceWith(0, '127.0.0.1');
  const address = new URL(listener.url);
  expect(address.hostname).toBe('127.0.0.1');
  expect(Number(address.port)).toBeGreaterThan(0);

  // This route waits for the destination in the body before signing a pass.
  const headers = { expect: '100-continue', 'content-length': '1' };
  const options = { method: 'POST', headers };
  const pending = request(listener.url + '/egress/capability', options);
  const interruption = Promise.withResolvers<Error>();
  pending.once('error', interruption.resolve);
  /** Release the client if an assertion fails before the listener is closed. */
  function discardRequest(): void
  {
    pending.destroy();
  }
  onTestFinished(discardRequest);
  pending.flushHeaders();
  await once(pending, 'continue');

  await listener.close();
  expect(await interruption.promise).toMatchObject({ code: 'ECONNRESET' });
  await listener.close();
  assert.isEmpty(sign.mock.calls);
  expect(conversationHistory).not.toHaveBeenCalled();
}

it('binds a private port and closes an unfinished request on shutdown', closePrivateListener);

/** Keep private Memory requests off the service that approves agent calls. */
async function refusesNightlyWork()
{
  const { store, binding } = privateChatHistory();
  const actor = new BudgetActor(store, binding.silo);
  await actor.start();
  const conversationHistory = vi.fn<DecisionConversationReader>();
  const identity = { issuer: 'test', jwks: { keys: [] }, conversationHistory };
  const settings = { actor, identity, binding };
  const listener = await startDecision(settings);
  onTestFinished(listener.close);
  const request = { method: 'POST', body: '{"scopeId":"scope","nightId":"night"}' };
  const response = await fetch(listener.url + '/maintenance/prepare', request);
  assert.equal(response.status, 404);
  assert.isEmpty(conversationHistory.mock.calls);
}

it('refuses nightly Memory preparation on the Approver port', refusesNightlyWork);
