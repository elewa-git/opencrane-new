import { afterEach, expect, it, vi } from 'vitest';
import { RecipientPickerStore } from './recipient-picker.store';
import { ReadState } from '../../read-state.types';
import type { RecipientSelection } from './recipient-picker.types';

const group = { groupId: 'sales/ops', name: 'Sales' };
const person = { memberId: 'alex', displayName: null };
const snapshot = { ...group, position: 17, members: [person] };

function cleanUp()
{
  vi.unstubAllGlobals();
}

afterEach(cleanUp);

function picker()
{
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  const current = vi.fn<(groupId: string) => boolean>();
  current.mockReturnValue(true);
  const selected = vi.fn<(selection: RecipientSelection) => void>();
  const store = new RecipientPickerStore(current, selected);
  return { store, request, selected, current };
}

async function checksCursor()
{
  const { store, request } = picker();
  request.mockResolvedValueOnce(Response.json({ rows: [group], next: 'also/there' }));
  request.mockResolvedValueOnce(Response.json({ rows: [], next: null }));
  await store.loadGroups();
  const next = store.loadMoreGroups();
  expect(store.loadingMoreGroups()).toBe(true);
  await store.loadMoreGroups();
  await next;
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0]?.[0]).toBe('/api/chat/groups?limit=50');
  expect(request.mock.calls[1]?.[0]).toBe('/api/chat/groups?limit=50&after=also%2Fthere');
  expect(store.groups()).toEqual([group]);
  expect(store.nextGroupPage()).toBeNull();
  expect(store.loadingMoreGroups()).toBe(false);
}

it('uses the exact cursor and reads the next page only once', checksCursor);

async function rejectsMalformedGroup()
{
  const { store, request, selected } = picker();
  request.mockResolvedValueOnce(Response.json({ rows: [group], next: 2 }));
  await store.loadGroups();
  expect(store.groups()).toEqual([]);
  expect(store.selectionError()).toContain('People can still be selected');
  store.select(person);
  request.mockResolvedValueOnce(Response.json({ ...snapshot, position: -1 }));
  await store.selectGroup(group);
  expect(request.mock.calls[1]?.[0]).toBe('/api/chat/groups/sales%2Fops');
  expect(store.snapshot()).toBeUndefined();
  expect(store.selectionError()).toContain('The group changed');
  expect(store.people()).toEqual([person]);
  expect(selected).toHaveBeenCalledTimes(1);
}

it('keeps individual selection available after malformed replies', rejectsMalformedGroup);

async function leavesDuringRead()
{
  const { store, request, selected, current } = picker();
  const response = Response.json(snapshot);
  request.mockResolvedValueOnce(response);
  current.mockReturnValueOnce(true);
  current.mockReturnValueOnce(false);
  await store.selectGroup(group);
  expect(response.bodyUsed).toBe(true);
  expect(current).toHaveBeenCalledTimes(2);
  expect(current).toHaveBeenLastCalledWith(group.groupId);
  expect(store.people()).toEqual([]);
  expect(store.snapshot()).toBeUndefined();
  expect(selected).not.toHaveBeenCalled();
}

it('checks the chosen group again after reading the membership', leavesDuringRead);

async function dropsClosedPickerReplies()
{
  const { store, request, selected } = picker();
  const groups = Response.json({ rows: [group], next: null });
  const membership = Response.json(snapshot);
  request.mockResolvedValueOnce(groups);
  request.mockResolvedValueOnce(membership);
  const loading = store.loadGroups();
  const selecting = store.selectGroup(group);
  store.close();
  await loading;
  await selecting;
  for (const [, options] of request.mock.calls)
    expect(options?.signal?.aborted).toBe(true);
  expect(groups.bodyUsed).toBe(false);
  expect(membership.bodyUsed).toBe(false);
  expect(store.groups()).toEqual([]);
  expect(store.snapshot()).toBeUndefined();
  expect(store.selectionError()).toBe('');
  expect(selected).not.toHaveBeenCalled();
}

it('cancels group and membership reads when the picker closes', dropsClosedPickerReplies);

function keepsSearchStates()
{
  expect(ReadState).toEqual({
    Idle: 'idle', Loading: 'loading', Ready: 'ready', Failed: 'failed',
  });
}

it('keeps the four search states shared by direct chat and the picker', keepsSearchStates);
