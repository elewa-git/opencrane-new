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

function _auditSelectedFields()
{
  const account = "export interface Account { db: object; network?: object; status: 'ready' | 'held' }";
  _write('account.ts', account);
  _write('reader.ts', [
    "import type { Account } from './account.ts';",
    "interface Renewal extends Pick<Account, 'db' | 'network'> {}",
    "type Summary = Pick<Account, 'db' | 'status'>;",
    "interface Dictionary extends Pick<Record<string, number>, 'left' | 'right'> {}",
    "type Direction = 'left' | 'right';",
  ].join('\n'));
  const result = _check('--audit', 'reader.ts');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('Checked 1 TypeScript files');
  expect(result.stdout).not.toContain('account.ts:');
  expect(result.stdout).not.toContain('reader.ts:2 union');
  expect(result.stdout).not.toContain('reader.ts:3 union');
  expect(result.stdout).toContain("reader.ts:4 union 'left'");
  expect(result.stdout).toContain("reader.ts:5 union 'right'");
}

test('checks imported field names without reporting unselected files', _auditSelectedFields);

function _auditWrappedArrays()
{
  _write('states.ts', [
    "import { z as schema } from 'zod';",
    "schema.enum(['open', 'closed'] as const);",
    "schema['enum']((['saved' as const, 'draft']));",
    "(schema['literal'])('allowed' as const);",
    "(['active', 'suspended'] as const).includes(value);",
    "(['invited'] satisfies string[])['includes'](value);",
    "const labels = ['Name', 'Owner'] as const;",
    "(['Members'] as const).join(', ');",
    "schema.literal(Status.Active, 'Invalid status');",
    "schema[factory]('dynamic');",
  ].join('\n'));
  const result = _check('--audit');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("states.ts:2 schema 'open'");
  expect(result.stdout).toContain("states.ts:2 schema 'closed'");
  expect(result.stdout).toContain("states.ts:3 schema 'saved'");
  expect(result.stdout).toContain("states.ts:3 schema 'draft'");
  expect(result.stdout).toContain("states.ts:4 schema 'allowed'");
  expect(result.stdout).toContain("states.ts:5 comparison 'active'");
  expect(result.stdout).toContain("states.ts:5 comparison 'suspended'");
  expect(result.stdout).toContain("states.ts:6 comparison 'invited'");
  expect(result.stdout).not.toMatch(/states\.ts:(7|8|9|10)\b|'enum'|'literal'|'includes'/u);
}

function _auditSchemaAliases()
{
  _write('aliases.ts', [
    "import { enum as choices, literal as exactly } from 'zod/v4';",
    "import { z as check } from 'zod';",
    "import { literal as text } from './labels';",
    "const oneOf = choices;",
    "const fixed = check['literal'];",
    "oneOf(['open', 'closed'] as const);",
    "exactly('saved');",
    "fixed('draft');",
    "text('Member');",
    "function other(exactly) { return exactly('local'); }",
    "let mutable = choices; mutable(['unrelated']);",
  ].join('\n'));
  const result = _check('--audit');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("aliases.ts:6 schema 'closed'");
  expect(result.stdout).toContain("aliases.ts:7 schema 'saved'");
  expect(result.stdout).toContain("aliases.ts:8 schema 'draft'");
  expect(result.stdout).not.toMatch(/aliases\.ts:(9|10|11)\b/u);
}

test('audits wrapped arrays and bracketed choices without treating labels as decisions',
  _auditWrappedArrays);
test('follows imported and local Zod aliases without confusing shadowed names', _auditSchemaAliases);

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

function _auditDiscriminants()
{
  _write('reply.ts', [
    "type Reply = { status: 'open' } | { status: 'closed' };",
    "type Ready = Extract<Reply, { 'status': ('open') }>;",
    "interface ErrorDetail { readonly failureReason?: 'refused' }",
    "type ByStatus = Reply['status'];",
    "type Message = { label: 'Ready' };",
    "type Scope = { [key: string]: 'status' };",
    "type Closed = { status: typeof Status.Closed };",
    "type Keys = { ['status']: string };",
    "type Held = { ['status']: 'held' };",
  ].join('\n'));
  const result = _check('--audit');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("reply.ts:1 discriminant 'open'");
  expect(result.stdout).toContain("reply.ts:1 discriminant 'closed'");
  expect(result.stdout).toContain("reply.ts:2 discriminant 'open'");
  expect(result.stdout).toContain("reply.ts:3 discriminant 'refused'");
  expect(result.stdout).toContain("reply.ts:9 discriminant 'held'");
  expect(result.stdout).not.toMatch(/reply\.ts:[4-8]\b/u);
}

test('flags decision fields in separate union branches and type filters', _auditDiscriminants);
test('rejects explicit any in tracked and new files, including tests', _rejectExplicitAny);
test('allows the word any in data, comments and names', _distinguishData);
test('locates decision strings in a selected file for review', _auditBranches);
test('rejects unknown contracts and permits domain strings and generics', _rejectUnknownContracts);

function _rejectOpenSchemas()
{
  _write('schemas.ts', [
    "import { z as check, unknown as raw, object as shape } from 'zod';",
    "import * as validators from 'zod/v4';",
    "import schema from 'zod';",
    'const entry = check.array(check.unknown());',
    'const details = validators.looseObject({});',
    'const reply = schema.any();',
    'const payload = raw();',
    'const open = shape({})',
    '  .passthrough();',
    'const fields = validators.z.object({}).passthrough();',
    "const indexed = check['any']();",
    'const saved = check.object({});',
    'const extras = saved.passthrough();',
    'const wrapped = (check.object({})).passthrough();',
    'const local = (shape({}));',
    'const nested = ((local).passthrough)();',
  ].join('\n'));
  const result = _check('--contracts');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('schemas.ts:4 Zod unknown()');
  expect(result.stderr).toContain('schemas.ts:5 Zod looseObject()');
  expect(result.stderr).toContain('schemas.ts:6 Zod any()');
  expect(result.stderr).toContain('schemas.ts:7 Zod unknown()');
  expect(result.stderr).toContain('schemas.ts:9 Zod passthrough()');
  expect(result.stderr).toContain('schemas.ts:10 Zod passthrough()');
  expect(result.stderr).toContain('schemas.ts:11 Zod any()');
  expect(result.stderr).toContain('schemas.ts:13 Zod passthrough()');
  expect(result.stderr).toContain('schemas.ts:14 Zod passthrough()');
  expect(result.stderr).toContain('schemas.ts:16 Zod passthrough()');
  expect(result.stdout).toContain('0 explicit any types');
  expect(result.stdout).toContain('0 explicit unknown types');
}

function _allowCheckedSchemas()
{
  _write('safe.ts', [
    "import { z } from 'zod';",
    "import { z as other } from './helpers';",
    "const status = z.enum(['unknown', 'any']);",
    "const checked = z.object({ any: z.string(), unknown: z.boolean() });",
    'const example = "z.unknown()"; // z.any()',
    'const expected = expect.any(String);',
    'const proxy = other.object({}).passthrough();',
    'const otherSchema = other.object({});',
    'const unrelated = otherSchema.passthrough();',
    'function nested(z) { return z.looseObject({}); }',
  ].join('\n'));
  const result = _check('--contracts');
  expect(result.status, result.stderr).toBe(0);
}

function _keepSyntaxCounts()
{
  _write('sample.ts', [
    "import { z } from 'zod';",
    "const state = z.literal('unknown');",
    'const raw = z.any();',
  ].join('\n'));
  expect(_check().status).toBe(0);
  const audit = _check('--audit');
  expect(audit.status, audit.stderr).toBe(0);
  expect(audit.stdout).toContain("sample.ts:2 schema 'unknown'");
  _write('other.ts', 'type Value = Map<string, Promise<any | unknown>>;');
  const result = _check('--contracts');
  expect(result.stderr).toContain('sample.ts:3 Zod any()');
  expect(result.stdout).toContain('1 explicit any types');
  expect(result.stdout).toContain('1 explicit unknown types');
}

test('reports open Zod factories at their calls, including imported aliases', _rejectOpenSchemas);
test('allows checked fields, wire strings, unrelated calls and shadowed names', _allowCheckedSchemas);
test('keeps Zod findings separate from syntax and the decision audit', _keepSyntaxCounts);

function _auditDecisionValues()
{
  _write('policy.ts', [
    "function apply(mode = 'manual') { state = 'approved'; }",
    "const request = { action: 'approve', message: 'Choose' };",
    "const next = previous ?? 'pending';",
    "settings.role ||= 'reader';",
    "const status = available ? 'open' : 'closed';",
    "const description = 'Shown to the member';",
    "const Role = { Reader: 'reader' } as const;",
    "const body = `${enabled ? 'active' : 'paused'}`;",
    "const fields = switcher.includes('ready');",
    "const modes = ['active', 'paused'].includes(mode);",
    "const answer = schema.default('allowed');",
    "if (request.method === 'POST') save();",
    "const { reason = 'revoked' } = options;",
    "const event = { type: 'grant.given' as const };",
  ].join('\n'));
  const result = _check('--audit');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("policy.ts:1 default 'manual'");
  expect(result.stdout).toContain("policy.ts:1 assignment 'approved'");
  expect(result.stdout).toContain("policy.ts:2 assignment 'approve'");
  expect(result.stdout).toContain("policy.ts:3 default 'pending'");
  expect(result.stdout).toContain("policy.ts:4 default 'reader'");
  expect(result.stdout).toContain("policy.ts:5 choice 'closed'");
  expect(result.stdout).toContain("policy.ts:8 choice 'active'");
  expect(result.stdout).toContain("policy.ts:10 comparison 'paused'");
  expect(result.stdout).toContain("policy.ts:11 default 'allowed'");
  expect(result.stdout).toContain("policy.ts:13 default 'revoked'");
  expect(result.stdout).toContain("policy.ts:14 assignment 'grant.given'");
  expect(result.stdout).not.toMatch(/policy\.ts:(6|7|9|12)\b|Choose/u);
}

test('audits defaults, assignments and template choices without flagging named values',
  _auditDecisionValues);

function _separatePresentation()
{
  _write('display.ts', [
    "document.title = 'OpenCrane';",
    "document.title = ready ? 'Hide' : 'Show';",
    "const label = enabled ? 'Disable' : 'Enable';",
    "view.textContent = action === 'close' ? 'Close' : 'Cancel';",
    "operation = 'grant';",
    "settings.mode = 'manual';",
    "settings['reviewStatus'] = 'waiting' as const;",
    "const event = { type: 'grant.given' };",
    "const choice = active ? 'granted' : 'refused';",
    "settings['step'] ??= 'survey';",
    "const state = { role: 'admin' };",
    "if (document.title === 'start') load();",
  ].join('\n'));
  const result = _check('--audit');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).not.toMatch(/OpenCrane|Hide|Show|Disable|Enable|Close|Cancel/u);
  expect(result.stdout).toContain("display.ts:4 comparison 'close'");
  expect(result.stdout).toContain("display.ts:5 assignment 'grant'");
  expect(result.stdout).toContain("display.ts:6 assignment 'manual'");
  expect(result.stdout).toContain("display.ts:7 assignment 'waiting'");
  expect(result.stdout).toContain("display.ts:8 assignment 'grant.given'");
  expect(result.stdout).toContain("display.ts:9 choice 'granted'");
  expect(result.stdout).toContain("display.ts:9 choice 'refused'");
  expect(result.stdout).toContain("display.ts:10 default 'survey'");
  expect(result.stdout).toContain("display.ts:11 assignment 'admin'");
  expect(result.stdout).toContain("display.ts:12 comparison 'start'");
}

test('separate visible text from decisions in TypeScript', _separatePresentation);

function _signalChoices()
{
  _write('policy.store.ts', [
    "import { signal as writable, type WritableSignal } from '@angular/core';",
    "import * as angular from '@angular/core';",
    'const create = writable;',
    "const phase = create('draft');",
    "phase.set('review');",
    'class PolicyStore {',
    "  private readonly stateValue = writable<PageState>('loading');",
    "  private readonly kindValue = angular.signal<Fact['kind']>('fact');",
    '  private readonly entry: WritableSignal<WorkspaceEntry>;',
    "  constructor() { this.entry = writable<WorkspaceEntry>('checking'); }",
    '  update() {',
    "    this.stateValue.set('saving' as const);",
    "    this.kindValue.set('preference');",
    "    this.entry.set('failed');",
    '    const local = this.stateValue;',
    "    local.set('ready');",
    '    this.stateValue.set(PageState.Saved);',
    '  }',
    '}',
  ].join('\n'));
  const result = _check('--audit');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("policy.store.ts:4 signal 'draft'");
  expect(result.stdout).toContain("policy.store.ts:5 signal 'review'");
  expect(result.stdout).toContain("policy.store.ts:7 signal 'loading'");
  expect(result.stdout).toContain("policy.store.ts:8 signal 'fact'");
  expect(result.stdout).toContain("policy.store.ts:10 signal 'checking'");
  expect(result.stdout).toContain("policy.store.ts:12 signal 'saving'");
  expect(result.stdout).toContain("policy.store.ts:13 signal 'preference'");
  expect(result.stdout).toContain("policy.store.ts:14 signal 'failed'");
  expect(result.stdout).toContain("policy.store.ts:16 signal 'ready'");
  expect(result.stdout).not.toContain('policy.store.ts:17');
}

function _otherStrings()
{
  _write('labels.store.ts', [
    "import { signal } from '@angular/core';",
    "import { signal as unrelated } from './other';",
    "const title = signal('welcome');",
    "title.set('updated');",
    "const messageValue = signal('Loading tools…');",
    "messageValue.set('waiting');",
    "const html = signal<string>('');",
    "html.set('small');",
    "const state = unrelated('initial');",
    "state.set('saved');",
    "function shadow(signal) { const mode = signal('manual'); mode.set('auto'); }",
    "const entries = new Map(); entries.set('pending', 'not a signal');",
    "options.set('mode');",
    "const status = signal(Status.Ready); status.set(Status.Saved);",
  ].join('\n'));
  const result = _check('--audit');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).not.toContain('labels.store.ts:');
}

test('checks Angular signal defaults and writes through local aliases', _signalChoices);
test('leaves text, unrelated calls, shadowed factories and named values alone', _otherStrings);
