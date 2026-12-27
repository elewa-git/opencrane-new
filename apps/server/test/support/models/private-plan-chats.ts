/** @file Follow a test member from plan selection through the signed turn and its saved result. */

import { expect, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { privateChatFixture, readModelEvents, type PrivateChat } from '@opencrane/models/testing/private-chat';
import { chatContextSchema } from '@opencrane/protocol-chat-context';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { chatDisplayData } from '@opencrane/conversations/display';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { recordBridgeReports } from '../../../src/chat/reports/reports.ts';
import type { TurnCredentials } from '../../../src/chat/credentials/turn-credentials.types.ts';
import { releaseTurnCredentials } from '../../../src/chat/credentials/turn-credentials.ts';
import { personalPlanOptions } from '../../../src/models/launch/models-route.ts';
import { buildServer } from '../../../src/server.ts';
import { completeWelcome } from '../onboarding/completed-welcome.ts';
import type { PlanChatOptions, PlanMessageFields } from './private-plan-chats.types.ts';
import { Execution, HttpMethod, SharedEvent, WorkStatus } from '../../conversations/examples.ts';

/** Pin the provider's item completion message independently of the service implementation. */
const providerCompletion = 'response.output_item.done';
/** Use the reason emitted by the Computer when the model reply was lost. */
const modelFailure = 'model_error';
/** Use the same message for a direct chat command and the HTTP route. */
const greeting = 'Say hello.';

const modelEvents = z.array(z.json());
const output = z.object({
  type: z.literal(providerCompletion),
  item: z.object({ id: z.string(), content: z.tuple([z.object({ text: z.string() })]) }),
});

/** Stand in for the computer by reading the provider's completed message. */
function completedMessage(body: string)
{
  const events = modelEvents.parse(readModelEvents(body));
  for (const event of events) {
    const result = output.safeParse(event);
    if (result.success)
      return result.data.item;
  }
  throw new Error('Missing completed reply');
}

/** Issue the normal bridge pass for a message saved by the server, without opening a socket. */
export async function privatePlanChats(linkOnly = false, managedModel?: string,
  configure = personalPlanOptions)
{
  const fixture = await privateChatFixture(configure, linkOnly, managedModel);
  const { actor, binding, tokens } = fixture;
  // The computer numbers reports across turns. A new message does not restart the sequence.
  const reportPositions = new Map<string, number>();
  const { store, silo } = actor;

  /** Keep the member’s choice on the server side of the chat command. */
  async function send(chat: PrivateChat, turnId: string, chatGptPlanRef?: string)
  {
    const { requesterId, conversationId } = chat;
    const context = { silo, memberId: requesterId, chatGptPlanRef };
    const message = { id: turnId, conversationId, text: greeting, executionMode: Execution.MemoryFree };
    const saved = await chatCommand(store, context, message);
    if (saved.status !== WorkStatus.Appended)
      throw new Error('Message not saved');
    return admit(chat, turnId, saved.sequence);
  }

  /** Start the computer only for the exact message acknowledged by the server. */
  async function admit(chat: PrivateChat, turnId: string, sequence: number)
  {
    const { requesterId, assistantId, computerId, conversationId, threadId } = chat;
    const row = await readEventAt(store, 'conversation-' + conversationId, sequence, Infinity);
    if (!row)
      throw new Error('Message unavailable');
    const input = conversationUtteranceSchema.parse(row.event.data);
    const computer = { silo, assistantId, computerId, binding };
    const report = { conversationId, turnId, threadId, status: WorkStatus.Started };
    const admitted = await turnCommand(store, computer, report);
    if (!admitted)
      throw new Error('Turn not admitted');
    const options = { store, silo, binding };
    const acknowledgement: TurnCredentials = {};
    /** Memory-free turns always receive an ordinary acknowledgement. */
    function unexpectedMemory()
    {
      throw new Error('Unexpected Memory delivery');
    }
    const credentialDelivery = {
      report, binding: admitted,
      acknowledgement, deliverInitial: unexpectedMemory,
    };
    await releaseTurnCredentials(options, computer, tokens, credentialDelivery);
    const { token, model } = acknowledgement;
    if (!token || !model)
      throw new Error('Turn pass unavailable');
    const request = await fixture.request(chat, token, model, input);
    const details = { conversationId, assistantId, requesterId, turnId };
    /** Save only a complete answer before reporting success. */
    async function complete(body: string)
    {
      const item = completedMessage(body);
      const previousSequence = reportPositions.get(computerId) ?? 0;
      const answer = { ...details, type: SharedEvent.MessageCompleted, messageId: item.id,
        text: item.content[0].text, previousSequence, sequence: previousSequence + 1 };
      await recordBridgeReports(store, computer, [answer]);
      reportPositions.set(computerId, answer.sequence);
      return finish(WorkStatus.Completed);
    }
    /** Report a lost reply without putting private plan details in the transcript. */
    function fail()
    {
      return finish(WorkStatus.Failed);
    }
    /** Close the turn and read the saved result through the chat display contract. */
    async function finish(status: typeof WorkStatus.Completed | typeof WorkStatus.Failed)
    {
      const previousSequence = reportPositions.get(computerId) ?? 0;
      const outcome = status === WorkStatus.Failed
        ? { type: SharedEvent.TurnFailed, reason: modelFailure }
        : { type: SharedEvent.TurnCompleted };
      const end = { ...details, ...outcome, previousSequence, sequence: previousSequence + 1 };
      await recordBridgeReports(store, computer, [end]);
      reportPositions.set(computerId, end.sequence);
      await turnCommand(store, computer, { ...report, status });
      const rows = await chatHistory(store, silo, conversationId);
      const history: ReturnType<typeof chatDisplayData>[] = [];
      for (const { event } of rows) {
        history.push(chatDisplayData(event.type, event.data));
      }
      return history;
    }
    return { ...request, complete, fail };
  }
  return { ...fixture, send, admit };
}

const position = z.int();
const receipt = z.strictObject({
  status: z.literal(WorkStatus.Appended),
  sequence: position.positive(),
});

/** Exercise the installed message route with separate signed-in members and one models store. */
export async function privatePlanMessages(options: PlanChatOptions = {})
{
  const { managedOnly = false, linkOnly = false, managedModel, configure } = options;
  const fixture = await privatePlanChats(linkOnly, managedModel, configure);
  const { actor, binding, tokens, alice, bob, confirm } = fixture;
  const { store, silo } = actor;
  await completeWelcome(store, { silo, memberId: alice.requesterId });
  await completeWelcome(store, { silo, memberId: bob.requesterId });
  const config = testAuthConfig({ expectedOrgId: 'org-acme' });
  const origin = new URL(config.redirectUri).origin;
  const gatewayCommandUrl = 'https://models.invalid';
  const issuer = globalThis.fetch;
  const exchange = vi.fn(confirm);
  /** Forward only the model command here. The test issuer handles simulated renewal. */
  function offline(input: string | URL | Request, init?: RequestInit)
  {
    if (input === gatewayCommandUrl + '/personal-plan' && init)
      return exchange(init);
    return issuer(input, init);
  }
  vi.stubGlobal('fetch', offline);
  /** Resolve the test session through the same feed used by the chat guard. */
  function memberId(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub);
  }
  /** Return the signed-in member's personal assignment for the chat context read. */
  function assignment(sql: string, values: string[])
  {
    if (!sql.includes('FROM computers'))
      return Promise.resolve({ rows: [] });
    /** Look up the assistant for the member bound to this query. */
    function requestedMember(chat: PrivateChat)
    {
      return chat.requesterId === values[1];
    }
    const member = [alice, bob].find(requestedMember);
    const rows = member ? [{ assistant_id: member.assistantId }] : [];
    return Promise.resolve({ rows });
  }
  const query = vi.fn();
  const db = { query: query.mockImplementation(assignment) };
  const planVerification = { gatewayCommandUrl, tokens };
  const chat = { store, silo, binding, db, feed: { memberId }, managedOnly, planVerification };
  const app = buildServer(config, { chat });
  /** Close the test listener and release its socket. */
  async function close()
  {
    await app.close();
  }
  onTestFinished(close);

  /** Read setup and send the message under the same member's session. */
  function headers(chat: PrivateChat)
  {
    const session = {
      sub: chat.requesterId, orgId: 'org-acme', roles: [], authTime: 1, exp: 2000000000,
    };
    const cookie = config.cookieName + '=' + encodeSession(config, session);
    return { origin, cookie };
  }

  /** Read the payer choices through the authenticated workspace route. */
  async function context(chat: PrivateChat)
  {
    const reply = await app.inject({ method: HttpMethod.Read, url: '/api/chat', headers: headers(chat) });
    const status = expect(reply.statusCode);
    status.toBe(200);
    return chatContextSchema.parse(reply.json());
  }

  /** Select the offer shown to this signed-in member before submitting their message. */
  async function choosePlan(chat: PrivateChat)
  {
    const { chatGptPlan, chatGptTrial } = await context(chat);
    const offer = chatGptPlan ?? chatGptTrial;
    if (!offer)
      throw new Error('Missing ChatGPT plan offer');
    return { useChatGptPlan: true, chatGptPlanOfferId: offer.offerId };
  }

  /** Submit the composer body under the selected member's own session. */
  function post(chat: PrivateChat, id: string, fields: PlanMessageFields = {})
  {
    const url = '/api/conversations/' + chat.conversationId + '/messages';
    const payload = { id, text: greeting, executionMode: Execution.MemoryFree, ...fields };
    return app.inject({ method: HttpMethod.Write, url, headers: headers(chat), payload });
  }

  /** Follow the receipt through turn admission without supplying any private reference. */
  async function send(chat: PrivateChat, id: string, fields?: PlanMessageFields)
  {
    const response = await post(chat, id, fields);
    const status = expect(response.statusCode);
    status.toBe(200);
    const saved = receipt.parse(response.json());
    return fixture.admit(chat, id, saved.sequence);
  }

  /** Complete one real private test turn with the simulated provider before offering the plan. */
  async function testPlan()
  {
    const trial = await send(bob, 'trial', await choosePlan(bob));
    const reply = await trial.viaGateway();
    const status = expect(reply.status);
    status.toBe(200);
    await trial.complete(reply.body);
  }

  /** Settle Alice's first paid request at the configured monthly ceiling. */
  async function reachLimit()
  {
    const paid = await send(alice, 'first');
    const permit = await paid.viaGateway();
    const status = expect(permit.status);
    status.toBe(200);
    const reservation = permit.headers['x-reservation-id'];
    if (typeof reservation !== 'string')
      throw new Error('Missing organisation reservation');
    await actor.effect(reservation, { inputTokens: 90_000, outputTokens: 2000 });
    await actor.settleRecorded(reservation, reservation + ':effect.observed');
    return reservation;
  }
  return { ...fixture, context, choosePlan, post, send, exchange, testPlan, reachLimit };
}
