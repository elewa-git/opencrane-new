/** @file Build a small repository for each dependency test and report the rules it breaks. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cruiser = fileURLToPath(new URL('../../../node_modules/.bin/depcruise', import.meta.url));
const report = new URL('../../dependency-report.mjs', import.meta.url);
const config = '.dependency-cruiser.cjs';
/** Check tests against their own import rules. */
export const testConfig = '.dependency-cruiser-tests.mjs';
let repository;

/** Add one file to the example repository. */
export function write(path, content) {
  const target = join(repository, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

/** Add a library that other packages can import by name. */
export function library(path, name, entries = {}) {
  const directory = 'libs/' + path;
  const exports = { '.': './src/index.ts', ...entries };
  write(directory + '/package.json', JSON.stringify({ name, type: 'module', exports }));
  write(directory + '/src/index.ts', 'export type Value = string;');
  const link = join(repository, 'node_modules', name);
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(join(repository, directory), link, 'dir');
}

/** Start each test with the real rules and a few ordinary libraries. */
export function setup() {
  repository = mkdtempSync(join(tmpdir(), 'dependency-graph-'));
  copyFileSync(config, join(repository, config));
  copyFileSync(testConfig, join(repository, testConfig));
  copyFileSync('tsconfig.base.json', join(repository, 'tsconfig.base.json'));
  library('events', '@opencrane/events');
  library('people', '@opencrane/people');
  write('libs/people/src/private.ts', 'export const value = 1;');
  library('agents', '@opencrane/agents');
}

/** Remove the example repository after its test. */
export function cleanup() {
  rmSync(repository, { recursive: true, force: true });
}

/** Name every rule that the example source breaks. */
export function ruleNames(roots, configuration = config) {
  const args = [...roots, '--config', configuration, '--output-type', 'plugin:' + report.href];
  const options = { cwd: repository, encoding: 'utf8', stdio: 'pipe' };
  const violations = JSON.parse(execFileSync(cruiser, args, options));
  function ruleName(violation) {
    return violation.rule.name;
  }
  return violations.map(ruleName);
}
