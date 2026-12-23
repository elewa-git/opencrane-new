import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';

import { BrowserSession } from '../../../state/identity/browser-session';
import { deferredReply } from '../../../test/support/deferred-reply';
import { root, settle, waitForText } from '../../../test/support/direct-chat-controls';
import { DirectChat } from './direct-chat';

const current = { memberId: 'active', displayName: 'Current member', assistantId: null };
const previous = { memberId: 'previous', displayName: 'Previous member', assistantId: null };
const colleague = { memberId: 'colleague', displayName: 'Known colleague' };

/** Return one usable directory without issuing a request outside the fixture. */
function _directory(input: RequestInfo | URL): Promise<Response>
{
  if (typeof input !== 'string')
    throw new Error('Expected a path');
  if (input === '/api/chat')
    return Promise.resolve(Response.json(current));
  if (input.startsWith('/api/chat/colleagues?'))
    return Promise.resolve(Response.json({ rows: [colleague], next: null }));
  if (input.startsWith('/api/chat/groups?'))
    return Promise.resolve(Response.json({ rows: [], next: null }));
  if (input === '/api/conversations')
    return Promise.resolve(Response.json({ rows: [], nextCursor: null }));
  throw new Error('Unexpected conversation request');
}

function _open()
{
  const visit = TestBed.createComponent(DirectChat);
  visit.detectChanges();
  return visit;
}

/** Hold the initial identity read past a change of page or signed-in member. */
function _pendingVisit()
{
  history.replaceState({}, '', '/workspace/direct');
  const request = vi.fn<typeof fetch>(_directory);
  const held = deferredReply();
  request.mockReturnValueOnce(held.promise);
  vi.stubGlobal('fetch', request);
  TestBed.configureTestingModule({ imports: [DirectChat] });
  const first = _open();
  expect(request.mock.calls[0]?.[0]).toBe('/api/chat');
  return { first, request, held };
}

function _restore()
{
  TestBed.resetTestingModule();
  vi.unstubAllGlobals();
}
afterEach(_restore);

async function _leavesPage()
{
  const { first, request, held } = _pendingVisit();
  const signal = request.mock.calls[0]?.[1]?.signal;
  first.destroy();
  expect(signal?.aborted).toBe(true);
  const second = _open();
  await waitForText(second, colleague.displayName);
  await settle(second);
  const reads = request.mock.calls.length;
  held.release(Response.json(previous));
  await settle(second);
  expect(request).toHaveBeenCalledTimes(reads);
  expect(root(second).textContent).toContain(colleague.displayName);
  expect(root(second).textContent).not.toContain(previous.displayName);
}
it('keeps a late identity reply from reading colleagues after leaving the page', _leavesPage);

async function _endsSession()
{
  const { first, request, held } = _pendingVisit();
  const session = TestBed.inject(BrowserSession);
  session.signOut();
  await waitForText(first, 'You no longer have access');
  const reads = request.mock.calls.length;
  held.release(Response.json(previous));
  await settle(first);
  expect(request).toHaveBeenCalledTimes(reads);
  expect(root(first).textContent).toContain('You no longer have access');
  expect(root(first).textContent).not.toContain(previous.displayName);
  expect(root(first).querySelector('textarea')).toBeNull();
}
it('clears access before a pending identity reply can restore a signed-out chat', _endsSession);

function _readOnlyView()
{
  const { first } = _pendingVisit();
  const page = first.componentInstance['page'];
  const displayed = [
    page.pageState, page.refreshing, page.historyState, page.listState, page.navigationOpen,
    page.colleagueQuery, page.selectedConversationId, page.messages, page.statusText, page.pageError,
    page.list.conversations, page.list.listHasMore,
  ];
  for (const field of displayed)
  {
    expect(field).toBeTypeOf('function');
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}
it('gives the direct chat view read-only page and conversation list signals', _readOnlyView);
