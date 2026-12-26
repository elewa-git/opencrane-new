/** @file Keep each dialog's focus within the visit in which the person opened it. */
import { TestBed } from '@angular/core/testing';
import { assert, it, vi } from 'vitest';

import { DialogFocusStore } from './dialog-focus.store';

function createStore()
{
  return new DialogFocusStore();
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

function focusesAfterTask()
{
  const detail = TestBed.runInInjectionContext(createStore);
  const row = document.createElement('button');
  const focus = vi.fn<() => void>();
  vi.useFakeTimers();
  try {
    detail.openAfterTask(row, focus);
    assert.strictEqual(detail.opener(), row);
    assert.lengthOf(focus.mock.calls, 0);
    vi.advanceTimersByTime(0);
    assert.lengthOf(focus.mock.calls, 1);
    detail.openAfterTask(row, focus);
    detail.release();
    vi.advanceTimersByTime(0);
    assert.lengthOf(focus.mock.calls, 1);
    assert.isUndefined(detail.opener());
  } finally {
    vi.useRealTimers();
  }
}

function focusesAfterFrame()
{
  const panel = TestBed.runInInjectionContext(createStore);
  const focus = vi.fn<() => void>();
  vi.useFakeTimers();
  try {
    panel.focusOnFrame(focus);
    vi.advanceTimersByTime(0);
    assert.lengthOf(focus.mock.calls, 0);
    vi.advanceTimersToNextFrame();
    assert.lengthOf(focus.mock.calls, 1);
    panel.focusOnFrame(focus);
    panel.release();
    vi.advanceTimersToNextFrame();
    assert.lengthOf(focus.mock.calls, 1);
  } finally {
    vi.useRealTimers();
  }
}

it('opens on the next task unless the selected row has been released', focusesAfterTask);
it('waits for a browser frame and cancels the move when the panel closes', focusesAfterFrame);
