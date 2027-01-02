/** @file Check signed Gateway plan commands and the replies accepted by the Server client. */
import assert from 'node:assert/strict';

import { OpenFgaClient } from '@openfga/sdk';
import { it, vi } from 'vitest';
import { z } from 'zod';

import type { IssuedToken } from '@opencrane/auth-tokens';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { chatGptResultSchema, type ChatGptCommand } from '@opencrane/protocol-models-chatgpt';

import type { ChatGptLink } from '@opencrane/models-chatgpt-link/types';
import {
  availableChatGptPlan, confirmChatGptPlan, PersonalPlanFailure, sendCommand,
} from '@opencrane/models-chatgpt-client';
import { fixture } from '@opencrane/models-runtime-fixture';
import { startTestDecision } from '@opencrane/models-requests-fixture/decision';

/** Preserve independent examples of the public request and reply fields. */
const Action = { Read: 'status', Disconnect: 'disconnect', Callback: 'callback' } as const;
const Account = { Ready: 'ready', Connected: 'connected', Unavailable: 'unavailable' } as const;
const attempt = 'attempt';
const routeTimeoutMs = 60_000;
const member = { silo: 'test', memberId: 'alice' };
const session = { sessionDigest: 'f'.repeat(64), origin: 'https://app.example.org' };
const status: ChatGptCommand = { ...session, action: Action.Read };
const offerId = '1'.repeat(64);
const message = { conversationId: 'conversation', id: 'turn' };

/** Send independent wire examples to the actual private listener with a signed test pass. */
async function post(baseUrl: string, token: IssuedToken, command: ChatGptCommand = status)
{
  const headers = { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' };
  const request = { headers, method: 'POST', body: JSON.stringify(command) };
  return fetch(baseUrl + '/personal-plan', request);
}

/** Reject the wrong member, silo, command digest or audience before reading the account. */
async function checksPersonalCapability()
{
  const services = await fixture();
  const claims = { ...member, commandDigest: sha256HexOfJson(status) };
  const link: ChatGptLink = async function link(silo, memberId, command, fresh)
  {
    await fresh();
    assert.deepEqual({ silo, memberId, command }, { ...member, command: status });
    return { status: Account.Ready };
  };
  const chatGptLink = vi.fn(link);
  const identity = { ...services.identity, chatGptLink };
  const server = await startTestDecision(services.actor, identity, services.binding);
  try {
    const tokens = services.tokens;
    const token = await tokens.chatGptLink(claims);
    const result = await post(server.commandUrl, token);
    assert.equal(result.status, 200);
    const account = chatGptResultSchema.parse(await result.json());
    assert.deepEqual(account, { status: Account.Ready });
    assert.equal(result.headers.get('cache-control'), 'no-store');
    const change: ChatGptCommand = { ...session, action: Action.Disconnect };
    const changed = await post(server.commandUrl, token, change);
    assert.equal(changed.status, 403);
    // The route must check the received key order before a schema can rearrange the fields.
    const reordered: ChatGptCommand = { action: Action.Read, ...session };
    const differentBytes = await post(server.commandUrl, token, reordered);
    assert.equal(differentBytes.status, 403);
    const otherSilo = { ...claims, silo: 'other' };
    const missingMember = { ...claims, memberId: 'unknown' };
    const refused = [
      await tokens.budget(claims),
      await tokens.providerVerification(claims),
      await tokens.chatGptLink(otherSilo),
      await tokens.chatGptLink(missingMember),
    ];
    for (const invalid of refused) {
      const rejected = await post(server.commandUrl, invalid);
      assert.equal(rejected.status, 403);
    }
    assert.equal(chatGptLink.mock.calls.length, 1);
  } finally {
    await server.close();
    await services.close();
  }
}

it('only allows the active member named by a matching personal link capability',
  checksPersonalCapability, routeTimeoutMs);

/** Revoke membership after IAM answers so the final write must consult the saved position. */
async function stopsAfterRemoval()
{
  const services = await fixture();
  const written = vi.fn<() => void>();
  let removed = false;
  const chatGptLink: ChatGptLink = async function link(_silo, _memberId, _command, fresh)
  {
    await fresh();
    const client = new OpenFgaClient(services.binding);
    const check = client.check.bind(client);
    const memberRelation = 'member';

    /** Keep the original access answer while changing the event history before the write. */
    async function removeDuringCheck(...args: Parameters<typeof check>)
    {
      const result = await check(...args);
      if (args[0].relation === memberRelation && result.allowed && !removed) {
        const removal = { memberId: member.memberId, removedBy: 'owner' };
        await services.append('member-alice', 'member.removed', removal);
        removed = true;
      }
      return result;
    }

    const spy = vi.spyOn(OpenFgaClient.prototype, 'check');
    spy.mockImplementation(removeDuringCheck);
    try {
      await fresh();
      written();
      return { status: Account.Connected };
    } finally {
      spy.mockRestore();
    }
  };
  const identity = { ...services.identity, chatGptLink };
  const server = await startTestDecision(services.actor, identity, services.binding);
  try {
    const command: ChatGptCommand = {
      ...session, action: Action.Callback, state: attempt, code: 'code',
    };
    const claims = { ...member, commandDigest: sha256HexOfJson(command) };
    const token = await services.tokens.chatGptLink(claims);
    const result = await post(server.commandUrl, token, command);
    assert.equal(removed, true);
    assert.equal(written.mock.calls.length, 0);
    const account = chatGptResultSchema.parse(await result.json());
    assert.deepEqual(account, { status: Account.Unavailable });
  } finally {
    await server.close();
    await services.close();
  }
}

it('rejects a final write when saved membership changes during IAM verification',
  stopsAfterRemoval, routeTimeoutMs);

/** Avoid real network calls while checking malformed replies returned to Server. */
function issuePass(): Promise<IssuedToken>
{
  const token = { id: 'token', value: 'test-pass', expiresAt: 1 };
  return Promise.resolve(token);
}

const tokens = { chatGptLink: issuePass, providerVerification: issuePass };
const verification = { gatewayCommandUrl: 'https://gateway.invalid', tokens };
const options = { silo: member.silo, verification };

/** Keep an otherwise valid offer when its optional usage is malformed. */
async function checksOfferReplies()
{
  const exchange = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', exchange);
  try {
    const plan = { offerId, tested: true, usage: { private: 'discard' } };
    exchange.mockResolvedValueOnce(Response.json({ plan }));
    const offer = await availableChatGptPlan(verification, member);
    assert.ok(offer);
    assert.equal(offer.offerId, offerId);
    assert.equal(Object.hasOwn(offer, 'usage'), false);
    const broken = { ...plan, tested: 'yes' };
    exchange.mockResolvedValueOnce(Response.json({ plan: broken }));
    const invalid = availableChatGptPlan(verification, member);
    await assert.rejects(invalid, z.ZodError);
    exchange.mockResolvedValueOnce(Response.json({ status: Account.Connected, usage: plan.usage }));
    const account = sendCommand(options, member.memberId, status);
    await assert.rejects(account, MemberRefusal);
  } finally {
    vi.unstubAllGlobals();
  }
}

it('keeps the offer alone when its usage is malformed and rejects invalid replies',
  checksOfferReplies);

/** Pin the reason and original cause before Server decides whether to return 403 or 503. */
async function checksConfirmationReplies()
{
  const exchange = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', exchange);

  /** An account status or malformed confirmation cannot authorise a private turn. */
  async function failedConfirmation()
  {
    try {
      await confirmChatGptPlan(verification, member, message, offerId);
    } catch (cause) {
      assert.ok(cause instanceof PersonalPlanFailure);
      return cause;
    }
    assert.fail('An unconfirmed plan must block the send');
  }

  try {
    exchange.mockResolvedValueOnce(Response.json({ status: Account.Connected }));
    const invalid = await failedConfirmation();
    assert.equal(invalid.reason, 'personal_plan_unavailable');
    assert.ok(invalid.cause instanceof z.ZodError);
    exchange.mockResolvedValueOnce(new Response(null, { status: 403 }));
    const denied = await failedConfirmation();
    assert.equal(denied.reason, 'personal_plan_refused');
    assert.ok(denied.cause instanceof MemberAccessRefused);
    const interruption = { message: 'lost response' };
    exchange.mockRejectedValueOnce(interruption);
    const failure = await failedConfirmation();
    assert.equal(failure.reason, 'personal_plan_unavailable');
    assert.equal(failure.cause, interruption);
  } finally {
    vi.unstubAllGlobals();
  }
}

it('keeps refused membership distinct from malformed confirmations and transport failures',
  checksConfirmationReplies);
