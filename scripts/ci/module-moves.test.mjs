/** @file Keep the conditions for transferring findings with a moved module explicit. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sameImplementation } from '../whole-stream-moves.mjs';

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
