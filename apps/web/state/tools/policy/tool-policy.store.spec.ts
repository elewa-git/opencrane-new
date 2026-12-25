import { signal } from '@angular/core';
import { toolPolicySchema } from '@opencrane/protocol/integrations';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { ToolPolicyStore } from './tool-policy.store';

const tool = {
  name: 'read_item', revision: 'a'.repeat(64), reviewed: true, readOnly: true,
  mode: 'block', suggestion: 'allow',
} as const;
const policy = toolPolicySchema.parse({
  serverId: 'fixture', sequence: 6, policyRevision: 2, reviewRevision: 4,
  connectionId: 'connection', accountMode: 'none', published: true, tools: [tool],
});

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

function visit() {
  const focus = { status: vi.fn(), action: vi.fn(), access: vi.fn() };
  return new ToolPolicyStore(signal('fixture'), focus);
}

async function uncertainSave() {
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json(policy));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  request.mockResolvedValueOnce(Response.json(policy));
  const changed = { ...policy, sequence: 7, tools: [{ ...tool, mode: 'ask' }] };
  request.mockResolvedValueOnce(Response.json(changed));
  vi.stubGlobal('fetch', request);
  const store = visit();
  store.start();
  function ready() {
    expect(store.state()).toBe('ready');
  }
  await vi.waitFor(ready);
  store.setAudiencePending(true);
  store.choose(tool, 'ask');
  expect(store.selected(tool)).toBe('block');
  store.setAudiencePending(false);
  store.choose(tool, 'ask');
  expect(store.selected(tool)).toBe('ask');
  await store.save(tool);
  const reference = store.pendingCommand()?.commandId;
  expect(reference).toBeTruthy();
  expect(store.pendingCommand).not.toHaveProperty('set');
  expect(store.state()).toBe('unknown');
  await store.checkStatus();
  expect(store.state()).toBe('unknown');
  expect(store.pendingCommand()?.commandId).toBe(reference);
  await store.checkStatus();
  expect(store.state()).toBe('ready');
  expect(store.pendingCommand()).toBeUndefined();
  expect(store.statusKind()).toBe('confirmed');
  expect(request).toHaveBeenCalledTimes(4);
  const methods: (string | undefined)[] = [];
  for (const call of request.mock.calls) methods.push(call[1]?.method);
  expect(methods).toEqual(['GET', 'POST', 'GET', 'GET']);
  store.close();
}

async function oldRefusal() {
  const older = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(older.promise);
  request.mockResolvedValueOnce(Response.json(policy));
  vi.stubGlobal('fetch', request);
  const store = visit();
  store.start();
  store.reloadTools();
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  function ready() {
    expect(store.policy()).toEqual(policy);
  }
  await vi.waitFor(ready);
  store.choose(tool, 'ask');
  expect(store.selected(tool)).toBe('ask');
  older.release(new Response(null, { status: 401 }));
  function refused() {
    expect(store.state()).toBe('access');
  }
  await vi.waitFor(refused);
  expect(store.policy()).toBeUndefined();
  expect(store.selected(tool)).toBe('block');
  expect(store.reviewSnapshot()).toBeUndefined();
  expect(store.statusKind()).toBe('access_changed');
}

it('checks an uncertain tool mode without sending another save', uncertainSave);
it('clears protected edits on a refusal from a superseded request', oldRefusal);
