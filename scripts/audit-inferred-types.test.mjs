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

/** Require the same finding when a caller forwards a caught value under its own name. */
function _checkShorthand()
{
  const result = _audit([
    'export {};',
    'try { throw new Error("private fixture"); }',
    'catch (cause) {',
    '  const unchecked = { cause };',
    '  const explicit = { cause: cause };',
    '  const nested = { options: { cause } };',
    '  if (cause instanceof Error) {',
    '    const checked = { cause };',
    '  }',
    '}',
    'const payload = JSON.parse("1");',
    'const reply = { payload };',
    'const pending = Promise.resolve<unknown>(1);',
    'const task = { pending };',
  ], undefined, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).not.toContain('error TS');
  expect(result.stdout).toContain('source.ts:4 binding cause unknown');
  expect(result.stdout).toContain('source.ts:5 binding cause unknown');
  expect(result.stdout).toContain('source.ts:6 binding cause unknown');
  expect(result.stdout).not.toContain('source.ts:8 ');
  expect(result.stdout).toContain('source.ts:12 binding payload any');
  expect(result.stdout).toContain('source.ts:14 binding pending unknown');
  expect(result.stdout).not.toContain('private fixture');
}

/** A caught primitive or Error may be shared after the caller has checked its type. */
function _acceptCheckedShorthand()
{
  const result = _audit([
    'export {};',
    'try { throw "failed"; } catch (cause) {',
    '  if (typeof cause === "string") new Error("failed", { cause });',
    '  if (cause instanceof Error) console.log({ cause });',
    '}',
    'const sequence = 7;',
    'const receipt = { sequence };',
  ], undefined, ['--check']);
  expect(result.status, result.stderr || result.stdout).toBe(0);
}

test('checks shorthand fields with the same rules as explicit fields', _checkShorthand);
test('accepts narrowed shorthand fields and concrete command data', _acceptCheckedShorthand);

/** Preserve the caught value as the native cause, even when it is not an Error. */
function _preserveNativeCause()
{
  const result = _audit([
    'export {};',
    'try { throw 3; }',
    'catch (cause) {',
    '  const failure = new Error("failed", { cause });',
    '  const aggregate = new AggregateError([cause], "failed", { cause });',
    '}',
    'try { throw null; }',
    'catch (failure) {',
    '  const wrapped = new Error("failed", { cause: failure });',
    '  const aggregate = new AggregateError([failure], "failed", { cause: failure });',
    '}',
  ], undefined, ['--check']);
  expect(result.status, result.stderr || result.stdout).toBe(0);
}

/** An unchecked field keeps its finding outside the native constructor's own options. */
function _checkOtherCauses()
{
  const result = _audit([
    'export {};',
    'function shadow(Error: ErrorConstructor, AggregateError: AggregateErrorConstructor) {',
    '  try { throw null; } catch (cause) {',
    '    new Error("failed", { cause });',
    '    new AggregateError([], "failed", { cause: cause });',
    '  }',
    '}',
    'const Alias = Error;',
    'const input = JSON.parse("1");',
    'try { throw 3; } catch (cause) {',
    '  const options = { cause };',
    '  new Error("failed", options);',
    '  new Error("failed", { cause: (cause) });',
    '  new Error("failed", { cause: input });',
    '  new Error("failed", { ...{}, cause });',
    '  new Error("failed", { cause: { cause } });',
    '  new Alias("failed", { cause });',
    '  new AggregateError([{ cause }], "failed");',
    '  Error("failed", { cause });',
    '}',
  ], undefined, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).not.toContain('error TS');
  for (const line of [4, 5, 11, 13, 15, 16, 17, 18, 19])
    expect(result.stdout).toContain('source.ts:' + line + ' binding cause unknown');
  expect(result.stdout).toContain('source.ts:14 binding cause any');
}

test('keeps the caught rejection as a native error cause', _preserveNativeCause);
test('still reports unchecked causes outside direct native error options', _checkOtherCauses);

/** Resolve the same empty error class whether it lives beside the caller or in another module. */
function _writeNativeSubclass(root)
{
  const source = 'export class MissingIdentity extends Error {}';
  writeFileSync(join(root, 'identity.ts'), source);
}

function _acceptInheritedCause()
{
  const result = _audit([
    'import { MissingIdentity } from "./identity";',
    'class MissingReceipt extends Error {}',
    'class CleanupFailed extends AggregateError {}',
    'try { throw null; } catch (cause) {',
    '  new MissingIdentity("failed", { cause });',
    '  new MissingReceipt("failed", { cause: cause });',
    '  new CleanupFailed([], "failed", { cause });',
    '}',
  ], _writeNativeSubclass, ['--check']);
  expect(result.status, result.stderr || result.stdout).toBe(0);
}

/** Constructor code, decorators, fields and indirect inheritance all need independent review. */
function _rejectCustomCause()
{
  const result = _audit([
    'export {};',
    'class Forwarded extends Error {',
    '  constructor(message: string, options: ErrorOptions) { super(message, options); }',
    '}',
    'class Fields extends Error { kind = "failure"; }',
    'class Plain extends Error {}',
    'class Indirect extends Plain {}',
    'declare function decorate(target: object): void;',
    '@decorate class Decorated extends Error {}',
    'const Base = Error;',
    'class Alias extends Base {}',
    'try { throw 3; } catch (cause) {',
    '  new Forwarded("failed", { cause });',
    '  new Fields("failed", { cause });',
    '  new Indirect("failed", { cause: cause });',
    '  new Decorated("failed", { cause });',
    '  new Alias("failed", { cause });',
    '}',
  ], undefined, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).not.toContain('error TS');
  for (const line of [13, 14, 15, 16, 17])
    expect(result.stdout).toContain('source.ts:' + line + ' binding cause unknown');
}

test('keeps the native cause for an empty direct subclass', _acceptInheritedCause);
test('requires a checked cause for a custom subclass', _rejectCustomCause);

/** A fixed message can hide sensitive details while leaving the original rejection intact. */
function _acceptFixedMessage()
{
  const result = _audit([
    'export {};',
    'class Refused extends Error {',
    '  readonly refused = this.cause instanceof TypeError;',
    '  constructor(details?: ErrorOptions) { super("refused", details); }',
    '}',
    'try { throw null; } catch (cause) {',
    '  new Refused({ cause });',
    '  new Refused({ cause: cause });',
    '}',
  ], undefined, ['--check']);
  expect(result.status, result.stderr || result.stdout).toBe(0);
}

/** Reject copied, inspected or stored options even when the constructor calls super. */
function _rejectChangedOptions()
{
  const result = _audit([
    'export {};',
    'type Details = ErrorOptions;',
    'class Copied extends Error {',
    '  constructor(value: ErrorOptions) { super("failed", { ...value }); }',
    '}',
    'class Inspected extends Error {',
    '  constructor(value: ErrorOptions) { super(String(value.cause), value); }',
    '}',
    'class Stored extends Error {',
    '  constructor(readonly value: ErrorOptions) { super("failed", value); }',
    '}',
    'class Changed extends Error {',
    '  constructor(value: ErrorOptions) { super("failed", value); value.cause = null; }',
    '}',
    'class Aliased extends Error {',
    '  constructor(value: Details) { super("failed", value); }',
    '}',
    'try { throw null; } catch (cause) {',
    '  new Copied({ cause });',
    '  new Inspected({ cause });',
    '  new Stored({ cause: cause });',
    '  new Changed({ cause });',
    '  new Aliased({ cause });',
    '}',
  ], undefined, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).not.toContain('error TS');
  for (const line of [19, 20, 21, 22, 23])
    expect(result.stdout).toContain('source.ts:' + line + ' binding cause unknown');
}

test('accepts direct native options with a fixed message', _acceptFixedMessage);
test('checks native options that custom code can inspect or change', _rejectChangedOptions);

/** A field can still replace or expose the caught value after super has run. */
function _rejectChangedCause()
{
  const forward = '  constructor(options: ErrorOptions) { super("failed", options); }';
  const result = _audit([
    'export {};',
    'class Overwritten extends Error {',
    '  override cause = "lost";',
    forward,
    '}',
    'class Assigned extends Error {',
    '  readonly marker = (this.cause = undefined);',
    forward,
    '}',
    'class Leaked extends Error {',
    '  readonly reference = this;',
    forward,
    '}',
    'class Forwarded extends Error {',
    '  readonly stackCopy = Object.assign(this, { cause: false });',
    forward,
    '}',
    'declare function mark(target: undefined, context: ClassFieldDecoratorContext): void;',
    'class Decorated extends Error {',
    '  @mark readonly marker = false;',
    forward,
    '}',
    'try { throw new Error("failed"); } catch (cause) {',
    '  new Overwritten({ cause });',
    '  new Assigned({ cause });',
    '  new Leaked({ cause });',
    '  new Forwarded({ cause });',
    '  new Decorated({ cause });',
    '}',
  ], undefined, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).not.toContain('error TS');
  for (const line of [24, 25, 26, 27, 28])
    expect(result.stdout).toContain('source.ts:' + line + ' binding cause unknown');
}

test('rejects fields that can replace or leak a native cause', _rejectChangedCause);

/** A declaration alone cannot prove what a third-party constructor does at run time. */
function _writeExternalDeclaration(root)
{
  const code = 'export declare class External extends Error {}';
  writeFileSync(join(root, 'external.d.ts'), code);
}

function _checkExternalErrors()
{
  const result = _audit([
    'import { External } from "./external";',
    'declare class Local extends Error {}',
    'try { throw 3; } catch (cause) {',
    '  new External("external", { cause });',
    '  new Local("local", { cause });',
    '}',
  ], _writeExternalDeclaration, ['--check']);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stdout).toContain('source.ts:4 binding cause unknown');
  expect(result.stdout).toContain('source.ts:5 binding cause unknown');
}

test('checks causes supplied to declaration-only errors', _checkExternalErrors);
