/** @file Exercise the Protocol gate with real TypeScript projects in a temporary Git checkout. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const tool = resolve(import.meta.dirname, 'protocol-types.mjs');
const library = 'libs/protocol/people/invitations';
const source = library + '/src/invitation.ts';
const fixture = library + '/test/invitation.test.mts';
const config = library + '/tsconfig.json';
const valid = 'export const accepted = true;';
const options = { strict: true, types: [], skipLibCheck: true, target: 'ES2023' };

function write(folder, path, contents)
{
  const target = join(folder, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents);
}

function checkout(context)
{
  const folder = mkdtempSync(join(tmpdir(), 'protocol-types-'));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: folder });
  write(folder, 'tsconfig.base.json', JSON.stringify({ compilerOptions: options }));
  for (const packagePath of ['libs/protocol/main', 'libs/protocol/agents/onboarding', library])
  {
    const extendsPath = packagePath === 'libs/protocol/main' ? '../../../' : '../../../../';
    const settings = { extends: extendsPath + 'tsconfig.base.json', include: ['src', 'test'] };
    write(folder, packagePath + '/package.json', '{}');
    write(folder, packagePath + '/tsconfig.json', JSON.stringify(settings));
    write(folder, packagePath + '/src/contract.ts', valid);
  }
  return folder;
}

function check(cwd)
{
  const result = spawnSync(process.execPath, [tool], { cwd, encoding: 'utf8' });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

function newPackage(context)
{
  const folder = checkout(context);
  write(folder, source, 'export type Reply = unknown;');
  write(folder, fixture, 'export const parsed = JSON.parse("{}");');
  const result = check(folder);
  assert.equal(result.status, 1, result.output);
  assert.ok(result.output.includes(source + ':1 explicit unknown'), result.output);
  assert.ok(result.output.includes(fixture + ':1 binding parsed any'), result.output);
}

test('reject explicit and inferred contract gaps in a new nested Protocol package', newPackage);

function excludedFile(context)
{
  const folder = checkout(context);
  const settings = { compilerOptions: options, include: ['src'] };
  write(folder, config, JSON.stringify(settings));
  write(folder, fixture, valid);
  const result = check(folder);
  assert.equal(result.status, 1, result.output);
  assert.ok(result.output.includes(fixture), result.output);
  assert.ok(result.output.includes(config), result.output);
}

test('require every Protocol test in the compiler inputs of its own workspace', excludedFile);

function rejectSettings(context, compilerOptions)
{
  const folder = checkout(context);
  write(folder, config, JSON.stringify({ compilerOptions, include: ['src'] }));
  const result = check(folder);
  assert.equal(result.status, 1, result.output);
  assert.ok(result.output.includes(config), result.output);
  assert.match(result.output, /strict TypeScript/u);
}

function strictProject(context)
{
  rejectSettings(context, { ...options, strict: false });
}

function implicitAny(context)
{
  rejectSettings(context, { ...options, noImplicitAny: false });
}

test('refuse a Protocol project that disables strict checking', strictProject);
test('refuse implicit any even when strict remains true', implicitAny);

function newSource(context)
{
  const folder = checkout(context);
  const orphan = 'libs/protocol/teams/src/assignment.tsx';
  write(folder, orphan, valid);
  const result = check(folder);
  assert.equal(result.status, 1, result.output);
  assert.ok(result.output.includes(orphan), result.output);
}

test('identify a Protocol source file that has no project', newSource);
