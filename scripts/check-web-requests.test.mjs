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

const feature = 'apps/web/src/app/features/people';
const moved = feature + '/test.component.ts';
const site = "Board.load fetch('/members')";
const beforeMove = `import { Component as Screen } from '@angular/core';
import { show } from './details';
@Screen({ templateUrl: './test.html', styleUrl: './test.css' })
class Board {
  load() { show(); fetch('/members') }
}
`;
const afterMove = `import { Component as Screen } from '@angular/core';
import { show } from '../../details';
@Screen({ templateUrl: './test.component.html', styleUrl: './test.component.css' })
class Board {
  /** Display the list when the page opens. */
  load() { show(); fetch('/members') }
}
`;

function prepareMove(options = {}) {
  mkdirSync(join(repository, feature), { recursive: true });
  writeFileSync(join(repository, file), options.before ?? beforeMove);
  if (options.destinationExists) writeFileSync(join(repository, moved), component + ' {}');
  if (options.noLedger) rmSync(join(repository, baseline));
  else writeBaseline([site]);
  const base = commitBase(repository);
  if (!options.keepOriginal) rmSync(join(repository, file));
  writeFileSync(join(repository, moved), options.after ?? afterMove);
  const ledger = { [moved]: [site] };
  if (options.keepOriginal) ledger[file] = [site];
  writeFileSync(join(repository, baseline), JSON.stringify(ledger));
  return base;
}

function moveWithStylesheet(destination) {
  const before = beforeMove.replace('./test.css', '../sign-in/entry-form.css');
  const after = afterMove.replace('./test.component.css', destination);
  const directory = join(repository, 'apps/web/src/sign-in');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'entry-form.css'), '.entry { display: block; }');
  const base = prepareMove({ before, after });
  return check(base);
}

function keepsSharedStylesheet() {
  const result = moveWithStylesheet('../../../sign-in/entry-form.css');
  expect(result.status, result.stderr).toBe(0);
}

test('follows the same shared stylesheet when the component changes folder',
  keepsSharedStylesheet);

function rejectsStylesheetChange(destination) {
  const result = moveWithStylesheet(destination);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(moved);
}

test.each([
  '../sign-in/entry-form.css',
  '../../sign-in/entry-form.css',
  '../../../other/entry-form.css',
  '../../../sign-in/new-form.css',
  './test.component.css',
])('rejects a move to a different shared stylesheet at %s', rejectsStylesheetChange);

function transfersOnlyExistingRequests() {
  const base = prepareMove();
  const result = check(base);
  expect(result.status, result.stderr).toBe(0);
  const extra = afterMove.replace(existing, existing + '; ' + existing);
  writeFileSync(join(repository, moved), extra);
  const ledger = { [moved]: [site, site] };
  writeFileSync(join(repository, baseline), JSON.stringify(ledger));
  expect(check(base).status).toBe(1);
}

test('follows an unchanged component into a feature once, including its resource names',
  transfersOnlyExistingRequests);

function checksFirstLedger() {
  const base = prepareMove({ noLedger: true });
  const result = check(base);
  expect(result.status, result.stderr).toBe(0);
  const replacement = afterMove.replace(existing, "fetch('/other')");
  writeFileSync(join(repository, moved), replacement);
  const ledger = { [moved]: ["Board.load fetch('/other')"] };
  writeFileSync(join(repository, baseline), JSON.stringify(ledger));
  expect(check(base).status).toBe(1);
}

test('checks the first ledger against the actual component at the Git base', checksFirstLedger);

function rejectsMoveDrift(original, edited) {
  const base = prepareMove();
  writeFileSync(join(repository, moved), afterMove.replace(original, edited));
  const result = check(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(moved);
}

test.each([
  ['test.component.html', 'other.component.html'],
  ['test.component.css', 'other.component.css'],
  ['{ show }', '{ hide as show }'],
  ['show();', 'show(false);'],
])('rejects a component move that changes %s to %s', rejectsMoveDrift);

function rejectsCopy(options) {
  const base = prepareMove(options);
  expect(check(base).status).toBe(1);
}

test.each([{ keepOriginal: true }, { destinationExists: true }])(
  'rejects a copy or replacement of an existing component %j', rejectsCopy);

function rejectsTwoMoves() {
  const base = prepareMove();
  const duplicate = feature + '/more/test.component.ts';
  mkdirSync(join(repository, feature, 'more'));
  writeFileSync(join(repository, duplicate), afterMove);
  const ledger = { [moved]: [site], [duplicate]: [site] };
  writeFileSync(join(repository, baseline), JSON.stringify(ledger));
  expect(check(base).status).toBe(1);
}

test('one removed component cannot fund requests in two destinations', rejectsTwoMoves);

function rejectsWrapper(source)
{
  writeFileSync(join(repository, file), source + '\n' + component + ' {}');
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(file);
}

test.each([
  "import { requestChat } from '../../state/conversations/requests/chat-session-http'",
  "export * as api from '../../state/conversations/direct/requests/chat-api'",
  "import { postChat as post } from '../../state/conversations/requests/chat-session-http.ts'",
  "import { postOnboardingCommand as send } from '../../state/onboarding/requests/onboarding-command'",
  "import { requestChange } from '../../state/memory/requests/memory-change'",
  "import * as api from '../../state/models/providers/provider-api'",
  "export { fetchConversationRead as read } from '../../state/conversations/direct/requests/chat-api'",
  "export * from '../../state/people/members/search/member-search-api'",
  "import { sendMemberRole } from '../../state/people/members/members-api'",
  "import { fetchGroups } from '../../state/people/groups/requests/groups-api'",
  "import { fetchOwnership } from '../../state/people/ownership/ownership-api'",
  "import { readScopes } from '../../state/memory/requests/memory-panel-reads'",
  "import { onboardingEntry } from '../../state/onboarding/entry'",
  "import { sendUpload } from '../../state/files/uploads/upload'",
  "import { readBudget } from '../../state/models/spending/spending-reads'",
  "const api = import('../../state/tools/approvals/requests/approval-requests')",
])('keeps known HTTP transports out of components via %s', rejectsWrapper);

function checksFeatureHelper(source)
{
  mkdirSync(join(repository, feature), { recursive: true });
  const helper = feature + '/load-members.ts';
  writeFileSync(join(repository, helper), source);
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(helper);
}

test.each([
  "export function start() { return fetch('/members') }",
  "import { requestChat as send } from '../../../../state/conversations/requests/chat-session-http';"
    + "export function load() { send(path) }",
  "export { postOnboardingCommand } from '../../../../state/onboarding/requests/onboarding-command'",
])('checks a helper in a feature even without a decorator via %s', checksFeatureHelper);

function permitsPureImports()
{
  const source = `
import { ReadFailure, type requestChat } from '../../state/conversations/requests/chat-session-http';
import type { ProviderRow } from '../../state/models/providers/provider-api';
import { followsReview } from '../../state/memory/requests/memory-change';
import { sendUpload } from './local-action';
import { label } from './local/members-api';
${component} {}`;
  writeFileSync(join(repository, file), source);
  mkdirSync(join(repository, 'apps/web/state'), { recursive: true });
  writeFileSync(join(repository, 'apps/web/state/page.store.ts'),
    "import { requestChat } from './conversations/requests/chat-session-http'; export { requestChat }");
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('allows type imports, display helpers and transport imports in state', permitsPureImports);
