/** @file Keep the browser's starting mode separate from permission to use Memory. */
import { assert, it } from 'vitest';
import { sessionDefaults, sessionDefaultsSchema } from '../src/session-defaults.ts';

function checksDefaultModes(): void
{
  const personal = 'memory_free';
  const shared = 'restricted';
  assert.deepEqual(sessionDefaults('personal'), { executionMode: personal });
  assert.deepEqual(sessionDefaults('team'), { executionMode: shared });
  const extra = sessionDefaultsSchema.safeParse({ executionMode: shared, approved: true });
  assert.isFalse(extra.success);
  const unsupportedValue = 'unrecognised';
  const other = sessionDefaultsSchema.safeParse({ executionMode: unsupportedValue });
  assert.isFalse(other.success);
}
it('offers only the recognised composer modes without any permission fields', checksDefaultModes);
