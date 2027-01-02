import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';

import { deferredReply } from '../../../../test/support/deferred-reply';
import { BudgetStopStore } from './budget-stop.store';

function openNotice()
{
  const inputs = {
    conversationId: signal('group/active'),
    turnId: signal('part&next'),
    reconnectedAt: signal(''),
    endedAt: signal(''),
    denied: signal(false),
    now: signal('2030-01-01T00:00:00Z'),
  };

  function createStore()
  {
    return new BudgetStopStore(inputs);
  }

  const store = TestBed.runInInjectionContext(createStore);
  TestBed.tick();
  return { inputs, store };
}

function restoreRequests()
{
  vi.restoreAllMocks();
}

async function refusesAfterLoss()
{
  const pending = deferredReply();
  const request = vi.spyOn(globalThis, 'fetch');
  request.mockReturnValueOnce(pending.promise);
  const { inputs, store } = openNotice();
  const path = '/api/conversations/group%2Factive/budget-stops?turnId=part%26next';
  expect(request.mock.calls[0]?.[0]).toBe(path);
  expect(request.mock.calls[0]?.[1]?.method ?? 'GET').toBe('GET');
  expect(store.loading()).toBe(true);
  store.checkStatus();
  expect(request).toHaveBeenCalledTimes(1);
  expect(store.details).not.toHaveProperty('set');

  inputs.denied.set(true);
  TestBed.tick();
  const lateReply = Response.json({ status: 'not_stopped' });
  pending.release(lateReply);

  function consumedReply()
  {
    expect(lateReply.bodyUsed).toBe(true);
  }

  await vi.waitFor(consumedReply);
  expect(store.accessChanged()).toBe(true);
  expect(store.notStopped()).toBe(false);
  expect(store.readAt()).toBe('');
  store.checkStatus();
  expect(request).toHaveBeenCalledTimes(1);
}

async function refreshesAfterReconnect()
{
  const request = vi.spyOn(globalThis, 'fetch');
  request.mockResolvedValueOnce(new Response('{}', { status: 403 }));
  request.mockResolvedValueOnce(Response.json({ status: 'not_stopped' }));
  const { inputs, store } = openNotice();

  function completedRead()
  {
    expect(store.loading()).toBe(false);
  }

  await vi.waitFor(completedRead);
  expect(store.accessChanged()).toBe(true);
  store.checkStatus();
  expect(request).toHaveBeenCalledTimes(1);
  inputs.reconnectedAt.set('2030-01-01T00:00:00Z');
  TestBed.tick();
  await vi.waitFor(completedRead);
  expect(store.accessChanged()).toBe(false);
  expect(store.notStopped()).toBe(true);
  expect(store.readAt()).toBe(inputs.now());

  inputs.now.set('2030-01-01T00:01:00Z');
  TestBed.tick();
  expect(request).toHaveBeenCalledTimes(2);
}

afterEach(restoreRequests);
it('keeps a late result out of a notice that lost access', refusesAfterLoss);
it('checks again on reconnection and leaves time changes alone', refreshesAfterReconnect);
