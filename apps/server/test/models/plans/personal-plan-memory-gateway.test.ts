/** @file Verify personal Recall through the gateway before and after the assistant loses access. */

import { dirname, join, resolve } from 'node:path';

import Fastify, { type FastifyRequest } from 'fastify';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { freePort } from '@opencrane/event-store/testing';
import { totals } from '@opencrane/budgets-replay/totals';
import { startTestGateway } from '@opencrane/models/testing/gateway-process';
import { startTestDecision } from '@opencrane/models/testing/decision';
import { chatOutputLimit } from '@opencrane/models/routing';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { memoryCall, wireVersion } from '../../../../../tests/fixtures/computer/src/memory/mcp.ts';
import { Method } from '../../../../../tests/fixtures/computer/src/memory/mcp.types.ts';
import { MemoryExample } from '../../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';
import { registerMemoryMcp } from '../../../src/memory/mcp.ts';
import { privatePlanMessages } from '../../support/models/private-plan-chats.ts';
import { memoryTools, privateRecallProvider, readRecallCall } from '../../support/memory/private/private-recall-provider.ts';
import { privatePlanMemory, signedPrivateMemoryTurn } from '../../support/memory/private/private-plan-memory.ts';

const macOS = 'darwin';
const macExecutable = 'darwin-arm64';
const linuxExecutable = 'linux-amd64';
const backendGeneration = 'memory-instance';
const server = 'memory';
const connection = 'server';
const revisionHeader = 'x-opencrane-mcp-revision';
const accepted = 200;
const denied = 403;
const payerHeader = 'x-opencrane-payer';
const personalPayer = 'chatgpt';
const promptMessage = 'message';
const humanAuthor = 'user';
const functionOutput = 'function_call_output';
const recallInput = z.strictObject({ scopeId: z.string() });

type Fixture = Awaited<ReturnType<typeof privatePlanMessages>>;
type Memory = Awaited<ReturnType<typeof privatePlanMemory>>;
const memoryPath = '/mcp/memory/server';
const localFetch = globalThis.fetch;

function clearServices()
{
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(clearServices);

async function startServices(fixture: Fixture, memory: Memory)
{
  const { actor, binding, tokens, identity, providers } = fixture;
  const { keyDirectory } = memory.options;
  const dispatchGeneration = backendGeneration;
  const app = Fastify();
  const calls: string[] = [];
  function recordRequest(request: FastifyRequest)
  {
    calls.push(request.url);
    return Promise.resolve();
  }
  app.addHook('onRequest', recordRequest);
  const verification = { jwks: identity.jwks, issuer: identity.issuer };
  const options = { ...memory.options, dispatchGeneration, identity: verification };
  const auth = testAuthConfig();
  registerMemoryMcp(app, auth, options);
  const loopback = { host: '127.0.0.1', port: 0 };
  const backend = await app.listen(loopback);
  function closeMemory()
  {
    return app.close();
  }
  onTestFinished(closeMemory);
  const memoryEndpoint = new URL(backend);
  const route = { serverId: server, connectionId: connection, upstream: memoryEndpoint.host,
    generation: dispatchGeneration, revisionHeader } as const;
  const requireLeader = vi.fn<() => Promise<void>>();
  requireLeader.mockResolvedValue(undefined);
  const dispatch = { routes: [route], requireLeader };
  const signing = { ...identity, memory: tokens };
  const settings = { providers, dispatchOptions: dispatch };
  const decision = await startTestDecision(actor, signing, binding, settings);
  onTestFinished(decision.close);
  const company = Fastify();
  const companyCall = vi.fn<() => Promise<Record<string, never>>>();
  const noReply = {};
  companyCall.mockResolvedValue(noReply);
  company.post('/*', companyCall);
  const companyUrl = await company.listen(loopback);
  function closeCompany()
  {
    return company.close();
  }
  onTestFinished(closeCompany);
  const port = await freePort();
  const readinessPort = await freePort();
  const issuerFetch = globalThis.fetch;
  const readiness = 'http://127.0.0.1:' + readinessPort + '/healthz/ready';
  function fetchFixture(input: string | URL | Request, init?: RequestInit)
  {
    if (input === readiness || input === backend + memoryPath + '/prepare') {
      return localFetch(input, init);
    }
    return issuerFetch(input, init);
  }
  vi.stubGlobal('fetch', fetchFixture);
  const directory = dirname(keyDirectory);
  const platform = process.platform === macOS ? macExecutable : linuxExecutable;
  const binary = resolve('spikes/s0-1c-real-model-smoke/.tools/agentgateway-' + platform);
  const upstream = new URL(companyUrl);
  const gatewaySettings = { binary, port, readinessPort, configFile: join(directory, 'gateway.json'),
    usageFile: join(directory, 'usage.jsonl'), decisionUrl: decision.url,
    dispatchUrl: decision.dispatchUrl, issuer: identity.issuer,
    managedCalls: true as const, upstream: upstream.host, mcpRoutes: [route] };
  const gateway = await startTestGateway(gatewaySettings);
  function stopGateway()
  {
    return gateway.stop();
  }
  onTestFinished(stopGateway);
  const origin = 'http://127.0.0.1:' + port;
  function post(path: string, headers: Record<string, string>, body: string)
  {
    const request: RequestInit = { method: 'POST', headers, body, redirect: 'error' };
    return localFetch(origin + path, request);
  }
  return { post, calls, companyCall };
}

async function personalRecall()
{
  const plan = { managedOnly: true, managedModel: 'gpt-6-luna' };
  const fixture = await privatePlanMessages(plan);
  await fixture.testPlan();
  fixture.responses.mockClear();
  const memory = await privatePlanMemory(fixture);
  const { post, calls, companyCall } = await startServices(fixture, memory);
  const turn = await signedPrivateMemoryTurn(fixture, memory);
  const { actor } = fixture;
  const budget = totals(actor.state, actor.now());
  function recall(callId: string, args: z.output<typeof recallInput>)
  {
    const headers = {
      ...turn.headers,
      'mcp-method': Method.Call,
      'mcp-name': MemoryExample.Recall,
      'mcp-protocol-version': wireVersion,
    };
    const params = memoryCall(MemoryExample.Recall, args, turn.threadId, callId);
    const body = { jsonrpc: '2.0', id: 1, method: Method.Call, params };
    return post(memoryPath, headers, JSON.stringify(body));
  }

  const respond = privateRecallProvider(memory.scopeId);
  fixture.responses.mockImplementation(respond);
  const message = { type: promptMessage, role: humanAuthor, content: turn.initialInput };
  const original = { model: turn.model, stream: true, max_output_tokens: chatOutputLimit,
    tools: memoryTools, input: [message] };
  const first = await post(turn.path, turn.headers, JSON.stringify(original));
  const firstReply = await first.text();
  const firstStatus = expect(first.status, first.ok ? undefined : firstReply);
  firstStatus.toBe(accepted);
  const initialPayer = expect(first.headers.get(payerHeader));
  initialPayer.toBe(personalPayer);
  const call = readRecallCall(firstReply);
  const args = recallInput.parse(JSON.parse(call.arguments));
  const result = await recall(call.call_id, args);
  const toolStatus = expect(result.status);
  toolStatus.toBe(accepted);
  const content = { scopeId: memory.scopeId, returnedCount: 1, facts: [{ text: memory.factText }] };
  const output = await result.text();
  const payload = messageObjectSchema.parse(JSON.parse(output));
  const expected = { result: { structuredContent: content } };
  const reply = expect(payload);
  reply.toMatchObject(expected);
  const requests = expect(calls);
  requests.toEqual([memoryPath + '/prepare', memoryPath]);
  const initialCalls = expect(fixture.responses);
  initialCalls.toHaveBeenCalledOnce();

  const returned = { type: functionOutput, call_id: call.call_id, output };
  const resumed = { ...original, input: [message, call, returned] };
  const response = await post(turn.path, turn.headers, JSON.stringify(resumed));
  const resumedStatus = expect(response.status);
  resumedStatus.toBe(accepted);
  const resumedPayer = expect(response.headers.get(payerHeader));
  resumedPayer.toBe(personalPayer);
  const visible = expect(await response.text());
  visible.toContain(memory.factText);
  await memory.revokeAssistantRead();
  const refused = await recall('after-revocation', args);
  const refusal = expect(refused.status);
  refusal.toBe(denied);
  const hidden = expect(await refused.text());
  hidden.not.toContain(memory.factText);
  function executed(path: string)
  {
    return path === memoryPath;
  }
  const executions = calls.filter(executed);
  const delivered = expect(executions);
  delivered.toHaveLength(1);
  const personalCalls = expect(fixture.responses);
  personalCalls.toHaveBeenCalledTimes(2);
  const company = expect(companyCall);
  company.not.toHaveBeenCalled();
  const reservations = expect(actor.state.reservations);
  reservations.toEqual([]);
  const charged = expect(totals(actor.state, actor.now()));
  charged.toEqual(budget);
}

it('runs Recall through the gateway for a private ChatGPT turn until its grant is revoked',
  personalRecall);
