/** @file Exercise private chat, account linking and plan confirmation without a network listener. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { onTestFinished, vi } from 'vitest';
import { z } from 'zod';
import { turnTokenAudience } from '@opencrane/auth-tokens';
import { createLogger } from '@opencrane/observability';
import type { Binding } from '@opencrane/authz/client';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { chatGptResultSchema } from '@opencrane/protocol-models-chatgpt';
import { BudgetActor } from '@opencrane/budgets-actor';
import type { ChatGptLink } from '@opencrane/models-chatgpt-link/types';
import type { ChatGptResponses } from '@opencrane/models-chatgpt-link/responses.types';
import type { PersonalPlanOptions } from '@opencrane/models-chatgpt-account-routes/types';
import { commandRoutes, gatewayCommands } from '../../src/admission/gateway-commands.ts';
import { personalPlanPath } from '@opencrane/models-chatgpt-client/path';
import { decisionHandler } from '../../src/decision.ts';
import type { DecisionServiceIdentity } from '../../src/admission/decision-listener.types.ts';
import type { DecisionConversationRead } from '@opencrane/models-decisions-conversation';
import { legacyTurnSchema } from '@opencrane/models-decisions-turn-claims/token';
import { decisionChatSummary } from '@opencrane/models-decisions-conversation/summary';
import { gatewayConfig } from '@opencrane/models-gateway-runtime';
import { modelForTask, modelGatewayRequest } from '@opencrane/models-routing';
import { registration, rotatedReply, session, testIssuer } from '@opencrane/models-chatgpt-fixture/issuer';
import { privateChatHistory } from './model-admission.ts';
import { developmentReply, managedProvider, modelIssuer, send } from '@opencrane/models-requests-fixture/request';
export { readModelEvents, send } from '@opencrane/models-requests-fixture/request';
import { testSpending } from '@opencrane/models-requests-fixture/spending';

export type PrivateChat = Omit<ReturnType<typeof privateChatHistory>['alice'], 'startTurn'>;
type ConfigurePlan = (environment: NodeJS.ProcessEnv, responses?: ChatGptResponses) =>
  Promise<PersonalPlanOptions>;

const postRoute = z.object({ method: z.literal('POST'), path: z.object({ exact: z.string() }) });
const rewrite = z.object({ path: z.object({ full: z.string() }) });

/** Follow the generated POST route in memory. Stop company requests at authorisation. */
function decisionPath(path: string, issuer: string, managed: boolean) {
  const modelAccess = managed ? { managedCalls: true as const } : { keyFile: '/unused' };
  const settings = { port: 3100, readinessPort: 3101,
    decisionUrl: 'http://127.0.0.1:3102', issuer, ...modelAccess };
  const config = gatewayConfig(settings);
  for (const route of config.routes) {
    const match = postRoute.safeParse(route.matches[0]);
    if (!match.success || match.data.path.exact !== path) continue;
    const policies = route.policies;
    if ('urlRewrite' in policies) return rewrite.parse(policies.urlRewrite).path.full;
    if ('extAuthz' in policies) {
      const pathSchema = z.string();
      const target = pathSchema.safeParse(JSON.parse(policies.extAuthz.protocol.http.path));
      if (target.success)
        return target.data;
    }
  }
  throw new Error('Missing gateway route');
}

/** Exercise the same policy checks without binding or mocking a network socket. */
function offlineDecision(actor: BudgetActor, identity: DecisionServiceIdentity,
  binding: Binding, providers: Awaited<ReturnType<typeof managedProvider>>): RequestListener
{
  const logger = createLogger('gateway-decision');
  const options = { providers, logger };
  return decisionHandler(actor, identity, binding, options);
}

/** Give two members a single budget and only Bob a connection to the test provider. */
export async function privateChatFixture(configure: ConfigurePlan, linkOnly = false, managedModel?: string) {
  const path = await mkdtemp(tmpdir() + '/private-plan-');
  /** Remove the test registration and the temporary signing and encryption files. */
  async function close() {
    await rm(path, { recursive: true, force: true });
  }
  onTestFinished(close);
  const { store, binding, alice, bob, permissions, pauseChat } = privateChatHistory(managedModel);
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
  const environment = { CHATGPT_LINK_CONFIG_FILE: config };
  const options = await configure(environment, linkOnly ? undefined : responses);
  const fresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

  /** Confirm the selected account before queueing this specific message. */
  async function select(chat: PrivateChat, turnId: string) {
    const { requesterId: memberId, conversationId } = chat;
    const model = modelForTask('chat_turn');
    if (!options.chatGptGrants) throw new Error('Missing personal provider');
    const offer = await options.chatGptGrants.planAvailability(silo, memberId, model);
    if (!offer) throw new Error('Missing ChatGPT plan offer');
    const plan = { confirmed: true, silo, memberId, model, conversationId, turnId, offerId: offer.offerId };
    return options.chatGptGrants.confirmPlan(plan, fresh);
  }

  const { issuer, tokens } = await modelIssuer(path);
  /** Use the model service's compact conversation reader for in-memory decisions. */
  function conversationHistory(read: DecisionConversationRead) {
    return readStreamSummary(store, silo, 'conversation-' + read.conversationId,
      decisionChatSummary, read.deadline, snapshot);
  }
  const identity = { issuer, jwks: tokens.jwks, conversationHistory, ...options };
  const managed = managedModel ? { organisationKey: 'organisation-fixture' } : undefined;
  const providers = await managedProvider(path, managed);
  const handle = offlineDecision(actor, identity, binding, providers);
  const budget = testSpending(actor, identity, binding);
  const handlers = { budget };
  const routes = commandRoutes(actor, identity, binding, providers, handlers);
  const commands = gatewayCommands(routes);

  /** Link through the same signed account route that will read the plan later. */
  const link: ChatGptLink = async function link(silo, memberId, command)
  {
    const token = await tokens.chatGptLink({ silo, memberId, commandDigest: sha256HexOfJson(command) });
    const headers = { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' };
    const result = await send(commands, personalPlanPath, headers, JSON.stringify(command));
    return chatGptResultSchema.parse(JSON.parse(result.body));
  };
  const connect = provider.signIn.bind(undefined, link, bob.requesterId, fresh);
  await connect();

  /** Disconnect the tested account through the same signed route used to link it. */
  function disconnect() {
    return link(silo, bob.requesterId, { ...session, action: 'disconnect' }, fresh);
  }

  /** Carry the server's signed plan command to the real handler without opening a port. */
  async function confirm(init: RequestInit) {
    const headers = Object.fromEntries(new Headers(init.headers));
    if (init.method !== 'POST' || typeof init.body !== 'string') throw new Error('Invalid request');
    const result = await send(commands, personalPlanPath, headers, init.body);
    return new Response(result.body, { status: result.status });
  }

  /** Send the same bounded computer request to either the paid gate or the test provider. */
  async function request(chat: PrivateChat, token: string, model: string, input: string) {
    const { assistantId, computerId, threadId } = chat;
    const pass = await tokens.computer({ silo, assistantId, computerId, generation: 1,
      tokenId: 'token:' + computerId });
    const grant = { computer: pass.value, token };
    const payload = { model, input, stream: true };
    const { path, headers, raw } = modelGatewayRequest(grant, threadId, payload);
    const paidRoute = managed ? '/authorize/models/managed' : '/authorize';
    const authorise = send.bind(undefined, handle, paidRoute, headers, raw);
    const respond = send.bind(undefined, handle, '/v1/responses', headers, raw);
    const claims = await tokens.verify(token, turnTokenAudience);
    const personal = legacyTurnSchema.shape.useChatGptPlan.parse(claims['useChatGptPlan']);
    const route = { personal, hasReference: 'chatGptPlanRef' in claims };
    const destination = decisionPath(path, issuer, Boolean(managed));
    const viaGateway = send.bind(undefined, handle, destination, headers, raw);
    return { authorise, respond, route, viaGateway, path, headers, raw };
  }
  return { actor, binding, tokens, alice, bob, select, request, connect, refresh, responses,
    permissions, confirm, disconnect, pauseChat, identity, providers };
}

/** Copy the captured history so a later write cannot change an earlier permission check. */
function snapshot(rows: ReturnType<typeof decisionChatSummary.empty>, sequence: number) {
  return { conversation: rows.slice(), sequence };
}
