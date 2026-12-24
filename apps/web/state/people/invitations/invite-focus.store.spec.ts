/** @file Keep the invitation drawer's return button private to the current visit. */

import { signal } from '@angular/core';
import { assert, it, vi } from 'vitest';

import { InviteStore } from './invite.store';

function keepOriginalOpener()
{
  const allowed = signal(true);
  const lost = vi.fn<(status: number) => void>();
  const show = vi.fn<() => void>();
  const drawer = new InviteStore(allowed, lost, show);
  const original = document.createElement('button');
  const next = document.createElement('button');
  assert.isTrue(drawer.open(original));
  assert.strictEqual(drawer.opener(), original);
  allowed.set(false);
  assert.isFalse(drawer.open(next));
  assert.strictEqual(drawer.opener(), original);
  drawer.destroy();
  assert.isUndefined(drawer.opener());
}

it('keeps the last permitted opener until the invitation visit ends', keepOriginalOpener);
