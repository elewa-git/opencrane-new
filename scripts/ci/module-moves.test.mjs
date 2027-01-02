/** @file Keep the conditions for transferring findings with a moved module explicit. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { movedSources, sameImplementation } from './module-moves.mjs';

const bindings = "import { read as load, type Member } from './previous.ts';";
const split = "import { read as load } from './loader.ts';\nimport type { Member } from './types.ts';";
const summary = '/** Read the active member. */';
const code = 'export function member(): Member { return load(); }';
const original = [bindings, summary, code].join('\n');
const destination = [split, summary, code].join('\n');

function preservesWork()
{
  assert.equal(sameImplementation(original, destination), true);
  const undocumented = [bindings, code].join('\n');
  assert.equal(sameImplementation(undocumented, destination), true);
}

function rejectsSubstitutions()
{
  const substitutions = [
    destination.replace('read as', 'lookUp as'),
    destination.replace('import type', 'import'),
    destination.replace('as load', 'as run'),
    destination.replace('load()', 'load(true)'),
    destination.replace(summary, ''),
    destination.replace(summary, '/** Read another member. */'),
    "import './setup.ts';\n" + destination,
  ];
  for (const changed of substitutions)
    assert.equal(sameImplementation(original, changed), false, changed);
}

function keepsDocumentationInsideStrings()
{
  const text = "export const note = '/** an example */';";
  const change = text.replace('an example', 'a new example');
  assert.equal(sameImplementation(text, change), false);
}

test('permits a split import with the same bindings and added documentation', preservesWork);
test('refuses changed bindings, side effects, code and previous summaries', rejectsSubstitutions);
test('keeps comment markers inside literal values', keepsDocumentationInsideStrings);

function transfersOnlyOnce()
{
  const retained = 'src/retained.ts';
  const removed = 'src/before.ts';
  const moved = 'lib/after.ts';
  const before = new Map([[retained, original], [removed, original]]);
  const after = new Map([
    [retained, destination],
    ['lib/substitute.ts', destination.replace('read as', 'fetch as')],
    [moved, destination],
    ['lib/copy.ts', destination],
  ]);
  const expected = new Map([[removed, moved]]);
  assert.deepEqual(movedSources(before, after), expected);
}

function matchesEqualBodiesInOrder()
{
  const edit = original.replace('read as', 'fetch as');
  const before = new Map([['one.ts', original], ['two.ts', edit], ['three.ts', original]]);
  const after = new Map([['a.ts', edit], ['b.ts', destination], ['c.ts', original]]);
  const expected = [['two.ts', 'a.ts'], ['one.ts', 'b.ts'], ['three.ts', 'c.ts']];
  assert.deepEqual([...movedSources(before, after)], expected);
}

function ignoresConfiguration()
{
  const before = new Map([['example.json', '{}'], ['old.html', 'text']]);
  const after = new Map([['other.ts', '{}'], ['new.ts', 'text']]);
  assert.equal(movedSources(before, after).size, 0);
}

test('never gives an earlier finding to a second copy or a changed import', transfersOnlyOnce);
test('preserves source order when equal bodies use different imports', matchesEqualBodiesInOrder);
test('leaves project settings and templates out of module moves', ignoresConfiguration);
