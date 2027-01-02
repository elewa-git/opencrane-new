import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { registration, rotatedReply, scope, session, testIssuer } from '@opencrane/models-chatgpt-fixture/issuer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FirstEventRefused } from '@opencrane/event-store-reads-positions/first';
import { manualClock } from '@opencrane/nats-broker-fixture';
import type { ChatGptCommand } from '@opencrane/protocol-models-chatgpt';
import { linkLogger } from '@opencrane/models-chatgpt-plan/diagnostics';
import { BudgetActor } from '@opencrane/budgets-actor';
import { createChatGptGrantsFromFile } from '@opencrane/models-chatgpt-link';
import type { ChatGptGrants } from '@opencrane/models-chatgpt-link/types';
import { memberBudgetSummary } from '@opencrane/budgets-pages/member';
import { totals } from '@opencrane/budgets-replay/totals';
import type { ModelCall } from '@opencrane/budgets-replay/types';
import { envelope } from '@opencrane/event-store/model-event';
import { AuthorityRefused, ModelAccessRefused } from '@opencrane/authz-checks/permission-refusals';
import { modelAdmission } from '@opencrane/models-decisions-model-admission/model-admission';
import * as loadedMemory from '@opencrane/models-decisions-memory/loaded';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import * as storage from '@opencrane/secrets-files/provider-secrets';
import { CallRetryRefused } from '@opencrane/budgets-root';
import { inspectTestConsent } from '@opencrane/models-chatgpt-fixture/grant';
import { modelAdmissionFixture, type AdmissionScenario } from '@opencrane/models-requests-fixture/admission';
import { developmentReply, readModelEvents, signedModelRequest } from '@opencrane/models-requests-fixture/request';

const status = { ...session, action: 'status' } as const;
const disconnect = { ...session, action: 'disconnect' } as const;
let path: string;
let directory: string;
let config: string;
let grants: ChatGptGrants;
let issued: number;
let provider: ReturnType<typeof testIssuer>;
let refreshRequests: number;
let renewalReply: () => Response | Promise<Response>;
let duringRenewal: () => void | Promise<void>;
const fresh = vi.fn(async function confirmMembership() {});
const responses = vi.fn<(request: Request) => Promise<Response>>();
const modelRequest = { model: 'gpt-6.1-sol', input: 'Say hello.', stream: true,
  max_output_tokens: 2000 };
const eventHeaders = { 'content-type': 'text/event-stream; charset=utf-8' };

/** Allow each test to change the issuer's response during renewal. */
async function refresh(token: string | null) {
  refreshRequests++;
  lastRefreshToken = token;
  await duringRenewal();
  return renewalReply();
}
let lastRefreshToken: string | null;

/** Send a link command for a member, defaulting to Alice in silo one. */
function invoke(command: ChatGptCommand, member = 'alice') {
  return grants.link('one', member, command, fresh);
}

/** Ask the models process to renew Alice's grant, as later model routing will. */
function renew(member = 'alice') {
  return grants.renew('one', member, fresh);
}

/** Sign in through the same store used for renewal and replies. */
function signIn(member = 'alice') {
  return provider.signIn(grants.link, member, fresh);
}

/** Read every stored file as text to prove no token is written in clear text. */
async function storedText() {
  const files = await readdir(directory);
  const contents = await Promise.all(files.map(file => readFile(directory + '/' + file, 'utf8')));
  return contents.join('\n');
}

async function setup() {
  path = await mkdtemp(tmpdir() + '/chatgpt-renewal-');
  config = path + '/config.json';
  directory = path + '/private';
  await writeFile(config, JSON.stringify({ ...registration, directory }));
  fresh.mockReset();
  issued = Math.floor(Date.now() / 1000);
  refreshRequests = 0;
  provider = testIssuer(issued, refresh);
  lastRefreshToken = null;
  renewalReply = rotatedReply;
  duringRenewal = function nothing() {};
  responses.mockReset();
  grants = await createChatGptGrantsFromFile(config, directory, responses);
}
beforeEach(setup);

async function cleanup() {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(path, { recursive: true, force: true });
}
afterEach(cleanup);

it('keeps the saved organisation payer at model admission after linking ChatGPT', async () => {
  await signIn();
  expect(await invoke(status)).toMatchObject({ status: 'connected' });
  const metadata = { payer: 'chatgpt', memberId: 'alice', confirmed: 'true' };
  const raw = JSON.stringify({ ...modelRequest, client_metadata: metadata });
  const { actor, binding, identity, request } = await modelAdmissionFixture(raw);
  const result = await modelAdmission(actor, binding, identity, request);
  expect(result).toMatchObject({ payer: 'organisation',
    call: { requesterId: 'bob', payingGroupId: 'sales', model: 'gpt-6.1-sol' } });
  expect(refreshRequests).toBe(0);
  expect(responses).not.toHaveBeenCalled();
});

const confirmation = { confirmed: true, silo: 'one', memberId: 'alice', conversationId: 'child',
  turnId: 'turn', model: 'gpt-6.1-sol' };
const bobPlan = { ...confirmation, memberId: 'bob', conversationId: 'private' };
type SignedRequest = Awaited<ReturnType<typeof signedModelRequest>>;

/** Check the complete refusal so neither provider details nor a paid permit reach the caller. */
async function expectPersonalRefusal(signed: SignedRequest, expected: { status: string }) {
  const reply = await signed.post({ grants, confirmation: bobPlan });
  expect(reply.status).toBe(403);
  expect(reply.headers).toEqual({
    'content-type': 'application/json',
    'x-opencrane-payer': 'chatgpt',
  });
  expect(JSON.parse(reply.body)).toStrictEqual(expected);
}

/** Replay the saved personal dispatch before asking the gateway to charge the same turn. */
async function expectPaidRetryRefused(signed: SignedRequest, before: ReturnType<typeof totals>) {
  const recovered = await signed.restart();
  const paid = await recovered.post(undefined, '/authorize');
  expect(paid.status).toBe(403);
  expect(JSON.parse(paid.body)).toStrictEqual({ error: 'Model call retry refused' });
  expectNoPermit(paid);
  expect(recovered.actor.state.dispatches).toMatchObject([
    { modelCall: { requesterId: 'bob', conversationId: 'private', turnId: 'turn',
      model: 'chatgpt-plan' } },
  ]);
  expect(recovered.actor.state.reservations).toEqual([]);
  expect(totals(recovered.actor.state, recovered.actor.now())).toEqual(before);
}

it('returns the development provider reply and personal payer for a signed model request', async () => {
  await signIn('bob');
  const { actor, post } = await signedModelRequest(path, JSON.stringify(modelRequest));
  const standIn = { grants, confirmation: bobPlan };
  responses.mockImplementationOnce(developmentReply);
  const before = totals(actor.state);
  const reply = await post(standIn);
  expect(reply.status).toBe(200);
  expect(reply.headers['content-type']).toBe('text/event-stream');
  expect(reply.headers['x-opencrane-payer']).toBe('chatgpt');
  expect(reply.headers['x-provider-key']).toBeUndefined();
  expect(reply.headers['x-reservation-id']).toBeUndefined();
  expect(readModelEvents(reply.body)).toMatchObject([
    { type: 'response.created' },
    { type: 'response.output_item.added', item: { type: 'message', role: 'assistant' } },
    { type: 'response.output_text.delta', delta: 'Hello from your computer.' },
    { type: 'response.output_item.done', item: { role: 'assistant',
      content: [{ type: 'output_text', text: 'Hello from your computer.' }] } },
    { type: 'response.completed', response: { status: 'completed', model: 'gpt-6.1-sol' } },
  ]);
  expect(JSON.stringify(reply)).not.toMatch(/access-|refresh-|Bearer |bob|Say hello|usage/u);
  expect(refreshRequests).toBe(1);
  expect(responses).toHaveBeenCalledTimes(1);
  expect(actor.state.dispatches).toMatchObject([
    { modelCall: { requesterId: 'bob', model: 'chatgpt-plan', turnId: 'turn' } },
  ]);
  expect(actor.state.reservations).toEqual([]);
  expect(totals(actor.state)).toEqual(before);
});

function expireTurnAccess() {
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(function afterTurnDeadline() {
    return now() + 2250;
  });
}

it('keeps a single-use rotation after the signed turn runs out of time', async () => {
  const wallClock = vi.spyOn(Date, 'now').mockReturnValue(issued * 1000);
  await signIn('bob');
  const signed = await signedModelRequest(path, JSON.stringify(modelRequest));
  const before = totals(signed.actor.state, signed.actor.now());
  const original = await storedText();
  duringRenewal = expireTurnAccess;
  renewalReply = function rotateOnlyOnce() {
    return refreshRequests === 1 ? rotatedReply() : revokedReply();
  };

  await expectPersonalRefusal(signed, { status: 'refused' });
  expect(responses).not.toHaveBeenCalled();
  expect(signed.actor.state.dispatches).toEqual([]);
  expect(signed.actor.state.reservations).toEqual([]);
  expect(totals(signed.actor.state, signed.actor.now())).toEqual(before);
  expect(refreshRequests).toBe(1);

  grants = await createChatGptGrantsFromFile(config, directory, responses);
  wallClock.mockReturnValue((issued + 121) * 1000);
  const rotated = await storedText();
  expect(await invoke(status, 'bob')).toStrictEqual({
    status: 'connected', email: 'fixture@example.com',
  });
  expect(rotated === original).toBe(false);
  expect((await storedText()) === rotated).toBe(true);
  expect(refreshRequests).toBe(1);
  expect(await renew('bob')).toStrictEqual({ status: 'current', expiresAt: (issued + 3600) * 1000 });
  expect(refreshRequests).toBe(1);
});

async function signedWithFinalRead(duringRead: (actor: BudgetActor) => void | Promise<void>) {
  const secrets = storage.providerSecrets(directory);
  vi.spyOn(storage, 'providerSecrets').mockReturnValueOnce(secrets);
  grants = await createChatGptGrantsFromFile(config, directory, responses);
  await signIn('bob');
  const read = secrets.read.bind(secrets);
  async function delayedRead(reference: string) {
    const encrypted = await read(reference);
    await duringRead(signed.actor);
    return encrypted;
  }
  function afterDispatch() {
    vi.spyOn(secrets, 'read').mockImplementationOnce(delayedRead);
    return Promise.resolve();
  }
  const signed = await signedModelRequest(path, JSON.stringify(modelRequest), { afterDispatch });
  return signed;
}

it('allows an on-time send and a disconnect while the reply is pending', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  function justBeforeDeadline() {
    clock.mockReturnValue(1999);
  }
  const signed = await signedWithFinalRead(justBeforeDeadline);
  async function disconnectDuringReply() {
    expect(clock()).toBe(1999);
    expect(await invoke(disconnect, 'bob')).toStrictEqual({ status: 'ready' });
    return streamedReply();
  }
  responses.mockImplementationOnce(disconnectDuringReply);
  const result = await signed.post({ grants, confirmation: bobPlan });
  expect(result.status).toBe(200);
  expect(responses).toHaveBeenCalledTimes(1);
  expect((await invoke(status, 'bob')).status).toBe('ready');
});

it.each([2000, 2001])('blocks a final grant read ending at %i ms and keeps the rotation',
  async elapsed => {
    vi.spyOn(Date, 'now').mockReturnValue(issued * 1000);
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    function reachDeadline() {
      clock.mockReturnValue(elapsed);
    }
    const signed = await signedWithFinalRead(reachDeadline);
    responses.mockResolvedValueOnce(streamedReply());
    const before = totals(signed.actor.state, signed.actor.now());

    await expectPersonalRefusal(signed, { status: 'refused' });
    expect(clock()).toBe(elapsed);
    await expectPaidRetryRefused(signed, before);
    grants = await createChatGptGrantsFromFile(config, directory, responses);
    const recovered = await signed.restart();
    const replay = await recovered.post({ grants, confirmation: bobPlan });
    expect(replay.status).toBe(403);
    expect(recovered.actor.state.dispatches).toHaveLength(1);
    expect(await renew('bob')).toStrictEqual({ status: 'current', expiresAt: (issued + 3600) * 1000 });
    expect(refreshRequests).toBe(1);
    expect(responses).not.toHaveBeenCalled();
  });

it.each([
  { elapsed: 2000, offset: 0, loaded: false },
  { elapsed: 2001, offset: 0, loaded: false },
  { elapsed: 1999, offset: -500, loaded: false },
  { elapsed: 2000, offset: 500, loaded: false },
  { elapsed: 1999, offset: -500, loaded: true },
  { elapsed: 2001, offset: 500, loaded: true },
])('checks send at $elapsed ms with a $offset ms offset and loaded Memory $loaded', async timing => {
  const { elapsed, offset, loaded } = timing;
  const started = 5000;
  const processClock = vi.spyOn(performance, 'now').mockReturnValue(started);
  const clock = manualClock(started + offset);
  let deadline: number | undefined;
  let finalRead = false;
  function startFinalCheck() {
    finalRead = true;
  }
  const signed = await signedWithFinalRead(startFinalCheck);
  vi.spyOn(signed.actor.store.clock, 'now').mockImplementation(clock.now.bind(clock));
  const before = totals(signed.actor.state, signed.actor.now());
  const prepare = loadedMemory.prepareLoadedMemory;
  async function withSlowReferences(...parameters: Parameters<typeof prepare>) {
    const memory = await prepare(...parameters);
    // Simulate the time spent walking Memory references after the last permission check.
    async function confirm(...checks: Parameters<typeof memory.confirm>) {
      await memory.confirm(...checks);
      if (!finalRead) return;
      deadline = checks[0].deadline;
      clock.advance(elapsed);
      processClock.mockReturnValue(started + elapsed);
    }
    return { loaded, confirm };
  }
  vi.spyOn(loadedMemory, 'prepareLoadedMemory').mockImplementationOnce(withSlowReferences);
  responses.mockResolvedValueOnce(streamedReply());

  if (elapsed < 2000) {
    const result = await signed.post({ grants, confirmation: bobPlan });
    expect(result.status).toBe(200);
    expect(responses).toHaveBeenCalledTimes(1);
  } else {
    await expectPersonalRefusal(signed, { status: 'refused' });
    expect(responses).not.toHaveBeenCalled();
    await expectPaidRetryRefused(signed, before);
  }
  expect(deadline).toBe(started + offset + 2000);
  expect(clock.now()).toBe(started + offset + elapsed);
});

async function removeMember(actor: BudgetActor) {
  const subject = 'member-bob';
  const data = { memberId: 'bob', removedBy: 'admin' };
  const event = envelope(actor.silo, subject, 'member.removed', data);
  const expectedSequence = await actor.store.head(subject);
  const result = await actor.store.append({ event, expectedSequence });
  expect(result.status).toBe('appended');
}

it('refuses a send when membership ends during the final grant read', async () => {
  const signed = await signedWithFinalRead(removeMember);
  responses.mockResolvedValueOnce(streamedReply());
  await expectPersonalRefusal(signed, { status: 'refused' });
  expect(responses).not.toHaveBeenCalled();
  expect(signed.actor.state.dispatches).toHaveLength(1);
  expect(signed.actor.state.reservations).toEqual([]);
});

it('discards a late rotation after membership is removed', async () => {
  await signIn('bob');
  const signed = await signedModelRequest(path, JSON.stringify(modelRequest));
  const original = await storedText();
  duringRenewal = async function revokeDuringRenewal() {
    await removeMember(signed.actor);
    expireTurnAccess();
  };

  await expectPersonalRefusal(signed, { status: 'refused' });
  expect((await storedText()) === original).toBe(true);
  expect(responses).not.toHaveBeenCalled();
  expect(signed.actor.state.dispatches).toEqual([]);
  expect(signed.actor.state.reservations).toEqual([]);
  expect(refreshRequests).toBe(1);
});

it.each([
  { change: 'disconnect', reconnect: false, reuse: false, revoked: false },
  { change: 'relink with new tokens', reconnect: true, reuse: false, revoked: false },
  { change: 'relink with identical tokens', reconnect: true, reuse: true, revoked: false },
  { change: 'relink before a late revocation', reconnect: true, reuse: true, revoked: true },
  { change: 'relink after the turn expires', reconnect: true, reuse: true, revoked: false,
    expired: true },
])('stops a signed request during renewal on $change', async example => {
  vi.spyOn(Date, 'now').mockReturnValue(issued * 1000);
  const warn = vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  await signIn('bob');
  const signed = await signedModelRequest(path, JSON.stringify(modelRequest));
  const before = totals(signed.actor.state, signed.actor.now());
  responses.mockResolvedValueOnce(streamedReply());
  let replacement: string | undefined;
  duringRenewal = async function changeLink() {
    expect(await invoke(disconnect, 'bob')).toStrictEqual({ status: 'ready' });
    if (example.reconnect) {
      provider.state.reuseSignInTokens = example.reuse;
      await signIn('bob');
    }
    replacement = await storedText();
    if (example.expired) expireTurnAccess();
  };
  if (example.revoked) renewalReply = revokedReply;

  await expectPersonalRefusal(signed, { status: 'stale' });
  expect(refreshRequests).toBe(1);
  expect(responses).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
  expect(signed.warnings).toEqual([]);
  const recovered = await signed.restart();
  expect(recovered.actor.state.dispatches).toEqual([]);
  expect(recovered.actor.state.reservations).toEqual([]);
  expect(totals(recovered.actor.state, recovered.actor.now())).toEqual(before);

  expect(await storedText() === replacement).toBe(true);
  grants = await createChatGptGrantsFromFile(config, directory, responses);
  if (!example.reconnect) {
    expect(await invoke(status, 'bob')).toStrictEqual({ status: 'ready' });
    return;
  }
  expect(provider.state.signInCount).toBe(2);
  expect(await invoke(status, 'bob')).toStrictEqual({
    status: 'connected', email: 'fixture@example.com',
  });
  duringRenewal = function nothing() {};
  renewalReply = rotatedReply;
  expect(await renew('bob')).toStrictEqual({ status: 'renewed', expiresAt: (issued + 3600) * 1000 });
  const expected = example.reuse ? 'refresh-sign-in-1' : 'refresh-sign-in-2';
  expect(lastRefreshToken === expected).toBe(true);
});

it('stops a signed request on relink after dispatch and refuses a paid retry', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(issued * 1000);
  provider.state.reuseSignInTokens = true;
  await signIn('bob');
  responses.mockResolvedValueOnce(streamedReply());
  let replacement: string | undefined;
  /** Renew both links at the same instant so only their consent ids differ. */
  async function reconnect() {
    expect(await invoke(disconnect, 'bob')).toStrictEqual({ status: 'ready' });
    await signIn('bob');
    expect((await renew('bob')).status).toBe('renewed');
    replacement = await storedText();
  }
  const raw = JSON.stringify(modelRequest);
  const signed = await signedModelRequest(path, raw, { afterDispatch: reconnect });
  const before = totals(signed.actor.state, signed.actor.now());

  await expectPersonalRefusal(signed, { status: 'stale' });
  await expectPaidRetryRefused(signed, before);
  expect(provider.state.signInCount).toBe(2);
  expect(refreshRequests).toBe(2);
  expect(responses).not.toHaveBeenCalled();
  expect(await storedText() === replacement).toBe(true);
  grants = await createChatGptGrantsFromFile(config, directory, responses);
  expect((await invoke(status, 'bob')).status).toBe('connected');
});

it('keeps a lost signed model request uncertain and refuses a paid retry', async () => {
  vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  await signIn('bob');
  const { actor, post } = await signedModelRequest(path, JSON.stringify(modelRequest));
  const standIn = { grants, confirmation: bobPlan };
  responses.mockResolvedValueOnce(interruptedStream());
  const lost = await post(standIn);
  expect(lost.status).toBe(409);
  expect(lost.headers['x-opencrane-payer']).toBe('chatgpt');
  expect(JSON.parse(lost.body)).toStrictEqual({ status: 'uncertain' });
  const paid = await post(undefined, '/authorize');
  expect(paid.status).toBe(403);
  expect(paid.headers['x-reservation-id']).toBeUndefined();
  expect(responses).toHaveBeenCalledTimes(1);
  expect(actor.state.dispatches).toHaveLength(1);
  expect(actor.state.reservations).toEqual([]);
});

it.each([
  { reason: 'the member declined', confirmed: false, sessionId: 'thread' },
  { reason: 'the thread changed', confirmed: true, sessionId: 'other' },
])('refuses a signed model request before renewal when $reason', async example => {
  await signIn('bob');
  const metadata = { payer: 'chatgpt', confirmed: 'true' };
  const raw = JSON.stringify({ ...modelRequest, client_metadata: metadata });
  const { actor, post } = await signedModelRequest(path, raw);
  const plan = { ...bobPlan, confirmed: example.confirmed };
  const standIn = { grants, confirmation: plan };
  const result = await post(standIn, '/v1/responses', example.sessionId);
  expect(result.status).toBe(403);
  expect(result.headers['x-opencrane-payer']).toBeUndefined();
  expect(result.headers['x-reservation-id']).toBeUndefined();
  expect(refreshRequests).toBe(0);
  expect(responses).not.toHaveBeenCalled();
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
});

it('keeps a signed model request on the organisation gateway without a stand-in', async () => {
  await signIn('bob');
  const metadata = { payer: 'chatgpt', confirmed: 'true' };
  const raw = JSON.stringify({ ...modelRequest, client_metadata: metadata });
  const { actor, post } = await signedModelRequest(path, raw);
  const direct = await post();
  expect(direct.status).toBe(404);
  expect(actor.state.reservations).toEqual([]);
  const decision = await post(undefined, '/authorize');
  expect(decision.status).toBe(200);
  expect(decision.headers['x-opencrane-payer']).toBeUndefined();
  expect(decision.body).toBe('{}');
  expect(actor.state.reservations).toHaveLength(1);
  const reservation = actor.state.reservations[0]!;
  expect(decision.headers['x-reservation-id']).toBe(reservation.id);
  expect(actor.state.dispatches).toMatchObject([{ reservationId: reservation.id,
    modelCall: { model: 'gpt-6.1-sol', requesterId: 'bob' } }]);
  expect(refreshRequests).toBe(0);
  expect(responses).not.toHaveBeenCalled();
});

it('never grants paid forwarding for a signed model request with a personal stand-in', async () => {
  await signIn('bob');
  const { actor, post } = await signedModelRequest(path, JSON.stringify(modelRequest));
  const standIn = { grants, confirmation: bobPlan };
  const decision = await post(standIn, '/authorize');
  expect(decision.status).toBe(404);
  expect(decision.headers['x-reservation-id']).toBeUndefined();
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
  expect(refreshRequests).toBe(0);
  expect(responses).not.toHaveBeenCalled();
});

const managed = { organisationKey: 'organisation-fixture' };
const managedRoute = '/authorize/models/managed';

/** Check that neither payer supplied a credential or permission to send. */
function expectNoPermit(result: { headers: Record<string, unknown>; body: string }) {
  expect(result.headers['x-opencrane-payer']).toBeUndefined();
  expect(result.headers['x-provider-key']).toBeUndefined();
  expect(result.headers['x-reservation-id']).toBeUndefined();
  const wire = JSON.stringify(result);
  expect(wire).not.toContain(managed.organisationKey);
  expect(wire).not.toMatch(/access-|refresh-|Bearer /u);
}

it('refuses a personal reply for a signed managed turn before renewal or payment', async () => {
  await signIn('bob');
  const raw = JSON.stringify(modelRequest);
  const { actor, post } = await signedModelRequest(path, raw, { managed });
  const standIn = { grants, confirmation: bobPlan };
  responses.mockImplementationOnce(developmentReply);
  const reply = await post(standIn);
  expect(reply.status).toBe(403);
  const refusal = { error: 'Managed provider calls are not available yet' };
  expect(JSON.parse(reply.body)).toMatchObject(refusal);
  expect(reply.headers['x-opencrane-decision']).toBe('refused');
  expectNoPermit(reply);

  const forwarding = await post(standIn, managedRoute);
  expect(forwarding.status).toBe(404);
  expectNoPermit(forwarding);
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
  expect(refreshRequests).toBe(0);
  expect(responses).not.toHaveBeenCalled();
});

it('requires an organisation reservation and key for a signed managed turn', async () => {
  await signIn('bob');
  const metadata = { payer: 'chatgpt', confirmed: 'true' };
  const raw = JSON.stringify({ ...modelRequest, client_metadata: metadata });
  const { actor, post } = await signedModelRequest(path, raw, { managed });
  const decision = await post(undefined, managedRoute);
  expect(decision.status).toBe(200);
  expect(decision.body).toBe('{}');
  expect(decision.headers['x-opencrane-payer']).toBeUndefined();
  expect(decision.headers['x-provider-key'] === managed.organisationKey).toBe(true);
  expect(actor.state.reservations).toHaveLength(1);
  const reservation = actor.state.reservations[0]!;
  expect(decision.headers['x-reservation-id']).toBe(reservation.id);
  expect(decision.headers['x-request-id']).toBe(reservation.call.requestId);
  expect(reservation.call).toMatchObject({ providerId: 'primary', model: 'gpt-6.1-sol',
    requesterId: 'bob', conversationId: 'private', turnId: 'turn', payingGroupId: 'sales' });
  expect(reservation.call.bindingSequence).toBeGreaterThan(0);
  expect(actor.state.dispatches).toMatchObject([
    { reservationId: reservation.id, modelCall: reservation.call },
  ]);
  expect(JSON.stringify(decision)).not.toMatch(/access-|refresh-|Bearer /u);
  expect(refreshRequests).toBe(0);
  expect(responses).not.toHaveBeenCalled();
});

it.each([
  { reason: 'a missing key', organisationKey: undefined, status: 403 },
  { reason: 'a zero budget', ...managed, ceilingCents: 0, status: 402 },
])('refuses a signed managed turn with $reason despite a linked plan', async example => {
  await signIn('bob');
  const raw = JSON.stringify(modelRequest);
  const { actor, post } = await signedModelRequest(path, raw, { managed: example });
  if ('ceilingCents' in example) {
    await actor.configure({ scope: 'global', ceilingCents: example.ceilingCents, setBy: 'admin' });
  }
  const decision = await post(undefined, managedRoute);
  expect(decision.status).toBe(example.status);
  expect(decision.headers['x-opencrane-decision']).toBe('refused');
  expectNoPermit(decision);
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
  expect(refreshRequests).toBe(0);
  expect(responses).not.toHaveBeenCalled();
});

it('uses Bob’s own confirmation at model admission for his private chat', async () => {
  const raw = JSON.stringify(modelRequest);
  const scenario = { privateChat: true };
  const { actor, binding, identity, request } = await modelAdmissionFixture(raw, scenario);
  const admitted = await modelAdmission(actor, binding, identity, request, bobPlan);
  const { reply, ...result } = admitted;
  expect(result).toStrictEqual({ payer: 'chatgpt', memberId: 'bob', request: modelRequest });
  expect(reply).toBeTypeOf('function');
});

/** Admit Bob's private question with the same store he used for sign-in. */
async function privateTurn(changes: Pick<AdmissionScenario, 'change'> = {}) {
  await signIn('bob');
  const raw = JSON.stringify(modelRequest);
  const scenario = { privateChat: true, ...changes };
  const fixture = await modelAdmissionFixture(raw, scenario);
  const { actor, binding, identity, request, openAliceChat, prepareBobCall } = fixture;
  await actor.start();
  /** Make a new decision for the same turn, including after an actor restart. */
  async function admit(current: BudgetActor) {
    const admitted = await modelAdmission(current, binding, identity, request, bobPlan);
    if (admitted.payer !== 'chatgpt' || !admitted.reply) throw new Error('Missing private reply');
    return admitted.reply;
  }
  return { actor, reply: await admit(actor), admit, openAliceChat, prepareBobCall };
}

it('admits one private ChatGPT turn before sending without an organisation charge', async () => {
  const { actor, reply } = await privateTurn();
  const before = totals(actor.state);
  let admittedAtSend = false;
  /** Record what the provider can observe at the instant it receives the request. */
  function respond() {
    admittedAtSend = actor.state.dispatches.length === 1 && actor.state.reservations.length === 0;
    const answer = new Response(firstDelta + completed, { headers: eventHeaders });
    return Promise.resolve(answer);
  }
  responses.mockImplementation(respond);
  expect(await reply(grants)).toStrictEqual({ status: 'completed', text: 'Hello.' });
  expect(refreshRequests).toBe(1);
  expect(responses).toHaveBeenCalledTimes(1);
  expect(admittedAtSend).toBe(true);
  const [sent] = responses.mock.calls[0]!;
  expect(await sent.json()).toStrictEqual({
    model: 'gpt-6.1-sol', input: 'Say hello.', stream: true, store: false,
  });
  expect(actor.state.dispatches).toHaveLength(1);
  const [dispatch] = actor.state.dispatches;
  expect(dispatch?.modelCall).toMatchObject({ requesterId: 'bob', model: 'chatgpt-plan',
    conversationId: 'private', turnId: 'turn', payingGroupId: 'sales' });
  expect(dispatch?.reservationId).toBeUndefined();
  expect(actor.state.reservations).toEqual([]);
  expect(totals(actor.state)).toEqual(before);
  expect(JSON.stringify(dispatch)).not.toMatch(/access-|refresh-|Say hello|Hello\./u);
});

/** Try the paid call without a reservation before allowing any simulated provider use. */
async function expectReservationRequired(actor: BudgetActor, modelCall: ModelCall,
  confirm: () => Promise<void>) {
  const dispatch = { callId: modelCall.requestId ?? 'paid', decisionId: 'decision',
    bodyDigest: 'a'.repeat(64), modelCall };
  await expect(actor.admitDispatch(dispatch, confirm))
    .rejects.toThrow('Paid calls need a reservation');
}

it('keeps a second member on the organisation budget up to its monthly cap', async () => {
  const { actor, reply, openAliceChat } = await privateTurn();
  await actor.configure({ scope: 'global', ceilingCents: 19, defaultPayingGroupId: 'sales',
    setBy: 'admin' });
  responses.mockResolvedValueOnce(new Response(firstDelta + completed, { headers: eventHeaders }));
  expect(await reply(grants)).toEqual({ status: 'completed', text: 'Hello.' });
  expect(actor.state.reservations).toEqual([]);

  const startAliceTurn = openAliceChat();
  // Reusing Bob's turn id in another chat must not carry his payer across.
  const first = await startAliceTurn('turn');
  await expectReservationRequired(actor, first.modelCall, first.fresh);
  const { reservationId } = await first.grant();
  const paidCall = { requesterId: 'alice', payingGroupId: 'sales', model: 'gpt-6.1-sol',
    turnId: 'turn', conversationId: 'alice-private' };
  expect(actor.state.reservations).toMatchObject([{ id: reservationId, call: paidCall }]);
  expect(actor.state.dispatches).toMatchObject([
    { modelCall: { requesterId: 'bob', model: 'chatgpt-plan' } },
    { reservationId, modelCall: paidCall },
  ]);
  expect(totals(actor.state, actor.now()).monthCents).toBe(0);

  // The simulated usage report reaches the limit exactly at the Sol tariff.
  await actor.effect(reservationId, { inputTokens: 90_000, outputTokens: 2000 });
  await actor.settleRecorded(reservationId, reservationId + ':effect.observed');
  expect(memberBudgetSummary(actor.state, 'alice', 'alice-helper', actor.now()))
    .toMatchObject({ usedCents: 19, leftCents: 0 });
  expect(memberBudgetSummary(actor.state, 'bob', 'helper', actor.now()))
    .toMatchObject({ usedCents: 0, models: [] });
  const next = await startAliceTurn('over-cap');
  await expect(next.grant()).rejects.toThrow('Silo spending cap reached (monthly)');
  const stopped = { conversationId: 'alice-private', turnId: 'over-cap' };
  expect(actor.state.stoppedWork).toMatchObject([stopped]);
  expect(actor.state.reservations).toHaveLength(1);
  expect(actor.state.dispatches).toHaveLength(2);
  expect(responses).toHaveBeenCalledTimes(1);
});

it('refuses to replay a lost private ChatGPT turn after the budget actor restarts', async () => {
  const { actor, reply, admit } = await privateTurn();
  responses.mockResolvedValueOnce(interruptedStream());
  responses.mockResolvedValueOnce(streamedReply());
  expect(await reply(grants)).toStrictEqual({ status: 'uncertain' });
  const recovered = new BudgetActor(actor.store, actor.silo);
  await recovered.start();
  const retry = await admit(recovered);
  expect(await retry(grants)).toStrictEqual({ status: 'refused' });
  expect(responses).toHaveBeenCalledTimes(1);
  expect(recovered.state.dispatches).toHaveLength(1);
  expect(recovered.state.reservations).toEqual([]);
  expect(totals(recovered.state).monthCents).toBe(0);
});

it('refuses organisation payment after a lost private ChatGPT reply and restart', async () => {
  const { actor, reply, prepareBobCall } = await privateTurn();
  responses.mockResolvedValueOnce(interruptedStream());
  expect(await reply(grants)).toStrictEqual({ status: 'uncertain' });
  const recovered = new BudgetActor(actor.store, actor.silo, actor.now);
  await recovered.start();

  await expect(prepareBobCall(recovered)).rejects.toThrow(CallRetryRefused);
  expect(recovered.state.reservations).toEqual([]);
  expect(recovered.state.dispatches).toMatchObject([
    { modelCall: { model: 'chatgpt-plan', conversationId: 'private', turnId: 'turn' } },
  ]);
  expect(totals(recovered.state, recovered.now()).monthCents).toBe(0);
  expect(responses).toHaveBeenCalledTimes(1);

  const next = await prepareBobCall(recovered, 'next');
  const { reservationId } = await next.grant();
  expect(recovered.state.reservations).toMatchObject([{ id: reservationId, call: { turnId: 'next' } }]);
});

it('refuses a pending organisation reservation after a lost private ChatGPT reply', async () => {
  const { actor, reply, prepareBobCall } = await privateTurn();
  const pending = await prepareBobCall(actor);
  responses.mockResolvedValueOnce(interruptedStream());
  expect(await reply(grants)).toStrictEqual({ status: 'uncertain' });

  await expect(pending.grant()).rejects.toThrow(CallRetryRefused);
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toHaveLength(1);
  expect(responses).toHaveBeenCalledTimes(1);
});

it('refuses a pending private ChatGPT reply when the organisation reserved first', async () => {
  const { actor, reply, prepareBobCall } = await privateTurn();
  const paid = await prepareBobCall(actor);
  const reservationId = await actor.beginCall(paid.modelCall, paid.fresh);
  responses.mockResolvedValueOnce(streamedReply());

  expect(await reply(grants)).toStrictEqual({ status: 'refused' });
  expect(responses).not.toHaveBeenCalled();
  expect(actor.state.dispatches).toEqual([]);
  expect(actor.state.reservations).toMatchObject([{ id: reservationId, call: paid.modelCall }]);
});

it('sends a private ChatGPT turn once when two decisions race', async () => {
  const { actor, reply, admit } = await privateTurn();
  const other = await admit(actor);
  responses.mockResolvedValueOnce(streamedReply());
  const results = await Promise.all([reply(grants), other(grants)]);
  expect(results).toContainEqual({ status: 'completed', text: 'Hello, Alice.' });
  expect(results).toContainEqual({ status: 'refused' });
  expect(responses).toHaveBeenCalledTimes(1);
  expect(actor.state.dispatches).toHaveLength(1);
  expect(actor.state.reservations).toEqual([]);
});

it('requires a paid reservation for an organisation call on the same private ChatGPT turn', async () => {
  const raw = JSON.stringify(modelRequest);
  const scenario = { privateChat: true };
  const { actor, binding, identity, request } = await modelAdmissionFixture(raw, scenario);
  await actor.start();
  const result = await modelAdmission(actor, binding, identity, request);
  if (result.payer !== 'organisation') throw new Error('Expected an organisation call');
  await expectReservationRequired(actor, result.call, request.fresh);
  expect(actor.state.dispatches).toEqual([]);
  expect(responses).not.toHaveBeenCalled();
});

it.each([
  { change: 'Stop', dispatches: 0 },
  { change: 'model revocation', dispatches: 1 },
] as const)('blocks a private ChatGPT turn on $change before send', async example => {
  const { actor, reply } = await privateTurn({ change: example.change });
  responses.mockResolvedValueOnce(streamedReply());
  expect(await reply(grants)).toStrictEqual({ status: 'refused' });
  expect(responses).not.toHaveBeenCalled();
  expect(actor.state.dispatches).toHaveLength(example.dispatches);
  expect(actor.state.reservations).toEqual([]);
});

it.each([
  ['the parent has no creation event', { parent: 'missing' }, FirstEventRefused],
  ['the parent is a direct chat', { parent: 'direct' }, AuthorityRefused],
  ['the shared turn lacks its sharing class', { omitSharingClass: true }, AuthorityRefused],
  ['the group creator has left the silo', { creatorRemoved: true }, MemberAccessRefused],
] as const)('refuses personal model admission when %s', async (_, scenario, refusal) => {
  const raw = JSON.stringify(modelRequest);
  const { actor, binding, identity, request } = await modelAdmissionFixture(raw, scenario);
  await expect(modelAdmission(actor, binding, identity, request, confirmation))
    .rejects.toThrow(refusal);
});

it('checks Bob’s model access at model admission for Alice’s group chat', async () => {
  const raw = JSON.stringify(modelRequest);
  const { actor, binding, identity, request, permissions } = await modelAdmissionFixture(raw);
  const admitted = await modelAdmission(actor, binding, identity, request, confirmation);
  expect(admitted).toEqual({ payer: 'chatgpt', memberId: 'alice', request: modelRequest });
  expect(permissions).toHaveBeenCalledWith('person', 'bob', 'model', 'gpt-6.1-sol');
  expect(permissions).toHaveBeenCalledWith('assistant', 'helper', 'model', 'gpt-6.1-sol');
  expect(actor.state.reservations).toEqual([]);
});

it.each([
  ['the child requester', { memberId: 'bob' }],
  ['an unconfirmed plan', { confirmed: false }],
  ['another silo', { silo: 'other' }],
  ['another conversation', { conversationId: 'parent' }],
  ['another turn', { turnId: 'earlier' }],
  ['another model', { model: 'gpt-6-luna' }],
] as const)('refuses personal model admission for %s without changing payer', async (_, change) => {
  const raw = JSON.stringify(modelRequest);
  const { actor, binding, identity, request } = await modelAdmissionFixture(raw);
  const invalid = { ...confirmation, ...change };
  await expect(modelAdmission(actor, binding, identity, request, invalid))
    .rejects.toThrow(AuthorityRefused);
  expect(actor.state.reservations).toEqual([]);
});

it.each(['person', 'assistant'] as const)(
  'refuses personal model admission after the %s loses model access', async denied => {
    const raw = JSON.stringify(modelRequest);
    const { actor, binding, identity, request, permissions } = await modelAdmissionFixture(raw);
    /** Leave every permission except the selected model grant intact. */
    function checkModel(kind: 'person' | 'assistant') {
      return Promise.resolve({ allowed: kind !== denied, status: 'ok' as const });
    }
    permissions.mockImplementation(checkModel);
    await expect(modelAdmission(actor, binding, identity, request, confirmation))
      .rejects.toThrow(ModelAccessRefused);
  });

/** Split an event across reads, as a provider can do on the wire. */
function streamedReply() {
  const chunks = [
    'event: response.output_text.delta\r\ndata: {"type":"response.output_text.delta","del',
    'ta":"Hello, "}\r\n\r\ndata: {"type":"response.output_text.delta","delta":"Alice."}\n\n',
    'event: response.completed\ndata: {"type":"response.completed",' +
      '"response":{"status":"completed","model":"gpt-6.1-sol"}}\n\n',
  ];
  function startStream(controller: ReadableStreamDefaultController<Uint8Array>) {
    for (const chunk of chunks) controller.enqueue(Buffer.from(chunk));
    controller.close();
  }
  const stream = new ReadableStream({ start: startStream });
  return new Response(stream, { headers: eventHeaders });
}

async function replyAfterRenewal() {
  await signIn();
  responses.mockResolvedValueOnce(streamedReply());
  const result = await grants.reply('one', 'alice', modelRequest, fresh);
  expect(result).toStrictEqual({ status: 'completed', text: 'Hello, Alice.' });
  expect(refreshRequests).toBe(1);
  expect(responses).toHaveBeenCalledTimes(1);
  const [request] = responses.mock.calls[0]!;
  expect(request.url).toBe('https://api.openai.com/v1/responses');
  expect(request.method).toBe('POST');
  expect(request.redirect).toBe('error');
  expect(request.headers.get('authorization') === 'Bearer access-rotated').toBe(true);
  expect(request.headers.get('accept')).toBe('text/event-stream');
  expect(request.headers.get('content-type')).toBe('application/json');
  expect(await request.json()).toStrictEqual({
    model: 'gpt-6.1-sol', input: 'Say hello.', stream: true, store: false,
  });
  expect((await renew()).status).toBe('current');
  expect(refreshRequests).toBe(1);
}
it('reads one personal Responses stream with the renewed grant', replyAfterRenewal);

/** Simulate a connection that disappears once a partial answer has arrived. */
function interruptedStream() {
  const partial = 'data: {"type":"response.output_text.delta","delta":"Private draft"}\n\n';
  function startReply(controller: ReadableStreamDefaultController<Uint8Array>) {
    controller.enqueue(Buffer.from(partial));
  }
  function loseConnection() {
    throw new Error('Lost reply with access-rotated');
  }
  const stream = new ReadableStream({ start: startReply, pull: loseConnection });
  return new Response(stream, { headers: eventHeaders });
}

async function lostPersonalReply(loss: string) {
  const warn = vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  await signIn();
  vi.mocked(fetch).mockClear();
  if (loss === 'before headers') {
    responses.mockRejectedValueOnce(new Error('Lost reply with access-rotated'));
  } else if (loss === 'during streaming') {
    responses.mockResolvedValueOnce(interruptedStream());
  } else {
    const partial = 'data: {"type":"response.output_text.delta","delta":"Private draft"}\n\n';
    responses.mockResolvedValueOnce(new Response(partial, { headers: eventHeaders }));
  }
  const result = await grants.reply('one', 'alice', modelRequest, fresh);
  expect(result).toStrictEqual({ status: 'uncertain' });
  expect(warn.mock.calls).toStrictEqual([
    [{ operation: 'reply', category: 'unavailable' }, 'ChatGPT link failed'],
  ]);
  expect((await renew()).status).toBe('current');
  expect(refreshRequests).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(responses).toHaveBeenCalledTimes(1);
}
it.each(['before headers', 'during streaming', 'before completion'])(
  'never retries or switches payer after a personal Responses loss %s', lostPersonalReply);

const limitCode = 'subscription_sharing_usage_limit_exceeded';
const unavailableCode = 'subscription_sharing_usage_unavailable';
const limitBody = JSON.stringify({
  error: { code: limitCode, message: 'Private draft', detail: 'access-rotated',
    reset_at: 3_600, remaining_percent: 0, manageUsageUrl: 'https://untrusted.example.com' },
});
const temporaryLimit = { status: 'rate_limited' };
const http429Refusals = [
  { kind: 'a confirmed limit', status: 429, body: limitBody,
    expected: { status: 'usage_limit', manageUsageUrl: 'https://chatgpt.com/settings/usage' } },
  { kind: 'a bare 429', status: 429, body: null, expected: temporaryLimit },
  { kind: 'a misleading message and detail', status: 429,
    body: JSON.stringify({ error: { code: 'rate_limit', message: limitCode, detail: limitCode } }),
    expected: temporaryLimit },
  { kind: 'a similar code', status: 429,
    body: JSON.stringify({ error: { code: limitCode + '_other' } }), expected: temporaryLimit },
  { kind: 'a code outside error', status: 429,
    body: JSON.stringify({ code: limitCode }), expected: temporaryLimit },
  { kind: 'invalid JSON', status: 429, body: 'Private draft', expected: temporaryLimit },
  { kind: 'an oversized error', status: 429,
    body: JSON.stringify({ error: { code: limitCode, message: 'é'.repeat(16_384) } }),
    expected: temporaryLimit },
  { kind: 'an unavailable code on HTTP 429', status: 429,
    body: JSON.stringify({ error: { code: unavailableCode } }), expected: temporaryLimit },
];
const usageRefusals = [
  ...http429Refusals,
  { kind: 'an unavailable usage service', status: 503,
    body: JSON.stringify({ error: { code: unavailableCode, message: 'refresh-rotated' } }),
    expected: { status: 'usage_unavailable' } },
  { kind: 'a limit code on HTTP 503', status: 503, body: limitBody,
    expected: { status: 'uncertain' } },
];

it.each(http429Refusals)('keeps a signed 429 private and refuses payment after $kind', async example => {
  const warn = vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  await signIn('bob');
  const signed = await signedModelRequest(path, JSON.stringify(modelRequest));
  const before = totals(signed.actor.state, signed.actor.now());
  const headers = { 'retry-after': '3600', 'x-provider-detail': 'Private draft' };
  responses.mockResolvedValueOnce(new Response(example.body, { status: example.status, headers }));

  await expectPersonalRefusal(signed, example.expected);
  expect((await invoke(status, 'bob')).status).toBe('connected');
  await expectPaidRetryRefused(signed, before);
  expect(refreshRequests).toBe(1);
  expect(responses).toHaveBeenCalledTimes(1);
  expectSafeReplyWarnings([...signed.warnings, ...warn.mock.calls]);
});

/** Allow a diagnostic for an unreadable response without exposing the provider's error. */
function expectSafeReplyWarnings(warnings: readonly unknown[]) {
  for (const entry of warnings) {
    expect(entry).toStrictEqual([{ operation: 'reply', category: 'unavailable' }, 'ChatGPT link failed']);
  }
}

async function keepsGrantAfterRefusal(example: typeof usageRefusals[number]) {
  const warn = vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  await signIn();
  await renew();
  const before = await storedText();
  vi.mocked(fetch).mockClear();
  const headers = { 'content-type': 'application/json', 'retry-after': '3600' };
  const refusal = new Response(example.body, { status: example.status, headers });
  responses.mockResolvedValueOnce(refusal);

  const result = await grants.reply('one', 'alice', modelRequest, fresh);
  expect(result).toStrictEqual(example.expected);
  expect(await storedText()).toBe(before);
  expect((await invoke(status)).status).toBe('connected');
  expect(responses).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
  expectSafeReplyWarnings(warn.mock.calls);
}
it.each(usageRefusals)('keeps the grant without replay after personal Responses returns $kind',
  keepsGrantAfterRefusal);

const firstDelta = 'data: {"type":"response.output_text.delta","delta":"Hello."}\n\n';
const completed = 'data: {"type":"response.completed",' +
  '"response":{"status":"completed","model":"gpt-6.1-sol"}}\n\n';
const recall = { type: 'function_call', name: 'recall', namespace: 'mcp__memory',
  arguments: '{"scopeId":"test"}', call_id: 'recall1' };
const toolOffer = { type: 'namespace', name: 'mcp__memory',
  tools: [{ type: 'function', name: 'recall', parameters: {} }] };
const toolRequest = { ...modelRequest, tools: [toolOffer] };

function toolReply(call: unknown = recall) {
  const done = { type: 'response.output_item.done', item: call };
  const stream = 'data: ' + JSON.stringify(done) + '\n\n' + completed;
  return new Response(stream, { headers: eventHeaders });
}

function withOutput(call = recall, callId = call.call_id) {
  const output = { type: 'function_call_output', call_id: callId, output: 'Blue' };
  const input = [{ role: 'user', content: 'Which colour?' }, call, output];
  return JSON.stringify({ ...toolRequest, input });
}

it('uses the matching tool result once on the same signed personal turn', async () => {
  await signIn('bob');
  const signed = await signedModelRequest(path, JSON.stringify(toolRequest));
  const standIn = { grants, confirmation: bobPlan };
  responses.mockResolvedValueOnce(toolReply());
  const first = await signed.post(standIn);
  expect(first.status).toBe(200);
  expect(readModelEvents(first.body)).toContainEqual({
    type: 'response.output_item.done', item: recall,
  });
  const follow = signed.post.bind(undefined, standIn, '/v1/responses', undefined);
  expect((await follow(withOutput(recall, 'other'))).status).toBe(403);
  expect((await follow(withOutput({ ...recall, arguments: '{}' }))).status).toBe(403);
  expect(responses).toHaveBeenCalledOnce();
  responses.mockResolvedValueOnce(streamedReply());
  const next = await follow(withOutput());
  expect(next.status).toBe(200);
  expect(next.headers['x-opencrane-payer']).toBe('chatgpt');
  expect((await follow(withOutput())).status).toBe(403);
  expect(responses).toHaveBeenCalledTimes(2);
  expect(signed.actor.state.reservations).toHaveLength(0);
  expect(signed.actor.state.dispatches).toHaveLength(2);
});

it('refuses replay after a lost tool follow-up, including on restart and in parallel', async () => {
  await signIn('bob');
  const signed = await signedModelRequest(path, JSON.stringify(toolRequest));
  const standIn = { grants, confirmation: bobPlan };
  responses.mockResolvedValueOnce(toolReply());
  expect((await signed.post(standIn)).status).toBe(200);
  const recovered = await signed.restart();
  const follow = recovered.post.bind(undefined, standIn, '/v1/responses', undefined);
  responses.mockRejectedValueOnce(new Error('Connection closed'));
  const outcomes = await Promise.all([follow(withOutput()), follow(withOutput())]);
  const codes = outcomes.map(result => result.status);
  expect(codes).toContain(403);
  expect(codes).toContain(409);
  const restart = await signed.restart();
  const replay = await restart.post(standIn, '/v1/responses', undefined, withOutput());
  expect(replay.status).toBe(403);
  expect(responses).toHaveBeenCalledTimes(2);
  expect(restart.actor.state.reservations).toHaveLength(0);
});

it('forwards a deferred local tool call and uses the matching output without a company charge',
  async () => {
    await signIn('bob');
    const format = { type: 'grammar', syntax: 'lark', definition: 'start: "recall"' };
    const tools = [{ type: 'custom', name: 'exec', format }];
    const offered = { ...modelRequest, tools: [{ type: 'namespace', name: 'functions', tools }] };
    const signed = await signedModelRequest(path, JSON.stringify(offered));
    const standIn = { grants, confirmation: bobPlan };
    const item = { type: 'custom_tool_call', name: 'exec', namespace: 'functions',
      input: 'recall', call_id: 'exec1' };
    responses.mockResolvedValueOnce(toolReply(item));
    const first = await signed.post(standIn);
    expect(readModelEvents(first.body)).toContainEqual({ type: 'response.output_item.done', item });
    const output = { type: 'custom_tool_call_output', call_id: 'exec1', output: 'Blue' };
    const raw = JSON.stringify({ ...offered, input: [item, output] });
    responses.mockResolvedValueOnce(streamedReply());
    const reply = await signed.post(standIn, '/v1/responses', undefined, raw);
    expect(reply.status).toBe(200);
    expect(responses).toHaveBeenCalledTimes(2);
    expect(signed.actor.state.reservations).toHaveLength(0);
  });

it.each([
  { kind: 'missing offer', change: { name: 'other' } },
  { kind: 'wrong server', change: { namespace: 'mcp__other' } },
  { kind: 'credential in arguments', change: { arguments: 'access-rotated' } },
  { kind: 'credential in identifier', change: { id: 'refresh-rotated' } },
  { kind: 'unfinished call', change: { status: 'in_progress' } },
])('does not release a personal tool request with $kind', async ({ change }) => {
  await signIn('bob');
  const signed = await signedModelRequest(path, JSON.stringify(toolRequest));
  const standIn = { grants, confirmation: bobPlan };
  responses.mockResolvedValueOnce(toolReply({ ...recall, ...change }));
  const first = await signed.post(standIn);
  expect(first.status).toBe(409);
  expect(JSON.parse(first.body)).toEqual({ status: 'uncertain' });
  const retry = await signed.post(standIn, '/v1/responses', undefined, withOutput());
  expect(retry.status).toBe(403);
  expect(responses).toHaveBeenCalledOnce();
});

const unsafeReplies = [
  { kind: 'an HTTP refusal', body: firstDelta + completed, status: 503 },
  { kind: 'a different media type', body: firstDelta + completed, type: 'text/plain' },
  { kind: 'an unfinished event', body: firstDelta + completed.trimEnd() },
  { kind: 'a failed response', body: firstDelta + 'data: {"type":"response.failed"}\n\n' + completed },
  { kind: 'a different model', body: firstDelta + completed.replace('gpt-6.1-sol', 'other') },
  { kind: 'no answer', body: completed },
  { kind: 'a split credential', body: 'data: {"type":"response.output_text.delta","delta":"access-"}\n\n' +
    'data: {"type":"response.output_text.delta","delta":"rotated"}\n\n' + completed },
  { kind: 'a refresh token', body: firstDelta.replace('Hello.', 'refresh-rotated') + completed },
];

async function discardsUnsafeReply(example: typeof unsafeReplies[number]) {
  const warn = vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  await signIn();
  const headers = { 'content-type': example.type ?? 'text/event-stream' };
  const reply = new Response(example.body, { status: example.status ?? 200, headers });
  responses.mockResolvedValueOnce(reply);
  const result = await grants.reply('one', 'alice', modelRequest, fresh);
  expect(result.status).toBe('uncertain');
  expect(result).toStrictEqual({ status: 'uncertain' });
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/access-|refresh-|rotated|Hello/u);
  expect(responses).toHaveBeenCalledTimes(1);
}
it.each(unsafeReplies)('discards a personal Responses stream with $kind', discardsUnsafeReply);

async function refusesBeforeSending() {
  await signIn();
  await renew();
  responses.mockResolvedValueOnce(streamedReply());
  const check = vi.fn<() => Promise<void>>(refuseAccess);
  check.mockResolvedValueOnce(undefined);
  const result = await grants.reply('one', 'alice', modelRequest, check);
  expect(result).toStrictEqual({ status: 'refused' });
  expect(responses).not.toHaveBeenCalled();
}
it('rechecks access before a personal Responses call with a current grant', refusesBeforeSending);

async function relinksBeforeSending() {
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(issued * 1000);
  await signIn();
  await renew();
  responses.mockResolvedValueOnce(streamedReply());
  async function reconnect() {
    expect(await invoke(disconnect)).toStrictEqual({ status: 'ready' });
    await signIn();
    renewalReply = function replacement() {
      return Response.json({ access_token: 'access-relinked', refresh_token: 'refresh-relinked',
        token_type: 'Bearer', expires_in: 3600, scope });
    };
    expect((await renew()).status).toBe('renewed');
  }
  const check = vi.fn(reconnect);
  check.mockResolvedValueOnce(undefined);
  const result = await grants.reply('one', 'alice', modelRequest, check);
  expect(result).toStrictEqual({ status: 'stale' });
  expect(responses).not.toHaveBeenCalled();
  expect((await renew()).status).toBe('current');
}
it('refuses a personal Responses call if a new grant has the same expiry', relinksBeforeSending);

async function refusesWithoutProvider() {
  grants = await createChatGptGrantsFromFile(config);
  await signIn();
  vi.mocked(fetch).mockClear();
  const result = await grants.reply('one', 'alice', modelRequest, fresh);
  expect(result).toStrictEqual({ status: 'unavailable' });
  expect(fetch).not.toHaveBeenCalled();
}
it('never contacts a default personal Responses provider', refusesWithoutProvider);

async function refusesBeforeRenewal() {
  await signIn();
  vi.mocked(fetch).mockClear();
  const unsafe = { ...modelRequest, tools: [{ type: 'web_search' }] };
  expect(await grants.reply('one', 'alice', unsafe, fresh)).toStrictEqual({ status: 'refused' });
  expect(await grants.reply('one', 'bob', modelRequest, fresh)).toStrictEqual({ status: 'missing' });
  expect(await grants.reply('two', 'alice', modelRequest, fresh)).toStrictEqual({ status: 'missing' });
  expect(fetch).not.toHaveBeenCalled();
  expect(responses).not.toHaveBeenCalled();
}
it('refuses unsupported tools or a different owner before a personal Responses call',
  refusesBeforeRenewal);

async function boundsPersonalRequest() {
  await signIn();
  const largeRequest = { ...modelRequest, input: 'é'.repeat(524_288) };
  const result = await grants.reply('one', 'alice', largeRequest, fresh);
  expect(result).toStrictEqual({ status: 'refused' });
  expect(refreshRequests).toBe(0);
  expect(responses).not.toHaveBeenCalled();
}
it('refuses an oversized personal Responses request before renewal', boundsPersonalRequest);

async function boundsPersonalReply() {
  await signIn();
  const oversized = firstDelta.replace('Hello.', 'é'.repeat(524_288)) + completed;
  responses.mockResolvedValueOnce(new Response(oversized, { headers: eventHeaders }));
  const result = await grants.reply('one', 'alice', modelRequest, fresh);
  expect(result.status).toBe('uncertain');
  expect(responses).toHaveBeenCalledTimes(1);
}
it('discards an oversized personal Responses stream', boundsPersonalReply);

it('reads an older encrypted grant without writing and keeps its consent across renewals', async () => {
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(issued * 1000);
  await signIn();
  const fixture = await inspectTestConsent(await storedText(), registration.encryptionKey);
  const legacy = await fixture.previousFormat();
  const [file] = await readdir(directory);
  await writeFile(directory + '/' + file, legacy);

  grants = await createChatGptGrantsFromFile(config, directory, responses);
  expect(await invoke(status)).toStrictEqual({ status: 'connected', email: 'fixture@example.com' });
  expect(await storedText() === legacy).toBe(true);
  expect(refreshRequests).toBe(0);
  expect(await renew()).toStrictEqual({ status: 'renewed', expiresAt: (issued + 3600) * 1000 });
  const saved = await inspectTestConsent(await storedText(), registration.encryptionKey);

  clock.mockReturnValue((issued + 3500) * 1000);
  grants = await createChatGptGrantsFromFile(config, directory, responses);
  expect(await renew()).toStrictEqual({ status: 'renewed', expiresAt: (issued + 7100) * 1000 });
  const renewed = await inspectTestConsent(await storedText(), registration.encryptionKey);
  expect(renewed.consentId === saved.consentId).toBe(true);
  expect(refreshRequests).toBe(2);
});

async function rotatesEncryptedGrant() {
  await signIn();
  const original = await inspectTestConsent(await storedText(), registration.encryptionKey);
  const result = await renew();
  expect(result.status).toBe('renewed');
  expect(JSON.stringify(result)).not.toMatch(/access-|refresh-/u);
  expect(lastRefreshToken).toBe('refresh-sign-in-1');
  expect(await readdir(directory)).toHaveLength(1);
  expect(await storedText()).not.toMatch(/access-|refresh-|account-1/u);
  const renewed = await inspectTestConsent(await storedText(), registration.encryptionKey);
  expect(renewed.consentId === original.consentId).toBe(true);
  const again = await renew();
  expect(again.status).toBe('current');
  expect(refreshRequests).toBe(1);
  expect(await invoke(status)).toEqual({ status: 'connected', email: 'fixture@example.com' });
}
it('rotates a grant near expiry into a new encrypted file without returning tokens',
  rotatesEncryptedGrant);

async function keepsCurrentGrant() {
  renewalReply = rotatedReply;
  await signIn();
  await renew();
  refreshRequests = 0;
  expect((await renew()).status).toBe('current');
  expect(refreshRequests).toBe(0);
}
it('leaves a grant with plenty of time left alone', keepsCurrentGrant);

async function singleFlight() {
  await signIn();
  const results = await Promise.all([renew(), renew(), renew()]);
  expect(refreshRequests).toBe(1);
  for (const result of results) expect(result.status).toBe('renewed');
}
it('sends one refresh request when several callers renew at once', singleFlight);

function refuseAccess() {
  return Promise.reject(new Error('Access revoked'));
}

async function refusesFirstCaller() {
  await signIn();
  const first = grants.renew('one', 'alice', refuseAccess);
  const [refused, allowed] = await Promise.all([first, renew()]);
  expect(refused).toEqual({ status: 'refused' });
  expect(allowed.status).toBe('renewed');
  expect(refreshRequests).toBe(1);
}
it('checks each caller even when the first caller lacks access', refusesFirstCaller);

async function refusesJoiningCaller() {
  await signIn();
  const started = Promise.withResolvers<void>();
  duringRenewal = started.resolve;
  const first = renew();
  await started.promise;
  const joining = grants.renew('one', 'alice', refuseAccess);
  expect((await first).status).toBe('renewed');
  expect(await joining).toEqual({ status: 'refused' });
  expect((await renew()).status).toBe('current');
  expect(refreshRequests).toBe(1);
}
it('checks each caller who joins while the provider is responding', refusesJoiningCaller);

/** Refuse the refresh token used by the pending request. */
function revokedReply() {
  return Response.json({ error: 'invalid_grant' }, { status: 400 });
}

async function separatesRevocation() {
  await signIn();
  renewalReply = revokedReply;
  expect(await renew()).toEqual({ status: 'revoked' });
  expect(await invoke(status)).toEqual({ status: 'expired' });
  expect(await renew()).toEqual({ status: 'revoked' });
  expect(refreshRequests).toBe(1);
  expect(await storedText()).not.toMatch(/access-|refresh-/u);
}
it('marks a refused refresh as revoked so the member must sign in again', separatesRevocation);

/** Return the given transient failure from the offline issuer. */
function transient(kind: string) {
  return function failTemporarily(): Response {
    if (kind === 'network') throw new TypeError('fetch failed');
    if (kind === 'malformed') return Response.json({ access_token: 'access-partial' });
    if (kind === 'client') return Response.json({ error: 'invalid_client' }, { status: 401 });
    return new Response('busy', { status: Number(kind) });
  };
}
async function keepsGrantOnTransientFailure(kind: string) {
  await signIn();
  const before = await storedText();
  renewalReply = transient(kind);
  expect(await renew()).toEqual({ status: 'unavailable' });
  expect(await storedText()).toBe(before);
  renewalReply = rotatedReply;
  expect((await renew()).status).toBe('renewed');
  expect(lastRefreshToken).toBe('refresh-sign-in-1');
}
it.each(['network', '503', '429', 'malformed', 'client'])(
  'keeps the grant and allows a later retry after a temporary %s failure',
  keepsGrantOnTransientFailure);

async function staleRefreshAfterDisconnect() {
  await signIn();
  duringRenewal = async function memberDisconnects() {
    expect(await invoke(disconnect)).toEqual({ status: 'ready' });
  };
  expect((await renew()).status).not.toBe('renewed');
  expect(await readdir(directory)).toEqual([]);
  expect(await invoke(status)).toEqual({ status: 'ready' });
}
it('cannot bring back a grant the member disconnected during renewal', staleRefreshAfterDisconnect);

async function staleRefreshAfterNewLink() {
  await signIn();
  duringRenewal = async function memberLinksAgain() {
    duringRenewal = function nothing() {};
    expect(await invoke(disconnect)).toEqual({ status: 'ready' });
    await signIn();
  };
  expect((await renew()).status).not.toBe('renewed');
  duringRenewal = function nothing() {};
  expect((await renew()).status).toBe('renewed');
  expect(lastRefreshToken).toBe('refresh-sign-in-2');
}
it('cannot replace a newer link made while the old grant was renewing', staleRefreshAfterNewLink);

async function respectsMembership() {
  await signIn();
  fresh.mockRejectedValueOnce(new Error('Access revoked'));
  expect(await renew()).toEqual({ status: 'refused' });
  expect(refreshRequests).toBe(0);
  const before = await storedText();
  duringRenewal = function membershipEnds() {
    fresh.mockRejectedValue(new Error('Access revoked'));
  };
  expect(await renew()).toEqual({ status: 'refused' });
  expect(await storedText()).toBe(before);
}
it('checks current membership before asking and before saving', respectsMembership);

async function respectsAccount() {
  await signIn();
  renewalReply = async function otherAccount() {
    const token = await provider.idToken('account-2');
    return Response.json({ access_token: 'access-other', refresh_token: 'refresh-other',
      token_type: 'Bearer', expires_in: 3600, scope, id_token: token });
  };
  expect(await renew()).toEqual({ status: 'revoked' });
  expect(await storedText()).not.toMatch(/access-other|refresh-other/u);
  expect(await invoke(status)).toEqual({ status: 'expired' });
}
it('refuses a renewed grant for a different OpenAI account', respectsAccount);

async function respectsScopes() {
  await signIn();
  renewalReply = function narrower() {
    return Response.json({ access_token: 'access-narrow', refresh_token: 'refresh-narrow',
      token_type: 'Bearer', expires_in: 3600, scope: 'openid profile email' });
  };
  expect(await renew()).toEqual({ status: 'revoked' });
  expect(await invoke(status)).toEqual({ status: 'expired' });
}
it('treats a renewal without the required permissions as revoked', respectsScopes);

async function keepsOldRefreshToken() {
  await signIn();
  renewalReply = function withoutRotation() {
    return Response.json({ access_token: 'access-kept', token_type: 'Bearer', expires_in: 3600 });
  };
  expect((await renew()).status).toBe('renewed');
  renewalReply = rotatedReply;
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue((issued + 3500) * 1000);
  expect((await renew()).status).toBe('renewed');
  expect(lastRefreshToken).toBe('refresh-sign-in-1');
}
it('keeps the previous refresh token when the issuer does not rotate it', keepsOldRefreshToken);

async function isolatesMembers() {
  await signIn();
  expect(await renew('bob')).toEqual({ status: 'missing' });
  expect(await grants.renew('two', 'alice', fresh)).toEqual({ status: 'missing' });
  expect(refreshRequests).toBe(0);
}
it('renews only the signed-in member grant in its own silo', isolatesMembers);

async function safeDiagnostics() {
  const warn = vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  await signIn();
  renewalReply = transient('503');
  await renew();
  renewalReply = function revoked() {
    return Response.json({ error: 'invalid_grant', error_description: 'refresh-sign-in-1' },
      { status: 400 });
  };
  await renew();
  expect(warn.mock.calls).toEqual([
    [{ operation: 'renew', category: 'unavailable' }, 'ChatGPT link failed'],
    [{ operation: 'renew', category: 'revoked' }, 'ChatGPT link failed'],
  ]);
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/access-|refresh-/u);
}
it('logs only the step and whether the failure was temporary or a revocation', safeDiagnostics);
