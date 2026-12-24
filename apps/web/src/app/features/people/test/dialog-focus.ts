/** @file Check how People dialogs return keyboard focus when Escape cancels a review. */

import type { ComponentFixture } from '@angular/core/testing';
import { assert } from 'vitest';

import { fixtureElement } from '../../../../../test/support/fixture-element';

/** Give the button a visible position in the test browser, which does no layout. */
function visibleButton(): DOMRect[]
{
  const bounds = new DOMRect(0, 0, 120, 44);
  return [bounds];
}

/** Check the explicit return button even when opening the dialog did not focus it first. */
export function checkDialogFocus<Component>(
  fixture: ComponentFixture<Component>,
  opener: HTMLButtonElement,
): void
{
  const visible = { configurable: true, value: visibleButton };
  Object.defineProperty(opener, 'getClientRects', visible);
  opener.click();
  fixture.detectChanges();

  const root = fixtureElement(fixture);
  const dialog = root.querySelector('dialog[open]');
  if (!(dialog instanceof HTMLDialogElement))
    throw new Error('Expected a review dialog to open');
  const title = dialog.querySelector('h2');
  assert.isNotNull(title);
  assert.strictEqual(document.activeElement, title);

  const cancel = new Event('cancel', { cancelable: true });
  dialog.dispatchEvent(cancel);
  fixture.detectChanges();
  assert.isTrue(cancel.defaultPrevented);
  assert.isFalse(dialog.open);
  assert.strictEqual(document.activeElement, opener);
}
