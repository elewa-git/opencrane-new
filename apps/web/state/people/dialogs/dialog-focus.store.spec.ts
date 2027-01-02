/** @file Keep the keyboard targets of two independent reviews separate. */

import { assert, it } from 'vitest';

import { DialogFocusStore } from './dialog-focus.store';

function independentDialogs()
{
  const role = new DialogFocusStore();
  const departure = new DialogFocusStore();
  const change = document.createElement('button');
  const remove = document.createElement('button');
  role.rememberIfOpened(change, true);
  departure.rememberIfOpened(remove, true);
  role.rememberIfOpened(remove, false);
  assert.strictEqual(role.opener(), change);
  assert.strictEqual(departure.opener(), remove);
  assert.notProperty(role.opener, 'set');
  role.clear();
  assert.isUndefined(role.opener());
  assert.strictEqual(departure.opener(), remove);
}

it('protects a return button from a refused action and other reviews', independentDialogs);
