import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';

const checker = fileURLToPath(new URL('./audit-inferred-types.mjs', import.meta.url));

function _audit(lines, setup, flags = [])
{
  const root = mkdtempSync(join(tmpdir(), 'inferred-types-'));
  try
  {
    const compilerOptions = { strict: true, target: 'ES2023', types: [], skipLibCheck: true };
    const config = { compilerOptions, files: ['source.ts'] };
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify(config));
    writeFileSync(join(root, 'source.ts'), lines.join('\n'));
    setup?.(root);
    const options = { cwd: root, encoding: 'utf8' };
    const args = [checker, ...flags, 'tsconfig.json'];
    const result = spawnSync(process.execPath, args, options);
    if (result.error)
      throw result.error;
    return result;
  }
  finally
  {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Give the temporary project a distinguishable copy of the installed compiler. */
function _installProjectCompiler(root)
{
  const compiler = createRequire(import.meta.url).resolve('typescript');
  const folder = join(root, 'node_modules', 'typescript');
  mkdirSync(folder, { recursive: true });
  const source = `module.exports = { ...require(${JSON.stringify(compiler)}), version: "fixture" };`;
  writeFileSync(join(folder, 'index.js'), source);
}

function _checkProjectCompiler()
{
  const result = _audit(['export {};'], _installProjectCompiler);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('TypeScript fixture');
}

function _recogniseLeaks()
{
  const result = _audit([
    'export {};',
    'const receipt = JSON.parse("{}");',
    'const pending = Promise.resolve(receipt);',
    'pending.catch(reason => console.log(reason));',
    'const rows = Object.entries({} as object);',
    'for (const [key, value] of rows) console.log(key, value);',
    'function unchecked() { return JSON.parse("{}"); }',
    'const forced = JSON.parse("{}") as { id: number };',
    'const names: unknown[] = [];',
    'function checked(): unknown { return JSON.parse("{}"); }',
    'const safe: unknown = JSON.parse("{}");',
    'function use(items: AsyncIterable<string>) { return items; }',
    'let assigned; assigned = 1; const count = assigned + 1;',
    'const ids = []; ids.push(123); const id = ids[0];',
    'const narrowed: unknown = JSON.parse("{}") as unknown;',
    'const typed = new Map<string, unknown>();',
    'function empty(): Map<string, string> { return new Map(); }',
    'const cache: Map<string, string> = new Map();',
    'cache.set("hello", "world");',
    'let selected = new Map<string, string>(); selected = new Map();',
    'const direct = new Map();',
    'const copy = new Map(typed);',
  ]);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('source.ts:2 binding receipt');
  expect(result.stdout).toContain('source.ts:3 binding pending');
  expect(result.stdout).toContain('source.ts:4 binding reason');
  expect(result.stdout).toContain('source.ts:5 binding rows');
  expect(result.stdout).toContain('source.ts:6 binding value');
  expect(result.stdout).toContain('source.ts:7 return unchecked');
  expect(result.stdout).toContain('source.ts:8 assertion');
  expect(result.stdout).toContain('source.ts:13 evolving assigned');
  expect(result.stdout).toContain('source.ts:14 evolving ids');
  expect(result.stdout).toContain('source.ts:9 binding names unknown');
  expect(result.stdout).toContain('source.ts:10 return checked unknown');
  expect(result.stdout).toContain('source.ts:11 binding safe unknown');
  expect(result.stdout).not.toContain('source.ts:12 ');
  expect(result.stdout).toContain('source.ts:15 binding narrowed unknown');
  expect(result.stdout).toContain('source.ts:15 assertion any');
  expect(result.stdout).toContain('source.ts:16 binding typed unknown');
  expect(result.stdout).toContain('source.ts:17 construction Map');
  expect(result.stdout).toContain('source.ts:18 construction Map');
  expect(result.stdout).toContain('source.ts:20 construction Map');
  expect(result.stdout).toContain('source.ts:21 binding direct');
  expect(result.stdout).not.toContain('source.ts:21 construction');
  expect(result.stdout).toContain('source.ts:22 binding copy unknown');
}

function _rejectMissingTypes()
{
  const result = _audit(["import { read } from './missing.js';", 'const input = read();']);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('TS2307');
  expect(result.stdout).not.toContain('binding input');
}

test('finds inferred any even with strict mode and separates evolving variables', _recogniseLeaks);
test('reports unresolved imports before counting inferred types', _rejectMissingTypes);
test('uses the selected project compiler when it differs from the root', _checkProjectCompiler);

/** Check a generic's inferred result and leave an actual protocol status alone. */
function _inspectGenericReplies()
{
  const result = _audit([
    'export {};',
    'declare function read<T>(): Promise<T>;',
    'const pending = read();',
    'async function reply() { return await pending; }',
    'async function use() { const raw = await pending; return raw as string; }',
    'const statuses = new Map<string, "unknown">();',
    'const definite = read<{ id: number }>();',
    'function collect<T>(value: T) { return new Map<string, T>([["field", value]]); }',
    'try { throw new Error(); } catch (cause) { if (cause instanceof Error) console.log(cause); }',
    'const invalid: number = JSON.parse("false");',
    'const forced = JSON.parse("false") as string;',
  ]);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('source.ts:3 binding pending unknown');
  expect(result.stdout).toContain('source.ts:4 return reply unknown');
  expect(result.stdout).toContain('source.ts:5 binding raw unknown');
  expect(result.stdout).toContain('source.ts:5 assertion unknown');
  expect(result.stdout).not.toMatch(/source\.ts:(6|7|8|9)\b/u);
  expect(result.stdout).toContain('source.ts:10 assignment invalid any');
  expect(result.stdout).toContain('source.ts:11 assertion any');
}

test('finds inferred unknown and unvalidated assignments without flagging typed generics',
  _inspectGenericReplies);

function _refuseUncheckedValues()
{
  const lines = [
    'export {};',
    'const payload = JSON.parse("{}");',
    'function replies() { return Promise.reject().catch(() => new Map()); }',
  ];
  const result = _audit(lines, undefined, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stdout).toContain('binding payload any');
  expect(result.stdout).toContain('return replies any');
  expect(result.stdout).toContain('Checked 1 TypeScript files');
}

function _acceptValidatorOutput()
{
  const lines = [
    'export {};',
    'function read<Output>(text: string, validate: (value: string) => Output): Output {',
    '  return validate(text);',
    '}',
    'const parsed = read("3", Number);',
    'const fields = new Map<string, number>();',
    'fields.set("position", parsed);',
    "const status = 'unknown';",
  ];
  const result = _audit(lines, undefined, ['--check']);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('Checked 1 TypeScript files');
}

test('fails the check and reports all inferred leaks', _refuseUncheckedValues);
test('accepts inferred validator output and a status string', _acceptValidatorOutput);

function _checkOverwrittenTypes()
{
  const lines = [
    'export {};',
    'let count = 1;',
    'count = JSON.parse("2");',
    'function size(): number { return JSON.parse("4"); }',
    'const length = (): number => JSON.parse("6");',
    'async function name(): Promise<string> { return JSON.parse("7"); }',
    'function checked(): number { return Number("2"); }',
    'function untyped() { return JSON.parse("3"); }',
  ];
  const result = _audit(lines, undefined, ['--check']);
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('source.ts:3 assignment count any');
  expect(result.stdout).toContain('source.ts:4 return size any');
  expect(result.stdout).toContain('source.ts:5 return length any');
  expect(result.stdout).toContain('source.ts:6 return name any');
  expect(result.stdout).not.toContain('source.ts:7');
  expect(result.stdout.match(/source\.ts:8/gu)).toHaveLength(1);
}

test('detects unchecked assignments and return expressions hidden by annotations',
  _checkOverwrittenTypes);

function _checkPromiseResults()
{
  const result = _audit([
    '/// <reference lib="es2024.promise" />',
    'export {};',
    'declare function read<T>(): T;',
    'const pending = Promise.withResolvers();',
    'function deferred() { return Promise.withResolvers(); }',
    'function results() { return Promise.allSettled([read()]); }',
    'const receipts = Promise.allSettled([JSON.parse("1")]);',
  ], undefined, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stdout).toContain('source.ts:4 binding pending unknown');
  expect(result.stdout).toContain('source.ts:5 return deferred unknown');
  expect(result.stdout).toContain('source.ts:6 return results unknown');
  expect(result.stdout).toContain('source.ts:7 binding receipts any');
}

function _checkLiteralKeys()
{
  const result = _audit([
    'export {};',
    'declare function read<T>(): T;',
    'function quoted() { return { "payload": read() }; }',
    'const computed = { ["private-field"]: JSON.parse("{}") };',
    'const indexed = { 1: read() };',
    'const maps = { "cache": new Map() };',
  ], undefined, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stdout).toContain('source.ts:3 binding <property> unknown');
  expect(result.stdout).toContain('source.ts:4 binding <property> any');
  expect(result.stdout).toContain('source.ts:5 binding <property> unknown');
  expect(result.stdout).toContain('source.ts:6 binding <property> any');
  expect(result.stdout.match(/source\.ts:6 /gu)).toHaveLength(1);
  expect(result.stdout).not.toContain('private-field');
}

function _acceptNarrowResults()
{
  const result = _audit([
    '/// <reference lib="es2024.promise" />',
    'export {};',
    'const pending = Promise.withResolvers<number>();',
    'function deferred() { return Promise.withResolvers<string>(); }',
    'function settled() { return Promise.allSettled([pending.promise]); }',
    'const checked = { "payload": settled(), ["field"]: Number("1"), 1: deferred() };',
    'const maps = { "cache": new Map<string, number>() };',
  ], undefined, ['--check']);
  expect(result.status, result.stderr || result.stdout).toBe(0);
}

test('rejects unchecked promises inside resolvers and settled results', _checkPromiseResults);
test('checks literal property values without logging the keys', _checkLiteralKeys);
test('accepts concrete promise results and literal properties', _acceptNarrowResults);
