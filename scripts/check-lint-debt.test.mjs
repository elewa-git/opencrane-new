import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

const checker = fileURLToPath(new URL('./check-lint-debt.mjs', import.meta.url));
const override = '/* eslint max-lines: ["error", { max: 520, skipBlankLines: true, skipComments: true }] */';
const entry = { file: 'apps/example/src/large.ts', rule: 'max-lines', max: 520 };
let repository;
let base;

function git(...args) {
  const options = { cwd: repository, encoding: 'utf8' };
  const output = execFileSync('git', args, options);
  return output.trim();
}

function write(path, content) {
  const target = join(repository, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
  git('add', '--', path);
}

function json(path, value) {
  write(path, `${JSON.stringify(value, null, 2)}\n`);
}

function setup() {
  repository = mkdtempSync(join(tmpdir(), 'lint-debt-'));
  git('init', '--quiet');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  write('eslint.config.mjs', "export default [{rules: {'max-lines': ['error', 500]}}];\n");
  write(entry.file, `${override}\nexport const value = 1;\n`);
  json('scripts/lint-size-exceptions.json', [entry]);
  json('eslint-suppressions.json', {
    [entry.file]: { 'max-lines-per-function': { count: 1 }, 'max-params': { count: 2 } },
  });
  git('commit', '--quiet', '-m', 'Fixture base');
  base = git('rev-parse', 'HEAD');
}

function cleanup() {
  rmSync(repository, { recursive: true, force: true });
}

function runCheck(baseSha = base) {
  const env = { ...process.env, BASE_SHA: baseSha };
  return spawnSync(process.execPath, [checker], { cwd: repository, encoding: 'utf8', env });
}

beforeEach(setup);
afterEach(cleanup);

function refusesAddedEntry() {
  const added = { file: 'libs/example/src/new.ts', rule: 'max-lines', max: 520 };
  write(added.file, `${override}\n`);
  json('scripts/lint-size-exceptions.json', [entry, added]);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new size exception');
}

test('refuses an added size exception against the base commit', refusesAddedEntry);

function refusesRaisedNumber() {
  json('scripts/lint-size-exceptions.json', [{ ...entry, max: 521 }]);
  write(entry.file, `${override.replace('520', '521')}\n`);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('rose from 520 to 521');
}
test('refuses a raised cap', refusesRaisedNumber);

function refusesMissingComment() {
  write(entry.file, 'export const value = 1;\n');
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('no matching comment');
}
test('requires every listed exception to have a comment', refusesMissingComment);

function refusesRaisedTotal() {
  json('eslint-suppressions.json', { 'libs/example/src/new.ts': { 'max-params': { count: 3 } } });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('max-params suppressions rose from 2 to 3');
}
test('compares totals across files rather than individual suppression entries', refusesRaisedTotal);

function skipsMissingBase() {
  git('update-ref', '-d', 'refs/remotes/origin/main');
  const result = runCheck('');
  expect(result.status).toBe(0);
}
test('skips the comparison when there is no base commit', skipsMissingBase);

function allowsPrettierIntroduction() {
  write('.prettierrc.json', '{}\n');
  const added = { file: 'libs/example/src/new.ts', rule: 'max-lines', max: 521 };
  write(added.file, `${override.replace('520', '521')}\n`);
  json('scripts/lint-size-exceptions.json', [{ ...entry, max: 521 }, added]);
  write(entry.file, `${override.replace('520', '521')}\n`);
  json('eslint-suppressions.json', { [entry.file]: { 'max-params': { count: 3 } } });
  expect(runCheck().status).toBe(0);
  git('commit', '--quiet', '-m', 'Introduce formatting');
  base = git('rev-parse', 'HEAD');
  json('eslint-suppressions.json', { [entry.file]: { 'max-params': { count: 4 } } });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('max-params suppressions rose');
}
test('allows increases only in the commit range introducing Prettier', allowsPrettierIntroduction);

function refusesUnlistedOverride() {
  write('scripts/new.mjs', `${override}\n`);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('unlisted size exception');
}
test('finds new overrides in tracked scripts', refusesUnlistedOverride);

function checksUnstagedMove()
{
  const oldFile = join(repository, 'scripts', 'old.mjs');
  const newFile = join(repository, 'scripts', 'moved.mjs');
  write('scripts/old.mjs', 'export const limit = 5;\n');
  renameSync(oldFile, newFile);
  const moved = runCheck();
  expect(moved.status, moved.stderr).toBe(0);
  writeFileSync(newFile, override);
  const changed = runCheck();
  expect(changed.status).toBe(1);
  expect(changed.stderr).toContain('scripts/moved.mjs');
  expect(changed.stderr).toContain('unlisted size exception');
}

test('checks a moved file before staging and skips its former path', checksUnstagedMove);

function refusesUnlistedDisable() {
  write('libs/example/src/new.ts', '// eslint-disable-next-line max-params, complexity\n');
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('max-params: unlisted size exception');
  expect(result.stderr).toContain('complexity: unlisted size exception');
}
test('checks each protected rule in a disable directive', refusesUnlistedDisable);

function refusesUnnumberedLimit() {
  write(entry.file, '/* eslint-disable max-lines */\n');
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('needs a numbered error limit');
}
test('rejects disabling a numbered file limit', refusesUnnumberedLimit);

function refusesCommentAboveList() {
  write(entry.file, `${override.replace('520', '521')}\n`);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('comment exceeds listed limit 520');
}
test('checks the comment against its listed maximum', refusesCommentAboveList);

function refusesThirdConfigLimit() {
  const rule = "{rules: {'max-lines': ['error', 500]}}";
  write('eslint.config.mjs', `export default [${rule}, ${rule}, ${rule}];\n`);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('max-lines may be set at most twice');
}
test('refuses a third file-size configuration', refusesThirdConfigLimit);

function ignoresStringsAndOtherRuleNames() {
  write('scripts/example.test.mjs', `const example = ${JSON.stringify(override)};\n`);
  write('eslint.config.mjs', `export default [{rules: {
    'max-lines': ['error', 500], 'max-lines-per-function': ['error', 80]
  }}, {rules: {'max-lines': ['error', 1500]}}];\n`);
  expect(runCheck().status).toBe(0);
}
test('ignores directive text in strings and the function-length configuration',
  ignoresStringsAndOtherRuleNames);

function allowsRecordedComplexity() {
  write('libs/example/src/decision.ts', '// eslint-disable-next-line complexity\n');
  const complexity = { file: 'libs/example/src/decision.ts', rule: 'complexity' };
  json('scripts/lint-size-exceptions.json', [entry, complexity]);
  expect(runCheck('').status).toBe(0);
}
test('allows the existing complexity disable without a numeric cap', allowsRecordedComplexity);

function allowsInitialLedgers() {
  git('rm', 'scripts/lint-size-exceptions.json', 'eslint-suppressions.json');
  git('commit', '--quiet', '-m', 'Base without debt ledgers');
  base = git('rev-parse', 'HEAD');
  json('scripts/lint-size-exceptions.json', [entry]);
  json('eslint-suppressions.json', { [entry.file]: { 'max-params': { count: 2 } } });
  expect(runCheck().status).toBe(0);
}

test('permits the initial debt ledgers when the base has neither', allowsInitialLedgers);

function refusesExtraRecordedDisable() {
  const file = 'libs/example/src/decision.ts';
  const complexity = { file, rule: 'complexity' };
  json('scripts/lint-size-exceptions.json', [entry, complexity]);
  write(file, '// eslint-disable-next-line complexity\n// eslint-disable-next-line complexity\n');
  const result = runCheck('');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('duplicate size exception comment');
}
test('cannot reuse one list entry to hide a second disable', refusesExtraRecordedDisable);

function refusesMultilineDisable() {
  write('libs/example/src/new.ts', '/* eslint-disable\n max-params\n */\n');
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('max-params: unlisted size exception');
}
test('finds protected rules in multiline disable directives', refusesMultilineDisable);

function refusesAmbiguousCap() {
  write(entry.file, `${override.replace('max: 520,', 'max: 520, max: 9999,')}\n`);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('needs a numbered error limit');
}
test('cannot hide a raised cap behind a duplicate property', refusesAmbiguousCap);

function refusesInlineSizeLimit(rule) {
  write('libs/example/src/new.ts', `/* eslint ${rule}: ["error", 9999] */\n`);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('unlisted size exception');
}
const protectedOverrides = ['max-params', 'max-lines-per-function', 'max-depth', 'complexity'];
test.each(protectedOverrides)('cannot raise %s through an inline configuration',
  refusesInlineSizeLimit);

function trackPackageCap() {
  const original = { ...entry, file: 'libs/example/src/large.ts' };
  const target = { ...entry, file: 'libs/example/main/src/large.ts' };
  const list = 'scripts/lint-size-exceptions.json';
  const source = override + '\nexport const value = 1;\n';
  write(original.file, source);
  json(list, [entry, original]);
  git('commit', '--quiet', '-m', 'Original library');
  const previous = git('rev-parse', 'HEAD');
  write(target.file, source);
  json(list, [entry, original, target]);
  expect(runCheck(previous).stderr).toContain('new size exception');
  git('rm', '--quiet', original.file);
  json(list, [entry, target]);
  const moved = runCheck(previous);
  expect(moved.status, moved.stderr).toBe(0);
  write(target.file, source.replace('520', '521'));
  json(list, [entry, { ...target, max: 521 }]);
  expect(runCheck(previous).stderr).toContain('rose from 520 to 521');
}

test('only transfers an existing size cap to its own main package', trackPackageCap);

function refusesFixtureSourceOverride()
{
  write('tests/fixtures/example/src/listener.ts', override);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('unlisted size exception');
}

test('checks size limits inside shared fixture workspaces', refusesFixtureSourceOverride);

function tracksModelTest(previousFile, previousLimit, limit, suite)
{
  const list = 'scripts/lint-size-exceptions.json';
  const name = previousFile.split('/').at(-1);
  const file = 'tests/integration/models/' + suite + '/test/' + name;
  const previous = { ...entry, file: previousFile, max: previousLimit };
  const current = { ...entry, file, max: limit };
  write(previousFile, override.replace('520', String(previousLimit)));
  json(list, [entry, previous]);
  git('commit', '--quiet', '-m', 'Existing custody test');
  const revision = git('rev-parse', 'HEAD');

  write(file, override.replace('520', String(limit)));
  json(list, [entry, previous, current]);
  expect(runCheck(revision).stderr).toContain('new size exception');
  git('rm', '--quiet', previousFile);
  json(list, [entry, current]);
  const moved = runCheck(revision);
  expect(moved.status, moved.stderr).toBe(0);

  write(file, override.replace('520', String(limit + 1)));
  json(list, [entry, { ...current, max: limit + 1 }]);
  expect(runCheck(revision).stderr).toContain(`rose from ${limit} to ${limit + 1}`);
  const copy = file.replace('.test.ts', '-copy.test.ts');
  renameSync(join(repository, file), join(repository, copy));
  git('add', '--', file, copy);
  json(list, [entry, { ...current, file: copy }]);
  expect(runCheck(revision).stderr).toContain('new size exception');
}

test.each([
  ['libs/models/test/connection-custody.test.ts', 6104, 4658, 'credential-custody'],
  ['libs/models/main/test/connection-custody.test.ts', 4658, 4658, 'credential-custody'],
  ['libs/models/main/test/connection-custody.test.ts', 4300, 4300, 'credential-custody'],
  ['libs/models/test/mcp-dispatch.test.ts', 3622, 3622, 'mcp'],
  ['libs/models/main/test/mcp-dispatch.test.ts', 3622, 3622, 'mcp'],
])('transfers only the existing integration test limit from %s', tracksModelTest);
