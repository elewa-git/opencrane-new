import { completedSteps } from '../../../test/support/onboarding/completed-survey';
import { isSignal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import { PersonaReviewStore } from './persona-review.store';

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

function readonlyReview() {
  const store = new PersonaReviewStore(vi.fn(), vi.fn());
  const fields = [
    store.state, store.detail, store.changed, store.approvalTime, store.approvedRevision,
    store.draft, store.editError, store.canSave,
  ];
  for (const field of fields) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

function independentDrafts() {
  const first = new PersonaReviewStore(vi.fn(), vi.fn());
  const second = new PersonaReviewStore(vi.fn(), vi.fn());
  first.edit('Private words');
  expect(first.draft()).toBe('Private words');
  expect(second.draft()).toBe('');
  expect(first.canSave()).toBe(false);
  first.close();
  expect(first.draft()).toBe('');
}

async function cancelRead() {
  const reply = deferredReply();
  const store = new PersonaReviewStore(vi.fn(), vi.fn());
  let request: AbortSignal | null | undefined;
  function hold(_url: string, options: RequestInit) {
    request = options.signal;
    return reply.promise;
  }
  const fetcher = vi.fn(hold);
  vi.stubGlobal('fetch', fetcher);
  const pending = store.start();
  expect(request?.aborted).toBe(false);
  store.close();
  expect(request?.aborted).toBe(true);
  const survey = { generation: 1, position: 4, steps: completedSteps };
  reply.release(Response.json({ survey, currentRevision: null }));
  await pending;
  expect(fetcher).toHaveBeenCalledOnce();
  expect(store.detail()).toBeNull();
}

it('exposes read-only review and draft signals', readonlyReview);
it('keeps drafts private to each visit and clears them on close', independentDrafts);
it('ignores delayed progress after leaving persona review', cancelRead);

async function lateRefusal() {
  const reply = deferredReply();
  const store = new PersonaReviewStore(vi.fn(), vi.fn());
  const fetcher = vi.fn().mockReturnValueOnce(reply.promise);
  const survey = { generation: 1, position: 4, steps: completedSteps };
  fetcher.mockResolvedValueOnce(Response.json({ survey, currentRevision: null }));
  fetcher.mockResolvedValueOnce(Response.json({ status: 'not_started', assistantAssigned: false }));
  vi.stubGlobal('fetch', fetcher);
  const first = store.start();
  await store.start();
  expect(store.state()).toBe('no_assistant');
  store.edit('Private words');
  reply.release(new Response(null, { status: 403 }));
  await first;
  expect(store.state()).toBe('refused');
  expect(store.draft()).toBe('');
}

it('clears private text even if an earlier progress read reports lost access', lateRefusal);
