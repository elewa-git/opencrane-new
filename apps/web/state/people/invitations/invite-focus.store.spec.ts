/** @file Keep the invitation drawer's return button private to the current visit. */

import { signal } from '@angular/core';
import { assert, it, vi } from 'vitest';

import { DialogFocusStore } from '../dialogs/dialog-focus.store';
import { InviteStore } from './invite.store';

function keepOriginalOpener()
{
  const allowed = signal(true);
  const lost = vi.fn<(status: number) => void>();
  const show = vi.fn<() => void>();
  const focus = new DialogFocusStore();
  const drawer = new InviteStore(allowed, lost, show);
  const original = document.createElement('button');
  const next = document.createElement('button');
  const opened = drawer.open();
  assert.isTrue(opened);
  focus.rememberIfOpened(original, opened);
  assert.strictEqual(focus.opener(), original);
  allowed.set(false);
  const secondAttempt = drawer.open();
  assert.isFalse(secondAttempt);
  focus.rememberIfOpened(next, secondAttempt);
  assert.strictEqual(focus.opener(), original);
  drawer.destroy();
  focus.clear();
  assert.isUndefined(focus.opener());
}

it('keeps the last permitted opener until the invitation visit ends', keepOriginalOpener);
