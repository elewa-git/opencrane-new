import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { z } from 'zod';
import type { recallProxy } from '../../../computer/test/memory/recall-proxy-fixture.ts';
import type { MemoryFields } from '../../../../tests/fixtures/computer/src/memory/mcp.types.ts';
import type { preflightFixture } from '../../../computer/test/recall/private-recall-preflight-fixture.ts';

const record = z.record(z.string(), z.unknown());
type Runtime = Awaited<ReturnType<typeof recallProxy>>;
type Native = Awaited<ReturnType<typeof preflightFixture>>;

// Drive the ordinary thread through the real proxy, without replacing its access checks.
export function personalMemoryClient(native: Native, runtime: Runtime) {
  let endpoint: string | undefined;
  const received: string[] = [];
  async function request(method: string, params: MemoryFields = {}, headers: Record<string, string> = {}) {
    if (!endpoint) throw new Error('Memory tool was not offered');
    const metadata = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
    const body = { jsonrpc: '2.0', id: 1, method, params: { _meta: metadata, ...params } };
    const options = { method: 'POST', body: JSON.stringify(body), headers: {
      authorization: `Bearer ${runtime.caller}`, 'mcp-method': method,
      'mcp-protocol-version': '2026-07-28', ...headers } };
    const response = await fetch(runtime.url + new URL(endpoint).pathname, options);
    return record.parse(await response.json());
  }
  async function rpc(method: string, params: MemoryFields) {
    received.push(method);
    if (method === 'thread/start' || method === 'thread/resume') {
      if (params['config']) {
        const config = record.parse(params['config']);
        const servers = record.parse(config['mcp_servers']);
        const server = Object.values(servers)[0];
        if (server) {
          endpoint = z.string().parse(record.parse(server)['url']);
          await request('server/discover');
          await request('tools/list');
        }
      }
      return { thread: { id: 'returned-native-1', ephemeral: false } };
    }
    if (method === 'thread/loaded/list') return { data: [] };
    return { turn: { id: 'native-personal-turn' } };
  }
  function call(...parameters: Parameters<Native['call']>) {
    const [thread, name, args, options = {}] = parameters;
    const { headers = {}, callId = randomUUID(), identity = {} } = options;
    const metadata = { threadId: identity.threadId ?? thread, callId,
      'io.modelcontextprotocol/clientCapabilities': {},
      'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
    const params = { name, arguments: args, _meta: metadata };
    return request('tools/call', params, { ...headers, 'mcp-name': name,
      authorization: `Bearer ${identity.caller ?? runtime.caller}` });
  }
  function recall(thread: string, args: MemoryFields, headers: Record<string, string> = {},
    callId: string = randomUUID()) {
    const options = { headers, callId };
    return call(thread, 'recall', args, options);
  }
  async function waitForTurnStarts(expected: number) {
    function started() {
      const starts = received.filter(isTurnStart);
      expect(starts).toHaveLength(expected);
    }
    await vi.waitFor(started);
  }
  function isTurnStart(method: string) {
    return method === 'turn/start';
  }
  return { ...native, driver: { ...native.driver, rpc }, call, recall, received, waitForTurnStarts };
}
