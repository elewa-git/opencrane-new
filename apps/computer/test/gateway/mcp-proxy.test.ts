import { createServer, request, ServerResponse, IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { assert, expect, it, vi } from 'vitest';
import type { ToolServer } from '../../src/turns/input/turn-frame.types.ts';
import { turnRunner } from '../../src/turns/turn-runner.ts';
import type { TurnDriver } from '../../src/turns/driver/turn-driver.types.ts';
import { reportJournal } from '../../src/reports/report-journal.ts';
import type { ProxyGrant } from '../../src/gateway/tools/proxy.types.ts';
import { parseJson } from '../../src/json/message.ts';
import { proxy } from '../../src/gateway/proxy.ts';

type CatalogueRequest = {
  loadKey: string;
  turnId: string;
  conversation: string;
  thread?: string;
  tools: ToolServer[];
};

type ControlRequests = {
  '/catalogue': CatalogueRequest;
  '/catalogue/drop': Pick<CatalogueRequest, 'loadKey'>;
  '/catalogue/ready': Pick<CatalogueRequest, 'loadKey'>;
  '/drop': { thread: string; turnId: string };
  '/grant': ProxyGrant & { thread: string };
};

type ToolReply = {
  status: number;
  text: string;
  raw: string;
};

type RecordedRequest = {
  raw: string;
  headers: IncomingMessage['headers'];
  url: string | undefined;
};

const primaryConversation = 'chat-A';
const primaryThread = 'thread-A';
const sendMethod = 'POST';
const policyRefusal = '{"reason":"policy_block"}';
const objectInput = 'object';
const discoveryResult = 'complete';
const privateCatalogue = 'private';
const responseClosed = 'close';
const malformedId = 'bad';
const refusalCode = 'policy_block';
const refusalText = 'Request refused';
const requestedApproval = 'approval_requested';
const requiredApproval = 'approval_required';
const memoryFreeTurn = 'memory_free';
const chatTask = 'chat_turn';
const retryApproval = 'retry';

const definition = JSON.stringify({ name: 'read', inputSchema: { type: objectInput } });
const tools: ToolServer[] = [{ key: 'oc_0123456789', serverId: 'server', connectionId: 'installed',
  modes: { read: 'allow' as const },
  definitions: [definition], serverInfo: { name: 'Reviewed', version: '1' } }];
const metadata = { threadId: primaryThread, callId: 'call',
  'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
const call = { jsonrpc: '2.0', id: 7, method: 'tools/call',
  params: { name: 'read', arguments: { number: 1.0 }, _meta: metadata } };
const loadA = 'a'.repeat(32);
const loadB = 'b'.repeat(32);

async function fixture(approvalSupport = false)
{
  const directory = mkdtempSync(`${tmpdir()}/mcp-proxy-`);
  const received: RecordedRequest[] = [];
  let status = 200;
  let marked = false;
  let drop = false;
  let partial = false;
  let oversized = false;
  let deferred = false;
  let deliver: (() => void) | undefined;
  let reply = '{"jsonrpc":"2.0","id":7,"result":{"content":[]}}';
  async function receive(incoming: IncomingMessage, response: ServerResponse)
  {
    const body: AsyncIterable<string | Buffer> = incoming;
    const chunks: Buffer[] = [];
    for await (const chunk of body) {
      if (!Buffer.isBuffer(chunk))
        throw new Error('Expected bytes');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const captured = { raw: bytes.toString(), headers: incoming.headers, url: incoming.url };
    received.push(captured);
    if (drop) {
      incoming.socket.destroy();
      return;
    }
    if (oversized) {
      response.writeHead(200);
      response.write('x'.repeat(2 * 1024 * 1024));
      return;
    }
    if (partial) {
      response.writeHead(200);
      response.write('{"jsonrpc":');
      function disconnectReply()
      {
        response.destroy();
      }
      setTimeout(disconnectReply, 10);
      return;
    }
    response.statusCode = status;
    if (marked)
      response.setHeader('x-opencrane-decision', 'refused');
    function finishReply()
    {
      response.end(reply);
    }
    if (deferred)
      deliver = finishReply;
    else
      finishReply();
  }
  function handle(incoming: IncomingMessage, response: ServerResponse)
  {
    void receive(incoming, response);
  }
  const gateway = createServer(handle);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const address = gateway.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing gateway');
  const controlSocket = `${directory}/control.sock`;
  const waiting = vi.fn<(thread: string, approvalId: string) => boolean>();
  waiting.mockReturnValue(true);
  const renew = vi.fn(grant);
  const driver = { waiting, renew };
  const local = await proxy(`http://127.0.0.1:${address.port}`,
    { callerPath: `${directory}/caller`, controlSocket, port: 0 }, undefined, driver);
  local.approvals.resume(approvalSupport);
  async function control<Path extends keyof ControlRequests>(
    path: Path, input: ControlRequests[Path],
  )
  {
    function send(resolve: (status: number | undefined) => void, reject: (error: Error) => void)
    {
      function accept(response: IncomingMessage)
      {
        response.resume();
        function end()
        {
          resolve(response.statusCode);
        }
        response.on('end', end);
      }
      const outgoing = request({ socketPath: controlSocket, path, method: sendMethod }, accept);
      outgoing.on('error', reject);
      outgoing.end(JSON.stringify(input));
    }
    return new Promise(send);
  }
  async function catalogue(
    loadKey = loadA, conversation: string = primaryConversation, thread: string = primaryThread,
    listedTools = tools,
  )
  {
    const submission = { loadKey, turnId: thread, conversation, thread, tools: listedTools };
    const status = await control('/catalogue', submission);
    assert.strictEqual(status, 200);
  }
  async function grant(
    thread: string = primaryThread, conversation: string = primaryConversation, generation = 1,
  )
  {
    const input = { thread, turnId: thread, conversation, computer: 'computer',
      computerId: 'computer-id', generation, token: `token-${thread}`,
      expires: Date.now() + 60_000 };
    assert.strictEqual(await control('/grant', input), 200);
  }
  async function send(
    body = call, extra: Record<string, string> = {}, loadKey = loadA,
    method: string = sendMethod, signal?: AbortSignal,
  ): Promise<ToolReply>
  {
    const headers = { authorization: `Bearer ${local.caller}`,
      'mcp-protocol-version': '2026-07-28', 'mcp-method': body.method,
      'mcp-name': body.params.name, ...extra };
    const encoded = JSON.stringify(body);
    const raw = encoded.replace('"number":1', '"number":1.0');
    const options: RequestInit = { method, headers };
    if (method !== ProtocolMismatch.Get)
      options.body = raw;
    if (signal)
      options.signal = signal;
    const response = await fetch(`${local.url}/mcp/${loadKey}/${tools[0]!.key}`, options);
    const text = await response.text();
    return { status: response.status, text, raw };
  }
  async function sendRaw(raw: string)
  {
    const headers = { authorization: `Bearer ${local.caller}`,
      'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call' };
    const options = { method: sendMethod, headers, body: raw };
    const response = await fetch(`${local.url}/mcp/${loadA}/${tools[0]!.key}`, options);
    await response.text();
    return response.status;
  }
  function answer(code: number, marker = false, text: string = policyRefusal)
  {
    status = code;
    marked = marker;
    reply = text;
  }
  function deferReply()
  {
    deferred = true;
  }
  function deliverReply()
  {
    deliver?.();
  }
  function disconnect()
  {
    drop = true;
  }
  function partialReply()
  {
    partial = true;
  }
  function oversizedReply()
  {
    oversized = true;
  }
  async function close()
  {
    vi.restoreAllMocks();
    await local.close();
    gateway.closeAllConnections();
    gateway.close();
    rmSync(directory, { recursive: true, force: true });
  }
  return { catalogue, grant, send, sendRaw, control, answer,
    retainedCall: local.retainedCall, disconnect, partialReply,
    oversizedReply, deferReply, deliverReply, close, received, approvals: local.approvals,
    waiting, renew };
}

async function discoveryIsPrivate()
{
  const test = await fixture();
  try {
    await test.catalogue();
    const other: ToolServer[] = [{
      ...tools[0]!,
      definitions: ['{"name":"private_other"}'],
      modes: { private_other: 'allow' },
    }];
    await test.catalogue(loadB, 'chat-B', 'thread-B', other);
    const discovery = { ...call, method: 'server/discover', params: { ...call.params, name: '' } };
    const result = await test.send(discovery);
    assert.deepEqual(parseJson(result.text), { jsonrpc: '2.0', id: 7, result: {
      resultType: discoveryResult, supportedVersions: ['2026-07-28'], capabilities: { tools: {} },
      serverInfo: { name: 'Reviewed', version: '1' }, ttlMs: 60000, cacheScope: privateCatalogue,
    } });
    const list = { ...discovery, method: 'tools/list' };
    assert.include((await test.send(list)).text, '"name":"read"');
    assert.notInclude((await test.send(list)).text, 'private_other');
    assert.include((await test.send(list, {}, loadB)).text, 'private_other');
    assert.deepEqual(test.received, []);
    assert.strictEqual(await test.control('/catalogue/drop', { loadKey: loadA }), 200);
    assert.include((await test.send(list)).text, 'Unknown tool list');
  } finally {
    await test.close();
  }
}
it('answers discovery from only that load and refuses a dropped list', discoveryIsPrivate);

const CatalogueMismatch = {
  Thread: 'thread',
  OtherThreadSameConversation: 'same-conversation-thread',
  Tool: 'tool',
  Conversation: 'conversation',
  EndedTurn: 'ended',
  ExpiredTurn: 'expired',
} as const;

async function refusesOutsideList(kind: typeof CatalogueMismatch[keyof typeof CatalogueMismatch])
{
  const test = await fixture();
  try {
    await test.catalogue();
    await test.grant();
    await test.grant('thread-B', 'chat-B');
    let body = call;
    if (kind === CatalogueMismatch.OtherThreadSameConversation)
      await test.grant('thread-B', primaryConversation);
    if (kind === CatalogueMismatch.Thread || kind === CatalogueMismatch.OtherThreadSameConversation)
      body = { ...call, params: { ...call.params,
        _meta: { ...metadata, threadId: 'thread-B' } } };
    if (kind === CatalogueMismatch.Tool)
      body = { ...call, params: { ...call.params, name: 'unlisted' } };
    if (kind === CatalogueMismatch.Conversation)
      await test.grant(primaryThread, 'chat-B');
    if (kind === CatalogueMismatch.EndedTurn)
      await test.control('/drop', { thread: primaryThread, turnId: primaryThread });
    if (kind === CatalogueMismatch.ExpiredTurn) {
      const clock = Date.now() + 61_000;
      const now = vi.spyOn(Date, 'now');
      now.mockReturnValue(clock);
    }
    const result = await test.send(body);
    assert.strictEqual(result.status, 200);
    if (kind === CatalogueMismatch.EndedTurn)
      assert.include(result.text, 'Unknown tool list');
    else {
      assert.include(result.text, '"isError":true');
      assert.include(result.text, 'Nothing was sent');
    }
    assert.deepEqual(test.received, []);
  } finally {
    await test.close();
  }
}
it.each(Object.values(CatalogueMismatch))(
  'refuses a call with another %s or no live turn without sending it', refusesOutsideList);

async function forwardsExactly()
{
  const test = await fixture();
  try {
    await test.catalogue();
    await test.grant();
    const result = await test.send(call, { 'x-opencrane-decision': 'refused', 'x-secret': 'private',
      'x-opencrane-tool-mode': 'ask' });
    assert.strictEqual(result.status, 200);
    assert.lengthOf(test.received, 1);
    const forwarded = expect(test.received[0]);
    forwarded.toMatchObject({ raw: result.raw, url: '/mcp/server/installed',
      headers: { authorization: 'Bearer computer', 'x-turn-token': 'token-thread-A',
        'session-id': primaryThread, 'mcp-name': 'read', 'x-opencrane-tool-mode': 'allow' } });
    assert.notProperty(test.received[0]!.headers, 'x-secret');
    assert.notProperty(test.received[0]!.headers, 'x-opencrane-decision');
    await test.catalogue(loadB, 'chat-B', 'thread-B');
    await test.grant('thread-B', 'chat-B');
    const otherCall = { ...call, params: { ...call.params,
      _meta: { ...metadata, threadId: 'thread-B' } } };
    await test.send(otherCall, {}, loadB);
    const otherThread = expect(test.received[1]!.headers);
    otherThread.toMatchObject({ 'session-id': 'thread-B',
      'x-turn-token': 'token-thread-B' });
  } finally {
    await test.close();
  }
}
it('forwards unchanged bytes with only that thread grant and allowed headers', forwardsExactly);

const RefusalExample = {
  Marked: 'marked',
  MarkedError: 'error',
  Forged: 'forged',
  Unavailable: 'unavailable',
  Disconnected: 'dropped',
  Partial: 'partial',
} as const;

async function refusalWording(kind: typeof RefusalExample[keyof typeof RefusalExample])
{
  const test = await fixture();
  try {
    await test.catalogue();
    await test.grant();
    if (kind === RefusalExample.Marked)
      test.answer(403, true);
    if (kind === RefusalExample.MarkedError)
      test.answer(403, true, '{"error":"Request refused"}');
    if (kind === RefusalExample.Forged)
      test.answer(403);
    if (kind === RefusalExample.Unavailable)
      test.answer(502);
    if (kind === RefusalExample.Disconnected)
      test.disconnect();
    if (kind === RefusalExample.Partial)
      test.partialReply();
    const result = await test.send();
    assert.include(result.text, '"isError":true');
    if (kind === RefusalExample.Marked || kind === RefusalExample.MarkedError) {
      assert.include(result.text, 'Nothing was sent to the tool');
      assert.include(result.text, kind === RefusalExample.Marked ? refusalCode : refusalText);
    } else {
      assert.include(result.text, 'may have received');
      assert.notInclude(result.text, 'Nothing was sent');
    }
    assert.lengthOf(test.received, 1);
  } finally {
    await test.close();
  }
}
it.each(Object.values(RefusalExample))(
  'reports a %s reply honestly and never sends it again', refusalWording);

const ProtocolMismatch = {
  Caller: 'caller',
  Session: 'session',
  Version: 'version',
  Metadata: 'meta',
  Method: 'method',
  Name: 'name',
  Initialise: 'initialize',
  Size: 'size',
  Get: 'GET',
  Delete: 'DELETE',
} as const;

async function rejectsProtocol(kind: typeof ProtocolMismatch[keyof typeof ProtocolMismatch])
{
  const test = await fixture();
  try {
    await test.catalogue();
    await test.grant();
    let extra: Record<string, string> = {};
    let body = call;
    let method: string = sendMethod;
    if (kind === ProtocolMismatch.Caller)
      extra = { authorization: '' };
    if (kind === ProtocolMismatch.Session)
      extra = { 'mcp-session-id': 'session' };
    if (kind === ProtocolMismatch.Version)
      extra = { 'mcp-protocol-version': '2025-06-18' };
    if (kind === ProtocolMismatch.Metadata)
      body = { ...call, params: { ...call.params,
        _meta: { ...metadata, 'io.modelcontextprotocol/protocolVersion': '2025-06-18' } } };
    if (kind === ProtocolMismatch.Method)
      extra = { 'mcp-method': 'tools/list' };
    if (kind === ProtocolMismatch.Name)
      extra = { 'mcp-name': 'write' };
    if (kind === ProtocolMismatch.Initialise)
      body = { ...call, method: 'initialize' };
    if (kind === ProtocolMismatch.Size)
      body = { ...call, params: { ...call.params,
        _meta: { ...metadata, callId: 'x'.repeat(1024 * 1024) } } };
    if (kind === ProtocolMismatch.Get || kind === ProtocolMismatch.Delete)
      method = kind;
    const result = await test.send(body, extra, loadA, method);
    assert.strictEqual(result.status, kind === ProtocolMismatch.Caller ? 401 : 400);
    assert.deepEqual(test.received, []);
  } finally {
    await test.close();
  }
}
it.each(Object.values(ProtocolMismatch))(
  'refuses %s before forwarding', rejectsProtocol);

async function resetsDeadline()
{
  const test = await fixture();
  try {
    const clock = Date.now() + 601_000;
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(clock);
    assert.strictEqual((await test.send()).status, 401);
    await test.catalogue();
    const discovery = { ...call, method: 'tools/list' };
    assert.strictEqual((await test.send(discovery)).status, 200);
    assert.deepEqual(test.received, []);
  } finally {
    await test.close();
  }
}
it('renews the caller deadline on catalogue registration before any grant', resetsDeadline);

async function refusesNonObjects(raw: string)
{
  const test = await fixture();
  try {
    await test.catalogue();
    assert.strictEqual(await test.sendRaw(raw), 400);
    assert.deepEqual(test.received, []);
  } finally {
    await test.close();
  }
}
it.each(['[]', 'null', '123', '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":null}'])(
  'refuses a non-object request or params: %s', refusesNonObjects);

async function replacedLoadIsUnavailable()
{
  const test = await fixture();
  try {
    await test.catalogue();
    await test.catalogue(loadB, primaryConversation, primaryThread);
    const list = { ...call, method: 'tools/list' };
    assert.include((await test.send(list)).text, 'Unknown tool list');
    assert.include((await test.send(list, {}, loadB)).text, '"name":"read"');
    assert.deepEqual(test.received, []);
  } finally {
    await test.close();
  }
}
it('refuses an older address as soon as the same conversation registers a replacement',
  replacedLoadIsUnavailable);

async function settlesOversizedReply()
{
  const test = await fixture();
  try {
    await test.catalogue();
    await test.grant();
    test.oversizedReply();
    const result = await test.send();
    assert.include(result.text, 'may have received');
    assert.include(result.text, '"isError":true');
    assert.lengthOf(test.received, 1);
  } finally {
    await test.close();
  }
}
it('settles an oversized tool reply at once without retrying', settlesOversizedReply, 1000);

async function rejectsReorderedModes()
{
  const test = await fixture();
  try {
    const modes: ToolServer['modes'] = { read: 'allow', write: 'ask' };
    const reordered: ToolServer['modes'] = { write: 'ask', read: 'allow' };
    const server = { ...tools[0]!, modes };
    await test.catalogue(loadA, primaryConversation, primaryThread, [server]);
    const replacement = { ...server, modes: reordered };
    const input = {
      loadKey: loadA, turnId: primaryThread, thread: primaryThread,
      conversation: primaryConversation, tools: [replacement],
    };
    const status = await test.control('/catalogue', input);
    assert.strictEqual(status, 400);
    assert.deepEqual(test.received, []);
  } finally {
    await test.close();
  }
}
it('refuses reordered tool permissions at an existing catalogue address', rejectsReorderedModes);

async function remembersFirstList()
{
  const test = await fixture();
  try {
    const input = { loadKey: loadA, turnId: primaryThread, conversation: primaryConversation, tools };
    assert.strictEqual(await test.control('/catalogue', input), 200);
    const list = { ...call, method: 'tools/list' };
    assert.include((await test.send(list)).text, '"name":"read"');
    await test.catalogue();
    assert.strictEqual(await test.control('/catalogue/ready', { loadKey: loadA }), 200);
    assert.strictEqual(await test.control('/catalogue', { ...input, tools: [] }), 400);
    assert.deepEqual(test.received, []);
  } finally {
    await test.close();
  }
}
it('keeps the first list discovery when binding the thread and refuses changed definitions',
  remembersFirstList);

const approvalId = 'a'.repeat(64);

async function retainsOnlyOriginalLiveAttempt()
{
  const test = await fixture(true);
  const controller = new AbortController();
  try {
    const askTools: ToolServer[] = [{ ...tools[0]!, modes: { read: 'ask' } }];
    await test.catalogue(loadA, primaryConversation, primaryThread, askTools);
    await test.grant();
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId }));
    const pending = test.send(call, {}, loadA, sendMethod, controller.signal);
    void pending.catch(ignoreAbortedCall);
    function waiting()
    {
      assert.lengthOf(test.waiting.mock.calls, 1);
    }
    await vi.waitFor(waiting);
    assert.isUndefined(test.retainedCall(approvalId));
    test.answer(503, false, '{"reason":"dispatch_refused"}');
    await test.approvals.settle(approvalId, HeldCallExample.Approved);
    const signal = test.retainedCall(approvalId);
    const waitingTurn = expect(signal);
    waitingTurn.toMatchObject({ approvalId, turnId: primaryThread, callId: 'call' });
    assert.notInclude(JSON.stringify(signal), 'arguments');
    assert.notInclude(JSON.stringify(signal), 'number');
    assert.isUndefined(test.retainedCall('b'.repeat(64)));
    assert.include(test.received[1]?.raw, '1.0');
    test.approvals.endThread(primaryThread);
    assert.isUndefined(test.retainedCall(approvalId));
    assert.notInclude((await pending).text, '1.0');
  } finally {
    controller.abort();
    await test.close();
  }
  const restarted = await fixture(true);
  try {
    assert.isUndefined(restarted.retainedCall(approvalId));
  } finally {
    await restarted.close();
  }
}
function ignoreAbortedCall()
{
  return undefined;
}
it('retains the original bytes privately while its first failed send is still live',
  retainsOnlyOriginalLiveAttempt);

async function duplicateHoldKeepsOriginalBytes()
{
  const test = await fixture(true);
  const originalController = new AbortController();
  try {
    const askTools: ToolServer[] = [{ ...tools[0]!, modes: { read: 'ask' } }];
    await test.catalogue(loadA, primaryConversation, primaryThread, askTools);
    await test.grant();
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId }));
    const original = test.send(call, {}, loadA, sendMethod, originalController.signal);
    void original.catch(ignoreAbortedCall);
    const originalSettled = vi.fn<() => void>();
    void original.then(originalSettled, originalSettled);
    const follower = test.send();
    function bothWaiting()
    {
      assert.lengthOf(test.received, 2);
    }
    await vi.waitFor(bothWaiting);
    test.answer(503, false, '{"reason":"dispatch_refused"}');
    await test.approvals.settle(approvalId, HeldCallExample.Approved);
    await follower;
    const originalHold = expect(test.retainedCall(approvalId));
    originalHold.toMatchObject({ callId: 'call' });
    assert.lengthOf(originalSettled.mock.calls, 0);
    test.approvals.endThread(primaryThread);
    await original;
  } finally {
    originalController.abort();
    await test.close();
  }
}
it('keeps the original retained call after a duplicate hold closes',
  duplicateHoldKeepsOriginalBytes);

async function sendsRetainedReplacementOnlyOnce()
{
  const test = await fixture(true);
  const controller = new AbortController();
  try {
    const askTools: ToolServer[] = [{ ...tools[0]!, modes: { read: 'ask' } }];
    await test.catalogue(loadA, primaryConversation, primaryThread, askTools);
    await test.grant();
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId }));
    const original = test.send(call, {}, loadA, sendMethod, controller.signal);
    void original.catch(ignoreAbortedCall);
    function waiting()
    {
      assert.lengthOf(test.waiting.mock.calls, 1);
    }
    await vi.waitFor(waiting);
    test.answer(503, false, '{"reason":"dispatch_refused"}');
    await test.approvals.settle(approvalId, HeldCallExample.Approved);
    const retained = test.retainedCall(approvalId);
    const retainedCall = expect(retained);
    retainedCall.toMatchObject({ callId: 'call' });
    test.answer(200, false, '{"jsonrpc":"2.0","id":7,"result":{"content":[]}}');
    await Promise.all([
      test.approvals.settle(approvalId, retryApproval),
      test.approvals.settle(approvalId, retryApproval),
    ]);
    function replacementSent()
    {
      assert.lengthOf(test.received, 3);
    }
    await vi.waitFor(replacementSent);
    const result = await original;
    assert.strictEqual(result.status, 200);
    assert.lengthOf(test.received, 3);
    assert.strictEqual(test.received[2]?.raw, result.raw);
    assert.strictEqual(test.received[2]?.headers['x-opencrane-approval-id'], approvalId);
    assert.isUndefined(test.retainedCall(approvalId));
    await test.approvals.settle(approvalId, retryApproval);
    assert.lengthOf(test.received, 3);
  } finally {
    controller.abort();
    await test.close();
  }
}
it('sends the retained Ask request once through the live proxy after retry is saved',
  sendsRetainedReplacementOnlyOnce);

const AuthorityLoss = {
  LostHold: 'lost hold',
  Stop: 'Stop',
  ChangedTool: 'changed tool',
  ExpiredHold: 'expired hold',
  RevokedPass: 'revoked pass',
  BudgetExhausted: 'spending exhausted',
  ReplacedComputer: 'replaced computer',
} as const;

async function refusesReplacementWithoutLiveAuthority(
  cause: typeof AuthorityLoss[keyof typeof AuthorityLoss],
)
{
  const test = await fixture(true);
  const controller = new AbortController();
  let pending: Promise<ToolReply> | undefined;
  try {
    const askTools: ToolServer[] = [{ ...tools[0]!, modes: { read: 'ask' } }];
    await test.catalogue(loadA, primaryConversation, primaryThread, askTools);
    await test.grant();
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId }));
    pending = test.send(call, {}, loadA, sendMethod, controller.signal);
    void pending.catch(ignoreAbortedCall);
    function waiting()
    {
      assert.lengthOf(test.waiting.mock.calls, 1);
    }
    await vi.waitFor(waiting);
    test.answer(503, false, '{"reason":"dispatch_refused"}');
    await test.approvals.settle(approvalId, HeldCallExample.Approved);
    assert.isDefined(test.retainedCall(approvalId));
    if (cause === AuthorityLoss.LostHold)
      test.approvals.endThread(primaryThread);
    if (cause === AuthorityLoss.Stop)
      test.approvals.stop();
    if (cause === AuthorityLoss.ChangedTool) {
      await test.control('/catalogue/drop', { loadKey: loadA });
    }
    if (cause === AuthorityLoss.ExpiredHold) {
      const later = Date.now() + 16 * 60_000;
      const now = vi.spyOn(Date, 'now');
      now.mockReturnValue(later);
    }
    if (cause === AuthorityLoss.RevokedPass || cause === AuthorityLoss.BudgetExhausted) {
      test.renew.mockRejectedValueOnce(new Error('Access refused'));
    }
    if (cause === AuthorityLoss.ReplacedComputer) {
      async function replaced()
      {
        await test.grant(primaryThread, primaryConversation, 2);
      }
      test.renew.mockImplementationOnce(replaced);
    }
    await test.approvals.settle(approvalId, retryApproval);
    assert.lengthOf(test.received, 2);
  } finally {
    controller.abort();
    await pending?.catch(ignoreAbortedCall);
    await test.close();
  }
}
it.each(Object.values(AuthorityLoss))(
  'refuses a retained replacement after %s without another gateway call',
  refusesReplacementWithoutLiveAuthority);

async function lostReplacementReplyDoesNotResend()
{
  const test = await fixture(true);
  try {
    const askTools: ToolServer[] = [{ ...tools[0]!, modes: { read: 'ask' } }];
    await test.catalogue(loadA, primaryConversation, primaryThread, askTools);
    await test.grant();
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId }));
    const pending = test.send();
    function waiting()
    {
      assert.lengthOf(test.waiting.mock.calls, 1);
    }
    await vi.waitFor(waiting);
    test.answer(503, false, '{"reason":"dispatch_refused"}');
    await test.approvals.settle(approvalId, HeldCallExample.Approved);
    test.disconnect();
    await test.approvals.settle(approvalId, retryApproval);
    assert.include((await pending).text, 'may have received');
    await test.approvals.settle(approvalId, retryApproval);
    assert.lengthOf(test.received, 3);
  } finally {
    await test.close();
  }
}
it('keeps a lost replacement reply uncertain and never sends it again',
  lostReplacementReplyDoesNotResend);

function approvalReference(index: number)
{
  const digits = index.toString(16);
  return digits.padStart(64, '0');
}

async function retainedCallsHaveTotalByteLimit()
{
  const test = await fixture(true);
  const controllers: AbortController[] = [];
  const pending: Promise<ToolReply | undefined>[] = [];
  try {
    const askTools: ToolServer[] = [{ ...tools[0]!, modes: { read: 'ask' } }];
    await test.catalogue(loadA, primaryConversation, primaryThread, askTools);
    await test.grant();
    const largeCall = { ...call, params: { ...call.params,
      arguments: { ...call.params.arguments, text: 'x'.repeat(900_000) } } };
    for (let index = 0; index < 10; index++) {
      const id = approvalReference(index);
      const body = { ...largeCall, params: { ...largeCall.params,
        _meta: { ...metadata, callId: `call-${index}` } } };
      const controller = new AbortController();
      controllers.push(controller);
      test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId: id }));
      const held = test.send(body, {}, loadA, sendMethod, controller.signal);
      pending.push(held.catch(ignoreAbortedCall));
      function receivedHold()
      {
        assert.lengthOf(test.waiting.mock.calls, 2 * index + 1);
      }
      await vi.waitFor(receivedHold);
      test.answer(503, false, '{"reason":"dispatch_refused"}');
      await test.approvals.settle(id, HeldCallExample.Approved);
    }
    const firstId = '0'.repeat(64);
    const lastId = approvalReference(9);
    assert.isDefined(test.retainedCall(firstId));
    assert.isUndefined(test.retainedCall(lastId));
    controllers[0]?.abort();
    await pending[0];
    const freeId = 'f'.repeat(64);
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId: freeId }));
    const freeController = new AbortController();
    controllers.push(freeController);
    const freed = test.send(largeCall, {}, loadA, sendMethod, freeController.signal);
    pending.push(freed.catch(ignoreAbortedCall));
    function receivedFreeHold()
    {
      assert.lengthOf(test.waiting.mock.calls, 20);
    }
    await vi.waitFor(receivedFreeHold);
    test.answer(503, false, '{"reason":"dispatch_refused"}');
    await test.approvals.settle(freeId, HeldCallExample.Approved);
    assert.isDefined(test.retainedCall(freeId));
  } finally {
    for (const controller of controllers)
      controller.abort();
    await Promise.all(pending);
    await test.close();
  }
}
it('bounds retained request bytes and releases capacity when a hold closes',
  retainedCallsHaveTotalByteLimit, 30_000);

async function retainedCallsHaveEntryLimit()
{
  const test = await fixture(true);
  const controllers: AbortController[] = [];
  const pending: Promise<ToolReply | undefined>[] = [];
  try {
    const askTools: ToolServer[] = [{ ...tools[0]!, modes: { read: 'ask' } }];
    await test.catalogue(loadA, primaryConversation, primaryThread, askTools);
    await test.grant();
    for (let index = 0; index < 17; index++) {
      const id = approvalReference(index);
      const body = { ...call, params: { ...call.params,
        _meta: { ...metadata, callId: `small-call-${index}` } } };
      const controller = new AbortController();
      controllers.push(controller);
      test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId: id }));
      const held = test.send(body, {}, loadA, sendMethod, controller.signal);
      pending.push(held.catch(ignoreAbortedCall));
      function receivedHold()
      {
        assert.lengthOf(test.waiting.mock.calls, 2 * index + 1);
      }
      await vi.waitFor(receivedHold);
      test.answer(503, false, '{"reason":"dispatch_refused"}');
      await test.approvals.settle(id, HeldCallExample.Approved);
    }
    assert.isDefined(test.retainedCall('0'.repeat(64)));
    assert.isDefined(test.retainedCall(approvalReference(15)));
    assert.isUndefined(test.retainedCall(approvalReference(16)));
  } finally {
    for (const controller of controllers)
      controller.abort();
    await Promise.all(pending);
    await test.close();
  }
}
it('refuses a seventeenth retained call even when its request is small',
  retainedCallsHaveEntryLimit, 30_000);
const HeldCallExample = {
  Approved: 'approved',
  Denied: 'denied',
  Expired: 'expired',
  Cancelled: 'cancelled',
  Uncertain: 'outcome_unknown',
  RefusedRetry: 'retry403',
  StoppedAfterSend: 'stop-sent',
  RevertedAfterSend: 'rollback-sent',
  Dropped: 'drop',
  Reverted: 'rollback',
} as const;

async function heldCall(state: typeof HeldCallExample[keyof typeof HeldCallExample])
{
  const test = await fixture(true);
  try {
    const ask = [{ ...tools[0]!, modes: { read: 'ask' as const } }];
    await test.catalogue(loadA, primaryConversation, primaryThread, ask);
    await test.grant();
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId }));
    const pending = test.send();
    await vi.waitFor(waiting);
    function waiting()
    {
      assert.lengthOf(test.waiting.mock.calls, 1);
    }
    assert.lengthOf(test.received, 1);
    const retryRefused = state === HeldCallExample.RefusedRetry;
    test.answer(retryRefused ? 403 : 200, true);
    const sentAlready = state === HeldCallExample.StoppedAfterSend
      || state === HeldCallExample.RevertedAfterSend;
    if (sentAlready)
      test.deferReply();
    const releasing = state === HeldCallExample.Dropped || state === HeldCallExample.Reverted;
    const needsApproval = retryRefused || sentAlready || releasing;
    const decision = needsApproval ? HeldCallExample.Approved : state;
    if (state === HeldCallExample.Dropped)
      await test.control('/drop', { thread: primaryThread, turnId: primaryThread });
    if (state === HeldCallExample.Reverted)
      test.approvals.resume(false);
    const settled = test.approvals.settle(approvalId, decision);
    if (sentAlready) {
      function sent()
      {
        assert.lengthOf(test.received, 2);
      }
      await vi.waitFor(sent);
      if (state === HeldCallExample.StoppedAfterSend)
        test.approvals.endThread(primaryThread);
      else
        test.approvals.resume(false);
      assert.include((await pending).text, 'may have received');
      test.deliverReply();
    }
    await settled;
    const result = await pending;
    const sent = state === HeldCallExample.Approved || retryRefused || sentAlready;
    const expectedRequests = sent ? 2 : 1;
    assert.lengthOf(test.received, expectedRequests);
    if (sent) {
      assert.strictEqual(test.received[1]?.raw, result.raw);
      assert.strictEqual(test.received[1]?.headers['x-opencrane-approval-id'], approvalId);
    } else if (state === HeldCallExample.Uncertain) {
      assert.include(result.text, 'The approval was already used');
    } else
      assert.include(result.text, 'Nothing was sent');
    await test.approvals.settle(approvalId, HeldCallExample.Approved);
    assert.lengthOf(test.received, expectedRequests);
  } finally {
    await test.close();
  }
}
it.each(Object.values(HeldCallExample))(
  'holds marked Ask, then handles %s once with unchanged bytes', heldCall);
const InvalidApproval = {
  Unsupported: 'unsupported',
  InvalidId: 'bad-id',
  UnexpectedRefusal: 'wrong-reason',
  Unmarked: 'unmarked',
  PaymentRequired: '402',
} as const;

async function malformedApproval(kind: typeof InvalidApproval[keyof typeof InvalidApproval])
{
  const test = await fixture(kind !== InvalidApproval.Unsupported);
  try {
    await test.catalogue();
    await test.grant();
    const id = kind === InvalidApproval.InvalidId ? malformedId : approvalId;
    const badReason = kind === InvalidApproval.UnexpectedRefusal;
    const reason = badReason ? requiredApproval : requestedApproval;
    test.answer(kind === InvalidApproval.PaymentRequired ? 402 : 403, kind !== InvalidApproval.Unmarked,
      JSON.stringify({ reason, approvalId: id }));
    const result = await test.send();
    assert.include(result.text, 'isError');
    assert.lengthOf(test.waiting.mock.calls, 0);
    assert.lengthOf(test.received, 1);
  } finally {
    await test.close();
  }
}
it.each(Object.values(InvalidApproval))(
  'never holds a refusal with %s', malformedApproval);

function hasResponseRequest<Value>(response: Value): response is Value & ServerResponse
{
  return response instanceof ServerResponse && response.req instanceof IncomingMessage;
}

async function abortsHeldRequest()
{
  const test = await fixture(true);
  try {
    await test.catalogue();
    await test.grant();
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId }));
    const controller = new AbortController();
    const pending = test.send(call, {}, loadA, sendMethod, controller.signal);
    const interrupted = expect(pending);
    const aborted = interrupted.rejects.toThrow();
    function waiting()
    {
      assert.lengthOf(test.waiting.mock.calls, 1);
    }
    await vi.waitFor(waiting);
    const responseEvents = vi.spyOn(ServerResponse.prototype, 'emit');
    function closed()
    {
      for (let index = 0; index < responseEvents.mock.calls.length; index += 1) {
        const responseIndex = index;
        if (!hasResponseRequest(responseEvents.mock.contexts[responseIndex]))
          continue;
        const incoming = responseEvents.mock.contexts[responseIndex].req;
        if (responseEvents.mock.calls[index]?.[0] === responseClosed
          && incoming.url === `/mcp/${loadA}/${tools[0]!.key}`)
          return;
      }
      throw new Error('The proxy has not seen the aborted request close');
    }
    controller.abort();
    await aborted;
    await vi.waitFor(closed);
    await test.approvals.settle(approvalId, HeldCallExample.Approved);
    assert.lengthOf(test.received, 1);
  } finally {
    await test.close();
  }
}
it('ends an abandoned Codex request before approval can send it', abortsHeldRequest);

async function stopsBeforeRefusal()
{
  const test = await fixture(true);
  try {
    await test.catalogue();
    await test.grant();
    test.answer(403, true, JSON.stringify({ reason: requestedApproval, approvalId }));
    test.deferReply();
    const pending = test.send();
    function received()
    {
      assert.lengthOf(test.received, 1);
    }
    await vi.waitFor(received);
    const journalDirectory = mkdtempSync(`${tmpdir()}/late-approval-stop-`);
    function rpc()
    {
      return Promise.resolve({ thread: { id: primaryThread }, turn: { id: 'codex-turn' } });
    }
    async function grant()
    {
    }
    function credential()
    {
      return { value: 'computer', expiresAt: Date.now() + 60_000 };
    }
    const driver: TurnDriver = { rpc, grant, credential,
      journal: `${journalDirectory}/reports` };
    const journal = reportJournal(driver);
    function send(report: import('../../src/reports/report-journal.types.ts').BridgeReport)
    {
      function acknowledge()
      {
        runner.acknowledge(report.sequence, { token: 'fresh', expiresAt: Date.now() + 60_000 });
      }
      queueMicrotask(acknowledge);
    }
    function close()
    {
    }
    const controls = { approvals: test.approvals };
    const runner = turnRunner(driver, journal, send, close, controls);
    try {
      await runner.start({ id: 'turn', conversationId: primaryConversation, assistantId: 'assistant',
        executionMode: memoryFreeTurn, text: 'Use tool', token: 'initial',
        expiresAt: Date.now() + 60_000, taskKind: chatTask, omittedAttachments: 0 });
      test.waiting.mockImplementation(runner.approvalWaiting.bind(runner));
      await runner.interrupt({ turnId: 'turn', conversationId: primaryConversation });
    } finally {
      rmSync(journalDirectory, { recursive: true, force: true });
    }
    test.deliverReply();
    assert.include((await pending).text, 'This turn was stopped');
    assert.strictEqual(test.approvals.until(primaryThread), 0);
    await test.approvals.settle(approvalId, HeldCallExample.Approved);
    assert.lengthOf(test.received, 1);
  } finally {
    await test.close();
  }
}
it('answers a late approval request promptly after Stop', stopsBeforeRefusal, 1000);
