/** @file Exercise the native private write session with the same reviewed tools as Recall. */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { checkPrivateTurnTools } from '@opencrane/tools-offers/turn-tools';
import { privateCatalogue, privateToolOffer }
  from '../../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';
import { privateConfig, privateEnvironments } from '../../../src/codex/codex-config.ts';
import { codexConnection } from '../../../src/codex/codex-connection.ts';
import { parseTurn } from '../../../src/turns/input/turn-frame.ts';

export async function writeSession(name, operation, authority, loads, receipt) {
  const home = await mkdtemp('/tmp/write-call-');
  const input = parseTurn({ id: name, conversationId: 'chat', requesterId: 'alice',
    assistantId: 'assistant', executionMode: 'restricted', text: 'Write once', token: 'fixture',
    expiresAt: Date.now() + 110_000, tools: privateToolOffer(operation) });
  const identity = { turnId: name, conversation: input.conversationId, generation: 1,
    inputGeneration: 1, expires: input.expiresAt };
  const registration = authority.register(identity);
  await writeFile(`${home}/config.toml`, privateConfig('gpt-6.1-sol'));
  await writeFile(`${home}/environments.toml`, privateEnvironments());
  const options = { cwd: home, env: { PATH: process.env.PATH, HOME: home, CODEX_HOME: home,
    PROXY_CALLER_TOKEN: registration.caller }, stdio: ['pipe', 'pipe', 'ignore'] };
  const child = spawn('/usr/local/bin/node',
    ['/usr/local/bin/codex', 'app-server', '--stdio', '--strict-config'], options);
  const ended = Promise.withResolvers();
  const completed = Promise.withResolvers();
  let exposed = false;
  let nativeCall;
  let expectedThread;
  let expectedTurn;
  let consents = 0;
  function message(value, line) {
    try { observe(value, line); }
    catch { failed(); }
  }
  function observe(value, line) {
    if (line.includes(receipt.changeId)) exposed = true;
    if (value.method === 'item/completed' && value.params.item.type === 'mcpToolCall') {
      nativeCall = value.params.item;
    }
    if (value.method === 'turn/started') expectedTurn = value.params.turn.id;
    if (value.method === 'turn/completed') completed.resolve(value.params.turn);
    if (value.id !== undefined) {
      const identity = { threadId: expectedThread, turnId: expectedTurn,
        serverName: privateToolOffer(operation)[0].key };
      const reply = consentReply(value, identity, consents);
      if (reply.result) {
        checkConsentRefusals(value, identity);
        consents++;
      }
      connection.respond(reply);
    }
  }
  function failed() { completed.reject(new Error('Native connection failed')); }
  const connection = codexConnection(child.stdin, child.stdout, { message, failed });
  function close() { ended.resolve(); }
  const session = { rpc: connection.rpc, close, closed: ended.promise };
  const owner = { ...identity, caller: registration.caller, authority, registration, session };
  async function prepare() {
    const initialise = { clientInfo: { name: 'write-call-test', version: '1' },
      capabilities: { experimentalApi: true } };
    await connection.rpc('initialize', initialise);
    connection.notify('initialized', {});
    const started = await loads.startPrivate(input, owner);
    const grant = { ...identity, silo: 'test', requesterId: input.requesterId,
      assistantId: input.assistantId, computerId: 'computer', thread: started.thread.id };
    registration.bind(grant.thread);
    // Reuse synthetic preparation evidence; this does not qualify execution.
    const { tools } = await privateCatalogue(authority, registration.caller, grant, operation);
    const binding = { ...owner, grant, tools, checkTools: checkPrivateTurnTools };
    const loaded = await loads.loadPrivate(input, binding);
    assert.equal(loaded.thread.id, grant.thread);
    assert.equal(loaded.thread.ephemeral, true);
    assert.equal(loaded.thread.path, null);
    assert.deepEqual(loaded.thread.environments, []);
    const listing = await connection.rpc('mcpServerStatus/list', { threadId: grant.thread });
    assert.equal(listing.data.length, 1);
    assert.deepEqual(Object.keys(listing.data[0].tools), [operation]);
    return grant;
  }
  async function turn(threadId) {
    const input = [{ type: 'text', text: 'Write once', text_elements: [] }];
    // Supply test-only native consent for this one MCP call; production admission stays off.
    expectedThread = threadId;
    await connection.rpc('turn/start', { threadId, input, approvalPolicy: 'on-request' });
    const result = await completed.promise;
    assert.equal(result.status, 'completed');
    assert.equal(nativeCall?.tool, operation);
    assert.equal(nativeCall?.server, privateToolOffer(operation)[0].key);
    assert.equal(consents, 1);
    return { exposed, result: nativeCall.result };
  }
  async function dispose() {
    registration.close();
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
    close();
    await rm(home, { recursive: true, force: true });
  }
  return { prepare, turn, dispose, registration };
}

export async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  return JSON.parse(bytes.toString());
}

function sendEvent(response, event) {
  response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
}

export async function scriptedWrite(request, response, state) {
  const body = await readJson(request);
  let output;
  for (const item of body.input ?? []) {
    if (['function_call_output', 'custom_tool_call_output'].includes(item.type)
      && item.call_id === state.callId) output = item;
  }
  state.modelRequests++;
  let item;
  if (!output) {
    assert.equal(state.modelRequests, 1);
    const argumentsText = JSON.stringify(state.arguments);
    const key = privateToolOffer(state.operation)[0].key;
    item = { type: 'function_call', id: 'fc_write', call_id: state.callId,
      name: state.operation, namespace: `mcp__${key}`, arguments: argumentsText };
  } else {
    state.consumed = Number(JSON.stringify(output).includes(state.receipt.changeId));
    state.unconfirmed = JSON.stringify(output).includes('will not send it again');
    item = { type: 'message', id: 'finished', role: 'assistant',
      content: [{ type: 'output_text', text: 'Fixture finished.' }] };
  }
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  sendEvent(response, { type: 'response.created', response: { id: 'fixture_response' } });
  sendEvent(response, { type: 'response.output_item.done', item });
  const completion = { type: 'response.completed', response: { id: 'fixture_response',
    status: 'completed', usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } };
  sendEvent(response, completion);
  response.end();
}

function consentReply(request, identity, accepted) {
  const parameters = request.params;
  if (accepted === 0 && request.method === 'mcpServer/elicitation/request'
    && parameters.threadId === identity.threadId && parameters.turnId === identity.turnId
    && parameters.serverName === identity.serverName
    && parameters._meta?.codex_approval_kind === 'mcp_tool_call') {
    return { id: request.id, result: { action: 'accept' } };
  }
  return { id: request.id, error: { code: -32601, message: 'Fixture refuses native requests' } };
}

function checkConsentRefusals(request, identity) {
  const expected = { id: request.id,
    error: { code: -32601, message: 'Fixture refuses native requests' } };
  assert.deepEqual(consentReply(request, identity, 1), expected);
  const nonMcp = { ...request, method: 'item/commandExecution/requestApproval' };
  assert.deepEqual(consentReply(nonMcp, identity, 0), expected);
  for (const field of ['threadId', 'turnId', 'serverName', '_meta']) {
    const changed = { ...request, params: { ...request.params, [field]: 'foreign' } };
    assert.deepEqual(consentReply(changed, identity, 0), expected);
  }
}
