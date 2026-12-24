import { afterEach, expect, it, vi } from 'vitest';
import {
  childReviewInputSchema, type ChatConversation, type ChatRow,
} from '@opencrane/protocol';
import { deferredReply } from '../../../../test/support/deferred-reply';
import { ChildReviewStore } from './child-review.store';

const pendingKey = 'opencrane-child-request';
const conversation = {
  conversationId: 'parent', mode: 'group', participantIds: ['me', 'other'],
  createdBy: 'me', createdAt: '2026-10-14T00:00:00Z',
} satisfies ChatConversation;
const source = {
  id: 'source', position: 1, type: 'message.posted', time: conversation.createdAt,
  data: { authorId: 'me' },
} satisfies ChatRow;
const assistant = {
  assistantId: 'assistant', kind: 'team', ownerId: 'group', status: 'ready',
  canStartSession: true, computerId: 'computer', generation: 1, busy: false,
  changedAt: '2026-10-14T00:00:00Z',
};
const saved = {
  memberId: 'me', conversationId: 'parent', sourceMessageId: 'source', requestId: 'request',
};

function _restore()
{
  sessionStorage.clear();
  vi.unstubAllGlobals();
}
afterEach(_restore);

function _fixture()
{
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  const denied = vi.fn<() => void>();
  const clearOpener = vi.fn<() => void>();
  const rememberOpener = vi.fn<() => void>();
  const review = new ChildReviewStore(denied, clearOpener);
  return { request, review, denied, rememberOpener, clearOpener };
}

async function _rejectsPartialAssistant()
{
  const { request, review } = _fixture();
  const row = { assistantId: 'assistant', kind: 'team', status: 'ready', canStartSession: true };
  request.mockResolvedValueOnce(Response.json({ rows: [row] }));
  await review.loadForConversation(conversation);
  expect(review.assistantState()).toBe('failed');
  expect(review.assistants()).toEqual([]);
  expect(review.canOpen(source, conversation, 'me')).toBe(false);
}
it('refuses a partial assistant row even if it claims that a session can start', _rejectsPartialAssistant);

async function _ignoresOldDenial()
{
  const { request, review, denied } = _fixture();
  const held = deferredReply();
  request.mockReturnValueOnce(held.promise);
  const first = review.loadAssistants('old');
  request.mockResolvedValueOnce(Response.json({ rows: [assistant] }));
  await review.loadForConversation(conversation);
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  held.release(new Response(null, { status: 403 }));
  await first;
  expect(denied).not.toHaveBeenCalled();
  expect(review.selectedAssistant()).toBe('assistant');
  expect(review.canOpen(source, conversation, 'me')).toBe(true);
  expect(review.canOpen(source, conversation, 'other')).toBe(false);
}
it('ignores a refusal from a replaced group lookup', _ignoresOldDenial);

async function _rejectsInvalidStatus()
{
  sessionStorage.setItem(pendingKey, JSON.stringify(saved));
  const { request, review } = _fixture();
  request.mockResolvedValueOnce(Response.json({ state: 'failed', requestId: 'request' }));
  await review.checkStatus('parent');
  expect(review.pending()).toEqual(saved);
  expect(review.notice()).toBe('Status unavailable. Try again.');
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0]).toBe('/api/conversations/parent/children/request');
  expect(request.mock.calls[0]?.[1]?.method).toBeUndefined();
}
it('keeps a pending request when a failure receipt lacks details', _rejectsInvalidStatus);

async function _checksReview(allowanceBoundCents: number)
{
  const test = _fixture();
  test.request.mockResolvedValueOnce(Response.json({ rows: [assistant] }));
  await test.review.loadForConversation(conversation);

  function _signedReply(_input: RequestInfo | URL, options?: RequestInit)
  {
    if (typeof options?.body !== 'string')
      throw new Error('Missing child review');
    const body = childReviewInputSchema.parse(JSON.parse(options.body));
    const reply = {
      ...body, allowanceBoundCents, payingGroupId: 'payer',
      review: 'signed', expiresAt: Date.now() + 600_000,
    };
    return Promise.resolve(Response.json(reply));
  }

  test.request.mockImplementationOnce(_signedReply);
  const groupReply = new Response();
  const groupBody = Promise.resolve({ groupId: 'payer', name: 'Private name' });
  function _partialGroup()
  {
    return groupBody;
  }

  groupReply.json = _partialGroup;
  test.request.mockResolvedValueOnce(groupReply);
  await test.review.open(source, conversation, [source], test.rememberOpener);
  await groupBody;
  return test;
}

async function _rejectsExcessAllowance()
{
  const { review, request } = await _checksReview(1001);
  expect(review.review()).toBeUndefined();
  expect(review.notice()).toBe('Review unavailable. Try again.');
  await review.start(conversation, 'me');
  expect(request).toHaveBeenCalledTimes(2);
}
it('withholds confirmation when a review exceeds the allowance limit', _rejectsExcessAllowance);

async function _hidesPartialPayer()
{
  const { review, request } = await _checksReview(740);
  expect(review.review()?.allowanceBoundCents).toBe(740);
  expect(request).toHaveBeenCalledTimes(3);
  expect(review.payingGroupName()).toBe('');
}
it('keeps the neutral payer label for an incomplete group reply', _hidesPartialPayer);

async function _deniesBeforeReading()
{
  const { review, request, denied } = _fixture();
  const refusal = new Response('private', { status: 403 });
  request.mockResolvedValueOnce(refusal);
  await review.loadForConversation(conversation);
  expect(denied).toHaveBeenCalledOnce();
  expect(refusal.bodyUsed).toBe(false);
}
it('reports current access loss without reading the response body', _deniesBeforeReading);

async function _keepsFocusInHost()
{
  const { review, rememberOpener, clearOpener } = await _checksReview(740);
  expect(rememberOpener).toHaveBeenCalledOnce();
  expect(clearOpener).not.toHaveBeenCalled();
  expect(review.source()).toEqual(source);
  review.close();
  expect(clearOpener).toHaveBeenCalledOnce();
  expect(review.source()).toBeUndefined();
  review.clearAccess();
  expect(clearOpener).toHaveBeenCalledTimes(2);
}
it('leaves the opener with the host until the review closes or access ends', _keepsFocusInHost);

async function _changesAssistant()
{
  const { review, request } = await _checksReview(740);
  const held = deferredReply();
  request.mockReturnValueOnce(held.promise);
  const next = review.selectAssistant('another', conversation);
  expect(review.selectedAssistant()).toBe('another');
  expect(review.review()).toBeUndefined();
  expect(review.busy()).toBe(true);
  const body = request.mock.calls[3]?.[1]?.body;
  if (typeof body !== 'string')
    throw new Error('Missing second review');
  const command = childReviewInputSchema.parse(JSON.parse(body));
  expect(command.assistantId).toBe('another');
  expect(command.sourceMessageId).toBe('source');
  review.close();
  held.release(Response.json({
    ...command, payingGroupId: 'payer', review: 'late', expiresAt: Date.now() + 600_000,
  }));
  await next;
  expect(review.review()).toBeUndefined();
  expect(review.source()).toBeUndefined();
}
it('changes assistant and checks the same message without accepting a late review', _changesAssistant);

function _readOnlyReview()
{
  const { review } = _fixture();
  expect(review.selectedAssistant).not.toHaveProperty('set');
  expect(review.review).not.toHaveProperty('set');
  expect(review.assistants).not.toHaveProperty('set');
  expect(review.pending).not.toHaveProperty('set');
  expect(review.source).not.toHaveProperty('set');
  expect(review.audience).not.toHaveProperty('set');
  expect(review.payingGroupName).not.toHaveProperty('set');
  expect(review.assistantState).not.toHaveProperty('set');
  expect(review.busy).not.toHaveProperty('set');
  expect(review.notice).not.toHaveProperty('set');
}
it('exposes only checked selections and review progress to the template', _readOnlyReview);
