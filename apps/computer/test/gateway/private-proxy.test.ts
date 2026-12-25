import { createServer, request, IncomingMessage, type ClientRequest, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { assert, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { proxy } from '../../src/gateway/proxy.ts';
import { proxyControl } from '../../src/gateway/proxy-control.ts';
import { approvalHolds } from '../../src/turns/approval-holds.ts';
import { mcpProxy } from '../../src/gateway/mcp-proxy.ts';
import type { ProxyGrant } from '../../src/gateway/tools/proxy.types.ts';
import { restrictedExecution } from '../support/bridge-examples.ts';
import { waitForContinue } from '../support/http.ts';

const privateTurn = 'private-turn';
const ordinaryTurn = 'ordinary-turn';
const firstTurn = 'turn-A';
const secondTurn = 'turn-B';
const firstThread = 'thread-A';
const secondThread = 'thread-B';
const sharedConversation = 'same-chat';
const approvalRequiredReply = 'approval_requested';
const textContent = 'text';
const missingPath = '';
const unknownBinding = 'wrong';
const modelEndpoint = '/v1/responses';
const modelRequest = 'model';
const toolRequest = 'tools/call';
const toolList = 'tools/list';
const discovery = 'server/discover';
const catalogueSource = 'catalogue';
const grantEndpoint = '/grant';
const dropEndpoint = '/drop';
const catalogueEndpoint = '/catalogue';
const approved = 'approved';
const expired = 'expired';
const stopped = 'stopped';
const sessionGeneration = 'generation';
const inputGeneration = 'inputGeneration';
const replyFields = z.tuple([z.instanceof(IncomingMessage)]);

async function receiveReply(outgoing: ClientRequest): Promise<IncomingMessage>
{
  const [reply] = replyFields.parse(await once(outgoing, 'response'));
  return reply;
}

const tools = [{ key: 'oc_0123456789', serverId: 'fixture', connectionId: 'fixture',
  definitions: ['{"name":"read","inputSchema":{"type":"object"}}'],
  modes: { read: 'allow' } }];
const first = { turnId: firstTurn, conversation: sharedConversation, generation: 1,
  inputGeneration: 1, expires: Date.now() + 120_000 };
const privateResult = 'fixture-private-result';
const approvalId = 'c'.repeat(64);

async function grantSelectionFixture(kind: string, needsApproval = false)
{
  const restricted = kind === restrictedExecution;
  const catalogueTurn = restricted ? privateTurn : ordinaryTurn;
  const thread = firstThread;
  const loadKey = 'a'.repeat(32);
  const grant: ProxyGrant = { turnId: catalogueTurn, conversation: sharedConversation,
    computer: 'fixture-computer', token: 'initial-pass', expires: Date.now() + 60_000 };
  const renewedGrant = { ...grant, turnId: privateTurn, token: 'renewed-pass' };
  const grants = new Map([[thread, grant]]);
  if (!needsApproval)
    grants.set(thread, renewedGrant);
  let grantAllowed = needsApproval;
  const received: IncomingMessage['headers'][] = [];
  function upstream(incoming: IncomingMessage, response: ServerResponse)
  {
    received.push(incoming.headers);
    incoming.resume();
    if (needsApproval && !incoming.headers['x-opencrane-approval-id']) {
      response.writeHead(403, { 'x-opencrane-decision': 'refused' });
      response.end(JSON.stringify({ reason: approvalRequiredReply, approvalId }));
      return;
    }
    const reply = { result: { content: [{ type: textContent, text: privateResult }] } };
    response.end(JSON.stringify(reply));
  }
  const gateway = createServer(upstream);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const address = gateway.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing gateway address');
  function waiting()
  {
    return true;
  }
  function renewGrant(requestedThread: string)
  {
    const renewalThread = expect(requestedThread);
    renewalThread.toBe(thread);
    grants.set(thread, renewedGrant);
    grantAllowed = false;
    return Promise.resolve();
  }
  const renew = vi.fn(renewGrant);
  const approvals = approvalHolds({ waiting, renew });
  approvals.resume(true);
  const mcp = mcpProxy(`http://127.0.0.1:${address.port}`, grants, approvals);
  let listedTools = tools;
  if (needsApproval)
    listedTools = [{ ...tools[0]!, modes: { read: 'ask' } }];
  const catalogue = { loadKey, turnId: catalogueTurn, conversation: sharedConversation, thread,
    tools: listedTools };
  // Exercise grant selection directly so a binding refusal cannot hide a missing caller check.
  mcp.catalogue(catalogue, restricted);
  function permitsCaller(turnId: string, requestedThread?: string)
  {
    if (requestedThread === undefined)
      return turnId === catalogueTurn;
    return grantAllowed && turnId === catalogueTurn && requestedThread === thread;
  }
  const permits = vi.fn(permitsCaller);
  function handle(incoming: IncomingMessage, response: ServerResponse)
  {
    void mcp.handle(incoming, response, permits);
  }
  const listener = createServer(handle);
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const localAddress = listener.address();
  if (!localAddress || typeof localAddress === 'string')
    throw new Error('Missing proxy address');
  const url = `http://127.0.0.1:${localAddress.port}/mcp/${loadKey}/oc_0123456789`;
  async function send()
  {
    const metadata = { threadId: thread,
      'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
    const body = { jsonrpc: '2.0', id: 1, method: toolRequest,
      params: { name: 'read', arguments: {}, _meta: metadata } };
    const headers = { 'mcp-method': toolRequest, 'mcp-name': 'read',
      'mcp-protocol-version': '2026-07-28' };
    const options = { method: 'POST', headers, body: JSON.stringify(body) };
    const response = await fetch(url, options);
    return response.text();
  }
  async function close()
  {
    mcp.drop({ loadKey });
    approvals.stop();
    listener.closeAllConnections();
    gateway.closeAllConnections();
    function stopListener(resolve: () => void)
    {
      listener.close(resolve);
    }
    function stopGateway(resolve: () => void)
    {
      gateway.close(resolve);
    }
    await new Promise<void>(stopListener);
    await new Promise<void>(stopGateway);
  }
  return { send, close, received, permits, approvals, renew, grants, renewedGrant, catalogueTurn,
    mcp };
}

async function refusesSelectedGrant(kind: string)
{
  const test = await grantSelectionFixture(kind);
  try {
    const reply = await test.send();
    const upstream = expect.soft(test.received);
    upstream.toEqual([]);
    const privateText = expect.soft(reply);
    privateText.not.toContain(privateResult);
    const markedError = expect(reply);
    markedError.toContain('"isError":true');
    const refusalReason = expect(reply);
    refusalReason.toContain('This tool is not available in this conversation. Nothing was sent.');
    const cataloguePermit = expect(test.permits);
    cataloguePermit.toHaveBeenCalledWith(test.catalogueTurn);
    const grantPermit = expect(test.permits);
    grantPermit.toHaveBeenCalledWith(privateTurn, firstThread);
  } finally { await test.close(); }
}
it.each(['ordinary', restrictedExecution])(
  'refuses the selected grant caller for a %s catalogue before forwarding', refusesSelectedGrant);

async function refusesRenewedGrant(kind: string)
{
  const test = await grantSelectionFixture(kind, true);
  try {
    const pending = test.send();
    function held()
    {
      const held = expect(test.approvals.size);
      held.toBe(1);
    }
    await vi.waitFor(held);
    const privateHold = expect(test.mcp.hasHeldPrivateCall);
    privateHold.toBe(kind === restrictedExecution);
    const originalRequest = expect(test.received);
    originalRequest.toHaveLength(1);
    const turnToken = expect(test.received[0]?.['x-turn-token']);
    turnToken.toBe('initial-pass');
    const pendingApproval = expect(test.received[0]?.['x-opencrane-approval-id']);
    pendingApproval.toBe('');
    test.permits.mockClear();
    await test.approvals.settle(approvalId, approved);
    const reply = await pending;
    const released = expect(test.mcp.hasHeldPrivateCall);
    released.toBe(false);
    const upstream = expect.soft(test.received);
    upstream.toHaveLength(1);
    const privateText = expect.soft(reply);
    privateText.not.toContain(privateResult);
    const markedError = expect(reply);
    markedError.toContain('"isError":true');
    const refusalReason = expect(reply);
    refusalReason.toContain('This tool is not available in this conversation. Nothing was sent.');
    const renewed = expect(test.renew);
    renewed.toHaveBeenCalledExactlyOnceWith(firstThread);
    const activeGrant = expect(test.grants.get(firstThread));
    activeGrant.toBe(test.renewedGrant);
    const grantPermit = expect(test.permits);
    grantPermit.toHaveBeenCalledWith(privateTurn, firstThread);
    const cataloguePermit = expect(test.permits);
    cataloguePermit.toHaveBeenCalledWith(test.catalogueTurn);
  } finally { await test.close(); }
}
it.each(['ordinary', restrictedExecution])(
  'refuses the renewed grant caller for a %s catalogue without forwarding the approval retry',
  refusesRenewedGrant);

async function fixture(approvalDriver?: Parameters<typeof proxy>[3])
{
  const directory = mkdtempSync(`${tmpdir()}/private-proxy-`);
  const received: string[] = [];
  let held = false;
  let approvalRequired = false;
  function hold()
  {
    held = true;
  }
  function requireApproval()
  {
    approvalRequired = true;
  }
  function upstream(incoming: IncomingMessage, response: ServerResponse)
  {
    received.push(incoming.url ?? missingPath);
    incoming.resume();
    if (approvalRequired && !incoming.headers['x-opencrane-approval-id']) {
      response.writeHead(403, { 'x-opencrane-decision': 'refused' });
      response.end(JSON.stringify({ reason: approvalRequiredReply, approvalId }));
      return;
    }
    const reply = { result: { content: [{ type: textContent, text: privateResult }] } };
    if (!held)
      response.end(JSON.stringify(reply));
  }
  const gateway = createServer(upstream);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const address = gateway.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing fixture address');
  const controlSocket = `${directory}/control.sock`;
  const options = { callerPath: `${directory}/caller`, controlSocket, port: 0 };
  const local = await proxy(`http://127.0.0.1:${address.port}`, options,
    undefined, approvalDriver);
  function control<Command extends Parameters<typeof proxyControl>[1]>(path: string, input: Command)
  {
    return proxyControl(path, input, controlSocket);
  }
  async function grant(binding = first, thread = firstThread)
  {
    const input = { ...binding, thread, computer: 'fixture-computer', token: 'fixture-pass' };
    await control(grantEndpoint, input);
  }
  async function catalogue(binding = first, thread: string | undefined = firstThread)
  {
    const loadKey = binding.turnId === firstTurn ? 'a'.repeat(32) : 'b'.repeat(32);
    await control(catalogueEndpoint, { ...binding, thread, loadKey, tools });
    return loadKey;
  }
  async function send(caller: string, thread = firstThread, method = modelRequest, key = 'a'.repeat(32))
  {
    let path = modelEndpoint;
    const metadata = { threadId: thread,
      'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
    const body = { jsonrpc: '2.0', id: 1, method,
      params: { name: 'read', arguments: {}, _meta: metadata } };
    if (method !== modelRequest)
      path = `/mcp/${key}/oc_0123456789`;
    const headers = { authorization: `Bearer ${caller}`, 'session-id': thread,
      'mcp-method': method, 'mcp-name': 'read', 'mcp-protocol-version': '2026-07-28' };
    const options = { method: 'POST', headers, body: JSON.stringify(body) };
    const response = await fetch(`${local.url}${path}`, options);
    return { status: response.status, text: await response.text() };
  }
  async function close()
  {
    vi.restoreAllMocks();
    await local.close();
    gateway.closeAllConnections();
    function stopGateway(resolve: () => void)
    {
      gateway.close(resolve);
    }
    await new Promise<void>(stopGateway);
    rmSync(directory, { recursive: true, force: true });
  }
  return { local, control, grant, catalogue, send, received, hold, requireApproval,
    close, callerPath: options.callerPath };
}

async function refusesBorrowedPrivateGrant()
{
  const test = await fixture();
  try {
    const ordinary = { ...first, turnId: ordinaryTurn, expires: Date.now() + 60_000 };
    const key = await test.catalogue(ordinary);
    const binding = { ...first, expires: Date.now() + 60_000 };
    const session = test.local.privateCaller(binding);
    // Allow an early binding refusal, but always check the ordinary caller's reply.
    try {
      session.bind(firstThread);
      await test.grant(binding);
    } catch (error) {
      assert.instanceOf(error, Error);
      const bindingFailure = expect(error);
      bindingFailure.toEqual(new Error('Private caller refused'));
    }
    const reply = await test.send(test.local.caller, firstThread, toolRequest, key);
    const upstream = expect.soft(test.received);
    upstream.toEqual([]);
    const privateText = expect.soft(reply.text);
    privateText.not.toContain(privateResult);
    const markedError = expect(reply.text);
    markedError.toContain('"isError":true');
    const refusalReason = expect(reply.text);
    refusalReason.toContain('Nothing was sent');
  } finally { await test.close(); }
}
it('refuses an ordinary catalogue borrowing a private grant before any upstream call',
  refusesBorrowedPrivateGrant);

async function refusesBorrowedPrivateGrantOnApproval()
{
  const binding = { ...first, expires: Date.now() + 60_000 };
  function waiting()
  {
    return true;
  }
  async function renew(thread: string)
  {
    const session = test.local.privateCaller(binding);
    session.bind(thread);
    await test.grant(binding, thread);
  }
  const driver = { waiting, renew };
  const test = await fixture(driver);
  try {
    const ordinary = { ...binding, turnId: ordinaryTurn };
    const askTools = [{ ...tools[0]!, modes: { read: 'ask' } }];
    const key = 'b'.repeat(32);
    const catalogue = { ...ordinary, thread: firstThread, loadKey: key, tools: askTools };
    await test.control(catalogueEndpoint, catalogue);
    await test.grant(ordinary);
    test.local.approvals.resume(true);
    test.requireApproval();
    const pending = test.send(test.local.caller, firstThread, toolRequest, key);
    function held()
    {
      const held = expect(test.local.approvals.size);
      held.toBe(1);
    }
    await vi.waitFor(held);
    const initialRequest = expect(test.received);
    initialRequest.toEqual(['/mcp/fixture/fixture']);
    await test.local.approvals.settle(approvalId, approved);
    const reply = await pending;
    const upstream = expect.soft(test.received);
    upstream.toEqual(['/mcp/fixture/fixture']);
    const privateText = expect.soft(reply.text);
    privateText.not.toContain(privateResult);
    const markedError = expect(reply.text);
    markedError.toContain('"isError":true');
    const refusalReason = expect(reply.text);
    refusalReason.toContain('Nothing was sent');
  } finally { await test.close(); }
}
it('refuses an approval retry borrowing a private grant without another upstream call',
  refusesBorrowedPrivateGrantOnApproval);

async function refusesPrivateBindingToOrdinaryWork(source: string)
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const ordinary = { ...binding, turnId: ordinaryTurn };
    if (source === catalogueSource)
      await test.catalogue(ordinary);
    else
      await test.grant(ordinary);
    const session = test.local.privateCaller(binding);
    function bindConflictingThread()
    {
      session.bind(firstThread);
    }
    const conflict = expect(bindConflictingThread);
    conflict.toThrow('Private caller refused');
    const grantAttempt = expect(test.grant(binding));
    await grantAttempt.rejects.toThrow('refused');
    const refusedRequests = expect(test.received);
    refusedRequests.toEqual([]);
    session.bind(secondThread);
    const key = await test.catalogue(binding, secondThread);
    await test.grant(binding, secondThread);
    const reply = await test.send(session.caller, secondThread, toolRequest, key);
    const allowedReply = expect(reply.text);
    allowedReply.toContain(privateResult);
    const allowedRequests = expect(test.received);
    allowedRequests.toEqual(['/mcp/fixture/fixture']);
  } finally { await test.close(); }
}
it.each([catalogueSource, 'grant'])(
  'refuses a private thread binding already used by an ordinary %s',
  refusesPrivateBindingToOrdinaryWork);

async function refusesOrdinaryBindingToPrivateThread(source: string)
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const session = test.local.privateCaller(binding);
    session.bind(firstThread);
    await test.catalogue(binding);
    await test.grant(binding);
    const ordinary = { ...binding, turnId: ordinaryTurn };
    if (source === catalogueSource) {
      const catalogueAttempt = expect(test.catalogue(ordinary));
      await catalogueAttempt.rejects.toThrow('refused');
    } else {
      const grantAttempt = expect(test.grant(ordinary));
      await grantAttempt.rejects.toThrow('refused');
    }
    const refused = await test.send(test.local.caller, firstThread, toolRequest);
    const missingTools = expect(refused.text);
    missingTools.toContain('Unknown tool list');
    const privateText = expect(refused.text);
    privateText.not.toContain(privateResult);
    const refusedRequests = expect(test.received);
    refusedRequests.toEqual([]);
    const reply = await test.send(session.caller, firstThread, toolRequest);
    const allowedReply = expect(reply.text);
    allowedReply.toContain(privateResult);
    const allowedRequests = expect(test.received);
    allowedRequests.toEqual(['/mcp/fixture/fixture']);
  } finally { await test.close(); }
}
it.each([catalogueSource, 'grant'])(
  'refuses an ordinary %s on a bound private thread and keeps the private call working',
  refusesOrdinaryBindingToPrivateThread);

async function keepsOrdinaryThreadReuse()
{
  const test = await fixture();
  try {
    const ordinary = { ...first, turnId: ordinaryTurn, expires: Date.now() + 60_000 };
    const key = await test.catalogue(ordinary);
    await test.grant(ordinary);
    const next = { ...ordinary, turnId: 'next-ordinary-turn' };
    await test.grant(next);
    const reply = await test.send(test.local.caller, firstThread, toolRequest, key);
    const replyText = expect(reply.text);
    replyText.toContain(privateResult);
    const upstream = expect(test.received);
    upstream.toEqual(['/mcp/fixture/fixture']);
  } finally { await test.close(); }
}
it('keeps an ordinary catalogue usable with the next ordinary turn on its thread',
  keepsOrdinaryThreadReuse);

async function isolatesCallers(method: string)
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const other = { ...binding, turnId: secondTurn, inputGeneration: 2 };
    const alice = test.local.privateCaller(binding);
    const bob = test.local.privateCaller(other);
    const installedCaller = expect(readFileSync(test.callerPath, 'utf8'));
    installedCaller.toBe(test.local.caller);
    const identities = expect(alice.caller);
    identities.not.toBe(bob.caller);
    alice.bind(firstThread);
    bob.bind(secondThread);
    await test.catalogue(binding);
    const keyB = await test.catalogue(other, secondThread);
    await test.grant(binding);
    await test.grant(other, secondThread);
    const guessed = await test.send(test.local.caller, firstThread, method);
    const hiddenTools = expect(guessed.text);
    hiddenTools.not.toContain('inputSchema');
    const initialRequests = expect(test.received);
    initialRequests.toEqual([]);
    const stolen = await test.send(alice.caller, secondThread, method, keyB);
    const privateTools = expect(stolen.text);
    privateTools.not.toContain('inputSchema');
    const firstCaller = expect(stolen.text);
    firstCaller.not.toContain(alice.caller);
    const secondCaller = expect(guessed.text);
    secondCaller.not.toContain(bob.caller);
    const rejectedRequests = expect(test.received);
    rejectedRequests.toEqual([]);
    const aliceReply = await test.send(alice.caller, firstThread, method);
    const bobReply = await test.send(bob.caller, secondThread, method, keyB);
    const aliceStatus = expect(aliceReply.status);
    aliceStatus.toBe(200);
    const bobStatus = expect(bobReply.status);
    bobStatus.toBe(200);
    if (method === toolList || method === discovery) {
      let expected = 'inputSchema';
      if (method === discovery)
        expected = 'supportedVersions';
      const aliceSchema = expect(aliceReply.text);
      aliceSchema.toContain(expected);
      const bobSchema = expect(bobReply.text);
      bobSchema.toContain(expected);
    }
    if (method === modelRequest || method === toolRequest) {
      const forwarded = expect(test.received);
      forwarded.toHaveLength(2);
    }
    else {
      const localOnly = expect(test.received);
      localOnly.toEqual([]);
    }
  } finally { await test.close(); }
}
it.each([modelRequest, discovery, toolList, toolRequest])(
  'isolates two private callers in one conversation for %s', isolatesCallers);

async function refusesOldAuthority(reason: string)
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const session = test.local.privateCaller(binding);
    session.bind(firstThread);
    await test.catalogue(binding);
    await test.grant(binding);
    if (reason === expired) {
      const clock = vi.spyOn(Date, 'now');
      clock.mockReturnValue(binding.expires);
    }
    else if (reason === stopped) {
      await test.control(dropEndpoint, { thread: firstThread, turnId: binding.turnId });
    } else
      session.close();
    for (const method of [modelRequest, toolList, toolRequest]) {
      const response = await test.send(session.caller, firstThread, method);
      const status = expect(response.status);
      status.toBe(401);
      const catalogue = expect(response.text);
      catalogue.not.toContain('inputSchema');
    }
    const upstream = expect(test.received);
    upstream.toEqual([]);
    const grantAttempt = expect(test.grant(binding));
    await grantAttempt.rejects.toThrow('refused');
    const catalogueAttempt = expect(test.catalogue(binding));
    await catalogueAttempt.rejects.toThrow('refused');
    function registerAgain()
    {
      test.local.privateCaller(binding);
    }
    const registration = expect(registerAgain);
    registration.toThrow();
  } finally { await test.close(); }
}
it.each([expired, stopped, 'closed'])(
  'refuses %s callers and late catalogue or grant installation', refusesOldAuthority);

async function refusesChangedBinding(field: string)
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const session = test.local.privateCaller(binding);
    session.bind(firstThread);
    const changed: Record<string, string | number> & { turnId: string } = { ...binding, thread: firstThread,
      computer: 'fixture-computer', token: 'fixture-pass' };
    changed[field] = field === sessionGeneration || field === inputGeneration ? 2 : unknownBinding;
    const installation = expect(test.control(grantEndpoint, changed));
    await installation.rejects.toThrow('refused');
    function changeThread()
    {
      session.bind(secondThread);
    }
    const rebinding = expect(changeThread);
    rebinding.toThrow();
    const status = expect((await test.send(session.caller)).status);
    status.toBe(403);
    const upstream = expect(test.received);
    upstream.toEqual([]);
  } finally { await test.close(); }
}
it.each(['turnId', 'conversation', 'thread', sessionGeneration, inputGeneration])(
  'refuses a changed private %s before sending upstream', refusesChangedBinding);

async function limitsAndDiscovery()
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const session = test.local.privateCaller(binding);
    const other = { ...binding, turnId: secondTurn };
    const second = test.local.privateCaller(other);
    const third = { ...binding, turnId: 'turn-C' };
    function registerThird()
    {
      test.local.privateCaller(third);
    }
    const capacity = expect(registerThird);
    capacity.toThrow();
    await test.control(catalogueEndpoint, { ...binding, loadKey: 'a'.repeat(32), tools });
    const catalogue = expect((await test.send(session.caller, '', toolList)).text);
    catalogue.toContain('inputSchema');
    const toolCall = expect((await test.send(session.caller, '', toolRequest)).text);
    toolCall.toContain('Nothing was sent');
    const upstream = expect(test.received);
    upstream.toEqual([]);
    session.close();
    session.close();
    const replacement = test.local.privateCaller(third);
    replacement.close();
    second.close();
    const registration = expect(test.control('/private/register', binding));
    await registration.rejects.toThrow('refused');
  } finally { await test.close(); }
}
it('bounds private registrations and permits only fixed discovery before binding', limitsAndDiscovery);

async function closesRequests(method: string)
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const session = test.local.privateCaller(binding);
    session.bind(firstThread);
    await test.catalogue(binding);
    await test.grant(binding);
    test.hold();
    const pending = test.send(session.caller, firstThread, method);
    const settled = Promise.allSettled([pending]);
    function sent()
    {
      const sentRequests = expect(test.received);
      sentRequests.toHaveLength(1);
    }
    await vi.waitFor(sent);
    session.close();
    await settled;
    const other = { ...binding, turnId: secondTurn, inputGeneration: 2 };
    const replacement = test.local.privateCaller(other);
    replacement.bind(firstThread);
    await test.catalogue(other);
    await test.grant(other);
    session.close();
    await test.grant(other);
    const oldCaller = expect((await test.send(session.caller, firstThread, method)).status);
    oldCaller.toBe(401);
    const oldGrant = expect(test.grant(binding));
    await oldGrant.rejects.toThrow('refused');
    const finalRequests = expect(test.received);
    finalRequests.toHaveLength(1);
    replacement.close();
  } finally { await test.close(); }
}
it.each([modelRequest, toolRequest])(
  'closes an in-flight %s and refuses old authority after replacement', closesRequests);

async function stopsDuringBody()
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const session = test.local.privateCaller(binding);
    session.bind(firstThread);
    await test.grant(binding);
    const headers = { authorization: `Bearer ${session.caller}`, 'session-id': firstThread,
      expect: '100-continue' };
    const outgoing = request(`${test.local.url}/v1/responses`, { method: 'POST', headers });
    const responsePromise = receiveReply(outgoing);
    const reading = waitForContinue(outgoing);
    outgoing.flushHeaders();
    await reading;
    outgoing.write('{"input":');
    await test.control(dropEndpoint, { thread: firstThread, turnId: binding.turnId });
    outgoing.end('"held"}');
    const response = await responsePromise;
    response.resume();
    const status = expect(response.statusCode);
    status.toBe(403);
    const upstream = expect(test.received);
    upstream.toEqual([]);
  } finally { await test.close(); }
}
it('checks private authority again after reading a delayed model body', stopsDuringBody);

async function losesControlReply()
{
  const test = await fixture();
  try {
    const binding = { ...first, expires: Date.now() + 60_000 };
    const session = test.local.privateCaller(binding);
    session.bind(firstThread);
    const socketPath = test.callerPath.replace(/caller$/u, 'control.sock');
    const outgoing = request({ socketPath, path: grantEndpoint, method: 'POST' });
    const replied = receiveReply(outgoing);
    outgoing.end(JSON.stringify({ ...binding, thread: firstThread,
      computer: 'fixture-computer', token: 'fixture-pass' }));
    const reply = await replied;
    const status = expect(reply.statusCode);
    status.toBe(200);
    // Lose the acknowledgement after installation, then close the uncertain session.
    outgoing.destroy();
    session.close();
    const grantAttempt = expect(test.grant(binding));
    await grantAttempt.rejects.toThrow('refused');
    const callerStatus = expect((await test.send(session.caller)).status);
    callerStatus.toBe(401);
    const upstream = expect(test.received);
    upstream.toEqual([]);
  } finally { await test.close(); }
}
it('removes an installed grant even when its control reply is lost', losesControlReply);
