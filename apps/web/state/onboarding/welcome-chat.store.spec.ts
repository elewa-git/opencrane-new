import { completedSteps } from '../../test/support/completed-survey';
import { isSignal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
import { WelcomeChatStore } from './welcome-chat.store';

const saved = {
  status: 'welcome_active', welcomeId: 'welcome-one', scriptVersion: 'welcome-v1',
  variant: 'no_assistant', assignmentStatus: 'not_requested', position: 3, answered: 0,
  nextStep: 'continue_to_workspace', question: 'Continue to the workspace', answer: null,
  startedAt: '2026-10-26T16:12:00Z', completedAt: null,
};
const survey = { generation: 3, position: 7, steps: completedSteps };
const progress = { survey, approval: null };

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

function readonlySignals() {
  const store = new WelcomeChatStore();
  const fields = [
    store.state, store.saved, store.draft, store.navigationOpen, store.assigned,
    store.resumed, store.chatReadiness, store.stillSaving, store.archive.row, store.archive.state,
  ];
  for (const field of fields) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
  store.edit('Private words');
  expect(store.draft()).toBe('Private words');
  const other = new WelcomeChatStore();
  expect(other.draft()).toBe('');
  store.close();
  expect(store.draft()).toBe('');
}

async function savedGeneration() {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ...saved, generation: 2 }));
  vi.stubGlobal('fetch', fetcher);
  const store = new WelcomeChatStore();
  await store.begin();
  expect(store.state()).toBe('active');
  expect(fetcher).toHaveBeenCalledOnce();
  store.close();
}

async function recoverGeneration() {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(saved));
  fetcher.mockResolvedValueOnce(Response.json(progress));
  fetcher.mockResolvedValueOnce(Response.json({ status: 'unknown' }, { status: 503 }));
  vi.stubGlobal('fetch', fetcher);
  const store = new WelcomeChatStore();
  await store.begin();
  expect(store.state()).toBe('active');
  const read = fetcher.mock.calls[1];
  expect(read?.[0]).toBe('/api/onboarding');
  expect(read?.[1]?.cache).toBe('no-store');
  expect(read?.[1]?.signal).toBeInstanceOf(AbortSignal);
  store.submit();
  expect(fetcher).toHaveBeenCalledTimes(3);
  const body = fetcher.mock.calls[2]?.[1]?.body;
  if (typeof body !== 'string') throw new Error('Expected an answer in the request');
  const submitted: unknown = JSON.parse(body);
  expect(submitted).toMatchObject({
    generation: survey.generation, expectedPosition: saved.position, answer: saved.question,
  });
  store.close();
}

async function cancelledProgress() {
  const reply = deferredReply();
  const began = deferredReply();
  function holdProgress() {
    began.release(new Response());
    return reply.promise;
  }
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(saved));
  fetcher.mockImplementationOnce(holdProgress);
  vi.stubGlobal('fetch', fetcher);
  const store = new WelcomeChatStore();
  const pending = store.begin();
  await began.promise;
  const request = fetcher.mock.calls[1]?.[1];
  expect(request?.signal?.aborted).toBe(false);
  store.close();
  expect(request?.signal?.aborted).toBe(true);
  reply.release(Response.json(progress));
  await pending;
  expect(store.saved()).toBeNull();
  expect(store.state()).not.toBe('active');
}

it('keeps private drafts separate and exposes read-only chat and archive signals', readonlySignals);
it('omits the progress read when the question already has a generation', savedGeneration);
it('uses the recovered generation and the saved welcome position', recoverGeneration);
it('keeps a late question hidden after cancellation', cancelledProgress);
