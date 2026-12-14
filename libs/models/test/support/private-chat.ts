import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { onTestFinished, vi } from 'vitest';
import { readStreamSummary } from '@opencrane/event-store';
import { BudgetActor } from '../../src/actor.ts';
import { createChatGptGrantsFromFile } from '../../src/chatgpt/link.ts';
import { decisionHandler } from '../../src/decision.ts';
import type { DecisionConversationRead } from '../../src/decision-conversation.ts';
import { decisionChatSummary } from '../../src/decision-summary.ts';
import { chatOutputLimit, modelForTask } from '../../src/routing.ts';
import { registration, rotatedReply, testIssuer } from './chatgpt-issuer.ts';
import { privateChatHistory } from './model-admission.ts';
import { developmentReply, modelIssuer, send } from './model-request.ts';
export { readModelEvents } from './model-request.ts';

export type PrivateChat = Omit<ReturnType<typeof privateChatHistory>['alice'], 'startTurn'>;

/** Give two members a single budget and only Bob a connection to the test provider. */
export async function privateChatFixture() {
  const path = await mkdtemp(tmpdir() + '/private-plan-');
  /** Remove the test registration and the temporary signing and encryption files. */
  async function close() {
    await rm(path, { recursive: true, force: true });
  }
  onTestFinished(close);
  const { store, binding, alice, bob, permissions } = privateChatHistory();
  const { silo } = binding;
  const now = new Date();
  /** Keep paid usage and the two subsequent messages in the same billing month. */
  function clock() {
    return now;
  }
  const actor = new BudgetActor(store, silo, clock);
  await actor.start();
  await actor.configure({ scope: 'global', ceilingCents: 19, defaultPayingGroupId: 'sales',
    setBy: 'admin' });
  const directory = path + '/private';
  const config = path + '/config.json';
  await writeFile(config, JSON.stringify({ ...registration, directory }));
  const refresh = vi.fn(rotatedReply);
  const provider = testIssuer(Math.floor(Date.now() / 1000), refresh);
  const responses = vi.fn(developmentReply);
  const grants = await createChatGptGrantsFromFile(config, directory, responses);
  const fresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const connect = provider.signIn.bind(undefined, grants.link, bob.requesterId, fresh);
  await connect();

  /** Confirm the selected account before queueing this specific message. */
  async function select(chat: PrivateChat, turnId: string) {
    const plan = { confirmed: true, silo, memberId: chat.requesterId, model: modelForTask('chat_turn'),
      conversationId: chat.conversationId, turnId };
    return grants.confirmPlan(plan, fresh);
  }

  const { issuer, tokens } = await modelIssuer(path);
  /** Use the model service's compact conversation reader for in-memory decisions. */
  function conversationHistory(read: DecisionConversationRead) {
    return readStreamSummary(store, silo, 'conversation-' + read.conversationId,
      decisionChatSummary, read.deadline, snapshot);
  }
  const identity = { issuer, jwks: tokens.jwks, conversationHistory };
  const options = { logger: { warn: vi.fn() } };
  const paid = decisionHandler(actor, identity, binding, options);
  const personal = decisionHandler(actor, identity, binding, options, { grants });

  /** Carry the server's signed plan command to the real handler without opening a port. */
  async function confirm(init: RequestInit, enabled = true) {
    const headers = Object.fromEntries(new Headers(init.headers));
    if (init.method !== 'POST' || typeof init.body !== 'string') throw new Error('Invalid request');
    const result = await send(enabled ? personal : paid, '/personal-plan', headers, init.body);
    return new Response(result.body, { status: result.status });
  }

  /** Send the same bounded computer request to either the paid gate or the test provider. */
  async function request(chat: PrivateChat, token: string, model: string, input: string) {
    const { assistantId, computerId, threadId } = chat;
    const pass = await tokens.computer({ silo, assistantId, computerId, generation: 1,
      tokenId: 'token:' + computerId });
    const headers = { authorization: 'Bearer ' + pass.value, 'x-turn-token': token,
      'session-id': threadId, 'content-type': 'application/json' };
    const raw = JSON.stringify({ model, input, stream: true, max_output_tokens: chatOutputLimit });
    const authorise = send.bind(undefined, paid, '/authorize', headers, raw);
    const respond = send.bind(undefined, personal, '/v1/responses', headers, raw);
    return { authorise, respond };
  }
  return { actor, binding, tokens, alice, bob, select, request, connect, refresh, responses,
    permissions, confirm };
}

/** Copy the captured history so a later write cannot change an earlier permission check. */
function snapshot(rows: ReturnType<typeof decisionChatSummary.empty>, sequence: number) {
  return { conversation: rows.slice(), sequence };
}
