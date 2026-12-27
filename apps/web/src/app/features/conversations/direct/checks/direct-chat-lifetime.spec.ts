import { TestBed } from '@angular/core/testing';
import { assert, afterEach, it, vi } from 'vitest';
import { computerStateSchema } from '@opencrane/protocol-chat-feed';
import { ChatEndpoint } from '../../../../../../test/support/conversations/chat-endpoints';
import { ConversationMode } from '../../../../../../state/conversations/list/conversation-list.types';

import { SOCKET_FACTORY } from '../../../../../../state/connection/socket-factory';
import { BrowserSessionStore } from '../../../../../../state/identity/browser-session.store';
import { idleAccountSocket } from '../../../../../../test/support/shell/account-fixture';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { fixtureElement as root } from '../../../../../../test/support/fixture-element';
import {
  findControl, settle, waitForText,
} from '../../../../../../test/support/conversations/direct/direct-chat-controls';
import { DirectChatComponent } from '../direct-chat.component';

const current = { memberId: 'active', displayName: 'Current member', assistantId: null };
const previous = { memberId: 'previous', displayName: 'Previous member', assistantId: null };
const colleague = { memberId: 'colleague', displayName: 'Known colleague' };

/** Return one usable directory without issuing a request outside the fixture. */
function _directory(input: RequestInfo | URL): Promise<Response>
{
  if (typeof input !== 'string')
    throw new Error('Expected a path');
  if (input === ChatEndpoint.Context)
    return Promise.resolve(Response.json(current));
  if (input.startsWith(`${ChatEndpoint.Colleagues}?`))
    return Promise.resolve(Response.json({ rows: [colleague], next: null }));
  if (input.startsWith(`${ChatEndpoint.Groups}?`))
    return Promise.resolve(Response.json({ rows: [], next: null }));
  if (input === ChatEndpoint.Conversations)
    return Promise.resolve(Response.json({ rows: [], nextCursor: null }));
  throw new Error('Unexpected conversation request');
}

function _open()
{
  const visit = TestBed.createComponent(DirectChatComponent);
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
  TestBed.configureTestingModule({ imports: [DirectChatComponent] });
  const first = _open();
  assert.strictEqual(request.mock.calls[0]?.[0], '/api/chat');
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
  assert.strictEqual(signal?.aborted, true);
  const second = _open();
  await waitForText(second, colleague.displayName);
  await settle(second);
  const reads = request.mock.calls.length;
  held.release(Response.json(previous));
  await settle(second);
  assert.lengthOf(request.mock.calls, reads);
  assert.include(root(second).textContent, colleague.displayName);
  assert.notInclude(root(second).textContent, previous.displayName);
}
it('keeps a late identity reply from reading colleagues after leaving the page', _leavesPage);

async function _endsSession()
{
  const { first, request, held } = _pendingVisit();
  const session = TestBed.inject(BrowserSessionStore);
  session.signOut();
  await waitForText(first, 'You no longer have access');
  const reads = request.mock.calls.length;
  held.release(Response.json(previous));
  await settle(first);
  assert.lengthOf(request.mock.calls, reads);
  assert.include(root(first).textContent, 'You no longer have access');
  assert.notInclude(root(first).textContent, previous.displayName);
  assert.isNull(findControl(first, 'textarea'));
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
    assert.strictEqual(typeof field, 'function');
    assert.notProperty(field, 'set');
    assert.notProperty(field, 'update');
  }
}
it('gives the direct chat view read-only page and conversation list signals', _readOnlyView);

const groupConversation = {
  conversationId: 'team', createdBy: current.memberId, mode: ConversationMode.Group,
  createdAt: '2026-10-06T09:00:00Z', participantIds: [current.memberId, colleague.memberId, 'third'],
};
const directConversation = {
  conversationId: 'personal', createdBy: current.memberId, mode: ConversationMode.Colleague,
  createdAt: groupConversation.createdAt, participantIds: [current.memberId, colleague.memberId],
};
const transcript = { rows: [], position: 0, generation: 1, computerState: computerStateSchema.enum.not_applicable };
const assistantsPath = '/api/assistants';
const personalHistoryPath = '/api/conversations/personal/messages?since=0';
const firstHistoryPath = '/api/conversations/team/messages?since=0';

/** Delay just the first matching request, even if the member reopens the same group. */
async function _switchableVisit(delayedPath: string)
{
  const held = deferredReply();
  const requests: string[] = [];
  let waiting = true;

  function _respond(input: RequestInfo | URL): Promise<Response>
  {
    if (typeof input !== 'string')
      throw new Error('Expected a path');
    requests.push(input);
    if (waiting && delayedPath === input)
    {
      waiting = false;
      return held.promise;
    }
    if (input === ChatEndpoint.Conversations)
      return Promise.resolve(Response.json({ rows: [groupConversation, directConversation] }));
    if (input === firstHistoryPath || input === personalHistoryPath)
      return Promise.resolve(Response.json(transcript));
    if (input === assistantsPath)
      return Promise.resolve(Response.json({ rows: [] }));
    return _directory(input);
  }

  history.replaceState({}, '', '/workspace/direct');
  vi.stubGlobal('fetch', _respond);
  const socket = { provide: SOCKET_FACTORY, useValue: idleAccountSocket };
  TestBed.configureTestingModule({ imports: [DirectChatComponent], providers: [socket] });
  const visit = _open();
  await waitForText(visit, 'Group member');
  const page = visit.componentInstance['page'];
  const opening = page.selectConversation(groupConversation.conversationId);
  await settle(visit);
  assert.include(requests, delayedPath);
  await page.selectConversation(directConversation.conversationId);
  await settle(visit);
  return { visit, page, opening, requests, held };
}

async function _abandonedHistory()
{
  const { page, opening, requests, held } = await _switchableVisit(firstHistoryPath);
  assert.notInclude(requests, assistantsPath);
  await page.selectConversation(groupConversation.conversationId);
  assert.include(requests, assistantsPath);
  const currentReads = requests.length;
  held.release(Response.json(transcript));
  await opening;
  assert.lengthOf(requests, currentReads);
}
it('does not start another assistant read from an earlier visit to the same group', _abandonedHistory);

/** Wait for any composer focus requested by this render. */
function _nextFrame(): Promise<void>
{
  function _schedule(resolve: () => void): void
  {
    function _rendered(): void
    {
      resolve();
    }
    requestAnimationFrame(_rendered);
  }
  return new Promise<void>(_schedule);
}

async function _abandonedAssistants()
{
  const { visit, page, opening, held } = await _switchableVisit(assistantsPath);
  const requestFocus = vi.spyOn(page['view'], 'focusComposer');
  await _nextFrame();
  const button = findControl<HTMLButtonElement>(visit, '.conversation-row');
  if (!button)
    throw new Error('Expected the conversation list');
  assert.isNotNull(findControl(visit, 'textarea'));
  button.focus();
  assert.strictEqual(document.activeElement, button);
  held.release(Response.json({ rows: [] }));
  await opening;
  await settle(visit);
  await _nextFrame();
  assert.lengthOf(requestFocus.mock.calls, 0);
  assert.strictEqual(document.activeElement, button);
}
it('keeps keyboard focus when an earlier group assistant reply arrives', _abandonedAssistants);
