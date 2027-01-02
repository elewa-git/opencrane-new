/** @file Check exact recall through a real Computer proxy and under slow initial lookups. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  call,
  capability,
  close,
  headers,
  prepare,
  route,
  scopeId,
  setup,
} from '../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import { request, type IncomingMessage } from 'node:http';
import { decodeJwt } from 'jose';
import { expect, it, vi } from 'vitest';
import { grantStream } from '@opencrane/authz/members';
import { EventStore } from '@opencrane/event-store/jetstream';
import { localTestProxy } from '../../../../computer/test/support/bridge/local-proxy.ts';
import { ActorId, GrantResource } from '../../conversations/examples.ts';
import { memoryFixtureDirectory } from '../../support/memory/facts/memory-directory.ts';
import { coldLookupClock } from '../../support/memory/mcp/requests/recall.ts';
import { recalledRemember } from '../../support/memory/mcp/requests/remember.ts';
import { DeliveryExample } from '../delivery/examples.ts';
import {
  MemoryExample,
  MemoryServer,
  MemoryStream,
  MemoryTime,
  MemoryTool,
  ToolMode,
} from './examples.ts';

/** Check the advertised tool arguments are a JSON object. */
const objectSchema = 'object';

type ProxySession = Awaited<ReturnType<typeof localTestProxy>>;

/** Send the command over the Computer’s Unix socket and require its own acknowledgement. */
async function controlProxy(socketPath: string, path: string,
  input: Parameters<ProxySession['control']>[1])
{
  function send(resolve: (status: number | undefined) => void, reject: (error: Error) => void)
  {
    function accept(response: IncomingMessage)
    {
      response.resume();
      function ended()
      {
        resolve(response.statusCode);
      }
      response.once('end', ended);
    }
    const outgoing = request({ socketPath, path, method: 'POST' }, accept);
    outgoing.once('error', reject);
    outgoing.end(JSON.stringify(input));
  }
  const status = expect(await new Promise<number | undefined>(send));
  status.toBe(200);
}

it('recalls through the thread proxy, real gateway and backend with replaced credentials',
  async function completePath()
  {
    const directory = memoryFixtureDirectory(setup);
    const controlSocket = `${directory}/memory-control.sock`;
    const gateway = `http://127.0.0.1:${setup.options.port}`;
    const local = await localTestProxy(gateway, `${directory}/memory-caller`, controlSocket);
    try {
      const loadKey = 'a'.repeat(32);
      const toolKey = 'oc_0123456789';
      const definition = JSON.stringify({ name: MemoryTool.Recall, inputSchema: { type: objectSchema } });
      const tool = { key: toolKey, serverId: DeliveryExample.Server, connectionId: MemoryServer.Connection,
        modes: { recall: ToolMode.Allow }, definitions: [definition] };
      const catalogue = { loadKey, turnId: MemoryExample.Turn, conversation: MemoryExample.Conversation,
        thread: DeliveryExample.Thread, tools: [tool] };
      await controlProxy(controlSocket, '/catalogue', catalogue);
      const grant = { thread: DeliveryExample.Thread, turnId: MemoryExample.Turn,
        conversation: MemoryExample.Conversation,
        computer: setup.headers.authorization.slice('Bearer '.length),
        token: setup.headers['x-turn-token'], expires: Date.now() + MemoryTime.LifetimeMs };
      await controlProxy(controlSocket, '/grant', grant);
      const poisoned = { ...headers, authorization: `Bearer ${local.caller}`,
        'x-turn-token': 'forged', 'session-id': 'other', 'x-requester-id': ActorId.Bob };
      const requestOptions = { method: 'POST', headers: poisoned, body: JSON.stringify(call) };
      const response = await fetch(`${local.url}/mcp/${loadKey}/${toolKey}`, requestOptions);
      const text = await response.text();
      assert.equal(response.status, 200, text);
      const textCheck = expect(text);
      textCheck.toContain(MemoryExample.Pinned);
      const decodeJwtCheck = expect(decodeJwt(capability));
      decodeJwtCheck.toMatchObject({ requester: ActorId.Alice, thread: DeliveryExample.Thread });
      const model = await setup.call({ 'x-memory-context': 'poisoned-memory-header' });
      assert.equal(model.status, 200, model.text);
      const providerHeadersCheck = expect(setup.providerHeaders());
      providerHeadersCheck.not.toContain('x-memory-context');
    } finally {
      await local.close();
    }
  });

async function preparesFirstGatewayControl()
{
  await close();
  const subject = grantStream(DeliveryExample.Read, scopeId);
  // Keep each calling store for the delayed read.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalRead = EventStore.prototype.readStream;
  const clock = coldLookupClock();
  let coldRead = false;
  async function* readStream(this: EventStore,
    ...args: Parameters<EventStore['readStream']>)
  {
    if (args[0] === subject && !coldRead) {
      coldRead = true;
      clock.advance();
    }
    yield* originalRead.call(this, ...args);
  }
  const reads = vi.spyOn(EventStore.prototype, 'readStream');
  reads.mockImplementation(readStream);
  try {
    await prepare();
    const argumentsValue = { ...call.params.arguments, limit: 2 };
    const selectedCall = { ...call, params: { ...call.params, arguments: argumentsValue } };
    const response = await setup.call(headers, selectedCall, route);
    assert.equal(coldRead, true);
    assert.equal(response.status, 200, response.text);
  } finally {
    reads.mockRestore();
    clock.restore();
  }
}

it('finishes shared read preparation before the first gateway recall',
  preparesFirstGatewayControl, MemoryTime.SetupMs);

async function preparesColdRecallAuthority(subject: string)
{
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const clock = coldLookupClock();
  let coldRead = false;
  async function* readStream(...args: Parameters<typeof originalRead>)
  {
    const conversationSummary = subject === MemoryStream.Conversation;
    const includesCloses = args[3] === true;
    const selected = args[0] === subject && (!conversationSummary || includesCloses);
    if (selected && !coldRead) {
      coldRead = true;
      clock.advance();
    }
    yield* originalRead(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  try {
    await recalledRemember('cold-recall-authority');
    assert.equal(coldRead, true);
  } finally {
    reads.mockRestore();
    clock.restore();
  }
}

/** Exercise the first lookup of each stream used to authorise Recall. */
const coldRecallSubjects = [
  MemoryStream.Member,
  MemoryStream.Assistant,
  MemoryStream.Conversation,
  grantStream(GrantResource.ToolServer, DeliveryExample.Server),
];
it.each(coldRecallSubjects)(
  'finishes a cold access lookup before signing the valid recall control: %s',
  preparesColdRecallAuthority);

async function preparesColdRecallProjection()
{
  const originalQuery = setup.db.query.bind(setup.db);
  const clock = coldLookupClock();
  let coldRead = false;
  async function query<Arguments extends Parameters<typeof originalQuery>>(...args: Arguments)
  {
    if (!coldRead && args[0].includes('FROM memory_facts')) {
      coldRead = true;
      clock.advance();
    }
    return originalQuery(args[0], args[1], args[2]);
  }
  const queries = vi.spyOn(setup.db, 'query');
  queries.mockImplementation(query);
  try {
    await recalledRemember('cold-recall-projection', 'exactly');
    assert.equal(coldRead, true);
  } finally {
    queries.mockRestore();
    clock.restore();
  }
}

it('finishes the projected fact search before signing the valid recall control',
  preparesColdRecallProjection);
