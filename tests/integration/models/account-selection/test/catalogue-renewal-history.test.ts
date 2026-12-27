import { expect, it, onTestFinished } from 'vitest';
import { countReads, natsFixture } from '@opencrane/nats-broker-fixture';
import { personalMemoryCatalogue } from '@opencrane/events-memory-catalogue';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { installMemoryPolicy } from '@opencrane/tools-catalogue-memory';
import { mcpCatalogueWatch } from '@opencrane/tools-catalogue/monitor';
import { preparePersonalCall } from '@opencrane/models-decisions-personal-tools';
import { parseMcpCall } from '@opencrane/protocol-tools-requests/call';
import { mcpPolicy } from '@opencrane/tools-mcp-policy';
import { readToolPolicy, toolPolicyFromRows } from '@opencrane/tools-review/choices';

async function renewsLargeExpiredHistory() {
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const catalogue = personalMemoryCatalogue();
  const checkedAt = new Date(Date.now() - 600_000).toISOString();
  const expiresAt = new Date(Date.now() - 300_000).toISOString();
  await installMemoryPolicy(nats.store, 'test');
  const rows = await history(nats.store, 'mcp-memory', 'test');
  const read = nats.store.readStream.bind(nats.store);
  async function* collectRows(...parameters: Parameters<typeof read>) {
    for await (const row of read(...parameters)) {
      rows.push(row);
      yield row;
    }
  }
  nats.store.readStream = collectRows;
  const events = [];
  for (let index = 0; index < 3000; index++) {
    const check = { serverId: 'memory', outcome: 'unchanged',
      schemaDigest: catalogue.schemaDigest, checkedAt, expiresAt };
    events.push(envelope('test', 'mcp-memory', 'mcp.catalogue_checked', check));
  }
  await nats.seed(events);
  // Build the saved policy once, as installation does before starting the watcher.
  const before = await readToolPolicy(nats.store, 'test', 'memory');
  const reads = countReads(nats.store);
  function capture() {
    return Promise.resolve(personalMemoryCatalogue());
  }
  async function requireLeader() {}
  const options = { serverIds: ['memory'], capture, requireLeader, timeoutMs: 1000 };
  const watch = mcpCatalogueWatch(nats.store, 'test', options);
  onTestFinished(watch.close);
  const started = performance.now();
  await watch.check('memory');
  expect(performance.now() - started).toBeLessThan(1000);
  watch.requireCurrent('memory');
  const after = await readToolPolicy(nats.store, 'test', 'memory');
  expect(after.policyRevision).toBeGreaterThan(before.policyRevision);
  let readRows = 0;
  for (const call of reads.calls) {
    expect(call.fromSequence).toBeGreaterThan(before.sequence);
    readRows += call.rows;
  }
  expect(readRows).toBe(2);
  expect(after).toEqual(toolPolicyFromRows(rows));
  expect(rows.at(-2)?.event.data).toMatchObject({ outcome: 'failed' });
  expect(rows.at(-1)?.event.data).toMatchObject({ outcome: 'unchanged' });
  const metadata = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {}, threadId: 'thread', callId: 'call_recall' };
  const request = { jsonrpc: '2.0', id: 'recall', method: 'tools/call', params: {
    name: 'recall', arguments: {}, _meta: metadata } };
  const call = parseMcpCall(JSON.stringify(request));
  const headers = { 'mcp-protocol-version': '2026-07-28',
    'mcp-method': 'tools/call', 'mcp-name': 'recall' };
  const decisionStarted = performance.now();
  const decision = await mcpPolicy(nats.store, 'test', 'memory', 'server', call, headers,
    decisionStarted + 1000);
  expect(decision.outcome).toBe('allow');
  expect(performance.now() - decisionStarted).toBeLessThan(1000);
  const binding = { silo: 'test', apiUrl: 'https://fga.example.test',
    storeId: 'store', authorizationModelId: 'model' };
  const turn = { silo: 'test', typ: 'turn' as const, assistant: 'assistant',
    conversation: 'chat', turn: 'turn', requester: 'alice', thread: 'thread',
    task: 'chat_turn', model: 'fixture', delegation: ['assistant'], iat: 1, exp: 2 };
  const personalRequest = { assistantId: 'assistant', credentials: undefined,
    url: '/authorize/mcp/memory/server', body: '' };
  const checkedReads = reads.calls.length;
  const personalStarted = performance.now();
  const personal = await preparePersonalCall(nats.store, binding, turn, personalRequest);
  expect(personal).toBeUndefined();
  expect(performance.now() - personalStarted).toBeLessThan(1000);
  const personalReads = reads.calls.slice(checkedReads);
  for (const read of personalReads) {
    expect(read.fromSequence).toBeGreaterThan(before.sequence);
    expect(read.rows).toBe(0);
  }
  const expiredCheck = { serverId: 'memory', outcome: 'unchanged',
    schemaDigest: catalogue.schemaDigest, checkedAt, expiresAt };
  await nats.seed([envelope('test', 'mcp-memory', 'mcp.catalogue_checked', expiredCheck)]);
  const refused = mcpPolicy(nats.store, 'test', 'memory', 'server', call, headers,
    performance.now() + 1000);
  await expect(refused).rejects.toThrow('MCP context unavailable');
}
it('renews an expired catalogue with 3000 checks using only new events',
  renewsLargeExpiredHistory);
