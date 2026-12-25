/** @file Exercise an ordinary personal thread on the real Computer proxy with a scripted session. */

import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { z } from 'zod';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { SessionExample } from '../../../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { MemoryExample } from '../../../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';
import { memoryCall, memoryReply, wireVersion }
  from '../../../../../../tests/fixtures/computer/src/memory/mcp.ts';
import { Method, type MemoryFields, type ProxyMethod }
  from '../../../../../../tests/fixtures/computer/src/memory/mcp.types.ts';
import type { recallProxy } from '../../../../../computer/test/memory/recall-proxy-fixture.ts';
import type { preflightFixture }
  from '../../../../../computer/test/recall/private-recall-preflight-fixture.ts';

const endpointAddress = z.string();
const ordinaryThread = 'returned-native-1';
const ordinaryTurn = 'native-personal-turn';

type Runtime = Awaited<ReturnType<typeof recallProxy>>;
type Native = Awaited<ReturnType<typeof preflightFixture>>;

/** Check the caller and grant on the ordinary proxy without replacing its access checks. */
export function personalMemoryClient(native: Native, runtime: Runtime)
{
  let endpoint: string | undefined;
  const received: string[] = [];
  /** Apply caller overrides after the defaults to exercise forged headers. */
  async function request(method: ProxyMethod, params: MemoryFields = {},
    headers: Record<string, string> = {})
  {
    if (!endpoint)
      throw new Error('Memory tool was not offered');
    const metadata = { 'io.modelcontextprotocol/protocolVersion': wireVersion };
    const body = { jsonrpc: '2.0', id: 1, method, params: { _meta: metadata, ...params } };
    const options = { method: 'POST', body: JSON.stringify(body), headers: {
      authorization: `Bearer ${runtime.caller}`, 'mcp-method': method,
      'mcp-protocol-version': wireVersion, ...headers } };
    const address = new URL(endpoint);
    const response = await fetch(runtime.url + address.pathname, options);
    return memoryReply(response);
  }
  /** Discover the offered tools when the ordinary thread starts or resumes. */
  async function rpc(method: string, params: MemoryFields)
  {
    received.push(method);
    if (method === SessionExample.StartThread || method === SessionExample.ResumeThread) {
      if (params['config']) {
        const config = messageObjectSchema.parse(params['config']);
        const servers = messageObjectSchema.parse(config['mcp_servers']);
        const [server] = Object.values(servers);
        if (server) {
          const selected = messageObjectSchema.parse(server);
          endpoint = endpointAddress.parse(selected['url']);
          await request(Method.Discover);
          await request(Method.Tools);
        }
      }
      return { thread: { id: ordinaryThread, ephemeral: false } };
    }
    if (method === SessionExample.LoadedThreads)
      return { data: [] };
    return { turn: { id: ordinaryTurn } };
  }
  /** Bind one request to the thread unless a refusal test overrides its identity. */
  function call(...parameters: Parameters<Native['call']>)
  {
    const [thread, name, args, options = {}] = parameters;
    const { headers = {}, callId = randomUUID(), identity = {} } = options;
    const params = memoryCall(name, args, identity.threadId ?? thread, callId);
    const requestHeaders = { ...headers, 'mcp-name': name,
      authorization: `Bearer ${identity.caller ?? runtime.caller}` };
    return request(Method.Call, params, requestHeaders);
  }
  /** Send an exact lookup through the same path as the other Memory tools. */
  function recall(thread: string, args: MemoryFields, headers: Record<string, string> = {},
    callId: string = randomUUID())
  {
    const options = { headers, callId };
    return call(thread, MemoryExample.Recall, args, options);
  }
  /** Wait until the expected number of native turns has started. */
  async function waitForTurnStarts(expected: number)
  {
    /** Count only turn starts, excluding discovery and thread setup. */
    function started()
    {
      const starts = received.filter(isTurnStart);
      const observedStarts = expect(starts);
      observedStarts.toHaveLength(expected);
    }
    await vi.waitFor(started);
  }
  /** Identify requests that run a model turn. */
  function isTurnStart(method: string)
  {
    return method === SessionExample.StartTurn;
  }
  return { ...native, driver: { ...native.driver, rpc }, call, recall, received, waitForTurnStarts };
}
