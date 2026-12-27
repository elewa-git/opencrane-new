import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { OpenFgaClient } from '@openfga/sdk';
import { Server } from 'node:net';
import { once } from 'node:events';
import { chmod, copyFile, readFile, readdir, stat, writeFile, rename, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { requireEgressTurn } from '@opencrane/models-decisions-egress/egress-turn';
import { EgressRecheckFailure } from '@opencrane/isolation-network-relay';
import { recoverEgressReceipt } from '@opencrane/isolation-network-relay/receipt';
import { egressObservationId } from '@opencrane/events-egress/observations';
import { parseEventByType } from '@opencrane/events/parse';
import { startEgress } from '@opencrane/isolation-network-relay/recovery';
import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';
import { egressPolicySubject } from '@opencrane/events-egress/domains';
import { z } from 'zod';
import { decodeJwt } from 'jose';
import { verifyEgressCapability } from '@opencrane/auth-tokens';
import { failingPublishStore } from '@opencrane/nats-broker-fixture';
import { history } from '@opencrane/event-store/event-history';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { BudgetActor } from '@opencrane/budgets-actor';
import { fixture } from '@opencrane/models-runtime-fixture';
import { egressFixture, testRelayHost } from '@opencrane/models-egress-fixture';
import { clientHello } from '@opencrane/models-egress-fixture/hello';

const webPassFields = { value: z.string() };
const webPassSchema = z.object(webPassFields);

const destination = { host: 'registry.npmjs.org', port: 443 };
async function setup(policy: 'absent' | 'allowed' | 'blocked' | 'empty' = 'absent', team = false,
  executionMode?: 'restricted' | 'memory_free') {
  const facts = await fixture(2000, 20000, false, 'gpt-6-luna', team,
    'manual', 'sales', executionMode);
  // Allow the test services to drain before removing their temporary data.
  onTestFinished(facts.close.bind(facts), 30_000);
  await facts.stopDispatch();
  // Stop job polling too, so its database and retry timers cannot outlive egress shutdown.
  await facts.runtime.stop();
  const subject = egressPolicySubject('test');
  if (policy !== 'absent') {
    let domains: string[] = [];
    if (policy === 'allowed') {
      domains = [destination.host];
    }
    if (policy === 'blocked') {
      domains = ['example.com'];
    }
    const saved = serverEvent({ silo: 'test', subject, commandId: randomUUID(), type: 'egress.domains_set',
      data: { domains, expectedSequence: 0, changedBy: 'alice' },
      principal: { kind: 'human', id: 'alice' } });
    expect((await facts.nats.store.append({ event: saved, expectedSequence: 0 })).status)
      .toBe('appended');
  }
  const siloPosition = await facts.nats.store.head(subject);
  const production = { actor: facts.actor, identity: { ...facts.identity, egress: facts.tokens }, binding: facts.binding };
  const gateway = await egressFixture(true, true, { production });
  const expires = Date.now() + 60_000;
  const claims = { silo: 'test', requester: 'alice', assistant: 'assistant', computer: 'computer',
    generation: 1, conversation: 'conversation', thread: 'thread', turn: 'turn',
    operationId: 'operation', operationKind: 'npm-install', operationDigest: '0'.repeat(64),
    ...destination, channel: 'command' as const, siloPosition,
    turnExpiresAt: expires, grantExpiresAt: expires };
  async function token(patch = {}) {
    const input = { ...claims, ...patch };
    return (await facts.tokens.egress(input)).value;
  }
  async function tunnel(bearer: string) {
    return gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello());
  }
  return { facts, gateway, claims, token, tunnel };
}

async function admitsOnce() {
  const test = await setup();
  const bearer = await test.token();
  expect(await test.tunnel(bearer)).toBe(200);
  expect(await test.tunnel(bearer)).toBe(403);
  expect(test.gateway.connected()).toBe(1);
  expect(test.facts.actor.state.dispatches).toHaveLength(1);
  expect(test.facts.actor.state.reservations).toHaveLength(0);
  const id = decodeJwt(bearer).jti!;
  const saved = await history(test.facts.nats.store, `decision-${id}`, 'test');
  expect(saved).toHaveLength(1);
  expect(saved[0]!.event.data).toMatchObject({ route: 'egress', outcome: 'allow', permitId: id });
  expect(test.gateway.received()).toEqual(clientHello());
}

it('admits one recorded zero-cost connection through the production decision route', admitsOnce);

/** Check the reason and original failure that end a previously admitted connection. */
async function preservesRecheckCause()
{
  const test = await setup();
  const registered = vi.spyOn(test.gateway.registry, 'register');
  onTestFinished(registered.mockRestore.bind(registered));
  const bearer = await test.token();
  expect(await test.tunnel(bearer)).toBe(200);
  const recheck = registered.mock.calls[0]?.[0].recheck;
  if (!recheck)
    throw new Error('Missing live access check');

  const store = test.facts.nats.store;
  const head = store.head.bind(store);
  const changed = new Error('Authority changed');
  const unavailable = new Error('Event store unavailable');
  const lookalike = { message: changed.message };
  for (const failure of [changed, unavailable, lookalike])
  {
    const turnPosition = vi.fn<typeof head>();
    turnPosition.mockRejectedValue(failure);
    /** Fail only when checking the turn, after the short access deadline has started. */
    function readPosition(...args: Parameters<typeof head>)
    {
      if (args[0] === 'conversation-conversation')
        return turnPosition(...args);
      return head(...args);
    }

    const position = vi.spyOn(store, 'head').mockImplementation(readPosition);
    try
    {
      await recheck();
      throw new Error('An incomplete check left the connection open');
    }
    catch (error)
    {
      if (!(error instanceof EgressRecheckFailure))
        throw error;

      expect(turnPosition).toHaveBeenCalledOnce();
      expect(Object.keys(error)).not.toContain('cause');
      if (failure === changed)
      {
        expect(error.reason).toBe('revoked');
        if (!(error.cause instanceof Error))
          throw error;
        expect(error.cause.message).toBe('Egress refused');
        expect(error.cause.cause).toBe(changed);
      }
      else
      {
        expect(error.reason).toBe('unavailable');
        expect(error.cause).toBe(failure);
      }
    }
    finally
    {
      position.mockRestore();
    }
  }
}

it('distinguishes a changed turn from a failed relay check without losing the cause',
  preservesRecheckCause);

async function refusesExcludedDomain() {
  const test = await setup('blocked');
  const bearer = await test.token();
  expect(await test.tunnel(bearer)).toBe(403);
  const id = decodeJwt(bearer).jti!;
  const saved = await history(test.facts.nats.store, `decision-${id}`, 'test');
  expect(saved[0]!.event.data).toMatchObject({ outcome: 'deny', reason: 'domain_not_allowed' });
  expect(test.gateway.connected()).toBe(0);
}
it('refuses a domain excluded by the organisation list', refusesExcludedDomain);

async function allowsListedDomain(policy: 'allowed' | 'empty') {
  const test = await setup(policy);
  expect(await test.tunnel(await test.token())).toBe(200);
}
it.each(['allowed', 'empty'] as const)(
  'allows a domain with an %s organisation list and no person or assistant grants', allowsListedDomain);

async function refusesChangedCapabilities() {
  const test = await setup();
  const cases = [
    { computer: 'other' }, { generation: 2 }, { silo: 'other' },
    { channel: 'desktop', leaseExpiresAt: Date.now() + 60_000 },
    { port: 8443 }, { host: 'github.com' }, { turn: 'ended' },
    { conversation: 'other' }, { thread: 'other' }, { requester: 'other' },
    { siloPosition: 1 },
  ];
  for (const patch of cases) {
    expect(await test.tunnel(await test.token(patch))).toBe(403);
  }
  for (const [audience, ttl] of [['computer-egress', 61], ['computer-egress', -1],
    ['decision-service', 60], ['agentgateway', 60]] as const) {
    const claims = { ...test.claims, jti: randomUUID(), typ: 'computer-egress',
      turnExpiresAt: Date.now() + 120_000, grantExpiresAt: Date.now() + 120_000 };
    const bearer = await test.facts.sign(claims, audience, ttl);
    expect(await test.tunnel(bearer)).not.toBe(200);
  }
  expect(test.gateway.connected()).toBe(0);
  expect(test.facts.actor.state.dispatches).toHaveLength(0);
}
it('refuses substituted bindings, wrong audiences and invalid lifetimes', refusesChangedCapabilities);

async function checksSigningBounds() {
  const test = await setup();
  for (const limit of ['turnExpiresAt', 'grantExpiresAt', 'leaseExpiresAt']) {
    const expiresAt = Date.now() + 20_000;
    const bearer = await test.token({ [limit]: expiresAt });
    const claims = decodeJwt(bearer);
    expect(claims.exp! * 1000).toBeLessThanOrEqual(expiresAt);
    expect(claims.exp! - claims.iat!).toBeLessThanOrEqual(60);
    await expect(verifyEgressCapability(test.facts.tokens, bearer, 'desktop')).rejects.toThrow();
    await expect(test.facts.tokens.verify(bearer, 'agentgateway')).rejects.toThrow();
    await expect(test.token({ [limit]: claims.iat! * 1000 - 1 })).rejects.toThrow();
  }
}
it('bounds signed passes by every deadline and separates channels', checksSigningBounds);

async function refusesSavedRemoval(change: string) {
  const test = await setup();
  const bearer = await test.token();
  if (change === 'member') {
    await test.facts.append('member-alice', 'member.removed',
      { memberId: 'alice', removedBy: 'alice' });
  } else if (change === 'assistant') {
    await test.facts.append('assistant-assistant', 'assistant.settings_changed',
      { assistantId: 'assistant', active: false, changedBy: 'alice', changedFields: ['active'] });
  } else {
    await test.facts.append('computer-assistant', 'computer.turn_closed', {
      assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
      turnId: 'turn', requesterId: 'alice', task: 'chat_turn', status: 'completed' });
  }
  expect(await test.tunnel(bearer)).toBe(403);
  expect(test.gateway.connected()).toBe(0);
}
it.each(['member', 'assistant', 'turn'])('refuses a saved %s removal with IAM lagging',
  refusesSavedRemoval);

async function racesOnePermit() {
  const test = await setup();
  const bearer = await test.token();
  const responses = await Promise.all([test.tunnel(bearer), test.tunnel(bearer)]);
  responses.sort();
  expect(responses).toEqual([200, 403]);
  expect(test.gateway.connected()).toBe(1);
  expect(test.facts.actor.state.dispatches).toHaveLength(1);
}
it('admits at most one of two simultaneous uses of a pass', racesOnePermit);

async function refusesAfterDecision(failure: string) {
  const test = await setup();
  const append = test.facts.nats.store.append.bind(test.facts.nats.store);
  let connectionsAtDecision = -1;
  async function intercept(input: Parameters<typeof append>[0]) {
    const event = z.object({ type: z.string() }).parse(input.event);
    if (event.type !== 'decision.recorded') return append(input);
    connectionsAtDecision = test.gateway.connected();
    if (failure === 'audit') throw new Error('private-canary');
    const saved = await append(input);
    if (failure === 'lost-reply') throw new Error('private-canary');
    const scopeId = failure === 'unrelated' ? 'other' : 'assistant';
    const stop = { scope: 'assistant' as const, scopeId,
      ceilingCents: 0, setBy: 'alice' };
    await test.facts.actor.configure(stop);
    return saved;
  }
  const barrier = vi.spyOn(test.facts.nats.store, 'append').mockImplementation(intercept);
  onTestFinished(barrier.mockRestore.bind(barrier));
  const status = await test.tunnel(await test.token());
  expect(connectionsAtDecision).toBe(0);
  if (failure === 'budget' || failure === 'unrelated') {
    const rows = await history(test.facts.nats.store, 'budget-test', 'test');
    function assistantCeiling(row: (typeof rows)[number]) {
      return row.event.type === 'budget.ceiling_set' &&
        JSON.stringify(row.event.data).includes('"scope":"assistant"');
    }
    const stop = rows.find(assistantCeiling);
    const scopeId = failure === 'unrelated' ? 'other' : 'assistant';
    expect(stop?.event.data).toMatchObject({ scope: 'assistant', scopeId, ceilingCents: 0 });
  }
  if (failure === 'unrelated') {
    expect(status).toBe(200);
    expect(test.gateway.connected()).toBe(1);
  } else {
    expect(status).not.toBe(200);
    expect(test.gateway.connected()).toBe(0);
    expect(test.facts.actor.state.dispatches).toHaveLength(0);
  }
}
it.each(['audit', 'lost-reply', 'budget', 'unrelated'])('checks %s between saved decision and relay registration', refusesAfterDecision);

async function refusesFailedRegistration(failure: string) {
  const test = await setup();
  function unavailableRelay(): never {
    throw new Error('private-canary');
  }
  const registration = failure === 'listener'
    ? vi.spyOn(Server.prototype, 'listen') : vi.spyOn(test.gateway.registry, 'register');
  registration.mockImplementation(unavailableRelay);
  onTestFinished(registration.mockRestore.bind(registration));
  expect(await test.tunnel(await test.token())).toBe(403);
  expect(test.gateway.connected()).toBe(0);
  expect(test.facts.actor.state.dispatches).toHaveLength(1);
  if (failure === 'listener') {
    await test.gateway.runtime.flush();
    const dispatch = test.facts.actor.state.dispatches[0]!;
    const rows = await history(test.facts.nats.store, `egress-${dispatch.callId}`, 'test');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.event.data).toMatchObject({ relay: { reason: 'failed' } });
  }
}
it.each(['registry', 'listener'])(
  'opens no connection when admitted relay registration fails at %s', refusesFailedRegistration);

async function changesDuringDispatchRetry(change: string, timing: string) {
  const test = await setup();
  const bearer = await test.token();
  const requestId = decodeJwt(bearer).jti!;
  const retry = await failingPublishStore(test.facts.nats.connection);
  const append = test.facts.nats.store.append.bind(test.facts.nats.store);
  const register = test.gateway.registry.register.bind(test.gateway.registry);
  const registration = vi.spyOn(test.gateway.registry, 'register');
  const maps = vi.spyOn(Map.prototype, 'set');
  onTestFinished(maps.mockRestore.bind(maps));
  onTestFinished(registration.mockRestore.bind(registration));
  async function expiredRegistration(input: Parameters<typeof register>[0]) {
    expireAuthority();
    return register(input);
  }
  if (change === 'registration-deadline') registration.mockImplementation(expiredRegistration);

  async function changeAuthority() {
    expect(registration).not.toHaveBeenCalled();
    expect(test.gateway.connected()).toBe(0);
    if (change === 'destination') {
      const subject = egressPolicySubject('test');
      const expectedSequence = await test.facts.nats.store.head(subject);
      const event = serverEvent({ silo: 'test', subject, commandId: randomUUID(),
        type: 'egress.domains_set', principal: { kind: 'human', id: 'alice' },
        data: { domains: ['example.com'], changedBy: 'alice', expectedSequence } });
      const command = { event, expectedSequence };
      expect(await append(command)).toMatchObject({ status: 'appended' });
    } else if (change === 'turn') {
      const closed = { assistantId: 'assistant', computerId: 'computer',
        conversationId: 'conversation', turnId: 'turn', requesterId: 'alice',
        task: 'chat_turn', status: 'completed' };
      await test.facts.append('computer-assistant', 'computer.turn_closed', closed);
    } else if (change === 'deadline') {
      expireAuthority();
    } else if (change === 'expiry') {
      const now = Date.now;
      function afterExpiry() {
        return now() + 61_000;
      }
      const clock = vi.spyOn(Date, 'now').mockImplementation(afterExpiry);
      onTestFinished(clock.mockRestore.bind(clock));
    }
  }
  async function beforePublishFailure() {
    if (timing === 'before retry') await changeAuthority();
  }
  async function retryDispatch(input: Parameters<typeof append>[0]) {
    const event = z.object({ type: z.string() }).parse(input.event);
    if (event.type !== 'budget.call_dispatch_admitted') return append(input);
    retry.failNextPublish(beforePublishFailure);
    const result = await retry.store.append(input);
    if (timing === 'after retry') {
      expect(result.status).toBe('appended');
      await changeAuthority();
    }
    return result;
  }
  const barrier = vi.spyOn(test.facts.nats.store, 'append').mockImplementation(retryDispatch);
  onTestFinished(barrier.mockRestore.bind(barrier));
  const headers = { authorization: `Bearer ${bearer}`,
    'x-egress-authority': 'registry.npmjs.org:443' };
  const options = { method: 'POST', headers };
  const response = await fetch(`${test.gateway.decisionUrl}/authorize/egress`, options);
  const refusedBeforeRetry = timing === 'before retry' &&
    change !== 'none' && change !== 'registration-deadline';
  const budgetRows = await history(test.facts.nats.store, 'budget-test', 'test');
  function isDispatch(row: typeof budgetRows[number]) {
    return row.event.type === 'budget.call_dispatch_admitted';
  }
  const savedDispatches = budgetRows.filter(isDispatch);
  if (refusedBeforeRetry) {
    // Refuse before publishing again when the first failed attempt invalidated access.
    expect(retry.publishAttempts()).toBe(1);
    expect(test.facts.actor.state.dispatches).toHaveLength(0);
    expect(savedDispatches).toHaveLength(0);
  } else {
    expect(retry.publishAttempts()).toBe(2);
    expect(test.facts.actor.state.dispatches).toHaveLength(1);
    expect(savedDispatches).toHaveLength(1);
  }
  expect(test.facts.actor.state.reservations).toHaveLength(0);
  expect(test.gateway.connected()).toBe(0);
  expect(test.gateway.received()).toHaveLength(0);
  if (change === 'none') {
    expect(response.status).toBe(200);
    expect(registration).toHaveBeenCalledTimes(1);
    expect(response.headers.get('x-egress-relay')).toMatch(/^127\.0\.0\.1:\d+$/u);
    return;
  }
  expect.soft(response.status).toBe(403);
  expect.soft(await response.text()).toBe('{"reason":"egress_refused"}');
  expect.soft(response.headers.get('x-egress-relay')).toBeNull();
  if (change !== 'registration-deadline') expect.soft(registration).not.toHaveBeenCalled();
  const outcomes = await history(test.facts.nats.store, `egress-${requestId}`, 'test');
  if (refusedBeforeRetry) {
    // Record a refused dispatch only when permission to send was saved first.
    expect(outcomes).toHaveLength(0);
    return;
  }
  expect(outcomes).toHaveLength(1);
  expect(outcomes[0]!.event.type).toBe('egress.observed');
  expect(outcomes[0]!.event.data).toMatchObject({ requestId, permitId: requestId,
    channel: 'command', outcome: 'error' });
  if (change === 'registration-deadline') {
    await test.gateway.runtime.flush();
    const id = egressObservationId('test', requestId);
    function isReceipt(args: unknown[]) {
      return args[0] === id;
    }
    const index = maps.mock.calls.findIndex(isReceipt);
    expect(index).toBeGreaterThanOrEqual(0);
    const receipts = maps.mock.contexts[index];
    if (!(receipts instanceof Map)) throw new Error('Missing receipt map');
    expect(receipts.has(id)).toBe(false);
  }
}
it.each([
  ['destination', 'before retry'],
  ['turn', 'before retry'],
  ['deadline', 'before retry'],
  ['expiry', 'before retry'],
  ['destination', 'after retry'],
  ['turn', 'after retry'],
  ['deadline', 'after retry'],
  ['expiry', 'after retry'],
  ['registration-deadline', 'after retry'],
  ['none', 'before retry'],
])('rechecks %s %s of the real budget dispatch append', changesDuringDispatchRetry);

function expireAuthority() {
  const now = performance.now.bind(performance);
  function afterDeadline() {
    return now() + 2100;
  }
  const clock = vi.spyOn(performance, 'now').mockImplementation(afterDeadline);
  onTestFinished(clock.mockRestore.bind(clock));
}

async function closeObservation(test: Awaited<ReturnType<typeof setup>>, bearer: string) {
  await test.gateway.upstreamClosed();
  await test.gateway.runtime.flush();
  const rows = await history(test.facts.nats.store, `egress-${decodeJwt(bearer).jti!}`, 'test');
  expect(rows).toHaveLength(1);
  expect(rows[0]!.event.type).toBe('egress.observed');
  expect(test.gateway.connected()).toBe(1);
  return rows[0]!.event.data;
}
async function callerReceipt() {
  const test = await setup();
  const bearer = await test.token();
  expect(await test.tunnel(bearer)).toBe(200);
  expect(await closeObservation(test, bearer)).toMatchObject({
    outcome: 'unknown', relay: { reason: 'finished' } });
  await test.gateway.runtime.close();
  expect(await test.tunnel(bearer)).toBe(403);
  await test.gateway.restartRuntime();
  expect(await test.tunnel(bearer)).toBe(403);
  await closeObservation(test, bearer);
  expect(test.gateway.activeConnections()).toBe(0);
}
it('saves one caller close through startup and refuses permit reuse across restart', callerReceipt);

async function revokeLive(change: string) {
  const test = await setup('absent', change === 'team');
  const bearer = await test.token();
  async function duringRelay(socket: import('node:net').Socket) {
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    const started = performance.now();
    if (change === 'domains') {
      const subject = egressPolicySubject('test');
      const expectedSequence = await test.facts.nats.store.head(subject);
      const saved = serverEvent({ silo: 'test', subject, commandId: randomUUID(), type: 'egress.domains_set',
        data: { domains: ['example.com'], changedBy: 'alice', expectedSequence },
        principal: { kind: 'human', id: 'alice' } });
      expect(await test.facts.nats.store.append({ event: saved, expectedSequence }))
        .toMatchObject({ status: 'appended' });
    } else if (change === 'team') {
      await test.facts.append('team-sales', 'team.member_removed',
        { teamId: 'sales', memberId: 'alice', removedBy: 'alice' });
    } else if (change === 'member') {
      await test.facts.append('member-alice', 'member.removed',
        { memberId: 'alice', removedBy: 'alice' });
    } else if (change === 'assistant') {
      await test.facts.append('assistant-assistant', 'assistant.settings_changed',
        { assistantId: 'assistant', active: false, changedBy: 'alice', changedFields: ['active'] });
    } else if (change === 'generation') {
      await test.facts.append('computer-assistant', 'computer.ready',
        { assistantId: 'assistant', computerId: 'computer', generation: 2, podUid: 'next' });
    } else if (change === 'turn') {
      await test.facts.append('computer-assistant', 'computer.turn_closed', {
        assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
        turnId: 'turn', requesterId: 'alice', task: 'chat_turn', status: 'completed' });
    } else if (change === 'conversation') {
      await test.facts.append('participation-conversation', 'conversation.closed',
        { conversationId: 'conversation', closedBy: 'alice' });
    } else {
      let scope: 'global' | 'paying_group' | 'assistant' = 'assistant';
      if (change === 'silo-stop') scope = 'global';
      if (change === 'group-stop') scope = 'paying_group';
      const scopeId = scope === 'paying_group' ? 'personal-default' : 'assistant';
      const subject = scope === 'global' ? {} : { scopeId };
      await test.facts.actor.configure({ scope, ...subject, ceilingCents: 0, setBy: 'alice' });
    }
    await closed;
    expect(performance.now() - started).toBeLessThan(2000);
    expect(socket.destroyed).toBe(true);
  }
  expect(await test.gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello(),
    duringRelay)).toBe(200);
  expect(await closeObservation(test, bearer)).toMatchObject({ relay: { reason: 'revoked' } });
  expect(test.gateway.activeConnections()).toBe(0);
}
it.each(['domains', 'member', 'assistant', 'generation', 'turn',
  'conversation', 'spending', 'group-stop', 'silo-stop', 'team'])('closes a live relay within two seconds after %s revocation', revokeLive);

async function harmlessChange() {
  const test = await setup();
  const bearer = await test.token();
  const reads: { subject: string; from: number | undefined }[] = [];
  const read = test.facts.nats.store.readStream.bind(test.facts.nats.store);
  async function duringRelay(socket: import('node:net').Socket) {
    function track(subject: string, from?: number, deadline?: number, closes?: boolean) {
      if (!subject.startsWith('budget-')) reads.push({ subject, from });
      return read(subject, from, deadline, closes);
    }
    const wrapped = vi.spyOn(test.facts.nats.store, 'readStream').mockImplementation(track);
    onTestFinished(wrapped.mockRestore.bind(wrapped));
    await test.facts.append('assistant-assistant', 'assistant.settings_changed',
      { assistantId: 'assistant', changedBy: 'alice', changedFields: ['model'] });
    await test.facts.actor.configure({ scope: 'assistant', scopeId: 'other',
      ceilingCents: 0, setBy: 'alice' });
    const head = test.facts.nats.store.head.bind(test.facts.nats.store);
    const checked = Promise.withResolvers<void>();
    let rounds = 0;
    async function watch(subject?: string, deadline?: number, closes?: boolean) {
      const position = await head(subject, deadline, closes);
      if (subject === 'member-alice' && ++rounds === 4) checked.resolve();
      return position;
    }
    const watched = vi.spyOn(test.facts.nats.store, 'head').mockImplementation(watch);
    onTestFinished(watched.mockRestore.bind(watched));
    await checked.promise;
    expect(socket.destroyed).toBe(false);
    expect(test.gateway.activeConnections()).toBe(1);
    expect(reads.length).toBeGreaterThan(0);
    for (const row of reads) {
      expect(row.from).toBeGreaterThan(1);
      expect(row.subject.startsWith('conversation-')).toBe(false);
      expect(row.subject.startsWith('computer-')).toBe(false);
    }
  }
  expect(await test.gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello(),
    duringRelay)).toBe(200);
}
it('keeps harmless watched changes and unrelated spending open using only tails', harmlessChange);

async function gracefulRestart() {
  const test = await setup();
  const bearer = await test.token();
  async function duringRelay(socket: import('node:net').Socket) {
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    await test.gateway.restartRuntime();
    await closed;
  }
  expect(await test.gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello(),
    duringRelay)).toBe(200);
  expect(await closeObservation(test, bearer)).toMatchObject({ relay: { reason: 'unavailable' } });
  expect(await test.tunnel(bearer)).toBe(403);
  expect(test.gateway.connected()).toBe(1);
}
it('closes an open relay once on graceful restart and replay opens no relay', gracefulRestart);

async function retainedRecords() {
  const test = await setup();
  const bearer = await test.token();
  async function duringRelay() {
    await test.facts.nats.stop();
  }
  expect(await test.gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello(),
    duringRelay)).toBe(200);
  await test.gateway.runtime.close();
  const directory = join(test.gateway.directory, 'egress');
  const files = await readdir(directory);
  expect(files).toHaveLength(1);
  const original = join(directory, files[0]!);
  await copyFile(original, join(directory, 'renamed.jsonl'));
  const foreign = z.record(z.string(), z.unknown()).parse(
    JSON.parse(await readFile(original, 'utf8')));
  foreign['silo'] = 'foreign';
  await writeFile(join(directory, 'foreign.jsonl'), JSON.stringify(foreign), { mode: 0o600 });
  await test.facts.nats.restart();
  await test.gateway.restartRuntime();
  await closeObservation(test, bearer);
  await test.gateway.restartRuntime();
  await closeObservation(test, bearer);
  expect(await readdir(directory)).toHaveLength(3);
  expect(test.gateway.order.filter(isRefusal)).toHaveLength(4);
}
function isRefusal(value: string) {
  return value === 'egress_receipt_refused';
}
it('recovers retained outage evidence once and keeps renamed and foreign files refused', retainedRecords);

async function privateDirectory() {
  const test = await setup();
  const directory = join(test.gateway.directory, 'egress');
  expect((await stat(directory)).mode & 0o777).toBe(0o700);
  await test.gateway.runtime.close();
  await chmod(directory, 0o755);
  const startup = startEgress(test.facts.nats.store, 'test', test.gateway.directory,
    refusedDirectory, testRelayHost);
  await assert.rejects(startup, { message: 'egress_directory_refused' });
}
function refusedDirectory() {
  throw new Error('Unexpected log');
}
it('creates a private receipt directory and refuses existing wider access', privateDirectory);

async function unrelatedTeamRemoval() {
  const test = await setup('absent', true);
  await test.facts.append('team-sales', 'team.member_added',
    { teamId: 'sales', memberId: 'bob', addedBy: 'alice' });
  const bearer = await test.token();
  const checked = Promise.withResolvers<boolean>();
  let removalSaved = false;
  const register = test.gateway.registry.register.bind(test.gateway.registry);
  async function trackRegistration(input: Parameters<typeof register>[0]) {
    async function recheck() {
      const checksRemoval = removalSaved;
      try {
        await input.recheck!();
        if (checksRemoval) checked.resolve(true);
      } catch (error) {
        if (checksRemoval) checked.resolve(false);
        throw error;
      }
    }
    return register({ ...input, recheck });
  }
  const tracked = vi.spyOn(test.gateway.registry, 'register').mockImplementation(trackRegistration);
  onTestFinished(tracked.mockRestore.bind(tracked));
  async function duringRelay(socket: import('node:net').Socket) {
    // Hold the IAM receipt by saving the removal without running its projection handler.
    const bob = await test.facts.append('team-sales', 'team.member_removed',
      { teamId: 'sales', memberId: 'bob', removedBy: 'alice' });
    removalSaved = true;
    expect(await test.facts.auth.applied(bob.id)).toBe(false);
    expect(await checked.promise).toBe(true);
    expect(socket.destroyed).toBe(false);
    expect(test.gateway.activeConnections()).toBe(1);
    await test.gateway.runtime.flush();
    const rows = await history(test.facts.nats.store, `egress-${decodeJwt(bearer).jti!}`, 'test');
    expect(rows).toHaveLength(0);
    expect(await test.facts.auth.applied(bob.id)).toBe(false);
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    const started = performance.now();
    await test.facts.append('team-sales', 'team.member_removed',
      { teamId: 'sales', memberId: 'alice', removedBy: 'alice' });
    await closed;
    expect(performance.now() - started).toBeLessThan(2000);
    expect(socket.destroyed).toBe(true);
  }
  expect(await test.gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello(),
    duringRelay)).toBe(200);
  expect(await closeObservation(test, bearer)).toMatchObject({ relay: { reason: 'revoked' } });
}
it('keeps Alice open while Bob removal awaits IAM, then closes on Alice removal',
  unrelatedTeamRemoval);

async function invalidDirectory(kind: string) {
  const test = await setup();
  await test.gateway.runtime.close();
  const directory = join(test.gateway.directory, 'egress');
  const original = join(test.gateway.directory, 'original');
  await rename(directory, original);
  if (kind === 'symlink') {
    await symlink(original, directory);
  } else {
    await writeFile(directory, 'private-path-canary', { mode: 0o700 });
  }
  const startup = startEgress(test.facts.nats.store, 'test', test.gateway.directory,
    refusedDirectory, testRelayHost);
  await assert.rejects(startup, { message: 'egress_directory_refused' });
}
it.each(['symlink', 'file'])('refuses an evidence directory that is a %s with fixed text',
  invalidDirectory);

async function invalidRecoveredBinding(field: string) {
  const test = await setup();
  const bearer = await test.token();
  expect(await test.tunnel(bearer)).toBe(200);
  await closeObservation(test, bearer);
  await test.gateway.runtime.close();
  const directory = join(test.gateway.directory, 'egress');
  const files = await readdir(directory);
  expect(files).toHaveLength(1);
  const file = join(directory, files[0]!);
  const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
  const record = z.object({ data: z.record(z.string(), z.unknown()) }).passthrough().parse(raw);
  if (field === 'requestId') {
    record.data['requestId'] = 'other-request';
    record['subject'] = 'egress-other-request';
  } else {
    record.data['channel'] = 'desktop';
  }
  expect(parseEventByType(record).success).toBe(true);
  const bytes = JSON.stringify(record);
  await writeFile(file, bytes);
  await expect(recoverEgressReceipt(test.facts.nats.store, 'test', directory, files[0]!))
    .rejects.toThrow(/^egress_receipt_refused$/u);
  expect(await readFile(file, 'utf8')).toBe(bytes);
  const rows = await history(test.facts.nats.store, `egress-${decodeJwt(bearer).jti!}`, 'test');
  expect(rows).toHaveLength(1);
}
it.each(['requestId', 'channel'])('refuses and keeps recovered evidence with a changed %s',
  invalidRecoveredBinding);

async function separateReceipts() {
  const test = await setup();
  const first = await test.token();
  const second = await test.token();
  const firstOpen = Promise.withResolvers<void>();
  const secondOpen = Promise.withResolvers<void>();
  async function firstRelay(socket: import('node:net').Socket) {
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    firstOpen.resolve();
    await closed;
  }
  async function secondRelay(socket: import('node:net').Socket) {
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    secondOpen.resolve();
    await closed;
  }
  const firstTunnel = test.gateway.tunnel(first, 'registry.npmjs.org:443', clientHello(), firstRelay);
  await firstOpen.promise;
  const secondTunnel = test.gateway.tunnel(second, 'registry.npmjs.org:443', clientHello(), secondRelay);
  await secondOpen.promise;
  expect(test.gateway.activeConnections()).toBe(2);
  await test.gateway.runtime.close();
  expect(await Promise.all([firstTunnel, secondTunnel])).toEqual([200, 200]);
  await test.gateway.runtime.flush();
  for (const bearer of [first, second]) {
    const permitId = decodeJwt(bearer).jti!;
    const rows = await history(test.facts.nats.store, `egress-${permitId}`, 'test');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.event.data).toMatchObject({ requestId: permitId, permitId,
      channel: 'command', relay: { permitId, reason: 'unavailable' } });
  }
}
it('saves a separate receipt for each of two open permits', separateReceipts);

async function dependencyOutage(kind: string) {
  const test = await setup();
  const bearer = await test.token();
  const held = Promise.withResolvers<{ allowed: boolean; status: 'ok' }>();
  async function duringRelay(socket: import('node:net').Socket) {
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2100) });
    const started = performance.now();
    function rejectRead(): never {
      throw new Error('private-canary');
    }
    function holdRead() {
      return held.promise;
    }
    function unavailablePermission() {
      const result = { allowed: false as const, status: 'unavailable' as const,
        error: new Error('private-canary') };
      return Promise.resolve(result);
    }
    let restore: (() => void) | undefined;
    if (kind === 'store-read') {
      await test.facts.append('assistant-assistant', 'assistant.settings_changed',
        { assistantId: 'assistant', changedBy: 'alice', changedFields: ['model'] });
      const spy = vi.spyOn(test.facts.nats.store, 'readStream').mockImplementation(rejectRead);
      restore = spy.mockRestore.bind(spy);
    } else if (kind === 'store') {
      const spy = vi.spyOn(test.facts.nats.store, 'head').mockImplementation(rejectRead);
      restore = spy.mockRestore.bind(spy);
    } else if (kind === 'leader') {
      const replacement = new BudgetActor(test.facts.nats.store, 'test');
      await replacement.start();
    } else if (kind === 'sdk') {
      const spy = vi.spyOn(OpenFgaClient.prototype, 'check').mockImplementation(rejectRead);
      restore = spy.mockRestore.bind(spy);
    } else if (kind === 'permission') {
      const spy = vi.spyOn(test.facts.auth, 'check').mockImplementation(unavailablePermission);
      restore = spy.mockRestore.bind(spy);
    } else {
      const implementation = kind === 'iam-hang' ? holdRead : rejectRead;
      const spy = vi.spyOn(test.facts.auth, 'checkApplied').mockImplementation(implementation);
      restore = spy.mockRestore.bind(spy);
    }
    try {
      await closed;
      expect(performance.now() - started).toBeLessThan(2000);
      expect(socket.destroyed).toBe(true);
    } finally {
      restore?.();
      held.resolve({ allowed: true, status: 'ok' });
    }
  }
  expect(await test.gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello(),
    duringRelay)).toBe(200);
  expect(await closeObservation(test, bearer)).toMatchObject({
    outcome: 'unknown', relay: { reason: 'unavailable' } });
  expect(await test.tunnel(bearer)).toBe(403);
  expect(test.gateway.connected()).toBe(1);
}
it.each(['sdk', 'store', 'store-read', 'iam-rejection', 'iam-hang', 'permission', 'leader'])(
  'closes a live relay as unavailable after losing %s proof', dependencyOutage);

async function recoversWhileRunning(lostReply: boolean) {
  const test = await setup();
  const bearer = await test.token();
  const subject = `egress-${decodeJwt(bearer).jti!}`;
  const append = test.facts.nats.store.append.bind(test.facts.nats.store);
  let attempts = 0;
  async function loseReply(input: Parameters<typeof append>[0]) {
    const saved = await append(input);
    const event = z.object({ subject: z.string() }).parse(input.event);
    if (event.subject === subject) {
      attempts++;
      throw new Error('private-canary');
    }
    return saved;
  }
  if (lostReply) {
    const spy = vi.spyOn(test.facts.nats.store, 'append').mockImplementation(loseReply);
    onTestFinished(spy.mockRestore.bind(spy));
  }
  async function duringRelay(socket: import('node:net').Socket) {
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2100) });
    await test.facts.nats.stop();
    await closed;
  }
  expect(await test.gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello(),
    duringRelay)).toBe(200);
  const directory = join(test.gateway.directory, 'egress');
  async function retained() {
    return readdir(directory);
  }
  await expect.poll(retained).toHaveLength(1);
  await test.gateway.runtime.flush();
  await test.facts.nats.restart();
  async function observations() {
    return history(test.facts.nats.store, subject, 'test');
  }
  await expect.poll(observations, { timeout: 5000 }).toHaveLength(1);
  expect(await closeObservation(test, bearer)).toMatchObject({
    outcome: 'unknown', relay: { reason: 'unavailable' } });
  await test.gateway.runtime.flush();
  expect(await observations()).toHaveLength(1);
  if (lostReply) expect(attempts).toBe(1);
  expect(await test.tunnel(bearer)).toBe(403);
  expect(test.gateway.connected()).toBe(1);
}
it.each([false, true])('retries retained receipts without restart; lost reply: %s',
  recoversWhileRunning);

async function boundedShutdown(recover: boolean) {
  const test = await setup();
  // Stop fixture workers before counting timers owned by egress shutdown.
  const workers = test.facts.runtime.boss.getWipData({ includeInternal: true });
  expect(workers).toHaveLength(0);
  const bearer = await test.token();
  const subject = `egress-${decodeJwt(bearer).jti!}`;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const read = test.facts.nats.store.readStream.bind(test.facts.nats.store);
  let reads = 0;
  async function* holdReceipt(...args: Parameters<typeof read>) {
    if (args[0] === subject) {
      reads++;
      entered.resolve();
      await release.promise;
    }
    yield* read(...args);
  }
  const spy = vi.spyOn(test.facts.nats.store, 'readStream').mockImplementation(holdReceipt);
  onTestFinished(spy.mockRestore.bind(spy));
  expect(await test.tunnel(bearer)).toBe(200);
  await entered.promise;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  function restoreClock() {
    vi.useRealTimers();
    release.resolve();
  }
  onTestFinished(restoreClock);
  let stopped = false;
  function stopFinished() {
    stopped = true;
  }
  const closing = test.gateway.runtime.close().then(stopFinished);
  await vi.advanceTimersByTimeAsync(1999);
  expect(stopped).toBe(false);
  expect(reads).toBe(1);
  if (recover) release.resolve();
  else await vi.advanceTimersByTimeAsync(1);
  await closing;
  expect(stopped).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  restoreClock();
  await test.gateway.runtime.flush();
  spy.mockRestore();
  const rows = await history(test.facts.nats.store, subject, 'test');
  expect(rows).toHaveLength(1);
  expect(test.gateway.connected()).toBe(1);
}
it.each([false, true])('bounds shutdown while a receipt waits; recovery: %s', boundedShutdown);

async function shutdownWaitsForRecheck() {
  const test = await setup();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function recheck() {
    entered.resolve();
    await release.promise;
  }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval',
    'clearInterval', 'performance', 'Date'] });
  function restoreClock() {
    vi.useRealTimers();
    release.resolve();
  }
  onTestFinished(restoreClock);
  const request = { ...destination, permitId: randomUUID(), expiresAt: Date.now() + 60_000,
    recheck };
  await test.gateway.registry.register(request);
  await vi.advanceTimersByTimeAsync(500);
  await entered.promise;
  test.gateway.registry.closeAll('unavailable');
  let stopped = false;
  function stopFinished() {
    stopped = true;
  }
  const closing = test.gateway.runtime.close().then(stopFinished);
  await test.gateway.runtime.flush();
  expect(stopped).toBe(false);
  await vi.advanceTimersByTimeAsync(1999);
  expect(stopped).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await closing;
  expect(vi.getTimerCount()).toBe(0);
  release.resolve();
  restoreClock();
}
it('waits at most two seconds for a recheck after an earlier shutdown signal',
  shutdownWaitsForRecheck);

async function shutdownIncludesNewReceipts() {
  const test = await setup();
  const first = randomUUID();
  const second = randomUUID();
  const firstEntered = Promise.withResolvers<void>();
  const secondEntered = Promise.withResolvers<void>();
  const firstRelease = Promise.withResolvers<void>();
  const secondRelease = Promise.withResolvers<void>();
  const read = test.facts.nats.store.readStream.bind(test.facts.nats.store);
  async function* holdReceipt(...args: Parameters<typeof read>) {
    if (args[0] === `egress-${first}`) {
      firstEntered.resolve();
      await firstRelease.promise;
    }
    if (args[0] === `egress-${second}`) {
      secondEntered.resolve();
      await secondRelease.promise;
    }
    yield* read(...args);
  }
  const spy = vi.spyOn(test.facts.nats.store, 'readStream').mockImplementation(holdReceipt);
  function cleanup() {
    vi.useRealTimers();
    firstRelease.resolve();
    secondRelease.resolve();
    spy.mockRestore();
  }
  onTestFinished(cleanup);
  const request = { ...destination, expiresAt: Date.now() + 60_000 };
  await test.gateway.registry.register({ ...request, permitId: first });
  test.gateway.registry.closePermit(first);
  await firstEntered.promise;
  const earlier = test.gateway.runtime.flush();
  await test.gateway.registry.register({ ...request, permitId: second });
  let stopped = false;
  function stopFinished() {
    stopped = true;
  }
  const closing = test.gateway.runtime.close().then(stopFinished);
  await secondEntered.promise;
  firstRelease.resolve();
  await earlier;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await vi.advanceTimersByTimeAsync(0);
  expect(stopped).toBe(false);
  vi.useRealTimers();
  secondRelease.resolve();
  await closing;
  const rows = await history(test.facts.nats.store, `egress-${second}`, 'test');
  expect(rows).toHaveLength(1);
  expect(test.gateway.connected()).toBe(0);
}
it('joins receipts created after an earlier retry batch when shutting down',
  shutdownIncludesNewReceipts);

async function delayedDispatchProof() {
  const test = await setup();
  const bearer = await test.token();
  const append = test.facts.nats.store.append.bind(test.facts.nats.store);
  const held = Promise.withResolvers<{ allowed: boolean; status: 'ok' }>();
  let lostAt = 0;
  let restoreIam: (() => void) | undefined;
  function hang() {
    return held.promise;
  }
  async function delayReply(command: Parameters<typeof append>[0]) {
    const result = await append(command);
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === 'budget.call_dispatch_admitted') {
      lostAt = performance.now();
      const iam = vi.spyOn(test.facts.auth, 'checkApplied').mockImplementation(hang);
      restoreIam = iam.mockRestore.bind(iam);
      await delay(1200);
    }
    return result;
  }
  const spy = vi.spyOn(test.facts.nats.store, 'append').mockImplementation(delayReply);
  function restore() {
    spy.mockRestore();
    restoreIam?.();
    held.resolve({ allowed: true, status: 'ok' });
  }
  onTestFinished(restore);
  async function waitForClose(socket: import('node:net').Socket) {
    await once(socket, 'close');
    expect(performance.now() - lostAt).toBeLessThan(2000);
  }
  expect(await test.gateway.tunnel(bearer, 'registry.npmjs.org:443', clientHello(),
    waitForClose)).toBe(200);
  expect(await closeObservation(test, bearer)).toMatchObject({
    relay: { reason: 'unavailable' } });
}
it('counts delayed dispatch replies against the initial IAM proof lifetime', delayedDispatchProof);

async function issuesBoundWebCapability() {
  const test = await setup();
  const options = { method: 'POST', headers: test.facts.headers,
    body: JSON.stringify(destination) };
  const response = await fetch(`http://127.0.0.1:${test.gateway.port}/egress/capability`, options);
  expect(response.status).toBe(200);
  const reply: unknown = await response.json();
  const pass = webPassSchema.parse(reply);
  const claims = decodeJwt(pass.value);
  expect(claims).toMatchObject({ host: destination.host, port: 443, siloPosition: 0,
    computer: 'computer', assistant: 'assistant', requester: 'alice', turn: 'turn' });
  expect(await test.tunnel(pass.value)).toBe(200);
  const foreign = { ...options, headers: { ...options.headers, 'session-id': 'foreign' } };
  const refused = await fetch(`http://127.0.0.1:${test.gateway.port}/egress/capability`, foreign);
  expect(refused.status).toBe(403);
}
it('issues a destination-bound web pass only for a current computer and turn',
  issuesBoundWebCapability);

async function allowsPersonalMemoryWebAccess(policy: 'allowed' | 'empty') {
  const test = await setup(policy, false, 'restricted');
  const options = { method: 'POST', headers: test.facts.headers,
    body: JSON.stringify(destination) };
  const response = await fetch(`http://127.0.0.1:${test.gateway.port}/egress/capability`, options);
  expect(response.status).toBe(200);
  const reply: unknown = await response.json();
  const pass = webPassSchema.parse(reply);
  expect(await test.tunnel(pass.value)).toBe(200);
  expect(test.gateway.connected()).toBe(1);
  expect(test.facts.actor.state.dispatches).toHaveLength(1);
  expect(test.facts.actor.state.reservations).toHaveLength(0);
  const claims = decodeJwt(pass.value);
  const requestId = claims.jti!;
  const decision = await history(test.facts.nats.store, `decision-${requestId}`, 'test');
  expect(decision[0]!.event.data).toMatchObject({ route: 'egress', outcome: 'allow',
    permitId: requestId });
  const observed = await closeObservation(test, pass.value);
  expect(observed).toMatchObject({ requestId, outcome: 'unknown', relay: { reason: 'finished' } });
}
const personalMemoryDomainPolicies = ['allowed', 'empty'] as const;
it.each(personalMemoryDomainPolicies)(
  'allows personal Memory web passes and recorded connections with an %s domain list',
  allowsPersonalMemoryWebAccess);

async function refusesUnlistedPersonalMemoryDomain() {
  const test = await setup('blocked', false, 'restricted');
  const bearer = await test.token();
  expect(await test.tunnel(bearer)).toBe(403);
  const claims = decodeJwt(bearer);
  const requestId = claims.jti!;
  const decision = await history(test.facts.nats.store, `decision-${requestId}`, 'test');
  expect(decision[0]!.event.data).toMatchObject({ outcome: 'deny', reason: 'domain_not_allowed' });
  expect(test.gateway.connected()).toBe(0);
  expect(test.facts.actor.state.dispatches).toHaveLength(0);
}
it('refuses an unlisted domain for personal Memory turns', refusesUnlistedPersonalMemoryDomain);

async function refusesTeamMemoryWebAccess() {
  const test = await setup('empty', true, 'restricted');
  const options = { method: 'POST', headers: test.facts.headers,
    body: JSON.stringify(destination) };
  const response = await fetch(`http://127.0.0.1:${test.gateway.port}/egress/capability`, options);
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ reason: 'egress_refused' });
  const bearer = await test.token();
  expect(await test.tunnel(bearer)).toBe(403);
  expect(test.gateway.connected()).toBe(0);
  expect(test.facts.actor.state.dispatches).toHaveLength(0);
}
it('keeps team Memory web passes and connections refused', refusesTeamMemoryWebAccess);

function refusesSharedAndRoutineWebAccess(started: Record<string, unknown>) {
  function checkTurn() {
    requireEgressTurn(started, 'personal');
  }
  expect(checkTurn).toThrow('Web access unavailable for this turn');
}
const excludedTurns = [
  { task: 'chat_turn', sharingClass: 'shared_only', executionMode: 'restricted' },
  { task: 'chat_turn', rootId: 'routine-root', executionMode: 'restricted' },
  { task: 'native_descendant', executionMode: 'restricted' },
];
it.each(excludedTurns)('keeps shared and routine web access refused: %j',
  refusesSharedAndRoutineWebAccess);
