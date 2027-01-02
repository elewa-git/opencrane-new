/** @file Verify TypeScript syntax rules, move eligibility and the Git comparison used in CI. */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { commitBase } from '../test/support/git-repository.mjs';
import { inspectTypeScript, syntaxChanges } from './typescript.mjs';

const file = 'libs/people/main/src/members.ts';
const fixture = 'tests/fixtures/members/src/members.ts';

function issues(code, path = file)
{
  return inspectTypeScript(new Map([[path, code]]));
}

function rejects(rule, code)
{
  const findings = issues(code);
  assert.ok(findings.some(issue => issue.rule === rule), JSON.stringify({ rule, code, findings }));
}

function functions()
{
  rejects('named-function', 'items.forEach((item) => save(item));');
  rejects('named-function', 'export default function ()\n{}');
  rejects('named-function', 'setTimeout(function () { work(); }, 100);');
  rejects('function-brace', 'function save() {\n  send();\n}');
  rejects('function-brace', 'const load = async function read() { return 1; }');
  rejects('class-brace', 'class Page extends Screen {\n}');
  rejects('function-brace', 'class Page\n{\n get label() { return 1; }\n}');
  rejects('parameter-limit', 'function save(a,b,c,d,e,f)\n{}');
  rejects('parameter-object', 'function save(input: { name: string })\n{}');
  assert.deepEqual(issues('function save(this: View, a,b,c,d,e)\n{}'), []);
  assert.deepEqual(issues('class Page\n{\n  save(value: NewMember)\n  {\n    submit(value);\n  }\n}'), []);
}
test('require named functions, clear opening braces and at most five arguments', functions);

function branches()
{
  rejects('if-body', 'if (active) return;');
  rejects('if-body', 'if (active) { return; }');
  rejects('decisions', 'if (first) return; if (second) return;');
  rejects('decisions', 'const one = ok ? a : b, two = ready ? c : d;');
  rejects('nested-ternary', 'const result = possible ? (ok ? a : b) : c;');
  rejects('nested-ternary', 'const result = possible ? a :\n  ok ? b : c;');
  assert.deepEqual(issues('if (active && owner)\n  return;'), []);
  assert.deepEqual(issues('if (active) {\n  return;\n}'), []);
  assert.deepEqual(issues('if (active)\n{\n  return;\n}'), []);
  assert.deepEqual(issues('if (\n  active\n)\n  return;'), []);
}
test('count decisions and executable bodies by their actual token lines', branches);

function chains()
{
  rejects('call-chain', 'const ids = items.filter(available)\n  .map(id);');
  rejects('call-chain', 'const text = (input.trim()).toLowerCase();');
  rejects('call-chain', "const ids = items['filter'](ok)?.map(id);");
  rejects('collection-steps', 'send(left.map(name), right.filter(valid));');
  rejects('collection-callback', 'items.map(function id(item)\n{\n  return item.id;\n});');
  assert.deepEqual(issues('const active = items.filter(isActive);\nconst ids = active.map(memberId);'), []);
  assert.deepEqual(issues('const page = input.members.map(formatters.label);'), []);
  assert.deepEqual(issues('type Visit = (member: Member) => void;'), []);
}
test('separate chained calls, collection steps and inline callbacks', chains);

const spec = 'apps/web/src/app/account.component.spec.ts';
const suite = 'apps/server/test/account.test.ts';
const vitest = "import { expect } from 'vitest';\n";

function directAssertions()
{
  assert.deepEqual(issues(vitest + 'expect(value).toEqual(expected);', suite), []);
  assert.deepEqual(issues(vitest + 'expect(value).not.toBeNull();', fixture), []);
  assert.deepEqual(issues(vitest + 'await expect(load()).resolves.not.toBeNull();', spec), []);
  const renamed = "import { expect as verify } from 'vitest';\n";
  assert.deepEqual(issues(renamed + 'await verify(load()).rejects.toThrow();', suite), []);
}
test('allow direct Vitest assertions in suites and their shared fixtures', directAssertions);

function ordinaryCalls()
{
  const cases = [
    [file, vitest + 'expect(value).toEqual(expected);'],
    [suite, "import { expect } from 'other';\nexpect(value).toEqual(expected);"],
    [suite, "import type { expect } from 'vitest';\nexpect(value).toEqual(expected);"],
    [suite, vitest + 'function check(expect)\n{\n  expect(value).toEqual(expected);\n}'],
    [suite, vitest + 'expect(value).result.toEqual(expected);'],
    [suite, vitest + 'expect(value).save();'],
    [suite, vitest + 'expect(value).toString();'],
    [suite, vitest + 'expect(value).toUpperCase();'],
    [suite, vitest + 'expect(value).toInventedMatcher();'],
    [suite, vitest + 'expect(value).toEqual?.(expected);'],
    [suite, vitest + 'expect?.(value).toEqual(expected);'],
    [suite, vitest + 'expect(value)?.not.toBeNull();'],
    [suite, vitest + 'expect(value).toBe(true).save();'],
    [suite, vitest + 'expect(input.trim().toLowerCase()).toEqual(expected);'],
    [suite, vitest + 'expect(value).toEqual(input.trim().toLowerCase());'],
  ];
  for (const [path, code] of cases)
  {
    const findings = issues(code, path);
    assert.equal(findings.length, 1, code);
    assert.equal(findings[0].rule, 'call-chain', code);
  }
}
test('keep ordinary chains visible even inside a Vitest assertion', ordinaryCalls);

function contractTypes()
{
  rejects('public-type', 'export interface Member { id: string }');
  rejects('public-type', 'export type Member = string;');
  rejects('public-type', 'interface Member {}\nexport type { Member as PublicMember };');
  rejects('public-type', 'type Member = string;\nexport { type Member };');
  assert.deepEqual(issues('type Internal = string;'), []);
  assert.deepEqual(issues('export type Member = string;', file.replace('.ts', '.types.ts')), []);
  assert.deepEqual(issues('export type Member = string;', file.replace('.ts', '.model.ts')), []);
  const logic = issues('export type Member = string;', file.replace('.ts', '.logic.ts'));
  assert.equal(logic[0]?.rule, 'public-type');
  assert.deepEqual(issues('export interface Member {}', file.replace('.ts', '.d.ts')), []);
  const text = "// if (a) return; class Thing {\nconst sample = 'a.map(x => x).filter(y => y)';";
  assert.deepEqual(issues(text), []);
}
test('require exported contracts in type modules and ignore documentation, strings and type signatures', contractTypes);

const old = "import { start, stop } from './run.ts';\nexport function work() { start(); stop(); }";
const moved = "import { start } from './start.ts';\nimport { stop } from './stop.ts';\n" +
  '/** Run the fixture to completion. */\nexport function work() { start(); stop(); }';

function moves()
{
  const before = new Map([[file, old]]);
  const after = new Map([[fixture, moved]]);
  assert.deepEqual(syntaxChanges(before, after), []);
  assert.deepEqual(syntaxChanges(before, new Map([[file, '\n' + old]])), []);
  assert.equal(syntaxChanges(before, new Map([...after, [file, old]])).length, 1);
  assert.equal(syntaxChanges(before, new Map([...after, ['apps/test/copy.ts', moved]])).length, 1);
  const changed = moved.replace('start(); stop();', 'stop(); start();');
  assert.equal(syntaxChanges(before, new Map([[fixture, changed]])).length, 1);
  const renamed = moved.replace('import { start }', 'import { begin as start }');
  assert.equal(syntaxChanges(before, new Map([[fixture, renamed]])).length, 1);
}
test('only a single unchanged move can retain its previous syntax findings', moves);

function cli()
{
  const cwd = mkdtempSync(join(tmpdir(), 'typescript-quality-'));
  const checker = fileURLToPath(new URL('./typescript.mjs', import.meta.url));
  const original = join(cwd, file);
  const next = join(cwd, fixture);
  try
  {
    execFileSync('git', ['init', '--quiet'], { cwd });
    mkdirSync(dirname(original), { recursive: true });
    mkdirSync(dirname(next), { recursive: true });
    writeFileSync(original, old);
    const env = { ...process.env, QUALITY_BASE_SHA: commitBase(cwd) };
    const options = { cwd, env, encoding: 'utf8' };
    renameSync(original, next);
    writeFileSync(next, moved);
    const move = spawnSync(process.execPath, [checker], options);
    assert.equal(move.status, 0, move.stderr);
    assert.match(move.stdout, /function-brace \| 1 \| 0/u);
    const strict = spawnSync(process.execPath, [checker, '--strict'], options);
    assert.equal(strict.status, 1);
    assert.match(strict.stderr, /function-brace/u);
    const summary = join(cwd, 'result.md');
    env.QUALITY_STEP_SUMMARY = summary;
    writeFileSync(next, moved + "\nif (status === 'private-value') go();");
    const edited = spawnSync(process.execPath, [checker], options);
    assert.equal(edited.status, 1);
    assert.ok(edited.stderr.includes(fixture));
    assert.match(edited.stderr, /if-body/u);
    assert.doesNotMatch(edited.stderr, /private-value/u);
    const counts = readFileSync(summary, 'utf8');
    assert.match(counts, /if-body \| 1 \| 1/u);
    assert.match(counts, /function-brace \| 1 \| 1/u);
    assert.doesNotMatch(counts, /private-value/u);
  }
  finally
  {
    rmSync(cwd, { recursive: true, force: true });
  }
}
test('compare a deleted file and an unstaged fixture against the Git revision', cli);

function extraction()
{
  const original = 'libs/events/main/src/data.ts';
  const destination = 'libs/events/tools/catalogue/src/discovery.ts';
  const left = 'export const retained = true;';
  const fields = [];
  for (let i = 0; i < 8; i++)
    fields.push('export const item' + i + ' = z.string().trim();');
  const codecs = fields.join('\n');
  const before = new Map([[original, left + '\n' + codecs]]);
  const after = new Map([[original, left], [destination, codecs]]);
  assert.deepEqual(syntaxChanges(before, after), []);
  after.set(destination, codecs.replace('item0 = z.string()', 'item0 = z.number()'));
  assert.equal(syntaxChanges(before, after).length, 1);
  after.set(destination, codecs);
  after.set(original, left + '\n' + codecs);
  assert.equal(syntaxChanges(before, after).length, 8);
  after.set(original, left);
  after.set('libs/events/other/src/copy.ts', codecs);
  assert.equal(syntaxChanges(before, after).length, 16);
}
test('follow only uniquely named declarations extracted verbatim in the same domain', extraction);

function protectedNames()
{
  const contract = 'export interface Member { id: string }';
  const typed = new Map([['libs/people/main/src/member.types.ts', contract]]);
  const misplaced = new Map([[file, contract]]);
  const blocked = syntaxChanges(typed, misplaced);
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].rule, 'public-type');
}
test('moving a type out of a type module cannot create its own allowance', protectedNames);

function publicAndPrivate()
{
  const source = 'libs/events/main/src/data.ts';
  const local = 'libs/events/main/src/other.ts';
  const destination = 'libs/events/fields/src/fields.ts';
  const exported = 'export const id = z.string().min(1);';
  const unchanged = 'const id = z.string().min(1);';
  const before = new Map([[source, exported], [local, unchanged]]);
  const after = new Map([[source, ''], [local, unchanged], [destination, exported]]);
  assert.deepEqual(syntaxChanges(before, after), []);
  const duplicate = 'libs/events/fields/src/copy.ts';
  after.set(duplicate, exported);
  assert.equal(syntaxChanges(before, after).length, 2);
  after.delete(duplicate);
  after.set(destination, exported.replace('min(1)', 'min(2)'));
  assert.equal(syntaxChanges(before, after).length, 1);
}
test('an unrelated local id cannot hide a second exported id or an edited schema', publicAndPrivate);
