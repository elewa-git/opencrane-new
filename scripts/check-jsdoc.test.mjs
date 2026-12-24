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

const moduleFolder = 'libs/example/main/src';
const modulePath = moduleFolder + '/modes.ts';
const introduction = '/** @file Describe the access choices a member can save. */';
const summary = '/** Deny access until the member chooses a mode. */';

function checkModule(...lines)
{
  write(modulePath, lines.join('\n'));
  return check('', '--modules', moduleFolder);
}

function requireModuleIntroductions()
{
  const badHeaders = [
    '// @file Describe the available choices.',
    '/** Describe the available choices. */',
    '/** @file */',
    '/** @file TODO explain modes. */',
    '/** @file modes */',
    '/** @file Header 5. */',
    'const text = "/** @file Describe the available choices. */";',
    'import { read } from "./read.ts";\n' + introduction,
  ];
  for (const [index, header] of badHeaders.entries())
  {
    const file = moduleFolder + '/header-' + index + '.ts';
    write(file, [header, summary, 'export const fallback = "deny";'].join('\n'));
  }
  const result = check('', '--modules', moduleFolder);
  expect(result.status).toBe(1);
  for (const index of badHeaders.keys())
    expect(result.stderr).toContain('/header-' + index + '.ts:1 @file');
}

test('requires a leading JSDoc @file tag with a purpose', requireModuleIntroductions);

function requireSeparateSummaries()
{
  const result = checkModule(
    '/** Choose a starting value. @file Describe available permissions. */',
    'export const fallback = "deny";',
    '/** @returns a useful value */',
    'export const tags = 1;',
    '/** TODO explain this choice. */',
    'export const pending = 2;',
    '/** Access modes. */',
    'export const ACCESS_MODES = {};',
    summary,
    'export const first = 1, second = 2;',
    'export { original as PUBLIC_NAME, local as default };',
    'const original = "name";',
    'const local = {};',
    'export const { visible: alias } = options;',
  );
  expect(result.status).toBe(1);
  const missing = [
    'fallback', 'tags', 'pending', 'ACCESS_MODES', 'first', 'second', 'original', 'local', 'alias',
  ];
  for (const name of missing)
    expect(result.stderr).toContain(' ' + name + '\n');
}

test('requires each public constant to explain its own purpose', requireSeparateSummaries);

function requireDefaultSummaries()
{
  const defaults = [
    'export default { mode: "deny" };',
    'export default function () { return false; }',
    'export default (() => false);',
    'export default async function () { return false; }',
  ];
  for (const [index, statement] of defaults.entries())
  {
    const missing = [introduction, '/** @returns the default */', statement];
    const documented = [introduction, summary, statement];
    write(moduleFolder + '/missing-' + index + '.ts', missing.join('\n'));
    write(moduleFolder + '/valid-' + index + '.ts', documented.join('\n'));
  }
  const result = check('', '--modules', moduleFolder);
  expect(result.status).toBe(1);
  for (const index of defaults.keys())
    expect(result.stderr).toContain('/missing-' + index + '.ts:3 default');
  expect(result.stderr).not.toContain('/valid-');
}

test('checks anonymous default objects and functions', requireDefaultSummaries);

function distinguishLocalExports()
{
  const result = checkModule(
    introduction,
    summary,
    'export const fallback = "deny";',
    summary,
    'const member = { mode: fallback };',
    'export { member as active };',
    'export default (member);',
    'const unrelated = true;',
    'const privateMode = 1;',
    'export { unrelated } from "./foreign.ts";',
    'export type { privateMode };',
    'export { type unrelated };',
    'export type Choice = typeof member;',
  );
  expect(result.status, result.stderr).toBe(0);

  const missing = checkModule(introduction, 'const member = {};', 'export default member;');
  expect(missing.status).toBe(1);
  expect(missing.stderr).toContain(modulePath + ':2 member');
}

test('follows local value exports and leaves types, private values and re-exports alone',
  distinguishLocalExports);

function checkReviewedModules()
{
  const reviewed = 'apps/web/state/tools/tool-changes.types.ts';
  write(reviewed, 'export const kind = "new";');
  write(modulePath, 'export const outside = 1;');
  const base = commitBase(repository);
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(reviewed + ':1 @file');
  expect(result.stderr).toContain(reviewed + ':1 kind');
  expect(result.stderr).not.toContain('outside');
  expect(check(base, '--all').status).toBe(0);
  expect(check(base, '--modules', modulePath).stderr).toContain(modulePath + ':1 outside');
}

test('checks reviewed paths in full even without a diff and preserves the function census',
  checkReviewedModules);

function requireTargets()
{
  expect(check('', '--modules').status).toBe(1);
  expect(check('', '--modules', 'missing.ts').status).toBe(1);
  write('libs/example/README.md', '# Example');
  expect(check('', '--modules', 'libs/example').status).toBe(1);
}

test('fails an explicit check that cannot find its target', requireTargets);

function checkFixtureModules()
{
  const source = 'tests/fixtures/demo-mcp/src/tools.ts';
  write(source, ['export const quota = 1;', 'function read() {}'].join('\n'));
  write('tests/fixtures/demo-mcp/test/support.ts', 'function setup() {}');
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(source + ':1 @file');
  expect(result.stderr).toContain(source + ':1 quota');
  expect(result.stderr).toContain(source + ':2 read');
  expect(result.stderr).not.toContain('setup');
}

test('keeps the demo fixture source documented after its move out of apps', checkFixtureModules);
