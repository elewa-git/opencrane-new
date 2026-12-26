import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

const checker = fileURLToPath(new URL('./check-dependency-baseline.mjs', import.meta.url));
const cruiser = fileURLToPath(new URL('../node_modules/.bin/depcruise', import.meta.url));
const baselinePath = '.dependency-cruiser-known-violations.json';
const infraPath = '.dependency-cruiser-infra-violations.json';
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
}

function recordViolations(root = 'apps', path = baselinePath) {
  const args = [root, '--config', '.dependency-cruiser.cjs', '--output-type', 'baseline'];
  const options = { cwd: repository, encoding: 'utf8' };
  const result = spawnSync(cruiser, args, options);
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  write(path, result.stdout);
}

function setup() {
  repository = mkdtempSync(join(tmpdir(), 'dependency-baseline-'));
  git('init', '--quiet');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'fixture.invalid');
  write('.dependency-cruiser.cjs', `module.exports = {
    forbidden: [{name: 'cross-app', severity: 'error',
      from: {path: '^apps/one/'}, to: {path: '^apps/two/'}},
      {name: 'infra', severity: 'error', from: {path: '^infra/one/'}, to: {path: '^infra/two/'}}]
  };\n`);
  write('infra/one/source.js', "import '../two/target.js';");
  write('infra/two/target.js', 'export const value = 1;');
  write('libs/fixture.js', 'export const value = 1;');
  recordViolations('infra', infraPath);
  write('apps/one/src/source.js', "import '../../two/target.js';\n");
  write('apps/two/target.js', 'export const value = 1;\n');
  recordViolations();
  git('add', '.');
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

function refusesStaleEntry() {
  write('apps/one/src/source.js', 'export const value = 1;\n');
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('no longer occurs');
  expect(result.stderr).toContain('apps/one/src/source.js');
}

test('requires a fixed violation to be removed from the baseline', refusesStaleEntry);

function refusesAddedEntry() {
  write('apps/one/src/extra.js', "import '../../two/target.js';\n");
  recordViolations();
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Dependency baseline entries rose from 1 to 2');
}
test('refuses baseline growth against the base commit', refusesAddedEntry);

function refusesNewViolation() {
  write('apps/one/src/extra.js', "import '../../two/target.js';\n");
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new violation outside the baseline');
  expect(result.stderr).toContain('apps/one/src/extra.js');
}
test('refuses a new violation missing from the baseline', refusesNewViolation);

function allowsUnchangedBaseline() {
  expect(runCheck().status).toBe(0);
}
test('allows exactly the current recorded violations', allowsUnchangedBaseline);

function allowsShrinkingBaseline() {
  write('apps/one/src/source.js', 'export const value = 1;\n');
  recordViolations();
  expect(runCheck().status).toBe(0);
}
test('allows fixing and removing a recorded violation', allowsShrinkingBaseline);

function skipsMissingBase() {
  write('apps/one/src/extra.js', "import '../../two/target.js';\n");
  recordViolations();
  expect(runCheck('').status).toBe(0);
  write('apps/one/src/source.js', 'export const value = 1;\n');
  const result = runCheck('');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('no longer occurs');
}
test('skips only the count comparison when no base commit exists', skipsMissingBase);

function allowsInitialBaseline() {
  git('rm', baselinePath);
  git('commit', '--quiet', '-m', 'Base without dependency baseline');
  base = git('rev-parse', 'HEAD');
  recordViolations();
  expect(runCheck().status).toBe(0);
}
test('allows introducing the baseline when the base has no file', allowsInitialBaseline);

function refusesCruiseFailure() {
  write('.dependency-cruiser.cjs', 'invalid configuration;\n');
  expect(runCheck().status).toBe(1);
}
test('fails when dependency-cruiser cannot read the graph', refusesCruiseFailure);

function refusesInfraReplacement() {
  write('infra/one/source.js', 'export const value = 1;');
  write('infra/one/extra.js', "import '../two/target.js';");
  recordViolations('infra', infraPath);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('infra/one/extra.js');
}
test('refuses swapping an infrastructure exception for a new one', refusesInfraReplacement);

function shrinksInfraBaseline() {
  write('infra/one/source.js', 'export const value = 1;');
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('infra/one/source.js');
  write(infraPath, '[]');
  expect(runCheck().status).toBe(0);
}
test('requires fixed infrastructure exceptions to be removed', shrinksInfraBaseline);

function refusesProductExceptionInInfra() {
  write('apps/one/src/extra.js', "import '../../two/target.js';");
  write('infra/one/source.js', 'export const value = 1;');
  recordViolations('apps/one/src/extra.js', infraPath);
  const result = runCheck('');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('apps/one/src/extra.js');
}
test('keeps product exceptions out of the infrastructure ledger', refusesProductExceptionInInfra);

function keepsSharedInfraExceptionSeparate() {
  write('apps/one/src/shared.js', "import '../../../infra/one/source.js';");
  expect(runCheck().status).toBe(0);
}
test('counts an infrastructure exception once when an app also reaches it',
  keepsSharedInfraExceptionSeparate);

function writeLibrary(directory, value = 1) {
  const prefix = directory ? '../../../../' : '../../../';
  const root = 'libs/auth/' + directory;
  write(root + 'src/session.ts', 'export const session = ' + value + ';');
  write(root + 'test/fixture.ts',
    "import { value } from '" + prefix + "infra/two/target.js';\nexport { value };");
  write('infra/one/source.js', [
    "import '../../" + root + "src/session.ts';",
    "import '../../" + root + "test/fixture.ts';",
  ].join('\n'));
  recordViolations('infra', infraPath);
}

function recordLibraryBase() {
  write('.dependency-cruiser.cjs', `module.exports = {
    forbidden: [{name: 'cross-app', severity: 'error',
      from: {path: '^apps/one/'}, to: {path: '^apps/two/'}},
      {name: 'private', severity: 'error', from: {path: '^infra/'}, to: {path: '^libs/'}},
      {name: 'helper', severity: 'error', from: {path: '^libs/'}, to: {path: '^infra/'}}]
  };\n`);
  writeLibrary('');
  git('add', '.');
  git('commit', '--quiet', '-m', 'Flat library');
  base = git('rev-parse', 'HEAD');
}

function allowsMovedInfraPaths() {
  recordLibraryBase();
  git('rm', '-qr', 'libs/auth');
  writeLibrary('main/');
  const result = runCheck();
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
}
test('keeps exact imports to and from source and test files moved into main', allowsMovedInfraPaths);

function refusesCopiedInfraPaths() {
  recordLibraryBase();
  writeLibrary('main/');
  const result = runCheck();
  expect(result.stderr).toContain('new exception in ' + infraPath);
  expect(result.status).toBe(1);
}
test('never transfers an infrastructure exception to a copy', refusesCopiedInfraPaths);

function refusesChangedInfraTarget() {
  recordLibraryBase();
  git('rm', '-qr', 'libs/auth');
  writeLibrary('main/', 2);
  const result = runCheck();
  expect(result.stderr).toContain('libs/auth/main/src/session.ts: new exception in ' + infraPath);
  expect(result.status).toBe(1);
}
test('rejects a changed implementation at the moved path', refusesChangedInfraTarget);

function refusesReusedException() {
  recordLibraryBase();
  git('rm', '-qr', 'libs/auth');
  writeLibrary('main/');
  const entries = JSON.parse(readFileSync(join(repository, infraPath), 'utf8'));
  const [first, second] = entries;
  const differentKind = { ...second, dependencyTypes: ['type-only'] };
  write(infraPath, JSON.stringify([first, first, differentKind]));
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr.match(/new exception in/g)).toHaveLength(2);
}
test('uses each prior import once and preserves its import kind after a move', refusesReusedException);
