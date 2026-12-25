import { once } from 'node:events';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { assert, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import type { ToolCatalogue } from '../../src/turns/threads/thread-loads.types.ts';
import type { CodexRequests } from '../../src/codex/notifications/requests.types.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import { requiredString } from '../../src/turns/input/turn-frame.ts';
import { proxy } from '../../src/gateway/proxy.ts';
import { proxyControl } from '../../src/gateway/proxy-control.ts';
import { fixture } from '../bridge/bridge-gate-fixture.ts';
import { FailureExample } from '../support/bridge-examples.ts';
import { waitForContinue } from '../support/http.ts';

const stopDeadlineMs = 2_000;
const firstThread = 'thread-1';
const nextThread = 'thread-2';
const stoppedTurn = 'first';
const secondTurn = 'second';
const grantPath = '/grant';
const dropPath = '/drop';
const cataloguePath = '/catalogue';
const unloadPath = '/catalogue/drop';
const modelPath = '/v1/responses';
const budgetExhausted = 'budget';

async function messageReceived(socket: WebSocket): Promise<void>
{
  await once(socket, 'message');
}

function renewalOutcome(test: Awaited<ReturnType<typeof stopFixture>>, thread: string)
{
  const request = test.channel.renew(thread);
  return request.catch(refused);
}

function refused<Failure>(error: Failure): Error
{
  assert.instanceOf(error, Error);
  return error;
}

function controlFailure<Failure>(error: Failure): Error
{
  if (error instanceof Error)
    return error;
  return new Error('Control request failed', { cause: error });
}

const tools = [{ key: 'oc_0123456789', serverId: 'server', connectionId: 'installed',
  modes: { read: 'allow' as const }, definitions: ['{"name":"read"}'] }];

async function withinStopDeadline<T>(pending: Promise<T>)
{
  const deadline = Promise.withResolvers<never>();
  function expired()
  {
    deadline.reject(new Error('Stop deadline expired'));
  }
  const timer = setTimeout(expired, stopDeadlineMs);
  try {
    return await Promise.race([pending, deadline.promise]);
  } finally {
    clearTimeout(timer);
  }
}

async function stopFixture()
{
  const computer = await fixture();
  const received: string[] = [];
  const open = new Map<string, ServerResponse>();
  const arrived = Promise.withResolvers<void>();
  const departed = Promise.withResolvers<void>();
  const firstRequest = Promise.withResolvers<ServerResponse>();
  let closed = 0;
  function receive(incoming: IncomingMessage, response: ServerResponse)
  {
    const thread = String(incoming.headers['session-id']);
    const name = `${thread}:${incoming.url}`;
    received.push(name);
    open.set(name, response);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.write(' ');
    firstRequest.resolve(response);
    function disconnected()
    {
      if (thread === firstThread && ++closed === 2)
        departed.resolve();
    }
    response.on('close', disconnected);
    if (received.length === 4)
      arrived.resolve();
  }
  const upstream = createServer(receive);
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const address = upstream.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing fixture port');
  const socketPath = `${computer.driver.journal}.sock`;
  const options = { callerPath: `${computer.driver.journal}.caller`,
    controlSocket: socketPath, port: 0 };
  const local = await proxy(`http://127.0.0.1:${address.port}`, options);
  const lists = new Map<string, string>();
  const started = new Map<string, ReturnType<typeof Promise.withResolvers<void>>>();
  const revoked = Promise.withResolvers<void>();
  const interrupted = Promise.withResolvers<void>();
  const rpc = computer.driver.rpc.bind(computer.driver);
  function recordRpc<Method extends keyof CodexRequests>(
    method: Method, params: CodexRequests[Method],
  )
  {
    const result = rpc(method, params);
    const fields: JsonObject = params;
    if (method === SessionExample.ResumeThread) {
      const id = requiredString(fields, 'threadId');
      computer.loaded.add(id);
      return Promise.resolve({ thread: { id } });
    }
    if (method === SessionExample.StartTurn) {
      const id = requiredString(fields, 'threadId');
      const waiting = started.get(id);
      waiting?.resolve();
    }
    if (method === SessionExample.InterruptTurn)
      interrupted.resolve();
    return result;
  }
  computer.driver.rpc = recordRpc;
  async function grant(thread: string, conversation: string, token: string, expires: number,
    turnId: string)
  {
    const path = token ? grantPath : dropPath;
    const input = { thread, turnId, conversation, computer: 'fixture', token, expires };
    await proxyControl(path, input, socketPath);
    if (!token && thread === firstThread)
      revoked.resolve();
  }
  computer.driver.grant = grant;
  async function catalogue(entry: ToolCatalogue)
  {
    const { loadKey, conversation, thread, turnId } = entry;
    lists.set(conversation, loadKey);
    const input = { loadKey, turnId, conversation, thread, tools };
    await proxyControl(cataloguePath, input, socketPath);
  }
  async function dropCatalogue(loadKey: string)
  {
    await proxyControl(unloadPath, { loadKey }, socketPath);
  }
  computer.driver.catalogue = catalogue;
  computer.driver.dropCatalogue = dropCatalogue;
  async function start(name: string, thread: string, conversationId = name)
  {
    const barrier = Promise.withResolvers<void>();
    started.set(thread, barrier);
    const frame = { type: BridgeExample.Turn, id: name, conversationId, assistantId: 'assistant',
      text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 };
    computer.send(frame);
    await barrier.promise;
    await computer.flush();
  }
  function call(thread: string, conversation: string, model = false)
  {
    const metadata = { threadId: thread,
      'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'read', arguments: {}, _meta: metadata } };
    const headers = { authorization: `Bearer ${local.caller}`, 'session-id': thread,
      'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'read' };
    const path = model ? modelPath : `/mcp/${lists.get(conversation)}/${tools[0]!.key}`;
    const result = Promise.withResolvers<string>();
    function failed()
    {
      result.resolve('aborted');
    }
    function receive(response: IncomingMessage)
    {
      const chunks: Buffer[] = [];
      function chunk(bytes: Buffer)
      {
        chunks.push(bytes);
      }
      function end()
      {
        const bytes = Buffer.concat(chunks);
        result.resolve(`${response.statusCode}:${bytes.toString()}`);
      }
      response.on('data', chunk);
      response.on('end', end);
      response.on('error', failed);
    }
    const outgoing = request(`${local.url}${path}`, { method: 'POST', headers }, receive);
    outgoing.on('error', failed);
    outgoing.end(JSON.stringify(body));
    return result.promise;
  }
  function stop()
  {
    computer.send({ type: BridgeExample.Stop, turnId: stoppedTurn, conversationId: stoppedTurn, reason: budgetExhausted });
  }
  async function close()
  {
    await local.close();
    upstream.closeAllConnections();
    upstream.close();
    await computer.close();
  }
  return { ...computer, local, start, stop, call, close, received, open,
    arrived: arrived.promise, departed: departed.promise, revoked: revoked.promise,
    firstRequest: firstRequest.promise, interrupted: interrupted.promise };
}

async function abortsOnlyStoppedRequests()
{
  const test = await stopFixture();
  try {
    await test.start(stoppedTurn, firstThread);
    await test.start(secondTurn, nextThread);
    const stoppedModel = test.call(firstThread, stoppedTurn, true);
    const stoppedTool = test.call(firstThread, stoppedTurn);
    const otherModel = test.call(nextThread, secondTurn, true);
    const otherTool = test.call(nextThread, secondTurn);
    await test.arrived;
    test.stop();
    const aborted = Promise.all([stoppedModel, stoppedTool, test.departed]);
    const terminated = expect(withinStopDeadline(aborted));
    await terminated.resolves.toEqual(['aborted', 'aborted', undefined]);
    await test.channel.renew(nextThread);
    for (const [name, response] of test.open) {
      if (name.startsWith('thread-2:')) {
        const activeRequest = expect(response.destroyed);
        activeRequest.toBe(false);
        response.end('{}');
      }
    }
    const modelResponse = expect(await otherModel);
    modelResponse.toBe('200: {}');
    const toolResponse = expect(await otherTool);
    toolResponse.toBe('200: {}');
    const refusedModel = expect(await test.call(firstThread, stoppedTurn, true));
    refusedModel.toContain('403:');
    const unavailableTool = expect(await test.call(firstThread, stoppedTurn));
    unavailableTool.toContain('Unknown tool list');
    const requests = expect(test.received);
    requests.toHaveLength(4);
    test.finish(nextThread);
  } finally {
    await test.close();
  }
}
it('aborts only the stopped thread model and MCP streams before terminal release',
  abortsOnlyStoppedRequests);

async function refusesLateAcknowledgement(renewal: boolean)
{
  const test = await stopFixture();
  try {
    if (renewal)
      await test.start(stoppedTurn, firstThread);
    test.pauseAcks();
    const reported = messageReceived(test.socket);
    let renewalResult: Promise<void | Error> | undefined;
    if (renewal) {
      renewalResult = renewalOutcome(test, firstThread);
    } else
      test.send({ type: BridgeExample.Turn, id: stoppedTurn, conversationId: stoppedTurn,
      assistantId: 'assistant', text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 });
    await reported;
    test.stop();
    await withinStopDeadline(test.revoked);
    if (renewalResult) {
      const renewalFailure = expect(await renewalResult);
      renewalFailure.toEqual(new Error('Turn ended'));
    }
    test.send({ type: BridgeExample.Acknowledge, sequence: 1, token: 'late', expiresAt: Date.now() + 60_000 });
    await test.flush();
    const refusedModel = expect(await test.call(firstThread, stoppedTurn, true));
    refusedModel.toContain('403:');
    const unavailableTool = expect(await test.call(firstThread, stoppedTurn));
    unavailableTool.toContain('Unknown tool list');
    const requests = expect(test.received);
    requests.toEqual([]);
  } finally {
    await test.close();
  }
}
it.each([false, true])('refuses an acknowledgement held across Stop (renewal: %s)',
  refusesLateAcknowledgement);

async function removesAnInstallationAlreadyInFlight()
{
  const test = await stopFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const removed = Promise.withResolvers<void>();
  const grant = test.driver.grant.bind(test.driver);
  let drops = 0;
  async function heldGrant(thread: string, conversation: string, token: string, expires: number,
    turnId: string)
  {
    if (token) {
      entered.resolve();
      await release.promise;
    }
    await grant(thread, conversation, token, expires, turnId);
    if (!token && ++drops === 2)
      removed.resolve();
  }
  test.driver.grant = heldGrant;
  try {
    test.send({ type: BridgeExample.Turn, id: stoppedTurn, conversationId: stoppedTurn,
      assistantId: 'assistant', text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 });
    await entered.promise;
    test.stop();
    await withinStopDeadline(test.revoked);
    release.resolve();
    await withinStopDeadline(removed.promise);
    const refusedModel = expect(await test.call(firstThread, stoppedTurn, true));
    refusedModel.toContain('403:');
    const unavailableTool = expect(await test.call(firstThread, stoppedTurn));
    unavailableTool.toContain('Unknown tool list');
    const requests = expect(test.received);
    requests.toEqual([]);
    const startAttempts = expect(test.calls);
    startAttempts.not.toContain('turn/start:thread-1');
  } finally {
    release.resolve();
    await test.close();
  }
}
it('removes a grant installation that was already pending when Stop arrived',
  removesAnInstallationAlreadyInFlight);

async function stopsDuringToolPreparation()
{
  const test = await stopFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const dropped = Promise.withResolvers<void>();
  const catalogue = test.driver.catalogue!.bind(test.driver);
  const drop = test.driver.dropCatalogue!.bind(test.driver);
  async function heldCatalogue(input: ToolCatalogue)
  {
    await catalogue(input);
    entered.resolve();
    await release.promise;
  }
  async function recordDrop(loadKey: string)
  {
    await drop(loadKey);
    dropped.resolve();
  }
  test.driver.catalogue = heldCatalogue;
  test.driver.dropCatalogue = recordDrop;
  try {
    test.send({ type: BridgeExample.Turn, id: stoppedTurn, conversationId: stoppedTurn,
      assistantId: 'assistant', text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 });
    await entered.promise;
    test.stop();
    await withinStopDeadline(dropped.promise);
    const refusedTool = expect(await test.call(firstThread, stoppedTurn));
    refusedTool.toContain('Unknown tool list');
    const terminal = messageReceived(test.socket);
    release.resolve();
    await terminal;
    const calls = expect(test.calls);
    calls.toEqual([]);
    const requests = expect(test.received);
    requests.toEqual([]);
  } finally {
    release.resolve();
    await test.close();
  }
}
it('removes the tool list while thread preparation is still waiting', stopsDuringToolPreparation);

async function refusesModelBodyArrivingAfterStop()
{
  const test = await stopFixture();
  const result = Promise.withResolvers<number | undefined>();
  function receive(response: IncomingMessage)
  {
    response.resume();
    result.resolve(response.statusCode);
  }
  const headers = { authorization: `Bearer ${test.local.caller}`, 'session-id': firstThread,
    expect: '100-continue' };
  let outgoing: ReturnType<typeof request> | undefined;
  try {
    await test.start(stoppedTurn, firstThread);
    outgoing = request(`${test.local.url}/v1/responses`, { method: 'POST', headers }, receive);
    outgoing.on('error', result.reject);
    const reading = waitForContinue(outgoing);
    outgoing.flushHeaders();
    await reading;
    test.stop();
    await withinStopDeadline(test.revoked);
    outgoing.end('{}');
    const refusal = expect(await result.promise);
    refusal.toBe(403);
    const requests = expect(test.received);
    requests.toEqual([]);
  } finally {
    outgoing?.destroy();
    await test.close();
  }
}
it('refuses a model request whose body finishes arriving after Stop',
  refusesModelBodyArrivingAfterStop);

async function finishesOldInstallationBeforeReusingThread()
{
  const test = await stopFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const grant = test.driver.grant.bind(test.driver);
  async function heldGrant(thread: string, conversation: string, token: string, expires: number,
    turnId: string)
  {
    if (token) {
      entered.resolve();
      await release.promise;
    }
    await grant(thread, conversation, token, expires, turnId);
  }
  try {
    await test.start(stoppedTurn, firstThread);
    test.driver.grant = heldGrant;
    const renewing = renewalOutcome(test, firstThread);
    await entered.promise;
    test.stop();
    await withinStopDeadline(test.revoked);
    await withinStopDeadline(test.interrupted);
    test.finish(firstThread);
    test.finish(firstThread);
    const beforeRetry = [...test.calls];
    const next = { type: BridgeExample.Turn, id: 'next', conversationId: stoppedTurn, assistantId: 'assistant',
      text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 };
    test.send(next);
    await test.flush();
    const blockedCalls = expect(test.calls);
    blockedCalls.toEqual(beforeRetry);
    release.resolve();
    const renewalFailure = expect(await renewing);
    renewalFailure.toEqual(new Error('Turn ended'));
    test.driver.grant = grant;
    await test.start('next', firstThread, stoppedTurn);
    const response = test.call(firstThread, stoppedTurn, true);
    const upstream = await test.firstRequest;
    upstream.end('{}');
    const reply = expect(await response);
    reply.toBe('200: {}');
    function firstTerminal(frame: JsonObject)
    {
      const type = frame['type'];
      const terminal = type === BridgeExample.Completed || type === BridgeExample.Failed;
      return terminal && frame['turnId'] === stoppedTurn;
    }
    const terminals = test.frames.filter(firstTerminal);
    const terminalCount = expect(terminals);
    terminalCount.toHaveLength(1);
    const expectedTerminal = { type: BridgeExample.Failed, reason: FailureExample.Interrupted };
    const outcome = expect(terminals[0]);
    outcome.toMatchObject(expectedTerminal);
  } finally {
    release.resolve();
    await test.close();
  }
}
it('finishes an old grant installation before admitting another turn on its thread',
  finishesOldInstallationBeforeReusingThread);

async function refusesRenewalBeforeItsReplyReturns(signedGate: boolean)
{
  const test = await stopFixture();
  const entered = Promise.withResolvers<void>();
  const apply = Promise.withResolvers<void>();
  const applied = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<void>();
  const grant = test.driver.grant.bind(test.driver);
  async function heldGrant(...input: Parameters<typeof grant>)
  {
    if (!input[2])
      return grant(...input);
    entered.resolve();
    await apply.promise;
    let failure: Error | undefined;
    try {
      await grant(...input);
    } catch (error) {
      failure = controlFailure(error);
    }
    applied.resolve();
    await reply.promise;
    if (failure)
      throw failure;
  }
  function finishUnexpectedRequest(upstream: ServerResponse)
  {
    upstream.end('{}');
  }
  void test.firstRequest.then(finishUnexpectedRequest);
  async function blockedModel()
  {
    const response = test.call(firstThread, stoppedTurn, true);
    const refusal = expect(await response);
    refusal.toContain('403:');
    const requests = expect(test.received);
    requests.toEqual([]);
  }
  try {
    await test.start(stoppedTurn, firstThread);
    test.driver.grant = heldGrant;
    const renewing = renewalOutcome(test, firstThread);
    await entered.promise;
    if (signedGate)
      test.send(await test.signedGate());
    else
      test.stop();
    await withinStopDeadline(test.revoked);
    await withinStopDeadline(test.interrupted);
    await blockedModel();
    apply.resolve();
    await applied.promise;
    await blockedModel();
    reply.resolve();
    if (signedGate) {
      const closedGrant = expect(await renewing);
      closedGrant.toBeUndefined();
    }
    else {
      const failedGrant = expect(await renewing);
      failedGrant.toEqual(new Error('Turn ended'));
    }
    await blockedModel();
    const unavailableTool = expect(await test.call(firstThread, stoppedTurn));
    unavailableTool.toContain('Unknown tool list');
  } finally {
    apply.resolve();
    reply.resolve();
    await test.close();
  }
}
it.each([false, true])(
  'never makes a cancelled renewal usable while its reply is held (signed gate: %s)',
  refusesRenewalBeforeItsReplyReturns);

async function keepsNextTurnAccessWhenOldDropArrives()
{
  const test = await stopFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const applied = Promise.withResolvers<void>();
  const grant = test.driver.grant.bind(test.driver);
  let holdFirstDrop = true;
  async function heldDrop(...input: Parameters<typeof grant>)
  {
    if (!input[2] && holdFirstDrop) {
      holdFirstDrop = false;
      entered.resolve();
      await release.promise;
      await grant(...input);
      applied.resolve();
      return;
    }
    await grant(...input);
  }
  try {
    await test.start(stoppedTurn, firstThread);
    test.driver.grant = heldDrop;
    test.stop();
    await entered.promise;
    test.finish(firstThread);
    await withinStopDeadline(test.revoked);
    const initialModel = expect(await test.call(firstThread, stoppedTurn, true));
    initialModel.toContain('403:');
    const initialTool = expect(await test.call(firstThread, stoppedTurn));
    initialTool.toContain('Unknown tool list');
    const requests = expect(test.received);
    requests.toEqual([]);
    await test.start('next', firstThread, stoppedTurn);
    const model = test.call(firstThread, stoppedTurn, true);
    const upstream = await test.firstRequest;
    const tool = test.call(firstThread, stoppedTurn);
    function toolArrived()
    {
      const response = test.open.get('thread-1:/mcp/server/installed');
      if (!response)
        throw new Error('Tool request has not arrived');
      return response;
    }
    const toolUpstream = await vi.waitFor(toolArrived);
    const nextToolRequest = expect(toolUpstream);
    nextToolRequest.toBeDefined();
    release.resolve();
    await applied.promise;
    upstream.end('{}');
    toolUpstream.end('{}');
    const modelResponse = expect(await model);
    modelResponse.toBe('200: {}');
    const toolResponse = expect(await tool);
    toolResponse.toBe('200: {}');
    function finishRequest()
    {
      const response = test.open.get('thread-1:/v1/responses');
      if (test.received.length < 3 || !response)
        throw new Error('Request has not arrived');
      response.end('{}');
    }
    const nextModel = test.call(firstThread, stoppedTurn, true);
    await vi.waitFor(finishRequest);
    const followingResponse = expect(await nextModel);
    followingResponse.toBe('200: {}');
    test.finish(firstThread);
  } finally {
    release.resolve();
    await test.close();
  }
}
it('keeps the next turn streams and pass when an old Stop drop arrives',
  keepsNextTurnAccessWhenOldDropArrives);

async function refusesModelBodyArrivingAfterExpiry()
{
  const test = await stopFixture();
  const result = Promise.withResolvers<number | undefined>();
  function receive(response: IncomingMessage)
  {
    response.resume();
    result.resolve(response.statusCode);
  }
  function finishUnexpectedRequest(upstream: ServerResponse)
  {
    upstream.end('{}');
  }
  void test.firstRequest.then(finishUnexpectedRequest);
  const headers = { authorization: `Bearer ${test.local.caller}`, 'session-id': firstThread,
    expect: '100-continue' };
  let outgoing: ReturnType<typeof request> | undefined;
  const clock = vi.spyOn(Date, 'now');
  try {
    await test.start(stoppedTurn, firstThread);
    const options = { method: 'POST', headers };
    outgoing = request(`${test.local.url}/v1/responses`, options, receive);
    outgoing.on('error', result.reject);
    const reading = waitForContinue(outgoing);
    outgoing.flushHeaders();
    await reading;
    clock.mockReturnValue(Date.now() + 60_001);
    outgoing.end('{}');
    const refusal = expect(await result.promise);
    refusal.toBe(403);
    const requests = expect(test.received);
    requests.toEqual([]);
  } finally {
    clock.mockRestore();
    outgoing?.destroy();
    await test.close();
  }
}
it('rechecks pass expiry after reading a model request body',
  refusesModelBodyArrivingAfterExpiry);

async function cancelsOnlyStoppedTurnWaiters()
{
  const test = await stopFixture();
  let otherSettled = false;
  function otherFinished()
  {
    otherSettled = true;
  }
  try {
    await test.start(stoppedTurn, firstThread);
    await test.start(secondTurn, nextThread);
    test.pauseAcks();
    let reported = messageReceived(test.socket);
    const firstRenewal = renewalOutcome(test, firstThread);
    await reported;
    reported = messageReceived(test.socket);
    const secondRenewal = renewalOutcome(test, nextThread);
    void secondRenewal.then(otherFinished);
    await reported;
    test.stop();
    await withinStopDeadline(test.interrupted);
    const cancelledRenewal = expect(await firstRenewal);
    cancelledRenewal.toEqual(new Error('Turn ended'));
    const pendingRenewal = expect(otherSettled);
    pendingRenewal.toBe(false);
    const acknowledgement = { type: BridgeExample.Acknowledge, sequence: 2, token: 'second-renewed',
      expiresAt: Date.now() + 60_000 };
    test.send(acknowledgement);
    const unaffectedRenewal = expect(await secondRenewal);
    unaffectedRenewal.toBeUndefined();
    const response = test.call(nextThread, secondTurn, true);
    const upstream = await test.firstRequest;
    upstream.end('{}');
    const successfulReply = expect(await response);
    successfulReply.toBe('200: {}');
    const blockedReply = expect(await test.call(firstThread, stoppedTurn, true));
    blockedReply.toContain('403:');
    const received = expect(test.received);
    received.toEqual(['thread-2:/v1/responses']);
  } finally {
    await test.close();
  }
}
it('leaves another turn renewal waiting when Stop cancels its own waiter',
  cancelsOnlyStoppedTurnWaiters);

async function closesOldStreamAfterThreadReuse()
{
  const test = await stopFixture();
  const entered = Promise.withResolvers<void>();
  const terminalDrop = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const applied = Promise.withResolvers<void>();
  const grant = test.driver.grant.bind(test.driver);
  let drops = 0;
  let finishedDrops = 0;
  async function heldDrop(...input: Parameters<typeof grant>)
  {
    if (input[2] || input[4] !== stoppedTurn)
      return grant(...input);
    drops++;
    entered.resolve();
    if (drops === 2)
      terminalDrop.resolve();
    await release.promise;
    await grant(...input);
    if (++finishedDrops === 2)
      applied.resolve();
  }
  try {
    await test.start(stoppedTurn, firstThread);
    const oldModel = test.call(firstThread, stoppedTurn, true);
    const oldUpstream = await test.firstRequest;
    test.driver.grant = heldDrop;
    test.stop();
    await entered.promise;
    test.finish(firstThread);
    await terminalDrop.promise;
    await test.start('next', firstThread, stoppedTurn);
    const nextModel = test.call(firstThread, stoppedTurn, true);
    function nextArrived()
    {
      const response = test.open.get('thread-1:/v1/responses');
      if (!response || response === oldUpstream)
        throw new Error('New request has not arrived');
      return response;
    }
    const nextUpstream = await vi.waitFor(nextArrived);
    release.resolve();
    await applied.promise;
    const stoppedResponse = expect(withinStopDeadline(oldModel));
    await stoppedResponse.resolves.toBe('aborted');
    const activeRequest = expect(nextUpstream.destroyed);
    activeRequest.toBe(false);
    nextUpstream.end('{}');
    const nextResponse = expect(await nextModel);
    nextResponse.toBe('200: {}');
  } finally {
    release.resolve();
    await test.close();
  }
}
it('closes an old turn model stream after the next turn has reused its thread',
  closesOldStreamAfterThreadReuse);
