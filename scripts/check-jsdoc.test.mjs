import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { commitBase } from './test/support/git-repository.mjs';

const checker = fileURLToPath(new URL('./check-jsdoc.mjs', import.meta.url));
let repository;

function createRepository() {
  repository = mkdtempSync(join(tmpdir(), 'function-docs-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
}

function removeRepository() {
  rmSync(repository, { recursive: true, force: true });
}

function write(file, contents) {
  const path = join(repository, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

function check(base = '', ...args) {
  const env = { ...process.env, BASE_SHA: base };
  return spawnSync(process.execPath, [checker, ...args], { cwd: repository, env, encoding: 'utf8' });
}

beforeEach(createRepository);
afterEach(removeRepository);

function checksChanges() {
  const file = 'libs/example/src/queries.ts';
  const old = 'function read() { return 0; }\n';
  const signed = 'function proof() { return true; }\n';
  write(file, old + '/** Verify the signed request. */\n' + signed);
  const base = commitBase(repository);
  write(file, '\n' + old + signed);
  const removed = check(base);
  expect(removed.status).toBe(1);
  expect(removed.stderr).toContain(file + ':3 proof');
  expect(removed.stderr).not.toContain(':2 read');
  write(file, old.replace('0', '1'));
  expect(check(base).stderr).toContain(':1 read');
  write(file, old);
  expect(check(base).status).toBe(0);
  expect(check(base, '--all').stderr).toContain(':1 read');
}

test('requires a purpose when code changes or its existing summary disappears', checksChanges);

function checksNamedFunctions() {
  write('apps/example/src/new file.ts', [
    'class Account {',
    '  constructor() {}',
    '  private refresh() {}',
    '  get available() { return true; }',
    '  set amount(value: number) {}',
    '  #reset = () => 0;',
    '}',
    'const task = { run: () => true };',
    '/** Compute the first total. */',
    'const first = () => 1, second = () => 2;',
    'function outer() { function inner() {} }',
    'const wrapped = ((() => 42) satisfies Function);',
    'items.map(function format(item) { return item; });',
    '/** @returns a value */',
    'function onlyTags() { return 1; }',
    '/** TODO explain this. */',
    'const unfinished = () => 0;',
    '/** Read data. */',
    'function readData() {}',
  ].join('\n'));
  const result = check();
  expect(result.status).toBe(1);
  for (const name of ['constructor', 'refresh', 'available', 'amount', '#reset', 'run',
    'outer', 'inner', 'first', 'second', 'wrapped', 'format', 'onlyTags', 'unfinished', 'readData']) {
    expect(result.stderr).toContain(' ' + name + '\n');
  }
}

test('covers untracked methods, nested helpers and named expressions and rejects stubs', checksNamedFunctions);

function acceptsSummaries() {
  write('scripts/check.mjs', [
    '/** Keep cached rows immutable for later comparisons. */',
    'const copy = row => ({ ...row });',
    '/** Use the same snapshot for both totals. */',
    'const view = ((() => 42));',
    'rows.map(row => copy(row));',
    'const message = "function pretend() {}";',
  ].join('\n'));
  for (const file of ['a.test.ts', 'a.spec.tsx', 'a.d.ts', 'test/a.js', 'fixtures/a.cjs']) {
    write('apps/example/' + file, 'function excluded() {}');
  }
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('accepts assigned function summaries and excludes tests, declarations and anonymous callbacks',
  acceptsSummaries);

function reportsCandidates() {
  const definition = 'function trim(x) { const s = x.trim(); return s; }\n';
  write('tools/a/index.ts', definition + 'const read = () => 0; items.map(i => i);');
  write('tools/b/index.ts', definition.replace('return', '/* note */ return'));
  write('tools/b/test/helper.ts', definition + 'new Promise(resolve => resolve());');
  const result = check('', '--audit');
  expect(result.status, result.stderr).toBe(0);
  const audit = JSON.parse(result.stdout);
  expect(audit.source).toMatchObject({ named: 3, callbacks: 1, anonymous: 1 });
  expect(audit.tests).toMatchObject({ named: 1, callbacks: 1 });
  expect(audit.duplicates).toEqual([{ name: 'trim', locations: ['tools/a/index.ts:1', 'tools/b/index.ts:1'] }]);
}

test('counts direct anonymous arguments separately and reports matching bodies across files',
  reportsCandidates);

function trackMainPackage() {
  const original = 'libs/example/src/queries.ts';
  const target = 'libs/example/main/src/queries.ts';
  const code = 'function read() { return 0; }\n';
  write(original, code);
  const base = commitBase(repository);
  write(target, code);
  expect(check(base).stderr).toContain(target + ':1 read');
  rmSync(join(repository, original));
  expect(check(base).status).toBe(0);
  write(target, code.replace('0', '1'));
  expect(check(base).stderr).toContain(target + ':1 read');
  write('libs/example/personal/src/queries.ts', code);
  expect(check(base).stderr).toContain('personal/src/queries.ts:1 read');
}

test('only keeps existing omissions in unchanged functions moved into main', trackMainPackage);
