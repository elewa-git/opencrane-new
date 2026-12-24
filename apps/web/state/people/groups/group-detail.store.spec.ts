import { isSignal, signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { groupRowSchema } from '@opencrane/protocol-people-groups';
import { GroupDetailStore } from './group-detail.store';
import { GroupSearchStore } from './group-search.store';

function restore() {
  vi.unstubAllGlobals();
  vi.useRealTimers();
}
afterEach(restore);

function readOnlyFields() {
  const store = new GroupDetailStore(signal('sales'), vi.fn(), vi.fn());
  const search = new GroupSearchStore(vi.fn());
  const fields = [
    store.group, store.state, store.actionState, store.statusKind, store.statusMessage,
    store.detail, store.reviewOpen, store.reviewMember, store.addOpen, store.pendingChange,
    store.membersUnavailable, store.changeReference, store.pollInFlight, store.postInFlight,
    store.retryAfterNotFound, store.changesBlocked, store.heading, store.reviewTitle,
    store.reviewGrants, search.query, search.rows, search.next, search.state, search.resultsVisible,
  ];
  for (const field of fields) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

async function clearReview() {
  const member = { memberId: 'alex', displayName: 'Alex', membershipSource: 'local' };
  const group = groupRowSchema.parse({
    groupId: 'sales', name: 'Sales', membershipSource: 'local', position: 1,
    payingGroupId: 'sales', members: [member],
    access: { source: 'group_membership', conversationAccess: false,
      personalMemoryAccess: false, grants: [] },
  });
  const fetcher = vi.fn().mockResolvedValue(Response.json({ rows: [group] }));
  vi.stubGlobal('fetch', fetcher);
  const store = new GroupDetailStore(signal('sales'), vi.fn(), vi.fn());
  await store.load();
  const person = group.members[0];
  if (!person) throw new Error('Expected a member to review');
  expect(store.openReview(person)).toBe(true);
  expect(store.reviewTitle()).toBe('Remove Alex from Sales?');
  store.clearForAccessChange(403);
  expect(store.reviewOpen()).toBe(false);
  expect(store.reviewMember()).toBeUndefined();
  expect(store.group()).toBeUndefined();
  await store.confirmRemoval();
  expect(fetcher).toHaveBeenCalledOnce();
}

async function cancelSearch() {
  vi.useFakeTimers();
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const store = new GroupSearchStore(vi.fn());
  store.change('al');
  store.close();
  await vi.advanceTimersByTimeAsync(250);
  expect(fetcher).not.toHaveBeenCalled();
}

it('exposes read-only group and search signals', readOnlyFields);
it('discards an open review on access loss', clearReview);
it('cancels a queued search when the panel closes', cancelSearch);
