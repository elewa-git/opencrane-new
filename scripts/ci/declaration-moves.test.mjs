/** @file Check the proof needed to follow a declaration between packages of one domain. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import ts from 'typescript';

import { declarationName, recordDeclarations, transferredDeclarations } from './declaration-moves.mjs';

const original = 'libs/events/main/src/data.ts';
const target = 'libs/events/tools/catalogue/src/discovery.ts';
const schema = "export const checked = z.literal('available');";
const other = "export const settled = z.literal('paid');";
const validate = 'function valid(value: string) { return value === "valid"; }';

function parse(file, code)
{
  return ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
}

function inventory(files)
{
  const records = new Map();
  for (const [file, text] of files)
    recordDeclarations(parse(file, text), file, records);
  return records;
}

function acceptSplit()
{
  const first = ['// The earlier check.', schema, other, validate].join('\n');
  const second = ['/** Keep checking discovery. */', schema, validate].join('\n');
  const before = inventory([[original, first]]);
  const after = inventory([[original, other], [target, second]]);
  const moves = transferredDeclarations(before, after);
  assert.equal(moves.size, 1);
  assert.deepEqual([...moves.get(original)], [['checked', target], ['valid', target]]);
  const statement = parse(target, schema).statements[0];
  assert.equal(declarationName(statement), 'checked');
  assert.equal(declarationName(statement.declarationList.declarations[0].initializer), 'checked');
}

test('follows only the original named declarations after a split', acceptSplit);

function refuseCopies()
{
  const before = inventory([[original, schema]]);
  const duplicate = inventory([[original, schema], [target, schema]]);
  const second = 'libs/events/other/src/other.ts';
  const copies = inventory([[second, schema], [target, schema]]);
  assert.equal(transferredDeclarations(before, duplicate).size, 0);
  assert.equal(transferredDeclarations(before, copies).size, 0);
  assert.equal(transferredDeclarations(copies, before).size, 0);
}

test('requires one old owner and one new owner', refuseCopies);

function refuseChanges()
{
  const before = inventory([[original, schema]]);
  const changes = [
    [target, schema.replace('available', 'refused')],
    [target, schema.replace('checked', 'other')],
    [target, schema.replace('const', 'let')],
    [target, schema.replace('z.literal', 'z.enum')],
    [target, schema.replace(' = ', '  = ')],
    [target.replace('/events/', '/models/'), schema],
    [target.replace('/src/', '/test/'), schema],
    [target.replace('.ts', '.test.ts'), schema],
    [original, schema],
  ];
  for (const change of changes)
    assert.equal(transferredDeclarations(before, inventory([change])).size, 0);
}

test('refuses changed literals, bodies, names, domains and test copies', refuseChanges);

function refuseMutableOrAmbiguousDeclarations()
{
  const cases = [
    'let current = "idle";',
    'const alpha = "open", beta = "closed";',
    'const { value } = source;',
    'export default function () { return "idle"; }',
  ];
  for (const code of cases)
  {
    const before = inventory([[original, code]]);
    const after = inventory([[target, code]]);
    assert.equal(transferredDeclarations(before, after).size, 0);
  }
}

test('refuses mutable, grouped and unnamed declarations', refuseMutableOrAmbiguousDeclarations);
