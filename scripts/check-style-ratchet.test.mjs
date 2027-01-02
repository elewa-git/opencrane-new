/** @file Compare a real Git commit with proposed source changes, including unstaged tests. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { commitBase } from './test/support/git-repository.mjs';

const checker = fileURLToPath(new URL('./check-style-ratchet.mjs', import.meta.url));
const handler = 'apps/server/src/handler.ts';
const fixture = 'libs/admin/permissions/test/fixture.test.ts';
const source = 'export function read(text: string) { return JSON.parse(text); }';
let repository;

function write(file, content)
{
  const path = join(repository, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function prepare()
{
  repository = mkdtempSync(join(tmpdir(), 'style-ratchet-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
  const compilerOptions = { strict: true, target: 'ES2023', types: [], skipLibCheck: true };
  write('tsconfig.lint.json', JSON.stringify({ compilerOptions, include: ['apps', 'libs'] }));
  write(handler, source);
}

function cleanUp()
{
  rmSync(repository, { recursive: true, force: true });
}

beforeEach(prepare);
afterEach(cleanUp);

function check(base, ...flags)
{
  const env = { ...process.env, BASE_SHA: base, QUALITY_BASE_SHA: '' };
  const options = { cwd: repository, env, encoding: 'utf8' };
  const result = spawnSync(process.execPath, [checker, ...flags], options);
  if (result.error)
    throw result.error;
  return result;
}

function rejectNewFindings()
{
  const base = commitBase(repository);
  write('scripts/style-baseline.json', '{"approved": 90}');
  write(fixture, [
    'export type Result = Map<string, unknown>;',
    'export type Default = Promise<any>;',
    'declare function readValue<T>(): Promise<T>;',
    'const pending = readValue();',
    'const entry = JSON.parse("{}");',
    "function choose(mode = 'local') { return mode; }",
    "type Reply = { status: 'open' } | { status: 'closed' };",
    "const Status = { Open: 'open' } as const;",
    "const active = (['open', 'closed'] as const).includes(Status.Open);",
    "const saved = z['enum'](['open', 'closed'] as const);",
    "type Accepted = Extract<Reply, { status: typeof Status.Open }>;",
    "declare const z: { enum(values: readonly string[]): string };",
  ].join('\n'));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(fixture + ':1 explicit unknown');
  expect(result.stderr).toContain(fixture + ':2 explicit any');
  expect(result.stderr).toContain(fixture + ':4 inferred unknown');
  expect(result.stderr).toContain(fixture + ':5 inferred any');
  expect(result.stderr).toContain(fixture + ':6 literal default');
  expect(result.stderr).toContain(fixture + ':7 literal discriminant');
  expect(result.stderr).toContain(fixture + ':9 literal comparison');
  expect(result.stderr).toContain(fixture + ':10 literal schema');
  expect(result.stderr).not.toContain(fixture + ':11 literal');
  expect(result.stderr).not.toMatch(/open|closed/u);
  expect(result.stderr).not.toContain(handler);
}

test('rejects new findings in untracked library tests despite an edited ledger', rejectNewFindings);

function distinguishFieldNames()
{
  const base = commitBase(repository);
  write(fixture, [
    'type Saved = { type: string; source: string };',
    "type Evidence = Pick<Saved, 'type' | 'source'>;",
    "type Dynamic = Pick<Record<string, number>, 'left' | 'right'>;",
    "type Status = 'type' | 'source';",
    "type Command = Pick<{ status: 'open' | 'closed' }, 'status'>;",
    "interface Reader extends Pick<Saved, 'type' | 'source'> {}",
    "interface Loose extends Pick<Record<string, number>, 'left' | 'right'> {}",
    "interface Choice extends Pick<{ status: 'open' | 'closed' }, 'status'> {}",
  ].join('\n'));
  write(handler, [
    'type Pick<Row, Status> = { row: Row; status: Status };',
    "export type Reply = Pick<{ type: string; source: string }, 'type' | 'source'>;",
    "export interface Shadow extends Pick<{ type: string; source: string }, 'type' | 'source'> {}",
  ].join('\n'));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).not.toContain(fixture + ':2 literal union');
  expect(result.stderr).toContain(fixture + ':3 literal union');
  expect(result.stderr).toContain(fixture + ':4 literal union');
  expect(result.stderr).toContain(fixture + ':5 literal union');
  expect(result.stderr).not.toContain(fixture + ':6 literal union');
  expect(result.stderr).toContain(fixture + ':7 literal union');
  expect(result.stderr).toContain(fixture + ':8 literal union');
  expect(result.stderr).toContain(handler + ':2 literal union');
  expect(result.stderr).toContain(handler + ':3 literal union');
}

test('distinguishes verified Pick field names from decision values', distinguishFieldNames);

function rejectMissingField()
{
  const base = commitBase(repository);
  write(fixture, [
    'type Saved = { type: string; source: string };',
    "interface Reader extends Pick<Saved, 'type' | 'soruce'> {}",
  ].join('\n'));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('TS2344');
}

test('rejects a missing field in an inherited Pick during compilation', rejectMissingField);

function rejectSubstitution()
{
  write(handler, [
    'export type Task = Promise<unknown>;',
    source,
    "export function current(state: string) { return state === 'saved'; }",
  ].join('\n'));
  const base = commitBase(repository);
  write(handler, [
    'export type Reply = Promise<unknown>;',
    source.replace('read', 'readAgain'),
    "export function current(state: string) { return state === 'revoked'; }",
  ].join('\n'));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(handler + ':1 explicit unknown');
  expect(result.stderr).toContain(handler + ':2 inferred any');
  expect(result.stderr).toContain(handler + ':3 literal comparison');
  expect(result.stderr).not.toContain('revoked');
}

function compareRepeatedUses()
{
  const sample = "export function decide(state: string) { return state === 'saved'; }";
  write(handler, sample);
  const base = commitBase(repository);
  write(handler, '// Revised description\n' + sample);
  const same = check(base);
  expect(same.status, same.stderr).toBe(0);
  const duplicate = sample.replace("state === 'saved'", "state === 'saved' || state === 'saved'");
  write(handler, duplicate);
  const changed = check(base);
  expect(changed.status).toBe(1);
  expect(changed.stderr.match(/literal comparison/gu)).toHaveLength(1);
}

function rejectUnresolvedModule()
{
  const base = commitBase(repository);
  write(fixture, "import { read } from './missing.js'; export const value = read();");
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('TS2307');
  expect(result.stderr).not.toContain('inferred any');
}

function showAll()
{
  const result = check(commitBase(repository), '--strict');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(handler + ':1 inferred any');
}

test('does not trade findings between operations or decision values', rejectSubstitution);
test('counts duplicate findings separately and ignores documentation moves', compareRepeatedUses);
test('reports missing modules before classifying compiler types', rejectUnresolvedModule);
test('strict mode reports earlier findings too', showAll);

function checkPackageResolution()
{
  const folder = 'libs/admin/permissions/';
  const manifest = { name: '@opencrane/permissions', exports: { './source': './src/source.ts' } };
  write(folder + 'package.json', JSON.stringify(manifest));
  write(folder + 'src/source.ts', 'export function current() { return 1; }');
  write(handler, "import { current } from '@opencrane/permissions/source'; export const value = current();");
  const base = commitBase(repository);
  rmSync(join(repository, folder), { force: true, recursive: true });
  const next = 'libs/admin/requests/';
  write(next + 'package.json', JSON.stringify(manifest));
  write(next + 'src/source.ts', 'export function current() { return JSON.parse("1"); }');
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(handler + ':1 inferred any');
  expect(result.stderr).toContain(next + 'src/source.ts:1 inferred any');
  expect(result.stderr).not.toContain('TS2307');
}

test('detects changed inference in unchanged callers after a workspace moves', checkPackageResolution);

function moveDependency(integrity)
{
  const before = 'libs/tools/catalogue/';
  const after = 'libs/tools/discovery/';
  const sourceFile = 'src/read.ts';
  const request = [
    "import { read } from 'reader';",
    "import { parse } from 'reader/dist/parse.js';",
    'export const result: string = parse(read());',
  ].join('\n');
  const options = { strict: true, module: 'NodeNext', types: [], skipLibCheck: true };
  write('tsconfig.lint.json', JSON.stringify({ compilerOptions: options, include: ['apps', 'libs'] }));
  write('.gitignore', 'node_modules/');
  write('node_modules/reader/index.d.ts', 'export function read(): number;');
  write(handler, "import { read } from 'reader'; export const count: number = read();");
  const path = 'node_modules/reader';
  const previous = { version: '2.0.0', integrity: 'sha512-old' };
  const current = { version: '2.0.0', integrity };
  write('package-lock.json', JSON.stringify({ packages: { [before + path]: previous } }));
  write(before + sourceFile, request);
  const base = commitBase(repository);
  rmSync(join(repository, before), { recursive: true });
  write('package-lock.json', JSON.stringify({ packages: { [after + path]: current } }));
  write(after + sourceFile, request);
  write(after + path + '/index.d.ts', 'export function read(): string;');
  write(after + path + '/dist/parse.d.ts', 'export function parse(text: string): string;');
  return check(base);
}

function followDependency()
{
  const result = moveDependency('sha512-old');
  expect(result.status, result.stderr).toBe(0);
}

function refuseSubstitution()
{
  const result = moveDependency('sha512-different');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/tools/catalogue/src/read.ts');
}

test('uses the same locked dependency for a moved workspace and leaves root imports alone',
  followDependency);
test('does not borrow a different package with the same version', refuseSubstitution);

function rejectOpenSchemas()
{
  const declaration = 'export const z: { unknown(): string; looseObject(value: object): string };';
  write('node_modules/zod/index.d.ts', declaration);
  const base = commitBase(repository);
  const file = 'tests/fixtures/example/src/route.ts';
  write(file, [
    "import { z as check } from 'zod';",
    'const raw = check.unknown();',
    'const schema = check.looseObject({});',
  ].join('\n'));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(file + ':2 schema unknown');
  expect(result.stderr).toContain(file + ':3 schema looseObject');
}

function allowMove()
{
  const base = commitBase(repository);
  rmSync(join(repository, handler));
  write('tests/fixtures/example/src/handler.ts', '/** Read the supplied message. */\n' + source);
  const result = check(base);
  expect(result.status, result.stderr).toBe(0);
}

function refuseCopiedMove()
{
  const base = commitBase(repository);
  rmSync(join(repository, handler));
  write('apps/admin/src/handler.ts', source);
  write('tests/fixtures/example/src/handler.ts', source);
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr.match(/inferred any/gu)).toHaveLength(1);
}

function rejectChangedMove()
{
  const base = commitBase(repository);
  rmSync(join(repository, handler));
  write('tests/fixtures/example/src/handler.ts', source.replace('parse(text)', 'parse(text.trim())'));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('tests/fixtures/example/src/handler.ts:1 inferred any');
}

test('rejects unchecked Zod factories under shared test fixtures', rejectOpenSchemas);
test('follows one file move with added JSDoc', allowMove);
test('cannot use one old file to approve two inferred returns', refuseCopiedMove);
test('rejects a changed implementation in a moved fixture', rejectChangedMove);

const eventFields = 'libs/events/main/src/data.ts';
const discovery = 'libs/events/tools/catalogue/src/discovery.ts';
const retained = 'export const retained = 1;';
const review = "export function review(value: string) { return value === 'checked'; }";

function allowVerbatimSplit()
{
  write(eventFields, [retained, review, source].join('\n'));
  const base = commitBase(repository);
  write(eventFields, retained);
  write(discovery, ['/** Check discovery. */', review, source].join('\n'));
  const result = check(base);
  expect(result.status, result.stderr).toBe(0);
}

function refuseAlteredSplit()
{
  const current = "export function current() { return readValue('value'); }";
  const typed = 'declare function readValue(value: string): string;';
  write(eventFields, [typed, current, review, source].join('\n'));
  const base = commitBase(repository);
  write(eventFields, source);
  const untyped = 'const readValue = JSON.parse;';
  write(discovery, [untyped, current, review.replace('checked', 'saved'), source].join('\n'));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(discovery + ':2 inferred any');
  expect(result.stderr).toContain(discovery + ':3 literal comparison');
  expect(result.stderr).toContain(discovery + ':4 inferred any');
}

test('follows findings when one library splits verbatim declarations', allowVerbatimSplit);
test('refuses copies, changed literals and new inference after a split', refuseAlteredSplit);

function rejectTemplateValues()
{
  const base = commitBase(repository);
  const template = 'apps/web/src/account.component.html';
  const component = 'apps/web/src/account.component.ts';
  write('apps/web/tsconfig.app.json', '{"include":["src/**/*.ts"]}');
  write(template, [
    '<h1>Account</h1>',
    "@if (request().status === 'pending') {<span>Waiting</span>}",
    "<button (click)=\"state = 'done'\">Done</button>",
    "{{ message ?? 'waiting' }}",
    "@switch (mode) { @case ('manual') { Manual } }",
    "<app-badge [status]=\"'enabled'\"></app-badge>",
    "<app-badge status=\"disabled\"></app-badge>",
    '@if (visible()) { Ready }',
  ].join('\n'));
  write(component, [
    'const config = { template: `',
    "@if (decision === 'approved') {<span>Visible</span>}\n` };",
  ].join('\n'));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(template + ':2 template comparison');
  expect(result.stderr).toContain(template + ':3 template assignment');
  expect(result.stderr).toContain(template + ':4 template default');
  expect(result.stderr).toContain(template + ':5 template case');
  expect(result.stderr).toContain(template + ':6 template assignment');
  expect(result.stderr).toContain(template + ':7 template assignment');
  expect(result.stderr).toContain(component + ':2 template comparison');
  expect(result.stderr).not.toContain(template + ':1');
  expect(result.stderr).not.toContain(template + ':8');
}

test('checks Angular control flow, bindings and inline templates', rejectTemplateValues);

function rejectUncoveredWebSource()
{
  const base = commitBase(repository);
  const file = 'apps/web/test/new/unchecked.test.ts';
  write(file, 'const value = JSON.parse("1");');
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(file);
}

test('cannot hide a new browser test outside the strict Web projects', rejectUncoveredWebSource);

function followExternalAdapter()
{
  write(handler, "export { current } from '../../../infra/test/adapter.ts';");
  const adapter = 'infra/test/adapter.ts';
  write(adapter, "export { current } from '../../apps/server/src/remote.ts';");
  const old = 'apps/server/src/remote.ts';
  const implementation = 'export function current() { return JSON.parse("1"); }';
  write(old, implementation);
  const options = { strict: true, target: 'ES2023', types: [], allowImportingTsExtensions: true };
  write('tsconfig.lint.json', JSON.stringify({ compilerOptions: options }));
  const base = commitBase(repository);
  rmSync(join(repository, old));
  write('tests/fixtures/demo/src/remote.ts', implementation);
  write(adapter, "export { current } from '../../tests/fixtures/demo/src/remote.ts';");
  const result = check(base);
  expect(result.status, result.stderr).toBe(0);
}

test('uses the infrastructure import from the corresponding source revision', followExternalAdapter);

function reviewTooling()
{
  const base = commitBase(repository);
  const files = [
    'infra/package/bootstrap.ts',
    'infra/dev-stack/private-services.ts',
    'scripts/private-memory-qualification/check.ts',
  ];
  for (const file of files)
    write(file, 'export const result = JSON.parse("1");');
  write('spikes/example/test.ts', 'export type Receipt = Promise<unknown>;');
  write('scripts/ci/order.mjs', 'export const entries = JSON.parse("[]");');
  write('vitest.config.ts', "import { entries } from './scripts/ci/order.mjs'; const order = entries;");
  const result = check(base);
  expect(result.status).toBe(1);
  for (const file of files)
    expect(result.stderr).toContain(file + ':1 inferred any');
  expect(result.stderr).toContain('spikes/example/test.ts:1 explicit unknown');
  expect(result.stderr).toContain('vitest.config.ts:1 inferred any');
}

test('inspect package and stack code, qualification scripts and syntax in separate spikes',
  reviewTooling);

/** Passing a cause straight to Error must not allow an extra unchecked field. */
function checkCauseAllowance()
{
  const original = [
    'export function read() {',
    '  try { throw null; } catch (cause) {',
    '    const failure = new Error("failed", { cause: cause });',
    '    const prior = { cause: cause };',
    '    return prior;',
    '  }',
    '}',
  ].join('\n');
  write(handler, original);
  const base = commitBase(repository);
  const shortened = original.replaceAll('{ cause: cause }', '{ cause }');
  write(handler, shortened);
  const same = check(base);
  expect(same.status, same.stderr).toBe(0);

  const changed = shortened.replace('new Error("failed", { cause })', '{ cause }');
  write(handler, changed);
  const extra = check(base);
  expect(extra.status).toBe(1);
  expect(extra.stderr.match(/inferred unknown/gu)).toHaveLength(1);
}

test('compares shorthand and explicit cause fields without counting direct native options',
  checkCauseAllowance);
