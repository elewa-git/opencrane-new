import { expect, it, vi } from 'vitest';
import type { ToolCatalogue } from '../../src/turns/threads/thread-loads.types.ts';
import type { JsonObject, JsonValue } from '../../src/json/message.types.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { threadLoads } from '../../src/turns/threads/thread-loads.ts';
import { approvalHolds } from '../../src/turns/approval-holds.ts';
import type { ProxyGrant } from '../../src/gateway/tools/proxy.types.ts';
import { mcpProxy } from '../../src/gateway/mcp-proxy.ts';
import { parseTurn } from '../../src/turns/input/turn-frame.ts';
import type { ToolServer } from '../../src/turns/input/turn-frame.types.ts';

const unexpectedThread = 'wrong-thread';

const tools: ToolServer[] = [{ key: 'oc_0123456789', serverId: 'server',
  connectionId: 'installed', definitions: ['{"name":"read"}'], modes: { read: 'allow' } }];

function fixture()
{
  function waiting()
  {
    return false;
  }
  async function renew()
  {
  }
  const holds = approvalHolds({ waiting, renew });
  const proxy = mcpProxy('http://127.0.0.1:1', new Map<string, ProxyGrant>(), holds);
  const operations: string[] = [];
  let conversation = '';
  let failBinding = false;
  let failDrop = false;
  let wrongThread = false;
  function catalogue(input: ToolCatalogue)
  {
    const { loadKey, turnId, conversation: chat, tools: list, thread } = input;
    conversation = chat;
    const lastOperation = operations.at(-1);
    if (thread && failBinding
      && (lastOperation === SessionExample.StartThread || lastOperation === SessionExample.ResumeThread)) {
      return Promise.reject(new Error('Binding failed'));
    }
    proxy.catalogue({ loadKey, turnId, conversation: chat, tools: list, thread });
    return Promise.resolve();
  }
  function dropCatalogue(loadKey: string)
  {
    if (failDrop)
      return Promise.reject(new Error('Control socket unavailable'));
    proxy.drop({ loadKey });
    return Promise.resolve();
  }
  function discovered()
  {
    return Promise.resolve();
  }
  function rpc(method: string, params: JsonObject): Promise<JsonValue>
  {
    operations.push(method);
    if (method === SessionExample.LoadedThreads)
      return Promise.resolve({ data: [] });
    if (method === SessionExample.ReleaseThread)
      return Promise.resolve({ status: SessionExample.Unsubscribed });
    const id = wrongThread ? unexpectedThread : params['threadId'] ?? `thread-${conversation}`;
    return Promise.resolve({ thread: { id } });
  }
  const driver = { catalogue, dropCatalogue, discovered, rpc };
  const loads = threadLoads(driver);
  function turn(chat: string)
  {
    return parseTurn({ id: chat, conversationId: chat, assistantId: 'assistant',
      text: 'Local turn', token: 'token', expiresAt: Date.now() + 60_000, tools });
  }
  function refuseBinding()
  {
    failBinding = true;
  }
  function refuseDrop()
  {
    failDrop = true;
  }
  function mismatch()
  {
    wrongThread = true;
  }
  return { proxy, loads, turn, operations, refuseBinding, refuseDrop, mismatch };
}

async function prunesFinishedLoads()
{
  const test = fixture();
  for (let index = 0; index < 200; index++) {
    const chat = `chat-${index}`;
    await test.loads.load(test.turn(chat), undefined, {});
    const storedLoads = expect(test.loads.size);
    storedLoads.toBe(1);
    const savedCatalogues = expect(test.proxy.size);
    savedCatalogues.toBe(1);
    const currentCatalogues = expect(test.proxy.currentSize);
    currentCatalogues.toBe(1);
    await test.loads.forget(`thread-${chat}`);
    const finishedLoads = expect(test.loads.size);
    finishedLoads.toBe(0);
    const retiredCatalogues = expect(test.proxy.size);
    retiredCatalogues.toBe(0);
    const activeCatalogues = expect(test.proxy.currentSize);
    activeCatalogues.toBe(0);
  }
}
it('releases all per-load state over many finished conversations', prunesFinishedLoads);

async function prunesFailedDrops()
{
  vi.useFakeTimers();
  try {
    const test = fixture();
    test.refuseDrop();
    for (let index = 0; index < 64; index++) {
      const chat = `chat-${index}`;
      await test.loads.load(test.turn(chat), undefined, {});
      const release = expect(test.loads.forget(`thread-${chat}`));
      await release.rejects.toThrow('Control socket');
      const staleLoads = expect(test.loads.size);
      staleLoads.toBe(0);
    }
    const overflow = expect(test.loads.load(test.turn('overflow'), undefined, {}));
    await overflow.rejects.toThrow();
    const savedCatalogues = expect(test.proxy.size);
    savedCatalogues.toBe(64);
    const currentCatalogues = expect(test.proxy.currentSize);
    currentCatalogues.toBe(64);
    await vi.advanceTimersByTimeAsync(120_001);
    const clearedCatalogues = expect(test.proxy.size);
    clearedCatalogues.toBe(0);
    const remainingCatalogues = expect(test.proxy.currentSize);
    remainingCatalogues.toBe(0);
  } finally { vi.useRealTimers(); }
}
it('forgets local loads and expires remote lists after failed drops', prunesFailedDrops);

async function unloadsOrphan()
{
  const test = fixture();
  test.refuseBinding();
  const orphan = expect(test.loads.load(test.turn('orphan'), undefined, {}));
  await orphan.rejects.toThrow();
  const operations = expect(test.operations);
  operations.toEqual([SessionExample.StartThread, SessionExample.ReleaseThread, SessionExample.LoadedThreads]);
  const activeLoads = expect(test.loads.size);
  activeLoads.toBe(0);
  const allBindings = expect(test.proxy.size);
  allBindings.toBe(0);
  const liveBindings = expect(test.proxy.currentSize);
  liveBindings.toBe(0);
}
it('unsubscribes a started thread when its catalogue binding fails', unloadsOrphan);

async function refusesWrongResume(changed: boolean)
{
  const test = fixture();
  await test.loads.load(test.turn('chat'), undefined, {});
  test.mismatch();
  const input = test.turn('chat');
  if (changed)
    input.tools = [];
  const mismatchedResume = expect(test.loads.load(input, 'thread-chat', {}));
  await mismatchedResume.rejects.toThrow();
  const activeLoads = expect(test.loads.size);
  activeLoads.toBe(0);
  const clearedProxy = expect(test.proxy.size);
  clearedProxy.toBe(0);
  const nativeCalls = expect(test.operations);
  nativeCalls.not.toContain(SessionExample.StartTurn);
}
it.each([false, true])('refuses a resumed thread with another id (changed: %s)',
  refusesWrongResume);

async function forgetsBeforeStuckUnload()
{
  const operations: string[] = [];
  let stuck = false;
  let clock = Date.now();
  function now()
  {
    return clock;
  }
  const time = vi.spyOn(Date, 'now');
  time.mockImplementation(now);
  function rpc(method: string)
  {
    operations.push(method);
    if (method === SessionExample.LoadedThreads) {
      if (stuck) {
        clock += 10_001;
        return Promise.resolve({ data: ['thread-chat'] });
      }
      return Promise.resolve({ data: [] });
    }
    return Promise.resolve({ thread: { id: 'thread-chat' } });
  }
  function catalogue()
  {
    return Promise.resolve();
  }
  function dropCatalogue()
  {
    return Promise.resolve();
  }
  function discovered()
  {
    return Promise.resolve();
  }
  const driver = { rpc, catalogue, dropCatalogue, discovered };
  const loads = threadLoads(driver);
  const base = fixture();
  try {
    const original = base.turn('chat');
    await loads.load(original, undefined, {});
    const changed = { ...original, tools: [] };
    stuck = true;
    const stuckLoad = expect(loads.load(changed, 'thread-chat', {}));
    await stuckLoad.rejects.toThrow();
    const runningLoads = expect(loads.size);
    runningLoads.toBe(0);
    stuck = false;
    const retryStart = operations.length;
    await loads.load(original, 'thread-chat', {});
    const retriedMethods = expect(operations.slice(retryStart));
    retriedMethods.toEqual([SessionExample.ReleaseThread,
      SessionExample.LoadedThreads, SessionExample.ResumeThread]);
    await loads.forget('thread-chat');
  } finally { time.mockRestore(); }
}
it('drops the fingerprint before a stuck unload and reloads the original list next time',
  forgetsBeforeStuckUnload);

async function prunesAfterFailedBindingAndDrop()
{
  vi.useFakeTimers();
  try {
    const test = fixture();
    test.refuseBinding();
    test.refuseDrop();
    const failedReload = expect(test.loads.load(test.turn('chat'), 'thread-chat', {}));
    await failedReload.rejects.toThrow();
    const forgottenLoads = expect(test.loads.size);
    forgottenLoads.toBe(0);
    const pendingCatalogue = expect(test.proxy.size);
    pendingCatalogue.toBe(1);
    await vi.advanceTimersByTimeAsync(120_001);
    const retiredCatalogue = expect(test.proxy.size);
    retiredCatalogue.toBe(0);
    const remainingTools = expect(test.proxy.currentSize);
    remainingTools.toBe(0);
  } finally { vi.useRealTimers(); }
}
it('keeps no confirmed load when both resume binding and catalogue drop fail',
  prunesAfterFailedBindingAndDrop);

async function keepsSiblingHolds()
{
  vi.useFakeTimers();
  try {
    function waiting()
    {
      return true;
    }
    function renew()
    {
      return Promise.resolve();
    }
    function answer()
    {
    }
    const holds = approvalHolds({ waiting, renew });
    const local = mcpProxy('http://unused', new Map<string, ProxyGrant>(), holds);
    const loadKey = 'a'.repeat(32);
    local.catalogue({ loadKey, turnId: BridgeExample.Turn, conversation: 'chat', thread: 'thread', tools });
    holds.resume(true);
    holds.add({ approvalId: 'a'.repeat(64), thread: 'thread', send: renew,
      retry: renew, answer });
    local.extendThread('thread', Date.now() + 120_000);
    await vi.advanceTimersByTimeAsync(120_001);
    const retainedList = expect(local.size);
    retainedList.toBe(1);
    local.dropThread('thread', BridgeExample.Turn);
    const releasedList = expect(local.size);
    releasedList.toBe(0);
  } finally { vi.useRealTimers(); }
}
it('keeps the tool list while another approval in that thread still waits', keepsSiblingHolds);
