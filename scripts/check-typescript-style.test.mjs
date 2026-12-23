import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { commitBase } from './test/support/git-repository.mjs';

const checker = fileURLToPath(new URL('./check-typescript-style.mjs', import.meta.url));
let repository;

function _createRepository()
{
  repository = mkdtempSync(join(tmpdir(), 'typescript-style-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
}

function _removeRepository()
{
  rmSync(repository, { recursive: true, force: true });
}

function _check(...args)
{
  const options = { cwd: repository, encoding: 'utf8' };
  return spawnSync(process.execPath, [checker, ...args], options);
}

function _write(path, source)
{
  writeFileSync(join(repository, path), source);
}

beforeEach(_createRepository);
afterEach(_removeRepository);

function _rejectExplicitAny()
{
  _write('old.ts', 'let removed: any;');
  _write('fixture.test.ts', 'type Fixture = Record<string, any>;');
  _write('.gitignore', 'ignored/\nignored.ts\n');
  commitBase(repository);
  unlinkSync(join(repository, 'old.ts'));
  _write('ignored.ts', 'let ignored: any;');
  _write('fresh file.mts', 'const input = value as any;');
  _write('view.tsx', 'const view = <div />;\nlet content: Promise<any>;');
  _write('local.cts', 'type Options<T = any> = T;');
  const result = _check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('fixture.test.ts:1');
  expect(result.stderr).toContain('fresh file.mts:1');
  expect(result.stderr).toContain('view.tsx:2');
  expect(result.stderr).toContain('local.cts:1');
  expect(result.stderr).not.toMatch(/old\.ts|ignored\.ts/);
}

function _distinguishData()
{
  _write('words.ts', "// any value\nconst text = 'any'; type Filter = { any: unknown };");
  _write('names.d.ts', 'declare function any(): unknown;');
  const result = _check();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('2 TypeScript files');
}

function _auditBranches()
{
  _write('other.ts', "if (other === 'outside') stop();");
  _write('store.ts', [
    "type Mode = 'ready' | 'held';",
    "if (typeof mode === 'string' && mode === 'ready') start();",
    "switch (mode) { case 'held': break; }",
    "const states = z.enum(['ready', 'held']);",
    "const result = z.literal('done');",
    "const message = 'Tell the user';",
    'if (mode === Mode.Ready) start();',
  ].join('\n'));
  const result = _check('--audit', 'store.ts');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("store.ts:1 union 'ready'");
  expect(result.stdout).toContain("store.ts:2 comparison 'ready'");
  expect(result.stdout).toContain("store.ts:3 case 'held'");
  expect(result.stdout).toContain("store.ts:4 schema 'held'");
  expect(result.stdout).toContain("store.ts:5 schema 'done'");
  expect(result.stdout).not.toMatch(/outside|Tell the user|'string'/);
}

function _rejectUnknownContracts()
{
  _write('store.ts', [
    "type State = 'unknown' | 'unsent';",
    'type Lookup = Map<string, unknown>;',
    'type Read = () => Promise<unknown>;',
    'function save(body: unknown): void {}',
    'const checked = body as unknown;',
    'const matcher = expect.any(String);',
    'const identity = <T>(value: T): T => value;',
  ].join('\n'));
  const result = _check('--contracts', 'store.ts');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('store.ts:2');
  expect(result.stderr).toContain('store.ts:3');
  expect(result.stderr).toContain('store.ts:4');
  expect(result.stderr).toContain('store.ts:5');
  expect(result.stderr).not.toMatch(/store\.ts:(1|6|7)\b/u);
  expect(result.stdout).toContain('4 explicit unknown types');
}

test('rejects explicit any in tracked and new files, including tests', _rejectExplicitAny);
test('allows the word any in data, comments and names', _distinguishData);
test('locates decision strings in a selected file for review', _auditBranches);
test('rejects unknown contracts and permits domain strings and generics', _rejectUnknownContracts);
