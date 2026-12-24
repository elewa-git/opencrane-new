import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { appendedChatResponse } from '../../../test/support/workspace-message';
import { failedChatChangeResponse, savedChatChangeResponse } from '../../../test/support/conversation-change';
import type { CloseConversation } from '../direct/requests/chat-api.types';
import type { ChatConversation } from '@opencrane/protocol';
import { signal } from '@angular/core';
import { CloseDialogStore, CloseReviewStore, closedByName } from './close-review.store';

const chat = {
  conversationId: 'parent', mode: 'group', participantIds: ['me', 'other'],
  createdBy: 'me', createdAt: '2026-10-14T00:00:00Z', canClose: true,
  status: 'open', title: 'A long group title',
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

function fixture()
{
  let post = appendedChatResponse(4);
  let status = savedChatChangeResponse({ status: 'appended', conversationId: 'parent',
    commandId: 'close-id', type: 'conversation.closed', sequence: 4,
    projection: { content: 'applying', iam: 'current' } });
  const requests: { method: string; url: string; body: CloseConversation | undefined }[] = [];
  function fetcher(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const url = requestUrl(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string'
      ? closeCommand.parse(JSON.parse(init.body)) : undefined;
    requests.push({ method, url, body });
    return Promise.resolve(method === 'POST' ? post : status);
  }
  const refresh = vi.fn(reload);
  const denied = vi.fn<() => void>();
  const review = new CloseReviewStore(refresh, denied, fetcher);
  return { review, requests, refresh, denied,
    setPost(value: Response) { post = value; },
    setStatus(value: Response) { status = value; } };
}

afterEach(() => sessionStorage.clear());

it('hides close unless the server row permits it and never sends on cancel', () => {
  const test = fixture();
  expect(test.review.open({ ...chat, canClose: false })).toBe(false);
  expect(test.review.open({ ...chat, status: 'closed' })).toBe(false);
  expect(test.review.open(chat)).toBe(true);
  test.review.cancel();
  expect(test.requests).toHaveLength(0);
});

it('sends one close and checks the original id after a lost acknowledgement', async () => {
  const test = fixture();
  test.setPost(failedChatChangeResponse(503));
  test.review.open(chat);
  await Promise.all([test.review.confirm(), test.review.confirm()]);
  expect(test.requests.filter(request => request.method === 'POST')).toHaveLength(1);
  const body = closeCommand.parse(test.requests[0]?.body);
  expect(body.id.length).toBeGreaterThan(0);
  expect(test.review.pendingId()).toBe(body.id);
  test.setStatus(savedChatChangeResponse({ status: 'appended', conversationId: 'parent',
    commandId: body.id, type: 'conversation.closed', sequence: 4,
    projection: { content: 'applying', iam: 'current' } }));
  await test.review.checkStatus();
  expect(test.requests.at(-1)?.url).toContain(`/changes/${body.id}`);
  expect(test.requests.filter(request => request.method === 'POST')).toHaveLength(1);
});

it('refreshes authoritative facts on conflict and clears pending on denial', async () => {
  const test = fixture();
  test.setPost(failedChatChangeResponse(409));
  test.review.open(chat);
  await test.review.confirm();
  expect(test.refresh).toHaveBeenCalledOnce();
  test.setPost(failedChatChangeResponse(403));
  test.review.open(chat);
  await test.review.confirm();
  expect(test.denied).toHaveBeenCalledOnce();
  expect(test.review.pendingId()).toBe('');
});

it('does not infer that closing a parent closes its child', () => {
  const test = fixture();
  const child = { ...chat, conversationId: 'child', mode: 'agent_session' as const,
    assistantId: 'assistant', status: 'open' as const };
  const parentClose = [{ id: 'close-parent', position: 4,
    type: 'conversation.closed', time: '2026-10-14T10:00:00Z',
    data: { closedBy: 'me', conversationId: 'parent' } }];
  const childClose = [{ id: 'close-child', position: 5,
    type: 'conversation.closed', time: '2026-10-14T11:00:00Z',
    data: { closedBy: 'me', conversationId: 'child' } }];
  expect(test.review.isClosed(chat, parentClose)).toBe(true);
  expect(test.review.isClosed(child, parentClose)).toBe(false);
  expect(test.review.isClosed(child, childClose)).toBe(true);
  expect(test.review.isClosed(chat, childClose)).toBe(false);
});

it('shows a known closer by name and ignores an old reply after access loss', async () => {
  expect(closedByName('other', 'me', [{ memberId: 'other', displayName: 'Grace' }]))
    .toBe('Grace');
  expect(closedByName('missing-member', 'me', [])).toBe('a participant');
  expect(closedByName('other', 'me', [{ memberId: 'other', displayName: null }]))
    .toBe('a participant');
  let finish!: (response: Response) => void;
  function saveFinish(resolve: (response: Response) => void): void { finish = resolve; }
  const held = new Promise<Response>(saveFinish);
  function heldFetch(): Promise<Response> { return held; }
  const denied = vi.fn<() => void>();
  const review = new CloseReviewStore(reload, denied, heldFetch);
  review.open(chat);
  const closing = review.confirm();
  review.clear();
  finish(appendedChatResponse(4));
  await closing;
  expect(review.pendingId()).toBe('');
  expect(review.isClosed(chat, [])).toBe(false);
  expect(denied).not.toHaveBeenCalled();
});

it.each([
  '{',
  'null',
  '{"conversationId":3,"body":{"id":"close-1"}}',
  '{"conversationId":"parent","body":{"id":7}}',
  '{"conversationId":"parent","body":null}',
])('ignores an unreadable pending close without checking or posting it', async saved => {
  sessionStorage.setItem('opencrane-pending-close', saved);
  const test = fixture();
  expect(test.review.pendingId()).toBe('');
  expect(test.review.mayOpen(chat)).toBe(true);
  await test.review.checkStatus();
  expect(test.requests).toHaveLength(0);
});

it('checks a restored close once and ignores a receipt for a different command', async () => {
  const pending = {
    conversationId: 'parent', body: { id: 'saved-close', extra: 'unused' }, title: 'unused',
  };
  sessionStorage.setItem('opencrane-pending-close', JSON.stringify(pending));
  const test = fixture();
  expect(test.review.pendingId()).toBe('saved-close');
  expect(test.review.open(chat)).toBe(false);
  await test.review.confirm();
  await test.review.checkStatus();
  expect(test.requests).toHaveLength(1);
  expect(test.requests[0]?.method).toBe('GET');
  expect(test.requests[0]?.url).toContain('/parent/changes/saved-close');
  expect(test.review.pendingId()).toBe('saved-close');
  expect(test.refresh).not.toHaveBeenCalled();
  expect(test.review.isClosed(chat, [])).toBe(false);
});

it('only lets the review change its notice and progress', () => {
  const { review } = fixture();
  expect(review.notice).not.toHaveProperty('set');
  expect(review.sending).not.toHaveProperty('set');
  expect(review.checking).not.toHaveProperty('set');
});

it('opens only for an allowed row and closes on cancellation or a confirmed request', async () => {
  const test = fixture();
  const closed = signal(true);
  const row = signal<ChatConversation | undefined>(chat);
  const dialog = new CloseDialogStore(signal(test.review), row, closed);
  dialog.open();
  expect(dialog.opened()).toBe(false);
  closed.set(false);
  row.set({ ...chat, canClose: false });
  dialog.open();
  expect(dialog.opened()).toBe(false);
  row.set(chat);
  dialog.open();
  expect(dialog.opened()).toBe(true);
  dialog.cancel();
  expect(dialog.opened()).toBe(false);
  await dialog.confirm();
  expect(test.requests).toHaveLength(0);
  dialog.open();
  await dialog.confirm();
  expect(dialog.opened()).toBe(false);
  expect(test.requests).toHaveLength(1);
  expect(test.refresh).toHaveBeenCalledOnce();
});

it('keeps an uncertain request when a member dismisses the review', async () => {
  const test = fixture();
  test.setPost(failedChatChangeResponse(503));
  const review = signal(test.review);
  const row = signal(chat);
  const closed = signal(false);
  const dialog = new CloseDialogStore(review, row, closed);
  dialog.open();
  await dialog.confirm();
  expect(dialog.opened()).toBe(true);
  const pending = test.review.pendingId();
  expect(pending).not.toBe('');
  const second = new CloseDialogStore(review, row, closed);
  expect(second.opened()).toBe(false);
  dialog.cancel();
  expect(dialog.opened()).toBe(false);
  expect(test.review.pendingId()).toBe(pending);
  second.open();
  expect(second.opened()).toBe(false);
  expect(test.requests).toHaveLength(1);
});
