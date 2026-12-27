import { assert, afterEach, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { z } from 'zod';
import { appendedChatResponse } from '../../../test/support/conversations/workspace-message';
import { failedChatChangeResponse, savedChatChangeResponse } from '../../../test/support/conversations/conversation-change';
import type { CloseConversation } from '../direct/requests/chat-api.types';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { signal } from '@angular/core';
import { CloseDialogStore, CloseReviewStore, closedByName } from './close-review.store';

const wire = {
  group: 'group',
  open: 'open',
  closed: 'closed',
  closure: 'conversation.closed',
  appended: 'appended',
  get: 'GET',
  post: 'POST',
  session: 'agent_session',
} as const;

const chat = {
  conversationId: 'parent', mode: wire.group, participantIds: ['me', 'other'],
  createdBy: 'me', createdAt: '2026-10-14T00:00:00Z', canClose: true,
  status: wire.open, title: 'A long group title',
} satisfies ChatConversation;

const closeCommand = z.strictObject({ id: z.string() });

/** Complete the same reload that both screens await after a close. */
function reload(): Promise<void>
{
  return Promise.resolve();
}

function requestUrl(input: RequestInfo | URL): string
{
  if (typeof input === 'string')
    return input;
  return input instanceof Request ? input.url : input.href;
}

type RequestRecord = { method: string; url: string; body: CloseConversation | undefined };

function fixture()
{
  let post = appendedChatResponse(4);
  let status = savedChatChangeResponse({ status: wire.appended, conversationId: 'parent',
    commandId: 'close-id', type: wire.closure, sequence: 4,
    projection: { content: 'applying', iam: 'current' } });
  const requests: RequestRecord[] = [];
  function fetcher(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const url = requestUrl(input);
    const method = init?.method ?? wire.get;
    const body = typeof init?.body === 'string'
      ? closeCommand.parse(JSON.parse(init.body)) : undefined;
    requests.push({ method, url, body });
    return Promise.resolve(method === wire.post ? post : status);
  }
  const refresh = vi.fn(reload);
  const denied = vi.fn<() => void>();
  const review = new CloseReviewStore(refresh, denied, fetcher);
  return { review, requests, refresh, denied,
    setPost(value: Response)
    {
      post = value;
    },
    setStatus(value: Response)
    {
      status = value;
    },
  };
}

function clearSession(): void
{
  sessionStorage.clear();
}
afterEach(clearSession);

function submitted(request: RequestRecord): boolean
{
  return request.method === wire.post;
}

function requiresPermission(): void
{
  const test = fixture();
  assert.strictEqual(test.review.open({ ...chat, canClose: false }), false);
  assert.strictEqual(test.review.open({ ...chat, status: wire.closed }), false);
  assert.strictEqual(test.review.open(chat), true);
  test.review.cancel();
  assert.lengthOf(test.requests, 0);
}
it('hides close unless the server row permits it and never sends on cancel',
  requiresPermission);

async function checksLostClosure(): Promise<void>
{
  const test = fixture();
  test.setPost(failedChatChangeResponse(503));
  test.review.open(chat);
  await Promise.all([test.review.confirm(), test.review.confirm()]);
  assert.lengthOf(test.requests.filter(submitted), 1);
  const body = closeCommand.parse(test.requests[0]?.body);
  assert.isAbove(body.id.length, 0);
  assert.strictEqual(test.review.pendingId(), body.id);
  test.setStatus(savedChatChangeResponse({ status: wire.appended, conversationId: 'parent',
    commandId: body.id, type: wire.closure, sequence: 4,
    projection: { content: 'applying', iam: 'current' } }));
  await test.review.checkStatus();
  assert.include(test.requests.at(-1)?.url, `/changes/${body.id}`);
  assert.lengthOf(test.requests.filter(submitted), 1);
}
it('sends one close and checks the original id after a lost acknowledgement',
  checksLostClosure);

async function reloadsConflict(): Promise<void>
{
  const test = fixture();
  test.setPost(failedChatChangeResponse(409));
  test.review.open(chat);
  await test.review.confirm();
  assert.lengthOf(test.refresh.mock.calls, 1);
  test.setPost(failedChatChangeResponse(403));
  test.review.open(chat);
  await test.review.confirm();
  assert.lengthOf(test.denied.mock.calls, 1);
  assert.strictEqual(test.review.pendingId(), '');
}
it('refreshes authoritative facts on conflict and clears pending on denial',
  reloadsConflict);

function leavesChildOpen(): void
{
  const test = fixture();
  const child = { ...chat, conversationId: 'child', mode: wire.session,
    assistantId: 'assistant', status: wire.open };
  const parentClose = [{ id: 'close-parent', position: 4,
    type: wire.closure, time: '2026-10-14T10:00:00Z',
    data: { closedBy: 'me', conversationId: 'parent' } }];
  const childClose = [{ id: 'close-child', position: 5,
    type: wire.closure, time: '2026-10-14T11:00:00Z',
    data: { closedBy: 'me', conversationId: 'child' } }];
  assert.strictEqual(test.review.isClosed(chat, parentClose), true);
  assert.strictEqual(test.review.isClosed(child, parentClose), false);
  assert.strictEqual(test.review.isClosed(child, childClose), true);
  assert.strictEqual(test.review.isClosed(chat, childClose), false);
}
it('does not infer that closing a parent closes its child',
  leavesChildOpen);

async function ignoresLateResult(): Promise<void>
{
  assert.strictEqual(closedByName('other', 'me', [{ memberId: 'other', displayName: 'Grace' }]), 'Grace');
  assert.strictEqual(closedByName('missing-member', 'me', []), 'a participant');
  assert.strictEqual(closedByName('other', 'me', [{ memberId: 'other', displayName: null }]), 'a participant');
  const held = deferredReply();
  function heldFetch(): Promise<Response>
  {
    return held.promise;
  }
  const denied = vi.fn<() => void>();
  const review = new CloseReviewStore(reload, denied, heldFetch);
  review.open(chat);
  const closing = review.confirm();
  review.clear();
  held.release(appendedChatResponse(4));
  await closing;
  assert.strictEqual(review.pendingId(), '');
  assert.strictEqual(review.isClosed(chat, []), false);
  assert.lengthOf(denied.mock.calls, 0);
}
it('shows a known closer by name and ignores an old reply after access loss',
  ignoresLateResult);

const invalidRecords = [
  '{',
  'null',
  '{"conversationId":3,"body":{"id":"close-1"}}',
  '{"conversationId":"parent","body":{"id":7}}',
  '{"conversationId":"parent","body":null}',
];

async function ignoresUnreadableReceipt(saved: string): Promise<void>
{
  sessionStorage.setItem('opencrane-pending-close', saved);
  const test = fixture();
  assert.strictEqual(test.review.pendingId(), '');
  assert.strictEqual(test.review.mayOpen(chat), true);
  await test.review.checkStatus();
  assert.lengthOf(test.requests, 0);
}
it.each(invalidRecords)('ignores an unreadable pending close without checking or posting it',
  ignoresUnreadableReceipt);

async function checksOriginalCommand(): Promise<void>
{
  const pending = {
    conversationId: 'parent', body: { id: 'saved-close', extra: 'unused' }, title: 'unused',
  };
  sessionStorage.setItem('opencrane-pending-close', JSON.stringify(pending));
  const test = fixture();
  assert.strictEqual(test.review.pendingId(), 'saved-close');
  assert.strictEqual(test.review.open(chat), false);
  await test.review.confirm();
  await test.review.checkStatus();
  assert.lengthOf(test.requests, 1);
  assert.strictEqual(test.requests[0]?.method, wire.get);
  assert.include(test.requests[0]?.url, '/parent/changes/saved-close');
  assert.strictEqual(test.review.pendingId(), 'saved-close');
  assert.lengthOf(test.refresh.mock.calls, 0);
  assert.strictEqual(test.review.isClosed(chat, []), false);
}
it('checks a restored close once and ignores a receipt for a different command',
  checksOriginalCommand);

function protectsReviewSignals(): void
{
  const { review } = fixture();
  assert.notProperty(review.notice, 'set');
  assert.notProperty(review.sending, 'set');
  assert.notProperty(review.checking, 'set');
}
it('only lets the review change its notice and progress',
  protectsReviewSignals);

async function requiresCurrentReview(): Promise<void>
{
  const test = fixture();
  const closed = signal(true);
  const row = signal<ChatConversation | undefined>(chat);
  const dialog = new CloseDialogStore(signal(test.review), row, closed);
  dialog.open();
  assert.strictEqual(dialog.opened(), false);
  closed.set(false);
  row.set({ ...chat, canClose: false });
  dialog.open();
  assert.strictEqual(dialog.opened(), false);
  row.set(chat);
  dialog.open();
  assert.strictEqual(dialog.opened(), true);
  dialog.cancel();
  assert.strictEqual(dialog.opened(), false);
  await dialog.confirm();
  assert.lengthOf(test.requests, 0);
  dialog.open();
  await dialog.confirm();
  assert.strictEqual(dialog.opened(), false);
  assert.lengthOf(test.requests, 1);
  assert.lengthOf(test.refresh.mock.calls, 1);
}
it('opens only for an allowed row and closes on cancellation or a confirmed request',
  requiresCurrentReview);

async function keepsDismissedRequest(): Promise<void>
{
  const test = fixture();
  test.setPost(failedChatChangeResponse(503));
  const review = signal(test.review);
  const row = signal(chat);
  const closed = signal(false);
  const dialog = new CloseDialogStore(review, row, closed);
  dialog.open();
  await dialog.confirm();
  assert.strictEqual(dialog.opened(), true);
  const pending = test.review.pendingId();
  assert.notStrictEqual(pending, '');
  const second = new CloseDialogStore(review, row, closed);
  assert.strictEqual(second.opened(), false);
  dialog.cancel();
  assert.strictEqual(dialog.opened(), false);
  assert.strictEqual(test.review.pendingId(), pending);
  second.open();
  assert.strictEqual(second.opened(), false);
  assert.lengthOf(test.requests, 1);
}
it('keeps an uncertain request when a member dismisses the review',
  keepsDismissedRequest);
