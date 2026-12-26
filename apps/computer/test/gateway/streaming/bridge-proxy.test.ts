import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { assert, expect, it } from 'vitest';
import { z } from 'zod';
import { conversationHistoryFixture } from '@opencrane/models/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { computerCredentials } from '@opencrane/auth/credentials';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation, grantStream } from '@opencrane/authz/members';
import { openfga } from '@opencrane/authz/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { startTestDecision } from '@opencrane/models/testing/decision';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import type { ProxyGrant } from '../../../src/gateway/tools/proxy.types.ts';
import { proxy } from '../../../src/gateway/proxy.ts';

type StreamProxy = Awaited<ReturnType<typeof proxy>>;
type TestStore = Awaited<ReturnType<typeof natsFixture>>['store'];
type TestBinding = Awaited<ReturnType<typeof createStore>>;
type ModelInput = {
  stream: boolean;
  input: string;
  model?: string;
  max_output_tokens?: number;
};
type InstalledGrant = ProxyGrant & { thread: string };

const abortDeadlineMs = 2000;
const flushDelayMs = 20;
const grantLifetimeMs = 60_000;
const grantPath = '/grant';
const responsePath = '/v1/responses';
const model = 'gpt-6.1-sol';
const identityTimeoutMs = 40_000;
const exampleThread = 'thread';
const otherThread = 'other-thread';

function callModel(local: StreamProxy, thread: string, data: ModelInput)
{
  const headers = { authorization: `Bearer ${local.caller}`, 'session-id': thread };
  const options = { method: 'POST', headers, body: JSON.stringify(data) };
  return fetch(local.url + responsePath, options);
}

async function detectsBrokenStream()
{
  const fixture = await proxyStreamFixture(true);
  const startedAt = Date.now();
  try {
    const input = { stream: true, input: 'Hello' };
    const response = await callModel(fixture.local, exampleThread, input);
    assert.strictEqual(response.status, 200);
    const reader = response.body?.getReader();
    if (!reader)
      throw new Error('Model response has no stream');
    const delta = await reader.read();
    const decoder = new TextDecoder();
    assert.include(decoder.decode(delta.value), 'response.output_text.delta');
    const nextChunk = expect(reader.read());
    await nextChunk.rejects.toMatchObject({ name: 'TypeError' });
    assert.isBelow(Date.now() - startedAt, abortDeadlineMs);
  } finally {
    await closeProxyStreamFixture(fixture);
  }
}
it('aborts the client when the model upstream cuts an SSE response short', detectsBrokenStream);

async function readsCompleteStream()
{
  const fixture = await proxyStreamFixture(false);
  try {
    const input = { stream: true, input: 'Hello' };
    const response = await callModel(fixture.local, exampleThread, input);
    assert.strictEqual(response.status, 200);
    assert.include(await response.text(), 'response.completed');
  } finally {
    await closeProxyStreamFixture(fixture);
  }
}
it('ends a normal completed model response cleanly', readsCompleteStream);

async function listeningGateway(gateway: ReturnType<typeof createServer>)
{
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const address = gateway.address();
  if (!address || typeof address === 'string')
    throw new Error('No gateway port');
  return `http://127.0.0.1:${address.port}`;
}

async function proxyStreamFixture(abortResponse: boolean)
{
  const directory = await mkdtemp(`${tmpdir()}/proxy-stream-`);
  function streamReply(incoming: IncomingMessage, response: ServerResponse)
  {
    function sendDelta()
    {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('data: {"type":"response.output_text.delta","delta":"answer"}\n\n');
      if (abortResponse) {
        setTimeout(destroyResponseSocket, flushDelayMs, response);
        return;
      }
      response.end('data: {"type":"response.completed"}\n\n');
    }
    incoming.resume();
    incoming.on('end', sendDelta);
  }
  const gateway = createServer(streamReply);
  const url = await listeningGateway(gateway);
  const controlSocket = `${directory}/control.sock`;
  const options = { callerPath: `${directory}/caller`, controlSocket, port: 0 };
  const local = await proxy(url, options);
  const grant = {
    thread: exampleThread,
    turnId: 'turn',
    computer: 'computer-token',
    token: 'turn-token',
    expires: Date.now() + grantLifetimeMs,
  };
  await installProxyGrant(controlSocket, grant);
  return { directory, gateway, local };
}

function destroyResponseSocket(response: ServerResponse)
{
  response.socket?.destroy();
}

async function installProxyGrant(socketPath: string, grant: InstalledGrant)
{
  const options = { socketPath, path: grantPath, method: 'POST' };
  const installed = Promise.withResolvers<void>();
  function receive(response: IncomingMessage)
  {
    function finish()
    {
      if (response.statusCode === 200)
        installed.resolve();
      else
        installed.reject(new Error('Proxy grant installation refused'));
    }
    response.resume();
    response.on('end', finish);
  }
  const grantRequest = request(options, receive);
  grantRequest.on('error', installed.reject);
  grantRequest.end(JSON.stringify(grant));
  await installed.promise;
}

async function closeProxyStreamFixture(fixture: Awaited<ReturnType<typeof proxyStreamFixture>>)
{
  await fixture.local.close();
  fixture.gateway.closeAllConnections();
  const closed = Promise.withResolvers<void>();
  function finish(error?: Error)
  {
    if (error)
      closed.reject(error);
    else
      closed.resolve();
  }
  fixture.gateway.close(finish);
  await closed.promise;
  await rm(fixture.directory, { recursive: true, force: true });
}

const AdmissionExample = {
  Joined: 'member.joined',
  AssistantCreated: 'assistant.created',
  ConversationCreated: 'conversation.created',
  Member: 'member',
  Personal: 'personal',
  Session: 'agent_session',
  Model: 'model',
  Grant: 'grant.given',
  Chat: 'chat_turn',
  PrivateKey: 'pkcs8',
  PublicKey: 'spki',
} as const;

const authorityEvents: string[] = [
  AdmissionExample.Joined, AdmissionExample.AssistantCreated, AdmissionExample.ConversationCreated,
];

const computerIdentity = { assistantId: 'assistant', computerId: 'computer', generation: 1 };
const turnIdentity = {
  conversationId: 'conversation', turnId: 'turn', threadId: exampleThread,
  requesterId: 'alice', task: AdmissionExample.Chat,
};

const contextEvents = [
  ['member-alice', AdmissionExample.Joined, {
    memberId: 'alice', email: 'alice@example.test', displayName: 'Alice', role: AdmissionExample.Member,
  }],
  ['assistant-assistant', AdmissionExample.AssistantCreated, {
    assistantId: 'assistant', ownerId: 'alice', kind: AdmissionExample.Personal,
  }],
  ['computer-assistant', 'computer.claimed', { ...computerIdentity, tokenId: 'token:computer' }],
  ['computer-assistant', 'computer.ready', computerIdentity],
  ['conversation-conversation', AdmissionExample.ConversationCreated, {
    conversationId: 'conversation', assistantId: 'assistant', createdBy: 'alice',
    mode: AdmissionExample.Session,
  }],
  ['computer-assistant', 'computer.turn_started', {
    assistantId: 'assistant', computerId: 'computer', ...turnIdentity,
    payingGroupId: 'installation-default',
  }],
] as const;

async function append(store: TestStore, event: ReturnType<typeof envelope>)
{
  const stream = await history(store, event.subject, 'test');
  const expectedSequence = stream.at(-1)?.sequence ?? 0;
  const outcome = await store.append({ event, expectedSequence });
  assert.strictEqual(outcome.status, 'appended');
}

async function grantAccess(store: TestStore, binding: TestBinding)
{
  function query()
  {
    return Promise.resolve({ rows: [] });
  }
  const database = { query };
  for (const [subject, type, data] of contextEvents) {
    const event = { ...envelope('test', subject, type, data), source: 'opencrane-server' };
    await append(store, event);
    if (authorityEvents.includes(type)) {
      const authorisation = memberAuthorisation(binding);
      await authorisation.handler.handle(event, database);
    }
  }
  const grantees = [['alice', AdmissionExample.Member], ['assistant', 'assistant']] as const;
  for (const [granteeId, granteeKind] of grantees) {
    const resourceType = AdmissionExample.Model;
    const data = { resourceType, resourceId: model, granteeId, granteeKind, grantedBy: 'alice' };
    const stream = grantStream(resourceType, model);
    const event = envelope('test', stream, AdmissionExample.Grant, data);
    await append(store, event);
    const authorisation = memberAuthorisation(binding);
    await authorisation.handler.handle(event, database);
  }
}

async function testIssuer(directory: string, issuer: string)
{
  const key = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    privateKeyEncoding: { type: AdmissionExample.PrivateKey, format: 'pem' },
    publicKeyEncoding: { type: AdmissionExample.PublicKey, format: 'pem' },
  });
  const privateKeyPath = `${directory}/key.pem`;
  await writeFile(privateKeyPath, key.privateKey, { mode: 0o600 });
  return tokenIssuer({ privateKeyPath, issuer });
}

// Relay only the HTTP gateway boundary. Admission, credentials and NATS are real.
function admissionRelay(decision: string)
{
  let forwarded = '';
  function relay(incoming: IncomingMessage, response: ServerResponse)
  {
    const chunks: Buffer[] = [];
    function capture(chunk: Buffer)
    {
      chunks.push(chunk);
    }
    function rememberRequest()
    {
      const body = Buffer.concat(chunks);
      forwarded = body.toString();
    }
    function receive(upstream: IncomingMessage)
    {
      response.writeHead(upstream.statusCode ?? 500);
      upstream.pipe(response);
    }
    function unavailable()
    {
      response.writeHead(502);
      response.end();
    }
    incoming.on('data', capture);
    incoming.on('end', rememberRequest);
    const options = { method: 'POST', headers: incoming.headers };
    const outgoing = request(`${decision}/authorize`, options, receive);
    outgoing.on('error', unavailable);
    incoming.pipe(outgoing);
  }
  function readRequest()
  {
    const schema = z.object({ max_output_tokens: z.int() });
    return schema.parse(JSON.parse(forwarded));
  }
  return { gateway: createServer(relay), readRequest };
}

async function checksThreadIdentity()
{
  const directory = await mkdtemp(`${tmpdir()}/proxy-binding-`);
  const nats = await natsFixture();
  const fga = await openfga();
  const issuer = 'https://proxy.test/';
  const tokens = await testIssuer(directory, issuer);
  const binding = await createStore(fga.apiUrl, 'test');
  await grantAccess(nats.store, binding);
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(2000, 20000);
  const conversationHistory = conversationHistoryFixture(nats.store, 'test');
  const identity = { jwks: tokens.jwks, issuer, conversationHistory };
  const decision = await startTestDecision(actor, identity, binding);
  const { gateway, readRequest } = admissionRelay(decision.url);
  const url = await listeningGateway(gateway);
  const controlSocket = `${directory}/control.sock`;
  const options = { callerPath: `${directory}/caller`, controlSocket, port: 0 };
  const local = await proxy(url, options);
  try {
    const computer = await tokens.computer({
      silo: 'test', ...computerIdentity, tokenId: 'token:computer',
    });
    const credentials = computerCredentials(nats.store, tokens, 'test');
    const turn = await credentials.turn({ assistantId: 'assistant', ...turnIdentity, model });
    const grant = {
      turnId: 'turn', computer: computer.value, token: turn.value, expires: turn.expiresAt,
    };
    const input = { model, stream: true, input: 'Hello', max_output_tokens: 128 };
    const wrong = { ...grant, thread: otherThread, conversation: exampleThread };
    await installProxyGrant(controlSocket, wrong);
    const refused = await callModel(local, otherThread, input);
    assert.strictEqual(refused.status, 403);
    assert.lengthOf(actor.state.reservations, 0);
    const correct = { ...grant, thread: exampleThread, conversation: 'conversation' };
    await installProxyGrant(controlSocket, correct);
    const accepted = await callModel(local, exampleThread, input);
    assert.strictEqual(accepted.status, 200);
    assert.lengthOf(actor.state.reservations, 1);
    const forwarded = readRequest();
    assert.strictEqual(forwarded.max_output_tokens, 2000);
  } finally {
    await local.close();
    await decision.close();
    gateway.closeAllConnections();
    gateway.close();
    await nats.close();
    await fga.close();
    await rm(directory, { recursive: true, force: true });
  }
}
it(
  'passes the actual proxy thread to admission even when a grant is installed with a false conversation identity',
  checksThreadIdentity, identityTimeoutMs,
);
