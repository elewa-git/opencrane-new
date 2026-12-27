import { afterEach, assert, it, vi } from 'vitest';
import { childReviewInputSchema } from '@opencrane/protocol-conversations-children';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { deferredReply } from '../../../../test/support/deferred-reply';
import { ChildReviewStore } from './child-review.store';

const wire = {
  group: 'group',
  posted: 'message.posted',
  team: 'team',
  ready: 'ready',
  failed: 'failed',
} as const;
const pendingKey = 'opencrane-child-request';
const conversation = {
  conversationId: 'parent', mode: wire.group, participantIds: ['me', 'other'],
  createdBy: 'me', createdAt: '2026-10-14T00:00:00Z',
} satisfies ChatConversation;
const source = {
  id: 'source', position: 1, type: wire.posted, time: conversation.createdAt,
  data: { authorId: 'me' },
} satisfies ChatRow;
const assistant = {
  assistantId: 'assistant', kind: wire.team, ownerId: 'group', status: wire.ready,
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
  const row = { assistantId: 'assistant', kind: wire.team, status: wire.ready, canStartSession: true };
  request.mockResolvedValueOnce(Response.json({ rows: [row] }));
  await review.loadForConversation(conversation);
  assert.strictEqual(review.assistantState(), 'failed');
  assert.deepEqual(review.assistants(), []);
  assert.strictEqual(review.canOpen(source, conversation, 'me'), false);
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
  assert.strictEqual(request.mock.calls[0]?.[1]?.signal?.aborted, true);
  held.release(new Response(null, { status: 403 }));
  await first;
  assert.lengthOf(denied.mock.calls, 0);
  assert.strictEqual(review.selectedAssistant(), 'assistant');
  assert.strictEqual(review.canOpen(source, conversation, 'me'), true);
  assert.strictEqual(review.canOpen(source, conversation, 'other'), false);
}
it('ignores a refusal from a replaced group lookup', _ignoresOldDenial);

async function _rejectsInvalidStatus()
{
  sessionStorage.setItem(pendingKey, JSON.stringify(saved));
  const { request, review } = _fixture();
  request.mockResolvedValueOnce(Response.json({ state: wire.failed, requestId: 'request' }));
  await review.checkStatus('parent');
  assert.deepEqual(review.pending(), saved);
  assert.strictEqual(review.notice(), 'Status unavailable. Try again.');
  assert.lengthOf(request.mock.calls, 1);
  assert.strictEqual(request.mock.calls[0]?.[0], '/api/conversations/parent/children/request');
  assert.isUndefined(request.mock.calls[0]?.[1]?.method);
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
  assert.isUndefined(review.review());
  assert.strictEqual(review.notice(), 'Review unavailable. Try again.');
  await review.start(conversation, 'me');
  assert.lengthOf(request.mock.calls, 2);
}
it('withholds confirmation when a review exceeds the allowance limit', _rejectsExcessAllowance);

async function _hidesPartialPayer()
{
  const { review, request } = await _checksReview(740);
  assert.strictEqual(review.review()?.allowanceBoundCents, 740);
  assert.lengthOf(request.mock.calls, 3);
  assert.strictEqual(review.payingGroupName(), '');
}
it('keeps the neutral payer label for an incomplete group reply', _hidesPartialPayer);

async function _deniesBeforeReading()
{
  const { review, request, denied } = _fixture();
  const refusal = new Response('private', { status: 403 });
  request.mockResolvedValueOnce(refusal);
  await review.loadForConversation(conversation);
  assert.lengthOf(denied.mock.calls, 1);
  assert.strictEqual(refusal.bodyUsed, false);
}
it('reports current access loss without reading the response body', _deniesBeforeReading);

async function _keepsFocusInHost()
{
  const { review, rememberOpener, clearOpener } = await _checksReview(740);
  assert.lengthOf(rememberOpener.mock.calls, 1);
  assert.lengthOf(clearOpener.mock.calls, 0);
  assert.deepEqual(review.source(), source);
  review.close();
  assert.lengthOf(clearOpener.mock.calls, 1);
  assert.isUndefined(review.source());
  review.clearAccess();
  assert.lengthOf(clearOpener.mock.calls, 2);
}
it('leaves the opener with the host until the review closes or access ends', _keepsFocusInHost);

async function _changesAssistant()
{
  const { review, request } = await _checksReview(740);
  const held = deferredReply();
  request.mockReturnValueOnce(held.promise);
  const next = review.selectAssistant('another', conversation);
  assert.strictEqual(review.selectedAssistant(), 'another');
  assert.isUndefined(review.review());
  assert.strictEqual(review.busy(), true);
  const body = request.mock.calls[3]?.[1]?.body;
  if (typeof body !== 'string')
    throw new Error('Missing second review');
  const command = childReviewInputSchema.parse(JSON.parse(body));
  assert.strictEqual(command.assistantId, 'another');
  assert.strictEqual(command.sourceMessageId, 'source');
  review.close();
  held.release(Response.json({
    ...command, payingGroupId: 'payer', review: 'late', expiresAt: Date.now() + 600_000,
  }));
  await next;
  assert.isUndefined(review.review());
  assert.isUndefined(review.source());
}
it('changes assistant and checks the same message without accepting a late review', _changesAssistant);

function _readOnlyReview()
{
  const { review } = _fixture();
  assert.notProperty(review.selectedAssistant, 'set');
  assert.notProperty(review.review, 'set');
  assert.notProperty(review.assistants, 'set');
  assert.notProperty(review.pending, 'set');
  assert.notProperty(review.source, 'set');
  assert.notProperty(review.audience, 'set');
  assert.notProperty(review.payingGroupName, 'set');
  assert.notProperty(review.assistantState, 'set');
  assert.notProperty(review.busy, 'set');
  assert.notProperty(review.notice, 'set');
}
it('exposes only checked selections and review progress to the template', _readOnlyReview);
