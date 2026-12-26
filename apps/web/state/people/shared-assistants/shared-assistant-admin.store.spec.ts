import { isSignal, signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { SharedAssistantAdminStore } from './shared-assistant-admin.store';

function makeStore() {
  const view = {
    clearNameField: vi.fn(), focusNameField: vi.fn(),
    focusPendingStatus: vi.fn(), focusHeading: vi.fn(),
  };
  return new SharedAssistantAdminStore(signal('sales'), view);
}

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

function readonlySignals() {
  const store = makeStore();
  const fields = [
    store.group, store.groups, store.assistants, store.models, store.selectedGrants,
    store.selectedPayer, store.name, store.loading, store.refreshing, store.failed,
    store.accessChanged, store.reviewOpen, store.notice, store.loadMessage,
    store.error, store.pending, store.grantChoices,
  ];
  for (const field of fields) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

function separateDrafts() {
  const first = makeStore();
  const next = makeStore();
  const model = { resourceType: 'model', resourceId: 'same-id' } as const;
  const tool = { resourceType: 'mcp_server', resourceId: 'same-id' } as const;
  first.setName('Proposals');
  first.setPayer('support');
  first.toggleGrant(true, model);
  first.toggleGrant(true, tool);
  first.toggleGrant(true, tool);
  first.toggleGrant(false, model);
  expect(first.selectedGrants()).toEqual([tool]);
  expect(first.selectedPayer()).toBe('support');
  expect(first.name()).toBe('Proposals');
  expect(next.name()).toBe('');
  expect(next.selectedGrants()).toEqual([]);
  expect(next.selectedPayer()).toBe('');
}

async function cancelLateChoices() {
  const reply = deferredReply();
  const request = vi.fn<typeof fetch>().mockReturnValue(reply.promise);
  vi.stubGlobal('fetch', request);
  const store = makeStore();
  const loading = store.load();
  expect(request).toHaveBeenCalledTimes(4);
  store.close();
  for (const call of request.mock.calls) {
    expect(call[1]?.signal?.aborted).toBe(true);
  }
  reply.release(new Response(null, { status: 401 }));
  await loading;
  expect(store.group()).toBeUndefined();
  expect(store.assistants()).toEqual([]);
  expect(store.accessChanged()).toBe(false);
}

it('publishes read-only group, draft and status signals', readonlySignals);
it('keeps grants distinct by resource type and private to a visit', separateDrafts);
it('cancels the four choice requests when the administrator leaves', cancelLateChoices);
