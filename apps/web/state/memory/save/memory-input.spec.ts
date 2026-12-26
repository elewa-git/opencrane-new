/** @file Pin the browser's feedback for a new fact or an edit before it reaches Server. */
import { assert, it } from 'vitest';

import { storeBytes, storeValidation } from '../memory-panel-store-input';

function acceptMemoryText()
{
  const full = 'é'.repeat(2048);
  assert.equal(storeBytes(full), 4096);
  assert.equal(storeValidation(full, 'fact', 'group'), '');
  assert.equal(storeValidation('\uFEFFnote\twith\nlines', 'fact', 'person'), '');
  assert.equal(storeValidation('🍐', 'preference', 'person'), '');
}

function explainLengthFirst()
{
  const tooLong = 'é'.repeat(2049);
  const message = 'Facts must be 1 to 4,096 UTF-8 bytes.';
  assert.equal(storeValidation('', 'fact', 'person'), message);
  assert.equal(storeValidation(tooLong, 'fact', 'person'), message);
  assert.equal(storeValidation(tooLong + '\u0000', 'preference', 'group'), message);
}

function explainCharactersBeforeScope()
{
  const message = 'Remove unsupported control characters and try again.';
  assert.equal(storeValidation('\u0000', 'fact', 'person'), message);
  assert.equal(storeValidation('\ud800', 'fact', 'person'), message);
  assert.equal(storeValidation('\r', 'preference', 'group'), message);
}

function requirePersonalPreferences()
{
  const message = 'Preferences can only be saved in your memory.';
  assert.equal(storeValidation('tea', 'preference', 'group'), message);
  assert.equal(storeValidation('tea', 'preference', undefined), message);
}

it('accepts the last byte, a leading byte order mark, tabs and new lines', acceptMemoryText);
it('reports byte length before invalid characters or audience', explainLengthFirst);
it('reports invalid characters before audience', explainCharactersBeforeScope);
it('requires personal Memory for preferences', requirePersonalPreferences);
