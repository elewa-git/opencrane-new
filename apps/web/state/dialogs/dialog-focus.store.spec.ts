/** @file Keep each dialog's focus within the visit in which the person opened it. */
import { TestBed } from '@angular/core/testing';
import { assert, it, vi } from 'vitest';

import { MemoryFocusStore } from './dialog-focus.store';

function createStore()
{
  return new MemoryFocusStore();
}

function separateDialogs()
{
  const detail = TestBed.runInInjectionContext(createStore);
  const form = TestBed.runInInjectionContext(createStore);
  const row = document.createElement('button');
  const save = document.createElement('button');
  detail.remember(row);
  form.remember(save);
  assert.strictEqual(detail.opener(), row);
  assert.strictEqual(form.opener(), save);
  form.closed();
  assert.isUndefined(form.opener());
  assert.strictEqual(detail.opener(), row);
}

function restoreAfterRemoval()
{
  const detail = TestBed.runInInjectionContext(createStore);
  const row = document.createElement('button');
  const previous = vi.fn<() => void>();
  const next = vi.fn<() => void>();
  detail.remember(row);
  detail.restoreAfterRender(previous);
  detail.restoreAfterRender(next);
  detail.closed();
  assert.isUndefined(detail.opener());
  assert.equal(next.mock.calls.length, 0);
  TestBed.tick();
  assert.equal(previous.mock.calls.length, 0);
  assert.equal(next.mock.calls.length, 1);
}

function cancelAfterAccessLoss()
{
  const detail = TestBed.runInInjectionContext(createStore);
  const row = document.createElement('button');
  const restore = vi.fn<() => void>();
  detail.remember(row);
  detail.restoreAfterRender(restore);
  detail.release();
  TestBed.tick();
  assert.isUndefined(detail.opener());
  assert.equal(restore.mock.calls.length, 0);
}

it('keeps the detail and save controls separate when a nested form closes', separateDialogs);
it('uses only the last removal callback after the next render', restoreAfterRemoval);
it('cancels deferred focus when the visit ends before the next render', cancelAfterAccessLoss);
