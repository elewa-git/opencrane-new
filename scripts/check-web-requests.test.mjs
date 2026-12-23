import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { commitBase } from './test/support/git-repository.mjs';

const checker = fileURLToPath(new URL('./check-web-requests.mjs', import.meta.url));
const file = 'apps/web/src/app/test.ts';
const baseline = 'scripts/web-component-requests.json';
const component = "import { Component as Screen } from '@angular/core';\n@Screen({}) class Board";
const existing = "fetch('/members')";
let repository;

function writeComponent(request, helper = '') {
  writeFileSync(join(repository, file), `${component} { load() { ${request} } }\n${helper}`);
}

function writeBaseline(sites) {
  const ledger = sites.length ? { [file]: sites } : {};
  writeFileSync(join(repository, baseline), JSON.stringify(ledger));
}

function prepare() {
  repository = mkdtempSync(join(tmpdir(), 'web-requests-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
  mkdirSync(join(repository, 'scripts'));
  mkdirSync(join(repository, 'apps/web/src/app'), { recursive: true });
  writeBaseline([]);
}

function cleanup() {
  rmSync(repository, { recursive: true, force: true });
}

function check(base = '') {
  const env = { ...process.env, BASE_SHA: base };
  return spawnSync(process.execPath, [checker], { cwd: repository, encoding: 'utf8', env });
}

beforeEach(prepare);
afterEach(cleanup);

function rejectsRequest(request) {
  writeComponent(request);
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(file);
}

test.each([existing, 'window.fetch(url)', "globalThis['fetch'](url)", 'new XMLHttpRequest()',
  'const send = fetch; send(url)', 'inject(HttpClient).get(url)'])(
  'reports new HTTP access in a component via %s', rejectsRequest);

function checksHelpersAndIgnoresTests() {
  writeComponent('load()', 'function load() { fetch(url) }');
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(file);
  writeComponent('');
  writeFileSync(join(repository, 'apps/web/src/app/test.spec.ts'),
    `${component} { load() { fetch(url) } }`);
  writeFileSync(join(repository, 'apps/web/src/store.ts'), 'export function load() { fetch(url) }');
  const clean = check();
  expect(clean.status, clean.stderr).toBe(0);
}

test('checks helpers in component files but keeps tests and store requests separate',
  checksHelpersAndIgnoresTests);

function rejectsExtraSite() {
  const site = "Board.load fetch('/members')";
  writeComponent(existing);
  writeBaseline([site]);
  const original = check();
  expect(original.status, original.stderr).toBe(0);
  const base = commitBase(repository);
  writeComponent(`${existing}; ${existing}`);
  writeBaseline([site, site]);
  const duplicate = check(base);
  expect(duplicate.status).toBe(1);
  expect(duplicate.stderr).toContain(file);
  writeComponent("fetch('/other')");
  writeBaseline(["Board.load fetch('/other')"]);
  const replaced = check(base);
  expect(replaced.status).toBe(1);
  expect(replaced.stderr).toContain(file);
  writeComponent('');
  writeBaseline([]);
  const removed = check(base);
  expect(removed.status, removed.stderr).toBe(0);
}

test('disallows added or swapped requests even when the baseline is edited', rejectsExtraSite);
