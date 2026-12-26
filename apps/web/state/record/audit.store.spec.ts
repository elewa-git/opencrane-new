import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { auditRowSchema } from '@opencrane/protocol-record-history';
import { deferredReply } from '../../test/support/deferred-reply';
import { AuditStore } from './audit.store';

const row = auditRowSchema.parse({
  id: 'decision', decision: 'allow', outcome: 'unknown',
  records: [{
    eventId: 'decision', type: 'decision.recorded', position: 8,
    source: 'decision', status: 'allow',
  }],
});

/** Keep intercepted requests within the visit being tested. */
function _restore()
{
  vi.unstubAllGlobals();
}
afterEach(_restore);

/** Record changes to navigation and selection without rendering the dialog. */
function _visit(conversation?: string)
{
  const controls = {
    conversationId: signal(conversation),
    accessLost: vi.fn<() => void>(),
    closed: vi.fn<(restore: boolean) => void>(),
  };
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  const store = new AuditStore(controls);
  return { controls, request, store };
}

/** A refusal takes priority over a later page of previously permitted evidence. */
async function _loseAccess()
{
  const { controls, request, store } = _visit();
  const pending = deferredReply();
  request.mockResolvedValueOnce(Response.json({ rows: [row], nextBefore: 7 }));
  request.mockReturnValueOnce(pending.promise);
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await store.load();
  const opened = vi.fn<() => void>();
  const reading = store.openDetail(row, opened);
  expect(opened).toHaveBeenCalledOnce();
  expect(store.detailId()).toBe(row.id);
  await store.load(7);
  expect(store.state()).toBe('access');
  expect(controls.accessLost).toHaveBeenCalledOnce();
  expect(controls.closed).toHaveBeenCalledWith(false);
  pending.release(Response.json({ id: row.id, records: row.records }));
  await reading;
  expect(store.rows()).toEqual([]);
  expect(store.detail()).toEqual([]);
  expect(store.detailId()).toBeUndefined();
  expect(store.selectedRow()).toBeUndefined();
  expect(store.nextBefore()).toBeUndefined();
  expect(store.evidenceAt()).toBeUndefined();
  await store.load();
  expect(request).toHaveBeenCalledTimes(3);
  store.close();
}

/** A conversation may refresh its own history but must never fetch organisation details. */
async function _conversation()
{
  const { request, store } = _visit('group:one');
  request.mockResolvedValueOnce(Response.json({ rows: [row] }));
  await store.load();
  expect(request.mock.calls[0]?.[0]).toBe('/api/conversations/group%3Aone/history?');
  const opened = vi.fn<() => void>();
  await store.openDetail(row, opened);
  expect(opened).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
  store.close();
}

/** An old refusal must not hide the menu after navigation has replaced the visit. */
async function _leftPage()
{
  const { controls, request, store } = _visit();
  const pending = deferredReply();
  request.mockReturnValueOnce(pending.promise);
  const reading = store.load();
  store.close();
  pending.release(new Response(null, { status: 401 }));
  await reading;
  expect(controls.accessLost).not.toHaveBeenCalled();
  expect(controls.closed).not.toHaveBeenCalled();
}

it('forgets selected evidence and ignores late success after refusal', _loseAccess);
it('reads only conversation actions when opened from a chat', _conversation);
it('cannot affect the current menu after navigating away', _leftPage);

/** Return a fresh body for each filter request so every read can consume it once. */
function _emptyList(): Promise<Response>
{
  return Promise.resolve(Response.json({ rows: [] }));
}

/** Check the wire spelling of filters and retain the requested time window after clearing. */
async function _filterParameters()
{
  const { request, store } = _visit();
  request.mockImplementation(_emptyList);
  store.selectFamily('tools');
  store.selectOutcome('unknown');
  store.selectDate(30);
  store.setReference('  chg_test  ');
  store.search();
  const address = request.mock.calls[3]?.[0];
  if (typeof address !== 'string')
    throw new Error('Expected a history address');
  const query = new URL(address, globalThis.location.origin).searchParams;
  expect(query.get('reference')).toBe('chg_test');
  expect(query.get('family')).toBe('tools');
  expect(query.get('outcome')).toBe('unknown');
  expect(query.has('from')).toBe(true);
  store.clearFilters();
  expect(store.family()).toBe('');
  expect(store.reference()).toBe('');
  expect(store.outcomeFilter()).toBe('');
  expect(store.dateRange()).toBe(30);
  await store.load();
  expect(store.state()).toBe('ready');
  store.close();
}

it('keeps the history filter names and clears only the selected filters', _filterParameters);
