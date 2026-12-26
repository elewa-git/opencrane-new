/** @file Keep the size of the backlog separate from the findings that block a change. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findingsTable, regressions } from './quality-files.mjs';

function distinguishRegressions()
{
  const unchanged = { path: 'libs/previews/main', count: 6, rule: 'library-review' };
  const earlier = { path: 'libs/tools/main', count: 8, rule: 'library-review' };
  const larger = { ...earlier, count: 9 };
  const existing = { path: 'apps/web/example.ts', rule: 'literal case', detail: 'private example' };
  const previous = [unchanged, earlier, existing];
  const current = [unchanged, larger, existing];
  const blocked = regressions(previous, current);
  const result = findingsTable('Architecture', current, blocked);
  assert.match(result, /Rule \| Outstanding \| Blocking/u);
  assert.match(result, /library-review \| 2 \| 1/u);
  assert.match(result, /literal case \| 1 \| 0/u);
  assert.doesNotMatch(result, /private example|libs\/|apps\//u);
}

test('count affected groups once and keep paths and source text out of the summary',
  distinguishRegressions);

function cleanRun()
{
  const result = findingsTable('Angular', [], []);
  assert.match(result, /Angular/u);
  assert.match(result, /No outstanding findings/u);
}

test('a clean check is visible even with no findings', cleanRun);
