import { dirname, join, resolve } from 'node:path';
import { freePort } from '@opencrane/event-store/testing';
import { totals } from '@opencrane/budgets-replay/totals';
import { startTestGateway } from '@opencrane/models/testing/gateway-process';
import { startTestDecision } from '@opencrane/models/testing/decision';
import { chatOutputLimit } from '@opencrane/models/routing';
import Fastify, { type FastifyRequest } from 'fastify';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { registerMemoryMcp } from '../src/memory/mcp.ts';
import { privatePlanMessages } from './support/private-plan-chats.ts';
import { memoryTools, privateRecallProvider, readRecallCall } from './support/private-recall-provider.ts';
import { privatePlanMemory, signedPrivateMemoryTurn } from './support/private-plan-memory.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

type Fixture = Awaited<ReturnType<typeof privatePlanMessages>>;
type Memory = Awaited<ReturnType<typeof privatePlanMemory>>;
const memoryPath = '/mcp/memory/server';
const localFetch = globalThis.fetch;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function startServices(fixture: Fixture, memory: Memory) {
  const { actor, binding, tokens, identity, providers } = fixture;
  const { keyDirectory } = memory.options;
  const dispatchGeneration = 'memory-instance';
  const app = Fastify();
  const calls: string[] = [];
  function recordRequest(request: FastifyRequest) {
    calls.push(request.url);
    return Promise.resolve();
  }
  app.addHook('onRequest', recordRequest);
  const verification = { jwks: identity.jwks, issuer: identity.issuer };
  const options = { ...memory.options, dispatchGeneration, identity: verification };
  registerMemoryMcp(app, testAuthConfig(), options);
  const loopback = { host: '127.0.0.1', port: 0 };
  const backend = await app.listen(loopback);
  onTestFinished(() => app.close());
  const route = { serverId: 'memory', connectionId: 'server', upstream: new URL(backend).host,
    generation: dispatchGeneration, revisionHeader: 'x-opencrane-mcp-revision' as const };
  const requireLeader = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const dispatch = { routes: [route], requireLeader };
  const decision = await startTestDecision(actor, { ...identity, memory: tokens }, binding,
    { providers, dispatchOptions: dispatch });
  onTestFinished(decision.close);
  const company = Fastify();
  const companyCall = vi.fn<() => Promise<object>>().mockResolvedValue({});
  company.post('/*', companyCall);
  const companyUrl = await company.listen(loopback);
  onTestFinished(() => company.close());
  const port = await freePort();
  const readinessPort = await freePort();
  const issuerFetch = globalThis.fetch;
  const readiness = 'http://127.0.0.1:' + readinessPort + '/healthz/ready';
  function fetchFixture(input: string | URL | Request, init?: RequestInit) {
    if (input === readiness || input === backend + memoryPath + '/prepare') {
      return localFetch(input, init);
    }
    return issuerFetch(input, init);
  }
  vi.stubGlobal('fetch', fetchFixture);
  const directory = dirname(keyDirectory);
  const platform = process.platform === 'darwin' ? 'darwin-arm64' : 'linux-amd64';
  const binary = resolve('spikes/s0-1c-real-model-smoke/.tools/agentgateway-' + platform);
  const settings = { binary, port, readinessPort, configFile: join(directory, 'gateway.json'),
    usageFile: join(directory, 'usage.jsonl'), decisionUrl: decision.url,
    dispatchUrl: decision.dispatchUrl, issuer: identity.issuer,
    managedCalls: true as const, upstream: new URL(companyUrl).host, mcpRoutes: [route] };
  const gateway = await startTestGateway(settings);
  onTestFinished(() => gateway.stop());
  const origin = 'http://127.0.0.1:' + port;
  function post(path: string, headers: Record<string, string>, body: string) {
    return localFetch(origin + path, { method: 'POST', headers, body, redirect: 'error' });
  }
  return { post, calls, companyCall };
}

async function personalRecall() {
  const fixture = await privatePlanMessages({ managedOnly: true, managedModel: 'gpt-6-luna' });
  await fixture.testPlan();
  fixture.responses.mockClear();
  const memory = await privatePlanMemory(fixture);
  const { post, calls, companyCall } = await startServices(fixture, memory);
  const turn = await signedPrivateMemoryTurn(fixture, memory);
  const { actor } = fixture;
  const budget = totals(actor.state, actor.now());
  function recall(callId: string, args: unknown) {
    const headers = { ...turn.headers, 'mcp-method': 'tools/call', 'mcp-name': 'recall',
      'mcp-protocol-version': '2026-07-28' };
    const metadata = { callId, threadId: turn.threadId,
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {} };
    const params = { name: 'recall', arguments: args, _meta: metadata };
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params };
    return post(memoryPath, headers, JSON.stringify(body));
  }

  fixture.responses.mockImplementation(privateRecallProvider(memory.scopeId));
  const message = { type: 'message', role: 'user', content: turn.initialInput };
  const original = { model: turn.model, stream: true, max_output_tokens: chatOutputLimit,
    tools: memoryTools, input: [message] };
  const first = await post(turn.path, turn.headers, JSON.stringify(original));
  const firstReply = await first.text();
  expect(first.status, first.ok ? undefined : firstReply).toBe(200);
  expect(first.headers.get('x-opencrane-payer')).toBe('chatgpt');
  const call = readRecallCall(firstReply);
  const args: unknown = JSON.parse(call.arguments);
  const result = await recall(call.call_id, args);
  expect(result.status).toBe(200);
  const content = { scopeId: memory.scopeId, returnedCount: 1, facts: [{ text: memory.factText }] };
  const output = await result.text();
  expect(JSON.parse(output)).toMatchObject({ result: { structuredContent: content } });
  expect(calls).toEqual([memoryPath + '/prepare', memoryPath]);
  expect(fixture.responses).toHaveBeenCalledOnce();

  const returned = { type: 'function_call_output', call_id: call.call_id, output };
  const resumed = { ...original, input: [message, call, returned] };
  const response = await post(turn.path, turn.headers, JSON.stringify(resumed));
  expect(response.status).toBe(200);
  expect(response.headers.get('x-opencrane-payer')).toBe('chatgpt');
  expect(await response.text()).toContain(memory.factText);
  await memory.revokeAssistantRead();
  const refused = await recall('after-revocation', args);
  expect(refused.status).toBe(403);
  expect(await refused.text()).not.toContain(memory.factText);
  function executed(path: string) {
    return path === memoryPath;
  }
  const executions = calls.filter(executed);
  expect(executions).toHaveLength(1);
  expect(fixture.responses).toHaveBeenCalledTimes(2);
  expect(companyCall).not.toHaveBeenCalled();
  expect(actor.state.reservations).toEqual([]);
  expect(totals(actor.state, actor.now())).toEqual(budget);
}

it('runs Recall through the gateway for a private ChatGPT turn until its grant is revoked',
  personalRecall);
