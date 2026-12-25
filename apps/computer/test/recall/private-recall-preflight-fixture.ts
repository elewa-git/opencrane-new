/** @file Check private Memory discovery through an isolated Codex socket and a real MCP proxy. */

import { EventEmitter, once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { privateCallers } from '@opencrane/models/private-callers';
import { checkPrivateTurnTools } from '@opencrane/tools-offers/turn-tools';
import { MemoryExample, privateCatalogue, privateToolOffer }
  from '../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';
import { memoryCall, memoryReply, wireVersion }
  from '../../../../tests/fixtures/computer/src/memory/mcp.ts';
import { Method, type CallIdentity, type MemoryCallOptions, type MemoryFields, type ProxyMethod }
  from '../../../../tests/fixtures/computer/src/memory/mcp.types.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import type { ToolCatalogue } from '../../src/turns/threads/thread-loads.types.ts';
import { acceptPrivateLaunch } from '../../src/private/private-launch.ts';
import { privateLaunchContext } from '../../src/private/private-launch-context.ts';
import { openPrivateSession } from '../../src/private/private-session.ts';
import { approvalHolds } from '../../src/turns/approval-holds.ts';
import { mcpProxy } from '../../src/gateway/mcp-proxy.ts';
import type { proxyControl } from '../../src/gateway/proxy-control.ts';
import type { ProxyGrant } from '../../src/gateway/tools/proxy.types.ts';
import { threadLoads } from '../../src/turns/threads/thread-loads.ts';
import { parseTurn, requiredString } from '../../src/turns/input/turn-frame.ts';
import { record } from '../../src/codex/http.ts';
import type { JsonValue } from '../../src/json/message.types.ts';
import { parseJson } from '../../src/json/message.ts';
import { restrictedExecution } from '../support/bridge-examples.ts';
import { opensPrivateSession } from '../support/sessions/private-connection.ts';

const initialTurn = 'first';
const conversationId = 'chat';
const turnLifetimeMs = 60_000;
const launchKeyLength = 64;
const missingCaller = '';
const unusedGateway = 'http://127.0.0.1:1';

const CataloguePath = {
  Install: '/catalogue',
  Drop: '/catalogue/drop',
  Ready: '/catalogue/ready',
} as const;

/** Use real caller registration and expiry while substituting the grant issuer. */
function createProxyFixture(gateway: string)
{
  const grants = new Map<string, ProxyGrant>();
  /** Run discovery without a pending approval. */
  function waiting()
  {
    return false;
  }
  /** Fail if discovery unexpectedly attempts to renew a grant. */
  function renew()
  {
    return Promise.reject(new Error('No grant'));
  }
  const approvalDriver = { waiting, renew };
  const approvals = approvalHolds(approvalDriver);
  const mcp = mcpProxy(gateway, grants, approvals);
  /** Revoke the tool list as soon as its turn ends. */
  function dropped(turnId: string)
  {
    mcp.dropTurn(turnId);
  }
  const callers = privateCallers(dropped);
  const registrations = new Map<string, ReturnType<typeof callers.register>>();
  /** Keep each caller available for matching its returned thread. */
  function register(binding: Parameters<typeof callers.register>[0])
  {
    const registration = callers.register(binding);
    registrations.set(binding.turnId, registration);
    return registration;
  }
  return { approvals, mcp, callers, register, registrations };
}

type ProxyFixture = ReturnType<typeof createProxyFixture> & {
  url?: string;
  control?: (path: string, input: Parameters<typeof proxyControl>[1]) => Promise<void>;
  close?: () => Promise<void>;
};

/** Reuse the supplied proxy or start a local listener that checks the same caller. */
async function startMcpListener(proxy: ProxyFixture)
{
  if (proxy.url && proxy.close) {
    return { send: mcpSender(proxy.url), close: proxy.close };
  }
  const { callers, mcp } = proxy;
  /** Check the authenticated caller before allowing discovery. */
  async function receiveMcp(request: IncomingMessage, response: ServerResponse)
  {
    const caller = callers.identify(request.headers.authorization ?? missingCaller);
    /** Verify that the token belongs to this turn and thread. */
    function permits(turnId: string, thread?: string)
    {
      return callers.permits(caller, turnId, thread);
    }
    await mcp.handle(request, response, permits);
  }
  /** Reply with a safe refusal when discovery cannot proceed. */
  function handleMcp(request: IncomingMessage, response: ServerResponse)
  {
    /** Keep internal errors out of the HTTP response. */
    function failed()
    {
      const headers = { 'content-type': 'application/json' };
      const failure = { error: 'Discovery refused' };
      response.writeHead(400, headers);
      response.end(JSON.stringify(failure));
    }
    const pending = receiveMcp(request, response);
    void pending.catch(failed);
  }
  const listener = createServer(handleMcp);
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing fixture address');
  }
  const origin = `http://127.0.0.1:${address.port}`;
  /** Stop the local listener after its requests finish. */
  async function close()
  {
    listener.closeAllConnections();
    /** Resolve only after the HTTP listener has stopped. */
    function finish(resolve: () => void)
    {
      listener.close(resolve);
    }
    await new Promise<void>(finish);
  }
  return { send: mcpSender(origin), close };
}

/** Send MCP requests to this test's proxy, even when the model names a different origin. */
function mcpSender(origin: string)
{
  /** Preserve custom headers while setting the authenticated caller and method. */
  async function send(endpoint: string, caller: string, method: ProxyMethod = Method.Tools,
    params: MemoryFields = {}, extraHeaders: Record<string, string> = {})
  {
    const headers = { ...extraHeaders, authorization: `Bearer ${caller}`, 'mcp-method': method,
      'mcp-protocol-version': wireVersion };
    const metadata = { 'io.modelcontextprotocol/protocolVersion': wireVersion };
    const request = { jsonrpc: '2.0', id: 1, method, params: { _meta: metadata, ...params } };
    const body = JSON.stringify(request);
    const options = { method: 'POST', headers, body };
    const response = await fetch(origin + new URL(endpoint).pathname, options);
    return memoryReply(response);
  }
  return send;
}

type NativeMemoryCall = (
  name: string, args: MemoryFields, headers: Record<string, string>,
  callId: string, identity?: CallIdentity,
) => Promise<MemoryFields>;

type Selection = Parameters<typeof privateToolOffer>[0];
type MemoryNames = readonly Exclude<Selection, typeof MemoryExample.All>[];

/** Let tests delay or drop replies while the native process discovers its tools. */
function createDiscoveryControls(remember: boolean | MemoryNames)
{
  let names: MemoryNames = [MemoryExample.Recall];
  if (remember === true) {
    names = [MemoryExample.Recall, MemoryExample.Remember, MemoryExample.Correct, MemoryExample.Forget];
  } else if (remember !== false) {
    names = remember;
  }
  const received: string[] = [];
  const events = new EventEmitter();
  const resume = Promise.withResolvers<void>();
  const calls = new Map<string, NativeMemoryCall>();
  return { received, events, resume, calls, names, holdDiscovery: false, loseReload: false };
}

/** Keep the native reply ephemeral and detached from the ordinary workspace. */
type NativeThread = {
  id: string;
  ephemeral: true;
  path: null;
  environments: never[];
};

type DiscoveryControls = ReturnType<typeof createDiscoveryControls>;
type SendMcp = Awaited<ReturnType<typeof startMcpListener>>['send'];

/** Reply as Codex would and verify the catalogue before accepting a tool call. */
function handleNativeProtocol(
  socket: net.Socket,
  caller: string,
  thread: NativeThread,
  send: SendMcp,
  discovery: DiscoveryControls,
)
{
  let endpoint = '';
  const lineOptions = { input: socket };
  const lines = createInterface(lineOptions);
  /** Handle one request and leave notifications unanswered. */
  async function receive(line: string)
  {
    const request = record(parseJson(line));
    if (request['id'] === undefined) {
      return;
    }
    const method = requiredString(request, 'method');
    discovery.received.push(method);
    discovery.events.emit(method);
    let result: MemoryFields = {};
    if (method === SessionExample.StartThread) {
      const params = record(request['params']);
      const config = record(params['config'] ?? {});
      const servers = record(config['mcp_servers'] ?? {});
      const server = Object.values(servers)[0];
      if (server) {
        endpoint = requiredString(record(server), 'url');
        const beforeBinding = expect(await send(endpoint, caller, Method.Discover));
        beforeBinding.toHaveProperty('error');
      }
      /** Send a tool request as the caller bound to this native thread. */
      async function callMemory(name: string, args: MemoryFields,
        headers: Record<string, string>, callId: string, identity: CallIdentity = {})
      {
        const params = memoryCall(name, args, identity.threadId ?? thread.id, callId);
        const callHeaders = { ...headers, 'mcp-name': name };
        return send(endpoint, identity.caller ?? caller, Method.Call, params, callHeaders);
      }
      discovery.calls.set(thread.id, callMemory);
      result = { thread };
    }
    if (method === Method.Reload && discovery.loseReload) {
      socket.destroy();
      return;
    }
    if (method === Method.Inventory && endpoint) {
      if (discovery.holdDiscovery) {
        await discovery.resume.promise;
      }
      if (socket.destroyed) {
        return;
      }
      await send(endpoint, caller, Method.Discover);
      result = await send(endpoint, caller);
      const offered = record(record(result)['result']);
      const expectedTools: JsonValue[] = [];
      for (const name of discovery.names) {
        const [server] = privateToolOffer(name);
        const definition = parseJson(server!.definitions[0]!);
        expectedTools.push(definition);
      }
      const tools = expect(offered['tools']);
      tools.toEqual(expectedTools);
    }
    if (method === SessionExample.LoadedThreads) {
      result = { data: [] };
    }
    const reply = { id: request['id'], result };
    socket.write(JSON.stringify(reply) + '\n');
  }
  /** End the socket on a malformed request. */
  function line(value: string)
  {
    const pending = receive(value);
    void pending.catch(failed);
  }
  /** Reject unusable input by closing this native session. */
  function failed()
  {
    socket.destroy();
  }
  lines.on('error', failed);
  lines.on('line', line);
  socket.resume();
}

/** Hand each accepted private process a fresh thread identifier. */
async function startNativeSocket(
  socketPath: string, launchKey: string, send: SendMcp, discovery: DiscoveryControls,
)
{
  let nextThread = 0;
  /** Authenticate each native launch before assigning the thread. */
  async function native(socket: net.Socket)
  {
    const caller = await acceptPrivateLaunch(socket, launchKey);
    nextThread += 1;
    const thread: NativeThread = { id: `returned-native-${nextThread}`, ephemeral: true,
      path: null, environments: [] };
    handleNativeProtocol(socket, caller, thread, send, discovery);
  }
  /** Close the accepted socket when authentication fails. */
  function connected(socket: net.Socket)
  {
    /** Do not leave an unverified connection running. */
    function failed()
    {
      socket.destroy();
    }
    socket.on('error', failed);
    const pending = native(socket);
    void pending.catch(failed);
  }
  const server = net.createServer(connected);
  server.listen(socketPath);
  await once(server, 'listening');
  return server;
}

/** Replace only the executor socket. Other clients retain their original destination. */
async function redirectPrivateSocket(socketPath: string)
{
  const original = await vi.importActual<typeof net>('node:net');
  /** Substitute only the private executor connection. */
  function connect(...args: Parameters<typeof net.connect>)
  {
    if (opensPrivateSession(args[0])) {
      return original.connect({ path: socketPath, allowHalfOpen: true });
    }
    return original.connect(...args);
  }
  const replacement = vi.spyOn(net, 'connect');
  replacement.mockImplementation(connect);
  return replacement;
}

/** Keep track of the sessions to close after each test. */
function createSessions(proxy: ProxyFixture, launchKey: string)
{
  const sessions: Awaited<ReturnType<typeof openPrivateSession>>[] = [];
  const { register, registrations, callers } = proxy;
  /** Leave model notifications out of the discovery check. */
  function notification()
  {
    // The caller checks the requests observed on the native socket.
  }
  /** Tie a fresh private session to the turn and its registered caller. */
  async function open(id = initialTurn, conversation = conversationId)
  {
    const identity = { turnId: id, conversation, generation: 1,
      inputGeneration: 1, expires: Date.now() + turnLifetimeMs };
    const launch = { ...identity, abort: new AbortController() };
    const options = { runtimeProxy: { privateCaller: register, privateAuthority: callers }, generation: 1,
      launchKey, initialiseParams: {}, notification };
    /** Open the session inside the launch context. */
    function start()
    {
      return openPrivateSession(options);
    }
    const session = await privateLaunchContext.run(launch, start);
    sessions.push(session);
    const registration = registrations.get(id)!;
    const owner = { ...identity, caller: registration.caller, registration,
      authority: callers, session };
    return { owner, session, abort: launch.abort };
  }
  return { open, sessions };
}

/** Check both the direct catalogue and the control socket through the same thread loader. */
function createLoads({ callers, mcp, control }: ProxyFixture)
{
  /** Fail if a private load escapes to the ordinary RPC channel. */
  function rpc()
  {
    return Promise.reject(new Error('Ordinary RPC refused'));
  }
  /** Install only the tools approved for this turn. */
  function catalogue(input: ToolCatalogue)
  {
    if (control) {
      return control(CataloguePath.Install, input);
    }
    const approved = expect(callers.check(input));
    approved.toBe(true);
    mcp.catalogue(input, true);
    return Promise.resolve();
  }
  /** Remove the catalogue when the loader gives up the thread. */
  function dropCatalogue(loadKey: string)
  {
    const catalogue = { loadKey };
    if (control) {
      return control(CataloguePath.Drop, catalogue);
    }
    mcp.drop(catalogue);
    return Promise.resolve();
  }
  /** Confirm that the model has finished discovering the approved tools. */
  function discovered(loadKey: string)
  {
    const catalogue = { loadKey };
    if (control) {
      return control(CataloguePath.Ready, catalogue);
    }
    return mcp.discovered(catalogue);
  }
  const driver = { rpc, catalogue, dropCatalogue, discovered };
  return { loads: threadLoads(driver), driver };
}

/** Bind the reviewed offer to the actual thread identifier returned by Codex. */
async function prepareApproval(
  id: string,
  open: ReturnType<typeof createSessions>['open'],
  loads: ReturnType<typeof createLoads>['loads'],
  callers: ProxyFixture['callers'],
)
{
  const opened = await open(id);
  const request = { id, conversationId, assistantId: 'assistant',
    requesterId: 'alice', executionMode: restrictedExecution, text: 'Hello', token: 'fixture',
    expiresAt: opened.owner.expires, tools: privateToolOffer(MemoryExample.Recall) };
  const input = parseTurn(request);
  const started = await loads.startPrivate(input, opened.owner);
  const thread = requiredString(record(started['thread']), 'id');
  const grant = { turnId: id, conversation: input.conversationId,
    generation: 1, inputGeneration: 1, expires: input.expiresAt,
    silo: 'test', requesterId: 'alice',
    assistantId: 'assistant', computerId: 'computer', thread };
  const approved = await privateCatalogue(callers, opened.owner.caller, grant);
  const binding = { ...opened.owner, grant, tools: approved.tools,
    checkTools: checkPrivateTurnTools };
  /** Offer only the tools bound to the native thread. */
  function load()
  {
    return loads.loadPrivate(input, binding);
  }
  return { ...opened, input, binding, load };
}

/** Register the close listener before stopping the native socket. */
async function waitForSocketClose(server: net.Server): Promise<void>
{
  await once(server, 'close');
}

/** Exercise native discovery on an isolated socket, with the real proxy when Server supplies it. */
export async function preflightFixture(gateway = unusedGateway,
  runtime?: ProxyFixture, remember: boolean | MemoryNames = false)
{
  const directory = mkdtempSync(`${tmpdir()}/recall-preflight-`);
  const socketPath = `${directory}/native.sock`;
  const launchKey = 'a'.repeat(launchKeyLength);
  const proxy = runtime ?? createProxyFixture(gateway);
  const endpoint = await startMcpListener(proxy);
  const { send } = endpoint;
  const discovery = createDiscoveryControls(remember);
  const server = await startNativeSocket(socketPath, launchKey, send, discovery);
  const replacement = await redirectPrivateSocket(socketPath);
  const sessions = createSessions(proxy, launchKey);
  const { loads, driver } = createLoads(proxy);
  /** Release held replies and stop sessions before closing the proxy and deleting its socket. */
  async function close()
  {
    discovery.resume.resolve();
    await loads.stop();
    for (const session of sessions.sessions) {
      session.close();
      await session.closed;
    }
    proxy.callers.close();
    proxy.approvals.stop();
    replacement.mockRestore();
    const closed = waitForSocketClose(server);
    server.close();
    await closed;
    await endpoint.close();
    const removal = { recursive: true, force: true };
    rmSync(directory, removal);
  }
  /** Obtain the native thread and the approved offer for a new test turn. */
  function prepare(id = initialTurn)
  {
    return prepareApproval(id, sessions.open, loads, proxy.callers);
  }
  /** Hold the inventory reply until the test releases it. */
  function pauseDiscovery()
  {
    discovery.holdDiscovery = true;
  }
  /** Disconnect on reload to exercise the missing acknowledgement. */
  function dropReloadReply()
  {
    discovery.loseReload = true;
  }
  /** Open the session requested by the running Computer fixture. */
  async function openCurrent()
  {
    const launch = privateLaunchContext.getStore()!;
    const opened = await sessions.open(launch.turnId, launch.conversation);
    return opened.session;
  }
  /** Address the requested thread while allowing a caller override for refusals. */
  function call(thread: string, name: string, args: MemoryFields, options: MemoryCallOptions = {})
  {
    const { headers = {}, callId = randomUUID(), identity } = options;
    const nativeCall = discovery.calls.get(thread);
    if (!nativeCall) {
      throw new Error('Native thread has not started');
    }
    return nativeCall(name, args, headers, callId, identity);
  }
  /** Ask for an exact lookup through the same MCP method as the other tools. */
  function recall(thread: string, args: MemoryFields, headers: Record<string, string> = {},
    callId: string = randomUUID())
  {
    const options = { headers, callId };
    return call(thread, MemoryExample.Recall, args, options);
  }
  /** Wait for native turn starts without polling the socket. */
  async function waitForTurnStarts(expected: number)
  {
    /** Count model starts independently of tool discovery. */
    function turnStartsReceived()
    {
      const started = discovery.received.filter(isTurnStart);
      return started.length;
    }
    while (turnStartsReceived() < expected) {
      await once(discovery.events, SessionExample.StartTurn);
    }
  }
  /** Match the Codex request that starts a turn. */
  function isTurnStart(method: string)
  {
    return method === SessionExample.StartTurn;
  }
  return { call, recall, waitForTurnStarts, open: sessions.open, openCurrent, prepare,
    received: discovery.received,
    callers: proxy.callers, loads, driver, mcp: proxy.mcp, close, pauseDiscovery,
    resume: discovery.resume.resolve, dropReloadReply };
}
