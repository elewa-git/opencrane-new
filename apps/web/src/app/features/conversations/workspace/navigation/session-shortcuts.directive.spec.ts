/** @file Check workspace shortcuts on the active session and while its search dialog is open. */

import { assert, it } from 'vitest';
import {
  createCaptureWorkspace, installWorkspaceBrowser,
} from '../../../../../../test/support/conversations/workspace/workspace-capture';

installWorkspaceBrowser();

/** Report whether the workspace handled the key before the browser could act on it. */
function handled(options: KeyboardEventInit): boolean
{
  const event = new KeyboardEvent('keydown', { ...options, cancelable: true });
  document.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Leave typed letters and shortcuts inside a dialog alone until the member closes it. */
async function searchOwnsKeyboard(): Promise<void>
{
  const { fixture, root } = await createCaptureWorkspace();
  const search = root.querySelector('dialog.search-dialog');
  if (!(search instanceof HTMLDialogElement))
    throw new Error('Expected the session search dialog');

  const plain = { key: 'k' };
  const find = { key: 'K', ctrlKey: true };
  const start = { key: 'A', metaKey: true, shiftKey: true };
  const selected = location.search;
  assert.isFalse(handled(plain));
  assert.isFalse(search.open);
  assert.isTrue(handled(find));
  assert.isTrue(search.open);
  assert.isFalse(handled(start));
  assert.strictEqual(location.search, selected);

  search.close();
  assert.isTrue(handled(start));
  assert.strictEqual(location.search, '');
  fixture.destroy();
}

it('reserves shortcuts for open dialogs and resumes after session search', searchOwnsKeyboard);
