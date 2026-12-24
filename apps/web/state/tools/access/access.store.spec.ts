import { signal } from '@angular/core';
import { toolPolicySchema } from '@opencrane/protocol/integrations';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { InitialReviewConfirmationStore } from '../publication/initial-review-confirmation.store';
import { ToolAccessExplanationStore } from './tool-access-explanation.store';
import { ToolAudienceStore } from './tool-audience.store';

function restore() {
  vi.unstubAllGlobals();
  sessionStorage.removeItem('tool-audience:fixture');
}
afterEach(restore);

const search = '?requester=alex&assistant=helper&tool=orders.read';
const explanation = {
  serverId: 'fixture', requesterId: 'alex', assistantId: 'helper', toolName: 'orders.read',
  checkedAt: '2026-10-04T08:40:00.000Z', person: 'allowed', assistant: 'denied',
  actsFor: 'allowed', reasons: ['missing_assistant_grant'], complete: false,
  availability: 'unavailable',
};

async function olderRefusal() {
  const first = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(first.promise);
  request.mockResolvedValueOnce(Response.json(explanation));
  vi.stubGlobal('fetch', request);
  const focus = vi.fn();
  const store = new ToolAccessExplanationStore(signal('fixture'), focus);
  store.start(search);
  store.retry();
  function ready() {
    expect(store.explanation()).toEqual(explanation);
  }
  await vi.waitFor(ready);
  first.release(new Response(null, { status: 403 }));
  function refused() {
    expect(store.state()).toBe('refused');
  }
  await vi.waitFor(refused);
  expect(store.explanation()).toBeUndefined();
  expect(store.explanation).not.toHaveProperty('set');
  expect(store.toolName()).toBe('');
  expect(focus).toHaveBeenCalledOnce();
  store.retry();
  expect(request).toHaveBeenCalledTimes(2);
}

function duplicateQuery() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  const store = new ToolAccessExplanationStore(signal('fixture'), vi.fn());
  store.start(search + '&tool=orders.read');
  expect(store.state()).toBe('incomplete');
  expect(request).not.toHaveBeenCalled();
}

const policy = toolPolicySchema.parse({
  serverId: 'fixture', connectionId: 'connection', accountMode: 'none', published: false,
  sequence: 3, tools: [],
});

async function reviewAfterOpening() {
  const request = vi.fn<typeof fetch>();
  const audience = {
    serverId: 'fixture', complete: true, grants: [],
    projection: { content: 'current', iam: 'current' },
  };
  request.mockResolvedValueOnce(Response.json(audience));
  request.mockResolvedValueOnce(Response.json({}));
  vi.stubGlobal('fetch', request);
  const confirmed = vi.fn();
  const enabled = signal(true);
  const store = new InitialReviewConfirmationStore(signal(policy), enabled, confirmed, vi.fn());
  store.start();
  function loaded() {
    expect(store.audience()).toEqual(audience);
  }
  await vi.waitFor(loaded);
  store.open();
  store.acknowledge(true);
  store.cancel();
  store.open();
  expect(store.acknowledged()).toBe(false);
  expect(store.acknowledged).not.toHaveProperty('set');
  store.confirm();
  store.acknowledge(true);
  enabled.set(false);
  store.confirm();
  expect(confirmed).not.toHaveBeenCalled();
  enabled.set(true);
  store.confirm();
  expect(confirmed).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledTimes(2);
}

async function refusesRecovery() {
  const request = vi.fn<typeof fetch>();
  const refusal = new Response(null, { status: 401 });
  request.mockResolvedValueOnce(refusal);
  vi.stubGlobal('fetch', request);
  const key = 'tool-audience:fixture';
  const pending = { commandId: 'first', action: 'grant' };
  sessionStorage.setItem(key, JSON.stringify(pending));
  const events = { focus: vi.fn(), pendingChange: vi.fn(), accessEnded: vi.fn() };
  const store = new ToolAudienceStore(signal('fixture'), signal('orders.read'), signal(false), events);
  store.start();
  function refused() {
    expect(events.accessEnded).toHaveBeenCalledWith(refusal);
  }
  await vi.waitFor(refused);
  expect(request.mock.calls[0]?.[0]).toBe('/api/org/integrations/fixture/access/changes/first');
  expect(request).toHaveBeenCalledOnce();
  expect(store.pending()).toBeUndefined();
  expect(store.list()).toBeUndefined();
  expect(store.list).not.toHaveProperty('set');
  expect(store.locked()).toBe(true);
  expect(sessionStorage.getItem(key)).toBeNull();
}

it('honours an older refusal even after a successful explanation', olderRefusal);
it('sends no explanation read for a repeated query field', duplicateQuery);
it('needs an enabled and freshly acknowledged review of the saved audience', reviewAfterOpening);
it('clears the original audience command and stops on refusal', refusesRecovery);


async function malformedGrant()
{
  const key = 'tool-audience:fixture';
  const pending = { commandId: 'original', action: 'grant' };
  sessionStorage.setItem(key, JSON.stringify(pending));
  const request = vi.fn<typeof fetch>();
  const reply = {
    serverId: 'fixture', commandId: 'original', operation: 'grant.given',
    projection: { content: 'current', iam: 'current' }, sequence: 0,
  };
  request.mockResolvedValueOnce(Response.json(reply));
  vi.stubGlobal('fetch', request);
  const events = {
    focus: vi.fn<() => void>(),
    pendingChange: vi.fn<(pending: boolean) => void>(),
    accessEnded: vi.fn<(response: Response) => void>(),
  };
  const store = new ToolAudienceStore(signal('fixture'), signal('orders.read'), signal(false), events);
  store.start();
  function settled()
  {
    expect(store.busy()).toBe(false);
  }
  await vi.waitFor(settled);
  expect(store.state()).toBe('unknown');
  expect(store.pending()).toEqual(pending);
  expect(store.locked()).toBe(true);
  expect(sessionStorage.getItem(key)).toBe(JSON.stringify(pending));
  expect(request).toHaveBeenCalledOnce();
  store.close();
}

it('keeps an invalid grant receipt pending without trusting its projection', malformedGrant);
