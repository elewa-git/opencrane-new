import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

const cruiser = fileURLToPath(new URL('../node_modules/.bin/depcruise', import.meta.url));
const config = '.dependency-cruiser.cjs';
const testConfig = '.dependency-cruiser-tests.mjs';
let repository;

function write(path, content) {
  const target = join(repository, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function setup() {
  repository = mkdtempSync(join(tmpdir(), 'dependency-graph-'));
  copyFileSync(config, join(repository, config));
  copyFileSync(testConfig, join(repository, testConfig));
  copyFileSync('tsconfig.base.json', join(repository, 'tsconfig.base.json'));
  write('libs/events/src/index.ts', 'export type Event = string;');
  write('libs/people/src/index.ts', 'export type Person = string;');
  write('libs/people/src/private.ts', 'export const value = 1;');
  write('libs/agents/src/index.ts', 'export type Agent = string;');
}

function cleanup() {
  rmSync(repository, { recursive: true, force: true });
}

beforeEach(setup);
afterEach(cleanup);

function ruleNames(roots, configuration = config) {
  const args = [...roots, '--config', configuration, '--output-type', 'baseline'];
  const options = { cwd: repository, encoding: 'utf8', stdio: 'pipe' };
  const violations = JSON.parse(execFileSync(cruiser, args, options));
  function ruleName(violation) {
    return violation.rule.name;
  }
  return violations.map(ruleName);
}

function allowsEarlierImports() {
  write('libs/agents/src/use.ts', "import type {Person} from '../../people/src/index.ts';");
  write('libs/people/test/fixture.ts', "import type {Agent} from '../../agents/src/index.ts';");
  write('libs/people/src/use.ts', "import './private.ts';");
  expect(ruleNames(['libs'])).toEqual([]);
}
test('allows earlier public types, internal imports and later test fixtures', allowsEarlierImports);

function refusesLaterImports() {
  write('libs/people/src/use.ts', "import type {Agent} from '../../agents/src/index.ts';");
  expect(ruleNames(['libs'])).toEqual(['library-order-people']);
}
test('rejects a later type import even without a package cycle', refusesLaterImports);

function refusesPackageCycle() {
  write('libs/people/src/use.ts', "import type {Agent} from '../../agents/src/index.ts';");
  write('libs/agents/src/nested/use.ts', "import type {Person} from '../../../people/src/index.ts';");
  const names = ruleNames(['libs']);
  expect(names).not.toContain('no-cycles');
  expect(names).toContain('no-library-cycles');
}
test('detects a package cycle through separate files and type imports', refusesPackageCycle);

function refusesPrivateImports() {
  write('infra/package/build.ts', "import '../../libs/people/src/private.ts';");
  expect(ruleNames(['infra', 'libs'])).toEqual(['public-entry-only-libs-people']);
}
test('checks infrastructure imports of new library internals', refusesPrivateImports);

function refusesUnknownLibrary() {
  write('libs/unknown/src/index.ts', 'export const value = 1;');
  function checkLibraries() {
    ruleNames(['libs']);
  }
  expect(checkLibraries).toThrow(/unknown.*library order/);
}
test('refuses a library missing from the import order', refusesUnknownLibrary);

function refusesNewApplicationImports() {
  write('apps/decisions/test/use.ts', "import '../../server/src/main.ts';");
  write('apps/server/src/main.ts', 'export const value = 1;');
  expect(ruleNames(['apps'], testConfig)).toHaveLength(1);
}
test('protects app source from tests in new apps', refusesNewApplicationImports);
