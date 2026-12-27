import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

const cruiser = fileURLToPath(new URL('../node_modules/.bin/depcruise', import.meta.url));
const report = new URL('./dependency-report.mjs', import.meta.url);
const config = '.dependency-cruiser.cjs';
const testConfig = '.dependency-cruiser-tests.mjs';
let repository;

function write(path, content) {
  const target = join(repository, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function library(path, name, entries = {}) {
  const directory = 'libs/' + path;
  const exports = { '.': './src/index.ts', ...entries };
  write(directory + '/package.json', JSON.stringify({ name, type: 'module', exports }));
  write(directory + '/src/index.ts', 'export type Value = string;');
  const link = join(repository, 'node_modules', name);
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(join(repository, directory), link, 'dir');
}

function setup() {
  repository = mkdtempSync(join(tmpdir(), 'dependency-graph-'));
  copyFileSync(config, join(repository, config));
  copyFileSync(testConfig, join(repository, testConfig));
  copyFileSync('tsconfig.base.json', join(repository, 'tsconfig.base.json'));
  library('events', '@opencrane/events');
  library('people', '@opencrane/people');
  write('libs/people/src/private.ts', 'export const value = 1;');
  library('agents', '@opencrane/agents');
}

function cleanup() {
  rmSync(repository, { recursive: true, force: true });
}

beforeEach(setup);
afterEach(cleanup);

function ruleNames(roots, configuration = config) {
  const args = [...roots, '--config', configuration, '--output-type', 'plugin:' + report.href];
  const options = { cwd: repository, encoding: 'utf8', stdio: 'pipe' };
  const violations = JSON.parse(execFileSync(cruiser, args, options));
  function ruleName(violation) {
    return violation.rule.name;
  }
  return violations.map(ruleName);
}

function refuseTestFixturesAtRuntime()
{
  write('tests/fixtures/demo/src/main.ts', 'export const fixture = true;');
  write('apps/server/src/main.ts', "import '../../../tests/fixtures/demo/src/main.ts';");
  write('apps/server/test/process/startup/main.test.ts', "import '../../../../../tests/fixtures/demo/src/main.ts';");
  write('libs/people/src/check.ts', "import '../../../tests/fixtures/demo/src/main.ts';");
  const problems = ruleNames(['apps', 'libs', 'tests']);
  expect(problems).toEqual(['runtime-does-not-import-tests', 'runtime-does-not-import-tests']);
}

test('only tests may use the shared fixture from an app or library', refuseTestFixturesAtRuntime);

function keepFixtureStandalone()
{
  write('apps/approver/src/main.ts', 'export const listen = true;');
  write('tests/fixtures/demo/src/main.ts', "import '../../../../apps/approver/src/main.ts';");
  expect(ruleNames(['apps', 'tests'])).toEqual(['shared-fixtures-do-not-import-apps']);
}

test('shared fixtures run without importing an application', keepFixtureStandalone);

function integrationDependencies()
{
  write('apps/server/src/main.ts', 'export const listen = true;');
  const example = 'tests/integration/event-store/writes/test/append.test.ts';
  write(example, "import '../../../../../apps/server/src/main.ts';");
  expect(ruleNames(['apps', 'tests'])).toEqual(['integration-tests-do-not-import-apps']);
}

test('integration suites cannot import an application', integrationDependencies);

function registryDependencies()
{
  write('apps/server/src/main.ts', 'export const listen = true;');
  write('tests/events/children/test/retry.test.ts', "import '../../../../apps/server/src/main.ts';");
  expect(ruleNames(['apps', 'tests'])).toEqual(['registry-tests-only-import-events']);
}

test('registry integration tests cannot start an application', registryDependencies);

function separateModelProcess() {
  write('apps/server/src/models-main.ts', "import './chat/turns.ts';");
  write('apps/server/src/chat/reports/reports.ts', "import '../../files/routes.ts';");
  write('apps/server/src/files/routes.ts', 'export function registerFiles() {}');
  write('apps/server/src/chat/options.ts',
    "export type { Options } from '../providers/routes.ts';");
  write('apps/server/src/providers/routes.ts', 'export interface Options {}');
  write('apps/server/src/chat/turns.ts',
    "import './reports/reports.ts'; import type { Options } from './options.ts';");
  const rule = 'model-process-does-not-load-public-routes';
  expect(ruleNames(['apps'])).toEqual([rule, rule]);
}
test('keeps indirect HTTP imports and route types out of the model process', separateModelProcess);

/** Refuse direct opening of the credential store in Server while preserving its approved users. */
function keepStoredCredentialsOutsideServer()
{
  const entries = {
    './connection-custody': './src/custody/connection-custody.ts',
    './connection-custody-file': './src/custody/connection-custody-file.ts',
  };
  library('secrets/main', '@opencrane/secrets', entries);
  library('tools/account-setup', '@opencrane/tools-account-setup');
  write('libs/secrets/main/src/custody/connection-custody.ts', 'export const create = true;');
  write('libs/secrets/main/src/custody/connection-custody-file.ts', 'export const load = true;');
  const load = "import '@opencrane/secrets/connection-custody-file';";
  const create = "import '@opencrane/secrets/connection-custody';";
  write('apps/agent-gateway/src/dispatch.ts', load);
  write('apps/ops/src/worker.ts', load);
  write('libs/tools/account-setup/src/index.ts', load);
  write('apps/server/src/main.ts', "import '@opencrane/tools-account-setup';");
  const accepted = ruleNames(['apps', 'libs']);
  expect(accepted).toEqual([]);

  write('apps/server/src/main.ts', load);
  write('apps/server/src/runtime/settings.ts', create);
  const rule = 'server-does-not-open-the-credential-store';
  const refused = ruleNames(['apps', 'libs']);
  expect(refused).toEqual([rule, rule]);
}
test('keeps the full credential store outside Server', keepStoredCredentialsOutsideServer);

/** Follow indirect imports so no other service can load the code that sends a tool request. */
function keepToolDeliveryInGateway(folder)
{
  library(folder, '@opencrane/delivery');
  library('admin/requests', '@opencrane/admin-requests');
  write('libs/admin/requests/src/index.ts', "export * from '@opencrane/delivery';");
  const load = "import type { Value } from '@opencrane/admin-requests';";
  write('apps/agent-gateway/src/main.ts', load);
  expect(ruleNames(['apps'])).not.toContain('only-gateway-reaches-tool-delivery');
  for (const app of ['admin-api', 'approver', 'budget', 'server'])
  {
    write('apps/' + app + '/src/main.ts', load);
    expect(ruleNames(['apps/' + app])).toContain('only-gateway-reaches-tool-delivery');
  }
}
test.each(['tools/mcp/sender', 'tools/credentials/broker'])(
  'keeps %s out of every service except Agent Gateway', keepToolDeliveryInGateway);

function keepApproverIndependent()
{
  library('admin/requests', '@opencrane/admin-requests');
  library('routines/main', '@opencrane/routines');
  write('apps/server/src/policy.ts', 'export const policy = true;');
  write('apps/approver/src/main.ts', "import './admission.ts';");
  write('apps/approver/src/admission.ts', `
    import type { Value } from '@opencrane/admin-requests';
    export * from '../../server/src/policy.ts';
    await import('@opencrane/routines');
  `);
  const rule = 'approver-does-not-load-admin-routines-or-server';
  const problems = ruleNames(['apps']);
  // Both the direct importer and the app that loads it reach all three dependencies.
  const expected = [rule, rule, rule, rule, rule, rule, 'apps-do-not-import-other-apps'];
  expect(problems.sort()).toEqual(expected);
}
test('keeps Admin, Routines and Server out of Approver and its helpers', keepApproverIndependent);

function allowsSharedSubmission() {
  library('files/submission', '@opencrane/files-submission');
  write('apps/server/src/models-main.ts', "import './chat/turns.ts';");
  write('apps/server/src/chat/turns.ts', "import '@opencrane/files-submission';");
  write('apps/server/src/main.ts', "import './files/routes.ts';");
  write('apps/server/src/files/routes.ts', "import '@opencrane/files-submission';");
  expect(ruleNames(['apps'])).toEqual([]);
}
test('allows public routes and private callers to use the same library', allowsSharedSubmission);

function allowsEarlierImports() {
  write('libs/agents/src/use.ts', "import type {Value} from '../../people/src/index.ts';");
  write('libs/people/test/fixture.ts', "import type {Value} from '../../agents/src/index.ts';");
  write('libs/people/src/use.ts', "import './private.ts';");
  expect(ruleNames(['libs'])).toEqual([]);
}
test('allows earlier public types, internal imports and later test fixtures', allowsEarlierImports);

function refusesLaterImports() {
  write('libs/people/src/use.ts', "import type {Value} from '../../agents/src/index.ts';");
  expect(ruleNames(['libs'])).toEqual(['library-order-people']);
}
test('rejects a later type import even without a package cycle', refusesLaterImports);

/** Exercise the small tool contracts and the higher-level catalogue as distinct packages. */
function toolPackages()
{
  library('tools/credentials/consent', '@opencrane/tools-credentials-consent');
  const profiles = { './account': './src/account.ts', './append': './src/append.ts' };
  library('tools/credentials/profiles', '@opencrane/tools-credentials-profiles', profiles);
  write('libs/tools/credentials/profiles/src/account.ts', 'export type Value = string;');
  write('libs/tools/credentials/profiles/src/append.ts', "import '@opencrane/people';");
  library('tools/accounts/main', '@opencrane/tools-accounts');
  library('tools/credentials/oauth', '@opencrane/tools-credentials-oauth');
  const history = { './personal': './src/personal.ts' };
  library('tools/credentials/history', '@opencrane/tools-credentials-history', history);
  write('libs/tools/credentials/history/src/personal.ts', 'export type Value = string;');
  const review = { './choices': './src/choices.ts' };
  library('tools/review', '@opencrane/tools-review', review);
  write('libs/tools/review/src/choices.ts', 'export type Value = string;');
  const registration = { './identity': './src/identity.ts', './server': './src/server.ts' };
  library('tools/credentials/registration', '@opencrane/tools-credentials-registration', registration);
  write('libs/tools/credentials/registration/src/identity.ts', 'export type Value = string;');
  write('libs/tools/credentials/registration/src/server.ts', 'export type Value = string;');
  const release = { './decision': './src/decision.ts' };
  library('tools/credentials/release', '@opencrane/tools-credentials-release', release);
  write('libs/tools/credentials/release/src/decision.ts', 'export type Value = string;');
  const selection = { './personal': './src/personal.ts', './oauth': './src/oauth.ts' };
  library('tools/credentials/selection', '@opencrane/tools-credentials-selection', selection);
  write('libs/tools/credentials/selection/src/personal.ts', 'export type Value = string;');
  write('libs/tools/credentials/selection/src/oauth.ts', 'export type Value = string;');
  library('tools/dispatch', '@opencrane/tools-dispatch');
  library('tools/local', '@opencrane/tools-local');
  library('tools/remote', '@opencrane/tools-remote');
  const discovery = { './definitions': './src/inventory.ts', './remote': './src/remote.ts' };
  library('tools/discovery', '@opencrane/tools-discovery', discovery);
  write('libs/tools/discovery/src/inventory.ts', 'export const validateTool = 1;');
  write('libs/tools/discovery/src/remote.ts', 'export const remoteRequest = 1;');
  library('tools/catalogue/main', '@opencrane/tools-catalogue');
  library('tools/approvals', '@opencrane/tools-approvals');
  library('models/main', '@opencrane/models');
  library('tools/credentials/broker', '@opencrane/tools-credentials-broker');
  library('tools/mcp/sender', '@opencrane/tools-mcp-sender');
}

/** The gateway validates both the selected destination and the reply before recording it. */
function allowsToolChecks()
{
  toolPackages();
  write('libs/models/main/src/release.ts', "import '@opencrane/tools-credentials-consent';");
  write('libs/models/main/src/save.ts', "import '@opencrane/tools-credentials-profiles/append';");
  write('libs/tools/accounts/main/src/read.ts', "import '@opencrane/tools-credentials-profiles/account';");
  write('libs/models/main/src/oauth.ts', "import '@opencrane/tools-credentials-oauth';");
  const historyChecks = "import '@opencrane/tools-credentials-profiles/account';\n" +
    "import '@opencrane/tools-credentials-oauth';";
  write('libs/tools/credentials/history/src/personal.ts', historyChecks);
  const readHistory = "import '@opencrane/tools-credentials-history/personal';";
  write('libs/models/main/src/fold.ts', readHistory);
  write('libs/tools/accounts/main/src/fold.ts', readHistory);
  const reviewChoices = "import '@opencrane/tools-review/choices';";
  write('libs/tools/credentials/registration/src/server.ts', reviewChoices);
  write('libs/tools/credentials/registration/src/identity.ts', reviewChoices);
  write('libs/tools/credentials/selection/src/personal.ts', readHistory + reviewChoices);
  write('libs/tools/credentials/selection/src/oauth.ts', historyChecks + reviewChoices);
  const personal = "import '@opencrane/tools-credentials-selection/personal';";
  write('libs/models/main/src/select.ts', personal);
  write('libs/tools/accounts/main/src/select.ts', personal);
  const profileServer = "import '@opencrane/tools-credentials-registration/server';";
  const identity = "import '@opencrane/tools-credentials-registration/identity';";
  write('libs/models/main/src/server.ts', profileServer);
  write('libs/models/main/src/verify.ts', identity);
  write('libs/tools/credentials/release/src/decision.ts', profileServer + readHistory);
  const checkRelease = "import '@opencrane/tools-credentials-release/decision';";
  write('libs/models/main/src/credentials.ts', checkRelease);
  write('libs/tools/accounts/main/src/server.ts', profileServer);
  write('libs/models/main/src/policy.ts', "import '@opencrane/tools-review';");
  write('libs/tools/catalogue/main/src/review.ts', "import '@opencrane/tools-review';");
  write('libs/models/main/src/route.ts', "import '@opencrane/tools-dispatch';");
  write('libs/tools/local/src/forward.ts', "import '@opencrane/tools-dispatch';");
  write('libs/models/main/src/local.ts', "import '@opencrane/tools-local';");
  write('libs/models/main/src/reply.ts', "import '@opencrane/tools-remote';");
  write('libs/tools/catalogue/main/src/load.ts', "import '@opencrane/models';");
  expect(ruleNames(['libs'])).toEqual([]);
}
test('allows Models to use the tool contracts before the catalogue reads Models', allowsToolChecks);

/** A tool check must work without importing the callers or their approval workflows. */
function refusesToolCycle(caller, dependency, rule)
{
  toolPackages();
  write('libs/' + caller + '/src/use.ts', "import type {Value} from '@opencrane/" + dependency + "';");
  expect(ruleNames(['libs'])).toEqual([rule]);
}
test.each([
  ['tools/credentials/consent', 'models', 'library-order-tools-credentials-consent'],
  ['tools/credentials/profiles', 'models', 'library-order-tools-credentials-profiles'],
  ['tools/credentials/profiles', 'tools-catalogue', 'library-order-tools-credentials-profiles'],
  ['tools/credentials/profiles', 'tools-credentials-oauth', 'library-order-tools-credentials-profiles'],
  ['tools/credentials/profiles', 'tools-accounts', 'library-order-tools-credentials-profiles'],
  ['tools/credentials/profiles', 'tools-approvals', 'library-order-tools-credentials-profiles'],
  ['tools/credentials/consent', 'tools-catalogue', 'library-order-tools-credentials-consent'],
  ['tools/credentials/oauth', 'models', 'library-order-tools-credentials-oauth'],
  ['tools/credentials/oauth', 'tools-catalogue', 'library-order-tools-credentials-oauth'],
  ['tools/credentials/profiles', 'tools-credentials-history/personal',
    'library-order-tools-credentials-profiles'],
  ['tools/credentials/oauth', 'tools-credentials-history/personal',
    'library-order-tools-credentials-oauth'],
  ['tools/credentials/history', 'models', 'library-order-tools-credentials-history'],
  ['tools/credentials/history', 'tools-accounts', 'library-order-tools-credentials-history'],
  ['tools/review', 'tools-credentials-registration/identity', 'library-order-tools-review'],
  ['tools/credentials/registration', 'models', 'library-order-tools-credentials-registration'],
  ['tools/credentials/registration', 'tools-accounts', 'library-order-tools-credentials-registration'],
  ['tools/credentials/registration', 'tools-dispatch', 'library-order-tools-credentials-registration'],
  ['tools/credentials/registration', 'tools-credentials-release/decision',
    'library-order-tools-credentials-registration'],
  ['tools/credentials/release', 'models', 'library-order-tools-credentials-release'],
  ['tools/credentials/release', 'tools-dispatch', 'library-order-tools-credentials-release'],
  ['tools/credentials/release', 'tools-accounts', 'library-order-tools-credentials-release'],
  ['tools/credentials/selection', 'models', 'library-order-tools-credentials-selection'],
  ['tools/credentials/selection', 'tools-accounts', 'library-order-tools-credentials-selection'],
  ['tools/credentials/selection', 'tools-dispatch', 'library-order-tools-credentials-selection'],
  ['tools/review', 'tools-credentials-selection/personal', 'library-order-tools-review'],
  ['tools/credentials/history', 'tools-credentials-selection/oauth',
    'library-order-tools-credentials-history'],
  ['tools/review', 'models', 'library-order-tools-review'],
  ['tools/review', 'tools-accounts', 'library-order-tools-review'],
  ['tools/review', 'tools-catalogue', 'library-order-tools-review'],
  ['tools/review', 'tools-approvals', 'library-order-tools-review'],
  ['tools/dispatch', 'models', 'library-order-tools-dispatch'],
  ['tools/dispatch', 'tools-local', 'library-order-tools-dispatch'],
  ['tools/local', 'models', 'library-order-tools-local'],
  ['tools/local', 'tools-remote', 'library-order-tools-local'],
  ['tools/local', 'tools-approvals', 'library-order-tools-local'],
  ['tools/remote', 'models', 'library-order-tools-remote'],
  ['tools/remote', 'tools-approvals', 'library-order-tools-remote'],
  ['tools/discovery', 'agents', 'library-order-tools-discovery'],
  ['tools/discovery', 'tools-catalogue', 'library-order-tools-discovery'],
  ['tools/dispatch', 'tools-catalogue', 'library-order-tools-dispatch'],
  ['models/main', 'tools-catalogue', 'library-order-models'],
  ['models/main', 'tools-approvals', 'library-order-models'],
  ['models/main', 'tools-mcp-sender', 'library-order-models'],
  ['tools/credentials/release', 'tools-credentials-broker', 'library-order-tools-credentials-release'],
  ['tools/credentials/broker', 'tools-mcp-sender', 'library-order-tools-credentials-broker'],
])('rejects the tool dependency from %s to %s', refusesToolCycle);

/** Exercise the tariff and signature readers without pulling Models into budget replay. */
function budgetPackages()
{
  library('models/pricing', '@opencrane/models-pricing');
  library('models/decision-request', '@opencrane/models-decision-request');
  library('models/main', '@opencrane/models');
  library('budgets/replay', '@opencrane/budgets-replay');
  library('budgets/ceilings', '@opencrane/budgets-ceilings');
  library('budgets/choices', '@opencrane/budgets-choices');
}

/** Let Models check the saved end of a turn without loading conversation commands. */
function allowsTurnEndReader()
{
  library('conversations/turns', '@opencrane/conversations-turns');
  library('models/main', '@opencrane/models');
  write('libs/conversations/turns/src/index.ts', "import '@opencrane/events';");
  write('libs/models/main/src/check.ts', "import '@opencrane/conversations-turns';");
  const violations = ruleNames(['libs']);
  const result = expect(violations);
  result.toEqual([]);
}

test('allows Models to check turn endings from Events', allowsTurnEndReader);

/** Keep the small turn reader independent of both authorisation and command execution. */
function refusesTurnReaderDependency(dependency)
{
  library('conversations/turns', '@opencrane/conversations-turns');
  library('conversations/main', '@opencrane/conversations');
  library('models/main', '@opencrane/models');
  const statement = "import type {Value} from '@opencrane/" + dependency + "';";
  write('libs/conversations/turns/src/read.ts', statement);
  const violations = ruleNames(['libs']);
  const result = expect(violations);
  result.toContain('library-order-conversations-turns');
}

/** A turn lookup must never give Models the conversation command implementation. */
function refusesConversationCommands()
{
  library('conversations/turns', '@opencrane/conversations-turns');
  library('conversations/main', '@opencrane/conversations');
  library('models/main', '@opencrane/models');
  write('libs/models/main/src/check.ts', "import '@opencrane/conversations';");
  const violations = ruleNames(['libs']);
  const result = expect(violations);
  result.toContain('library-order-models');
}

test('keeps conversation commands out of Models when reading turn endings', refusesConversationCommands);

const turnReaderDependency = test.each(['models', 'conversations']);
turnReaderDependency('blocks turn endings from importing %s', refusesTurnReaderDependency);

/** The writer uses replayed ceilings, while the editor can check a signed choice. */
function allowsBudgetReaders()
{
  budgetPackages();
  write('libs/budgets/replay/src/apply.ts', "import '@opencrane/models-pricing';");
  write('libs/budgets/ceilings/src/load.ts', "import '@opencrane/budgets-replay';");
  write('libs/budgets/choices/src/input.ts', "import '@opencrane/models-decision-request';");
  write('libs/models/main/src/check.ts', "import '@opencrane/budgets-ceilings';");
  const violations = ruleNames(['libs']);
  expect(violations).toEqual([]);
}
test('allows budget replay to price calls before Models uses a ceiling', allowsBudgetReaders);

/** Reject a reverse dependency even when the caller imports only a type. */
function refusesBudgetCycle(caller, dependency, rule)
{
  budgetPackages();
  const statement = "import type {Value} from '@opencrane/" + dependency + "';";
  write('libs/' + caller + '/src/use.ts', statement);
  const violations = ruleNames(['libs']);
  expect(violations).toEqual([rule]);
}

const reverseBudgetImports = [
  ['models/pricing', 'budgets-replay', 'library-order-models-pricing'],
  ['models/decision-request', 'budgets-choices', 'library-order-models-decision-request'],
  ['models/pricing', 'models', 'library-order-models-pricing'],
  ['budgets/ceilings', 'models', 'library-order-budgets'],
  ['budgets/choices', 'models', 'library-order-budgets'],
  ['budgets/replay', 'models', 'library-order-budgets'],
];
const reverseBudgetImport = test.each(reverseBudgetImports);
reverseBudgetImport('rejects a budget type from %s into %s', refusesBudgetCycle);

/** Models and Conversations read saved evidence before Recall can check a particular turn. */
function memoryPackages() {
  library('memory/recorded-facts', '@opencrane/memory-recorded-facts');
  library('memory/tools', '@opencrane/memory-tools');
  library('memory/operations', '@opencrane/memory-operations');
  library('memory/main', '@opencrane/memory');
  library('memory/recall', '@opencrane/memory-recall');
  library('models/main', '@opencrane/models');
  library('conversations/main', '@opencrane/conversations');
}

function allowsSharedMemory() {
  memoryPackages();
  write('libs/models/main/src/use.ts', "import '@opencrane/memory';");
  write('libs/conversations/main/src/use.ts', "import '@opencrane/memory';");
  const readFacts = "import '@opencrane/memory-recorded-facts';";
  write('libs/models/main/src/references.ts', readFacts);
  const signedRequest = "import '@opencrane/memory-tools';";
  write('libs/models/main/src/request.ts', signedRequest);
  write('libs/memory/main/src/refusal.ts', signedRequest);
  write('libs/memory/operations/src/refusal.ts', signedRequest);
  const timings = "import '@opencrane/memory-operations';";
  write('libs/models/main/src/timing.ts', timings);
  write('libs/memory/main/src/timing.ts', timings);
  write('libs/conversations/main/src/turn.ts', readFacts);
  write('libs/memory/recall/src/use.ts', "import '@opencrane/conversations';");
  expect(ruleNames(['libs'])).toEqual([]);
}
test('allows turn admission to use the shared Memory package', allowsSharedMemory);

function refusesUpwardMemoryImport(caller, dependency, rule) {
  memoryPackages();
  write('libs/' + caller + '/src/use.ts', "import type {Value} from '@opencrane/" + dependency + "';");
  expect(ruleNames(['libs'])).toEqual([rule]);
}
test.each([
  ['memory/recorded-facts', 'memory', 'library-order-memory-recorded-facts'],
  ['memory/recorded-facts', 'models', 'library-order-memory-recorded-facts'],
  ['memory/recorded-facts', 'conversations', 'library-order-memory-recorded-facts'],
  ['memory/recorded-facts', 'memory-recall', 'library-order-memory-recorded-facts'],
  ['people', 'memory-recorded-facts', 'library-order-people'],
  ['memory/tools', 'memory', 'library-order-memory-tools'],
  ['memory/tools', 'models', 'library-order-memory-tools'],
  ['memory/tools', 'conversations', 'library-order-memory-tools'],
  ['memory/tools', 'memory-recall', 'library-order-memory-tools'],
  ['people', 'memory-tools', 'library-order-people'],
  ['memory/tools', 'memory-operations', 'library-order-memory-tools'],
  ['memory/operations', 'memory', 'library-order-memory-operations'],
  ['memory/operations', 'models', 'library-order-memory-operations'],
  ['memory/operations', 'conversations', 'library-order-memory-operations'],
  ['memory/operations', 'memory-recall', 'library-order-memory-operations'],
  ['people', 'memory-operations', 'library-order-people'],
  ['memory/main', 'models', 'library-order-memory-main'],
  ['memory/main', 'conversations', 'library-order-memory-main'],
  ['memory/main', 'memory-recall', 'library-order-memory-main'],
  ['models/main', 'memory-recall', 'library-order-models'],
  ['conversations/main', 'memory-recall', 'library-order-conversations'],
  ['people', 'memory', 'library-order-people'],
])('rejects a type import from %s into %s before Memory delivery', refusesUpwardMemoryImport);

function refusesPackageCycle() {
  write('libs/people/src/use.ts', "import type {Value} from '../../agents/src/index.ts';");
  write('libs/agents/src/nested/use.ts', "import type {Value} from '../../../people/src/index.ts';");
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

/** Use a regular nested sibling for these examples. Turn readers can only import Events. */
function conversations() {
  library('conversations/main', '@opencrane/conversations');
  library('conversations/messages/history', '@opencrane/history', {
    './summary': './src/sub/summary.ts',
    './testing': './test/fixture.ts',
  });
  write('libs/conversations/messages/history/src/sub/summary.ts', 'export type Summary = string;');
  write('libs/conversations/messages/history/test/fixture.ts', 'export const fixture = {};');
}

function allowsSiblingImports() {
  conversations();
  write('libs/conversations/main/src/use.ts',
    "export type {Summary} from '@opencrane/history/summary';");
  write('libs/conversations/messages/history/src/use.ts',
    "import type {Value} from '@opencrane/people';");
  write('libs/conversations/main/test/use.ts',
    "import '@opencrane/history/testing'; import '@opencrane/agents';");
  expect(ruleNames(['libs'])).toEqual([]);
}
test('allows public npm subpaths and earlier domains in a mixed layout', allowsSiblingImports);

function refusesPrivateSiblingImports() {
  conversations();
  write('libs/conversations/messages/history/src/sub/private.ts', 'export type Private = string;');
  write('libs/conversations/main/src/use.ts',
    "export type {Private} from '../../messages/history/src/sub/private.ts';");
  expect(ruleNames(['libs'])).toEqual(['public-entry-only-libs-conversations-messages-history']);
}
test('keeps private types inside a workspace even within the same domain', refusesPrivateSiblingImports);

function refusesNestedProductionImports() {
  conversations();
  write('scripts/helper.ts', 'export const value = 1;');
  write('apps/server/src/main.ts', 'export const value = 1;');
  write('libs/conversations/messages/history/src/use.ts', [
    "import '@opencrane/history/testing';",
    "export type {Value} from '@opencrane/agents';",
    "import '../../../../../scripts/helper.ts';",
    "import '../../../../../apps/server/src/main.ts';",
  ].join('\n'));
  expect(ruleNames(['libs']).sort()).toEqual([
    'libraries-do-not-import-apps',
    'library-order-conversations',
    'product-source-does-not-import-scripts',
    'runtime-does-not-import-tests',
  ]);
}
test('applies all production boundaries in a nested workspace', refusesNestedProductionImports);

function refusesSiblingCycle() {
  conversations();
  write('libs/conversations/main/src/use.ts', "export type {Value} from '@opencrane/history';");
  write('libs/conversations/messages/history/src/use.ts',
    "import type {Value} from '@opencrane/conversations';");
  expect(ruleNames(['libs'])).toEqual(['no-library-cycles', 'no-library-cycles']);
}
test('checks workspace cycles within a domain through separate type imports', refusesSiblingCycle);

function refusesMixedDomain() {
  conversations();
  write('libs/conversations/src/index.ts', 'export const value = 1;');
  function checkLibraries() {
    ruleNames(['libs']);
  }
  expect(checkLibraries).toThrow(/libs\/conversations\/src/);
}
test('refuses domain source beside a nested workspace', refusesMixedDomain);

/** Accept the provider SDK only inside the client that owns discovery and token exchange. */
function acceptsOidcClient()
{
  library('auth/oidc', '@opencrane/auth-oidc');
  write('node_modules/openid-client/index.js', 'export const value = 1;');
  write('libs/auth/oidc/src/oidc-client.ts', "import 'openid-client';");
  expect(ruleNames(['libs'])).toEqual([]);
}
test('allows the OIDC SDK in the provider client', acceptsOidcClient);

/** Refuse the previous location, another adapter and a sibling of the approved client. */
function checksAdapterLocation()
{
  library('auth/main', '@opencrane/auth');
  library('auth/other', '@opencrane/auth-other');
  library('auth/oidc', '@opencrane/auth-oidc');
  write('node_modules/openid-client/index.js', 'export const value = 1;');
  write('libs/auth/main/src/oidc-client.ts', "import 'openid-client';");
  write('libs/auth/other/src/oidc-client.ts', "import 'openid-client';");
  write('libs/auth/oidc/src/return-to.ts', "import 'openid-client';");
  const denied = 'oidc-sdk-in-adapter';
  expect(ruleNames(['libs'])).toEqual([denied, denied, denied]);
}
test('refuses the OIDC SDK outside the provider client', checksAdapterLocation);

/** Keep collector startup in the Server process that flushes it on shutdown. */
function serverOwnsTelemetry()
{
  library('observability/main', '@opencrane/observability');
  const sdk = "import '@opentelemetry/sdk-node';";
  const exporter = "import '@opentelemetry/exporter-trace-otlp-http';";
  write('node_modules/@opentelemetry/sdk-node/index.js', 'export class NodeSDK {}');
  write('node_modules/@opentelemetry/exporter-trace-otlp-http/index.js', 'export class Exporter {}');
  write('apps/server/src/telemetry/telemetry.ts', sdk + '\n' + exporter);
  expect(ruleNames(['apps'])).toEqual([]);

  write('libs/observability/main/src/telemetry.ts', sdk);
  write('apps/ops/src/telemetry/telemetry.ts', exporter);
  const rule = 'telemetry-sdk-in-adapter';
  expect(ruleNames(['apps', 'libs'])).toEqual([rule, rule]);
}
test('only Server starts the telemetry SDK and exporter', serverOwnsTelemetry);

function protectsExportedHelpers() {
  library('models/main', '@opencrane/models', {
    './image-admission-writer': './src/image-admission-writer.ts',
    './testing/gateway': './test/gateway-delivery-fixture.ts',
  });
  write('libs/models/main/src/image-admission-writer.ts', 'export const value = 1;');
  write('libs/models/main/test/gateway-delivery-fixture.ts', 'export const fixture = {};');
  write('infra/use.ts', [
    "import '@opencrane/models/image-admission-writer';",
    "import '@opencrane/models/testing/gateway';",
  ].join('\n'));
  expect(ruleNames(['libs', 'infra'])).toEqual([
    'public-entry-only-libs-models',
    'public-entry-only-libs-models',
  ]);
}
test('retains the narrower import rules for restricted npm exports', protectsExportedHelpers);

function refusesSubpathCycle() {
  conversations();
  write('libs/conversations/main/src/use.ts',
    "export type {Summary} from '@opencrane/history/summary';");
  write('libs/conversations/messages/history/src/use.ts',
    "import type {Value} from '@opencrane/conversations';");
  expect(ruleNames(['libs'])).toEqual(['no-library-cycles']);
}
test('keeps cycles visible through a public subpath in a subfolder', refusesSubpathCycle);

const imageScanImport = "import '@opencrane/tools-hosted-admission/scan';";
const hostedCommandImport = "import '@opencrane/tools-review/hosted-tool-command';";
const hostedFolder = 'libs/tools/hosted/admission/src/';
const malwareFolder = 'libs/tools/images/malware/src/';
const partImport = "import '@opencrane/tools-images-malware/client';";
const imageFolder = 'apps/ops/src/dispatcher/images/';
const imageWalk = imageFolder + 'image-walk.ts';
const imageWriter = imageFolder + 'image-admission-writer.ts';
const imageWorker = 'infra/clamav/image-worker.mjs';
const workerTest = 'scripts/hosted-image-worker-guards.test.mjs';
const admissionTest = 'apps/ops/test/tools/hosted-admission.test.ts';
const proofTest = 'apps/ops/test/tools/hosted-admission-proof.test.ts';

/** Exercise a direct import between two modules without publishing the scanner. */
function imageImport(file, target)
{
  const path = relative(dirname(file), target);
  const specifier = path.startsWith('.') ? path : './' + path;
  return "import '" + specifier + "';";
}

/** Give the hosted admission fixtures the workspace boundary used by the real caller. */
function hostedAdmissionPackage()
{
  library('tools/hosted/admission', '@opencrane/tools-hosted-admission', {
    './scan': './src/image-scan.ts',
  });
}

/** Model the image scanner without starting a service or issuing a pass. */
function malwareEntries()
{
  library('tools/catalogue/main', '@opencrane/tools-catalogue');
  library('tools/images/malware', '@opencrane/tools-images-malware', {
    './client': './src/image-client.ts',
  });
  write(malwareFolder + 'image-client.ts', 'export const part = 1;');
  write(imageWalk, partImport);
}

/** Only the private worker and admission check may consult the scanner directly. */
function acceptsMalwareCallers()
{
  malwareEntries();
  for (const caller of [imageWorker, imageWriter, proofTest, workerTest,
    'scripts/hosted-image-walk.test.mjs'])
    write(caller, imageImport(caller, imageWalk));
  write('scripts/clamav-image-client.test.mjs', partImport);
  expect(ruleNames(['apps', 'libs', 'infra', 'scripts'])).toEqual([]);
}
test('keeps the private malware scan with its worker and evidence check', acceptsMalwareCallers);

/** Reject public routes, neighbouring files and direct reads inside the package. */
function refusesMalwareCallers()
{
  malwareEntries();
  hostedAdmissionPackage();
  const route = 'apps/server/src/images.ts';
  write(route, [imageImport(route, imageWalk), partImport].join('\n'));
  for (const caller of ['infra/clamav/image-worker-copy.mjs', hostedFolder + 'hosted-request.ts',
    hostedFolder + 'image-scan-evidence.ts', 'apps/ops/test/tools/hosted-admission-proof-copy.test.ts',
    imageFolder + 'other.ts'])
    write(caller, imageImport(caller, imageWalk));
  write(malwareFolder + 'unrelated.mjs', "import './image-client.ts';");
  const problems = ruleNames(['libs', 'infra', 'apps']);
  problems.sort();
  expect(problems).toEqual([
    'apps-do-not-import-other-apps',
    'image-part-client-only-in-walk',
    'image-part-client-only-in-walk',
    'image-walk-only-in-worker-and-proof',
    'image-walk-only-in-worker-and-proof',
    'image-walk-only-in-worker-and-proof',
    'image-walk-only-in-worker-and-proof',
    'image-walk-only-in-worker-and-proof',
    'image-walk-only-in-worker-and-proof',
    'libraries-do-not-import-apps',
    'libraries-do-not-import-apps',
  ]);
}
test('refuses direct malware scans from a route or a neighbouring module', refusesMalwareCallers);

/** Keep these published paths narrower than ordinary public library exports. */
function _hostedEntries()
{
  library('tools/hosted/registration', '@opencrane/tools-hosted-registration');
  library('tools/review', '@opencrane/tools-review', {
    './hosted-tool-command': './src/hosted-tool-command.ts',
  });
  hostedAdmissionPackage();
  write('libs/tools/review/src/hosted-tool-command.ts', 'export const policy = 1;');
  write(hostedFolder + 'image-scan.ts', 'export const claim = 1;');
  write(imageWriter, imageScanImport);
}

/** Accept the existing scanner, the two callers of the policy command and their tests. */
function _acceptsHostedWriters()
{
  _hostedEntries();
  for (const caller of [imageWorker, workerTest, admissionTest])
    write(caller, [imageImport(caller, imageWriter), imageScanImport].join('\n'));
  write(proofTest, imageImport(proofTest, imageWriter));
  write('libs/tools/review/src/tool-policy.ts', "import './hosted-tool-command.ts';");
  write('libs/tools/hosted/registration/src/hosted-registration.ts', hostedCommandImport);
  write(hostedFolder + 'hosted-admission.ts', 'export const rowsFor = 1;');
  write(hostedFolder + 'hosted-request.ts',
    [hostedCommandImport, "import './hosted-admission.ts';"].join('\n'));
  write(hostedFolder + 'hosted-image-reader.ts', "import './hosted-admission.ts';");
  write(hostedFolder + 'image-scan.ts', "import './hosted-admission.ts';");
  expect(ruleNames(['libs', 'infra', 'scripts', 'apps'])).toEqual([]);
}
test('keeps the hosted image writer and policy command with their existing callers', _acceptsHostedWriters);

/** Reject an ordinary public caller and a module next to each permitted caller. */
function _rejectsOtherHostedWriters()
{
  _hostedEntries();
  for (const caller of ['apps/server/src/image.ts', 'infra/clamav/image-worker-copy.mjs',
    'apps/ops/test/tools/other.test.ts', imageFolder + 'other.ts'])
    write(caller, [imageImport(caller, imageWriter), imageScanImport].join('\n'));
  write('apps/server/src/policy.ts', hostedCommandImport);
  write('libs/tools/review/src/tool-policy-copy.ts', "import './hosted-tool-command.ts';");
  write(hostedFolder + 'hosted-admission-copy.ts', hostedCommandImport);
  write(hostedFolder + 'internal.ts', "import './image-scan.ts';");
  write(hostedFolder + 'hosted-admission.ts', hostedCommandImport);
  write(hostedFolder + 'other.ts', "import './hosted-admission.ts';");
  write(hostedFolder + 'index.ts', "import './hosted-admission.ts';");
  write(hostedFolder + 'hosted-capture.ts', "import './hosted-admission.ts';");
  const problems = ruleNames(['libs', 'infra', 'apps']);
  problems.sort();
  expect(problems).toEqual([
    'apps-do-not-import-other-apps',
    'hosted-admission-only-in-catalogue-callers',
    'hosted-admission-only-in-catalogue-callers',
    'hosted-admission-only-in-catalogue-callers',
    'hosted-command-only-in-registration-and-admission',
    'hosted-command-only-in-registration-and-admission',
    'hosted-command-only-in-registration-and-admission',
    'hosted-command-only-in-registration-and-admission',
    'hosted-image-scan-only-in-worker-and-writer',
    'hosted-image-scan-only-in-worker-and-writer',
    'hosted-image-scan-only-in-worker-and-writer',
    'hosted-image-scan-only-in-worker-and-writer',
    'hosted-image-scan-only-in-worker-and-writer',
    'hosted-image-writer-only-in-scanner',
    'hosted-image-writer-only-in-scanner',
    'hosted-image-writer-only-in-scanner',
    'hosted-image-writer-only-in-scanner',
  ]);
}
test('refuses the hosted image writer and policy command outside their exact callers',
  _rejectsOtherHostedWriters);

/** Repeat the scanner restrictions when CI looks at app tests on their own. */
function protectsImageWorkerInAppTests()
{
  _hostedEntries();
  library('tools/images/malware', '@opencrane/tools-images-malware', {
    './client': './src/image-client.ts',
  });
  write(malwareFolder + 'image-client.ts', 'export const part = 1;');
  write(imageWalk, partImport);
  write(admissionTest, [imageImport(admissionTest, imageWriter), imageScanImport].join('\n'));
  write(proofTest, [imageImport(proofTest, imageWriter), imageImport(proofTest, imageWalk)].join('\n'));
  const other = 'apps/ops/test/tools/unrelated.test.ts';
  const imports = [imageImport(other, imageWriter), imageImport(other, imageWalk),
    imageScanImport, partImport];
  write(other, imports.join('\n'));
  const problems = ruleNames(['apps/ops/test'], testConfig);
  problems.sort();
  expect(problems).toEqual([
    'hosted-image-scan-only-in-worker-and-writer',
    'hosted-image-writer-only-in-scanner',
    'image-part-client-only-in-walk',
    'image-walk-only-in-worker-and-proof',
  ]);
}
test('protects scanner checks and evidence in separate app tests', protectsImageWorkerInAppTests);

const savedAccess = "import '@opencrane/tools-catalogue-access/access-reads';";
const savedFacts = "import '@opencrane/tools-catalogue-access/integration-facts';";

/** Keep membership and time limits in the checked routes for both catalogue reads. */
function _catalogueReaders()
{
  library('tools/catalogue/access', '@opencrane/tools-catalogue-access', {
    './access-reads': './src/access-reads.ts',
    './integration-facts': './src/facts.ts',
  });
  library('admin/permissions', '@opencrane/admin-permissions');
  write('libs/tools/catalogue/access/src/access-reads.ts', 'export const access = 1;');
  write('libs/tools/catalogue/access/src/facts.ts', "import './access-reads.ts';");
  write('libs/admin/permissions/src/integrations/access-reads.ts', savedAccess);
  write('apps/server/src/integrations/facts.ts', savedFacts);
}

/** Allow only the existing routes and the lookup of grants for the saved facts. */
function _allowsCatalogueReaders()
{
  _catalogueReaders();
  expect(ruleNames(['libs', 'apps/server/src'])).toEqual([]);
}
test('allows the exact catalogue reader callers', _allowsCatalogueReaders);

/** Check imports from ordinary callers and other files inside Catalogue. */
function _refusesCatalogueReaders()
{
  _catalogueReaders();
  write('apps/server/src/integrations/other.ts', savedAccess + '\n' + savedFacts);
  write('libs/tools/catalogue/access/src/copy.ts', "import './facts.ts';\nimport './access-reads.ts';");
  const problems = ruleNames(['libs', 'apps/server/src']);
  problems.sort();
  expect(problems).toEqual([
    'catalogue-access-only-in-routes-and-facts',
    'catalogue-access-only-in-routes-and-facts',
    'catalogue-facts-only-in-route',
    'catalogue-facts-only-in-route',
  ]);
}
test('refuses the catalogue readers outside their access checks', _refusesCatalogueReaders);

const startupSource = 'libs/tools/credentials/startup/src/';
const registrationReview =
  "import { reviewHostedRegistration } from '@opencrane/tools-credentials-startup/review';";

/** The installation worker reviews a registration it has already checked. */
function _registrationReview()
{
  library('tools/credentials/startup', '@opencrane/tools-credentials-startup', {
    './review': './src/hosted-registration-review.ts',
  });
  write(startupSource + 'hosted-registration-review.ts', 'export const reviewHostedRegistration = 1;');
  write('apps/agent-gateway/src/discovery/install-worker.ts', registrationReview);
}

/** The existing installation worker can still record a refusal. */
function _allowsRegistrationReview()
{
  _registrationReview();
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
}
test('allows hosted registration review in the installation worker', _allowsRegistrationReview);

/** Refuse another worker, an internal import and a re-export through the public index. */
function _refusesRegistrationReview()
{
  _registrationReview();
  write('apps/server/src/integrations/install-worker.ts', registrationReview);
  write('apps/agent-gateway/src/discovery/copy.ts', registrationReview);
  write(startupSource + 'other.ts', "import './hosted-registration-review.ts';");
  const publish = "export * from './hosted-registration-review.ts';";
  write(startupSource + 'index.ts', publish);
  const rule = 'hosted-registration-review-only-in-install-worker';
  expect(ruleNames(['libs', 'apps'])).toEqual([rule, rule, rule, rule]);
}
test('refuses hosted registration review in every other caller', _refusesRegistrationReview);

const catalogueTransport = "import '@opencrane/tools-discovery/remote';";

/** The agent validates replies. Only the two Gateway workers and isolated tests send requests. */
function allowsCatalogueWorkers()
{
  toolPackages();
  const definitions = "import '@opencrane/tools-discovery/definitions';";
  write('libs/agents/src/discover.ts', definitions);
  write('libs/tools/catalogue/main/src/hosted.ts', "import '@opencrane/agents';");
  write('apps/agent-gateway/src/discovery/install-worker.ts', catalogueTransport);
  write('apps/agent-gateway/src/discovery/remote-catalogue-watch.ts', catalogueTransport);
  write('libs/tools/discovery/test/remote.test.ts', "import '../src/remote.ts';");
  write('infra/dev-stack/stage-b-local.test.ts', catalogueTransport);
  expect(ruleNames(['libs', 'apps', 'infra'])).toEqual([]);
}
test('allows catalogue validation in the agent and transport in Gateway', allowsCatalogueWorkers);

/** Refuse any other service, a new worker, direct agent access or a published shortcut. */
function refusesCatalogueTransport()
{
  toolPackages();
  write('apps/server/src/discovery.ts', catalogueTransport);
  write('apps/approver/src/discovery.ts', catalogueTransport);
  write('apps/agent-gateway/src/discovery/other.ts', catalogueTransport);
  write('libs/agents/src/discover.ts', catalogueTransport);
  write('libs/tools/discovery/src/index.ts', "export * from './remote.ts';");
  const rule = 'catalogue-transport-only-in-gateway-workers';
  expect(ruleNames(['libs', 'apps'])).toEqual([rule, rule, rule, rule, rule]);
}
test('restricts catalogue transport to the two Gateway workers', refusesCatalogueTransport);

const catalogueDecision = "import '@opencrane/tools-catalogue-approval/decision';";

/** Keep the decision private to Approver while Gateway validates the reference and reply. */
function catalogueDecisionFiles()
{
  const paths = { './reference': './src/reference.ts', './decision': './src/decision.ts' };
  library('tools/catalogue-approval', '@opencrane/tools-catalogue-approval', paths);
  write('libs/tools/catalogue-approval/src/decision.ts', 'export const decide = 1;');
  write('libs/tools/catalogue-approval/src/reference.ts', 'export const request = 1;');
  write('libs/tools/catalogue-approval/test/decision.test.ts', catalogueDecision);
  write('apps/approver/src/permissions/catalogue.ts', catalogueDecision);
  const reference = "import '@opencrane/tools-catalogue-approval/reference';";
  write('apps/agent-gateway/src/discovery/permission.ts', reference);
}

/** Approver can read the current policy. Gateway handles the request and reply only. */
function allowsCatalogueDecision()
{
  catalogueDecisionFiles();
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
}
test('allows only Approver to issue a catalogue decision', allowsCatalogueDecision);

/** Server, Gateway, other approval operations and public re-exports may never mint a reply. */
function refusesCatalogueDecision()
{
  catalogueDecisionFiles();
  write('apps/agent-gateway/src/discovery/permission.ts', catalogueDecision);
  write('apps/server/src/discovery.ts', catalogueDecision);
  write('apps/approver/src/personal-key.ts', catalogueDecision);
  write('libs/tools/catalogue-approval/src/reference.ts', "export * from './decision.ts';");
  const rule = 'catalogue-decision-only-in-approver';
  expect(ruleNames(['libs', 'apps'])).toEqual([rule, rule, rule, rule]);
}
test('prevents other services from issuing a catalogue decision', refusesCatalogueDecision);

const catalogueAdapter = "import '../../apps/approver/src/permissions/catalogue.ts';";
const approvalSource = 'apps/agent-gateway/src/discovery/';

/** Use real service and launcher paths so another entry point cannot borrow the local grants. */
function cataloguePageFiles()
{
  write('apps/approver/src/permissions/catalogue.ts', 'export const approve = 1;');
  write('infra/dev-stack/private-gateway.ts', catalogueAdapter);
  write(approvalSource + 'approval.ts', 'export const check = 1;');
  write(approvalSource + 'install-worker.ts', "import './approval.ts';");
  write(approvalSource + 'remote-catalogue-watch.ts', "import './approval.ts';");
  const localTest = "import '../../src/discovery/approval.ts';";
  write('apps/agent-gateway/test/discovery/approval.test.ts', localTest);
}

/** Keep the one local binding available while Gateway calls the shared client. */
function allowsCataloguePage()
{
  cataloguePageFiles();
  expect(ruleNames(['apps', 'infra'])).toEqual([]);
}
test('allows the private launcher and workers to check a catalogue page', allowsCataloguePage);

/** Neither service may re-export these operations to other jobs or launchers. */
function refusesCataloguePage()
{
  cataloguePageFiles();
  write('apps/approver/src/main.ts', "export * from './permissions/catalogue.ts';");
  write('infra/dev-stack/other.ts', catalogueAdapter);
  write(approvalSource + 'copy.ts', "import './approval.ts';");
  write(approvalSource + 'index.ts', "export * from './approval.ts';");
  const adapter = 'catalogue-approval-only-in-private-launcher';
  const client = 'catalogue-page-only-in-gateway-workers';
  const violations = ruleNames(['apps', 'infra']);
  violations.sort();
  expect(violations).toEqual([adapter, adapter, client, client]);
}
test('refuses a catalogue page check through any other entry', refusesCataloguePage);

const policySource = 'libs/tools/catalogue/explanation/src/';
const instanceSource = 'libs/tools/instances/main/src/';
const directPolicy = "import './access-explanation.ts';";
const directInstance = "import './mcp-instance.ts';";

/** Supply private readers and the checked operations that rely on them. */
function catalogueChecks()
{
  library('tools/instances/main', '@opencrane/tools-instances');
  library('tools/catalogue/explanation', '@opencrane/tools-catalogue-explanation');
  write(policySource + 'access-explanation.ts', 'export const policy = 1;');
  write(instanceSource + 'mcp-instance.ts', 'export const instance = 1;');
  write(policySource + 'member-availability.ts', directPolicy);
  write(policySource + 'tool-explanation.ts', directPolicy);
  write(instanceSource + 'commands.ts', directInstance);
  write(instanceSource + 'mcp-instance-observation.ts', directInstance);
}

/** Keep the member, viewer and worker checks directly in front of the readers. */
function allowsCatalogueChecks()
{
  catalogueChecks();
  const violations = ruleNames(['libs']);
  const result = expect(violations);
  result.toEqual([]);
}
test('allows private catalogue reads behind the checked operations', allowsCatalogueChecks);

/** A similar name or a forwarding export must never open either reader to a new caller. */
function refusesUncheckedCatalogueReads()
{
  catalogueChecks();
  write(policySource + 'member-availability-copy.ts', directPolicy);
  write(instanceSource + 'commands-copy.ts', directInstance);
  const policy = "export * from './access-explanation.ts';";
  const instance = "export * from './mcp-instance.ts';";
  write('libs/tools/catalogue/explanation/src/index.ts', policy);
  write(instanceSource + 'index.ts', instance);
  const privateInstance = 'instance-history-only-in-checked-operations';
  const privatePolicy = 'tool-history-only-in-checked-explanations';
  const violations = ruleNames(['libs']);
  violations.sort();
  const result = expect(violations);
  result.toEqual([privateInstance, privateInstance, privatePolicy, privatePolicy]);
}
test('refuses private catalogue reads in lookalikes and re-exports', refusesUncheckedCatalogueReads);

const changeImport = "import '@opencrane/tools-catalogue-access/access-changes';";

/** The route checks membership and access both before and after the target checks. */
function _grantRoute()
{
  library('tools/catalogue/access', '@opencrane/tools-catalogue-access', {
    './access-changes': './src/access-changes.ts',
  });
  library('admin/permissions', '@opencrane/admin-permissions');
  write('libs/tools/catalogue/access/src/access-changes.ts', 'export const command = 1;');
  write('libs/admin/permissions/src/integrations/access-changes.ts', changeImport);
  write('apps/server/src/server.ts', 'export const server = true;');
}

/** Permit only the route that checks authority. */
function _acceptsGrantRoute()
{
  _grantRoute();
  expect(ruleNames(['libs', 'apps/server/src'])).toEqual([]);
}
test('allows tool grant changes through the checked access route', _acceptsGrantRoute);

/** Reject calls from the status route, a sibling module and the root index. */
function _refusesOtherGrantRoutes()
{
  _grantRoute();
  write('libs/admin/permissions/src/integrations/access-reads.ts', changeImport);
  write('libs/tools/catalogue/access/src/other.ts', "import './access-changes.ts';");
  write('libs/tools/catalogue/access/src/index.ts', "export * from './access-changes.ts';");
  const rule = 'catalogue-grant-changes-only-in-route';
  expect(ruleNames(['libs', 'apps/server/src'])).toEqual([rule, rule, rule]);
}
test('refuses tool grant changes outside the checked access route', _refusesOtherGrantRoutes);

function restrictPermissionRoutes()
{
  library('admin/requests', '@opencrane/admin-requests', {
    '.': './src/permission-routes.ts',
  });
  library('admin/permissions', '@opencrane/admin-permissions', {
    './settings': './src/models/access-routes.ts',
  });
  const settings = "import '@opencrane/admin-permissions/settings';";
  const register = "import '@opencrane/admin-requests';";
  write('libs/admin/requests/src/permission-routes.ts', 'export const routes = true;');
  write('libs/admin/requests/test/permission-calls.test.ts', register);
  write('libs/admin/permissions/src/models/access-routes.ts', register);
  write('apps/server/src/server.ts', settings);
  write('apps/server/test/tools/access/permission-routes.test.ts', settings);
  write('apps/admin-api/src/permission-setter/listener.ts', settings);
  expect(ruleNames(['libs', 'apps'])).toEqual([]);

  write('apps/admin-api/src/other.ts', settings);
  write('apps/admin-api/src/permission-setter/direct.ts', register);
  write('apps/server/src/other.ts', settings);
  write('libs/admin/permissions/src/index.ts', "export * from './models/access-routes.ts';");
  write('apps/server/src/routes.ts', "await import('@opencrane/admin-requests');");
  write('libs/admin/requests/src/other.ts', "import './permission-routes.ts';");
  const mount = 'admin-settings-only-at-checked-entry-points';
  const routes = 'permission-routes-only-in-admin-settings-and-test';
  const problems = ruleNames(['libs', 'apps']);
  expect(problems.sort()).toEqual([mount, mount, mount, routes, routes, routes]);
}
test('restricts registration of Admin permission routes to their owners', restrictPermissionRoutes);

function restrictPermissionHandlers()
{
  library('admin/permissions', '@opencrane/admin-permissions');
  const source = 'libs/admin/permissions/src/';
  write(source + 'models/access-changes.ts', 'export const writeAccess = true;');
  write(source + 'integrations/access-reads.ts', 'export const readToolAccess = true;');
  write(source + 'egress/domains.ts', 'export const saveDomains = true;');
  write(source + 'models/access-routes.ts', `
    import './access-changes.ts';
    import '../integrations/access-reads.ts';
    import '../egress/domains.ts';
  `);
  expect(ruleNames(['libs'])).toEqual([]);

  write(source + 'index.ts', `
    export * from './models/access-changes.ts';
    export * from './integrations/access-reads.ts';
    export * from './egress/domains.ts';
  `);
  const problems = ruleNames(['libs']);
  expect(problems.sort()).toEqual([
    'egress-domains-only-in-admin-settings',
    'model-grants-only-in-admin-settings',
    'tool-grant-reads-only-in-admin-settings',
  ]);
}
test('keeps Admin permission handlers behind the settings routes', restrictPermissionHandlers);

const grantHandler = "import '@opencrane/admin-permissions/tool-changes';";

/** A personal credential fixture supplies the same authorised member as the settings route. */
function _usesGrantHandler()
{
  library('admin/permissions', '@opencrane/admin-permissions', {
    './tool-changes': './src/integrations/access-changes.ts',
  });
  write('libs/admin/permissions/src/integrations/access-changes.ts', 'export const grant = 1;');
  write('libs/admin/permissions/src/models/access-routes.ts', grantHandler);
  write('apps/server/test/support/connections/personal-key.ts', grantHandler);
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
  expect(ruleNames(['apps'], testConfig)).toEqual([]);

  const rule = 'tool-grant-handler-only-in-settings-and-fixture';
  write('apps/server/src/other.ts', grantHandler);
  expect(ruleNames(['apps/server/src'])).toEqual([rule]);
  write('apps/server/test/support/other.ts', grantHandler);
  expect(ruleNames(['apps/server/test'], testConfig)).toEqual([rule]);
}
test('restricts the tool grant handler to the checked route and its fixture', _usesGrantHandler);

const approvalRequestImport =
  "import { approvalRequestEvents } from '@opencrane/tools-approvals/requests';";

/** Load approval requests from the route that checks the member's history. */
function _approvalRequests()
{
  library('tools/approvals', '@opencrane/tools-approvals', {
    './requests': './src/requests.ts',
  });
  write('libs/tools/approvals/src/requests.ts', 'export const approvalRequestEvents = 1;');
  write('apps/server/src/chat/approvals/approvals.ts', approvalRequestImport);
}

/** Keep the existing chat route able to list approval requests. */
function _allowsApprovalRequests()
{
  _approvalRequests();
  expect(ruleNames(['libs', 'apps/server/src'])).toEqual([]);
}
test('allows approval requests in the chat route', _allowsApprovalRequests);

/** Refuse other routes, internal callers and re-exports through the public index. */
function _refusesApprovalRequests()
{
  _approvalRequests();
  write('apps/server/src/chat/approvals/approvals-copy.ts', approvalRequestImport);
  write('libs/tools/approvals/src/other.ts', "import './requests.ts';");
  write('libs/tools/approvals/src/index.ts', "export * from './requests.ts';");
  const rule = 'approval-requests-only-in-chat-route';
  expect(ruleNames(['libs', 'apps/server/src'])).toEqual([rule, rule, rule]);
}
test('refuses approval requests outside the checked chat route', _refusesApprovalRequests);

const leaseImport = "import { readStorageLease } from '@opencrane/files-storage/lease';";
const leaseRule = 'storage-lease-only-in-client-readiness-and-pilot-storage';

/** Model the client that reads the lease and the two tools that also check it. */
function _storageLeaseReaders()
{
  const entries = { '.': './src/storage.ts', './lease': './src/storage-lease.ts' };
  library('files/storage', '@opencrane/files-storage', entries);
  write('libs/files/storage/src/storage-lease.ts', 'export function readStorageLease() {}');
  write('libs/files/storage/src/storage.ts', "import { readStorageLease } from './storage-lease.ts';");
  write('infra/package/object-lease-ready.mjs', leaseImport);
  write('infra/package/pilot-storage.ts', leaseImport);
}

/** Allow the existing callers to share a single check for expired credentials. */
function _allowsStorageLeaseReaders()
{
  _storageLeaseReaders();
  expect(ruleNames(['libs', 'infra'])).toEqual([]);
}
test('allows the storage lease client, readiness probe and backup tools', _allowsStorageLeaseReaders);

/** Reject indirect exports, copied readers and extra apps even when they import on demand. */
function _refusesOtherStorageLeaseReaders()
{
  _storageLeaseReaders();
  write('libs/files/storage/src/index.ts', "export * from './storage-lease.ts';");
  write('libs/files/storage/src/storage-copy.ts', leaseImport);
  write('infra/package/object-lease-ready-copy.mjs', leaseImport);
  write('infra/other/pilot-storage.ts', leaseImport);
  write('apps/server/src/files/storage.ts', "await import('@opencrane/files-storage/lease');");
  const rules = ruleNames(['libs', 'infra', 'apps/server/src']);
  expect(rules).toEqual([leaseRule, leaseRule, leaseRule, leaseRule, leaseRule]);
}
test('rejects extra storage lease readers and exports', _refusesOtherStorageLeaseReaders);

/** Apply the same credential restrictions to the separate app test scan. */
function _refusesTestStorageLeaseReaders()
{
  _storageLeaseReaders();
  write('apps/server/test/storage.test.ts', leaseImport);
  expect(ruleNames(['apps'], testConfig)).toEqual([leaseRule]);
}
test('rejects a storage lease reader in app tests', _refusesTestStorageLeaseReaders);

const destinationImport = "import { setDomains } from '@opencrane/computers-destinations';";
const destinationTestImport = "await import('@opencrane/computers-destinations');";
const destinationRule = 'destinations-only-in-settings-route-and-test';
const destinationTypes =
  "import type { EgressOptions } from '@opencrane/computers-destinations/types';";
const destinationTypeRule = 'destination-types-only-in-settings';

/** The settings route uses a named import and its direct test loads the same operation on demand. */
function _destinationSettings()
{
  library('admin/permissions', '@opencrane/admin-permissions');
  const entries = { './types': './src/destinations.types.ts' };
  library('computers/destinations', '@opencrane/computers-destinations', entries);
  write('libs/computers/destinations/src/destinations.types.ts', 'export type EgressOptions = {};');
  const implementation = "import './destinations.types.ts';\nexport const setDomains = 1;";
  write('libs/computers/destinations/src/index.ts', implementation);
  write('libs/admin/permissions/src/egress/domains.ts', destinationImport + '\n' + destinationTypes);
  write('apps/server/test/tools/access/egress-domains.test.ts', destinationTestImport);
}

/** Check both scans against the original callers. */
function _allowsDestinationSettings()
{
  _destinationSettings();
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
  expect(ruleNames(['apps'], testConfig)).toEqual([]);
}
test('allows destination settings from the original route and its test', _allowsDestinationSettings);

/** Keep the installation settings contract with the handler and its implementation. */
function _rejectOtherDestinationTypes()
{
  _destinationSettings();
  write('apps/server/src/egress/domains-copy.ts', destinationTypes);
  write('apps/server/test/egress-domains-copy.test.ts', destinationTypes);
  expect(ruleNames(['libs', 'apps/server/src'])).toEqual([destinationTypeRule]);
  expect(ruleNames(['apps/server/test'], testConfig)).toEqual([destinationTypeRule]);
}
test('rejects destination settings contracts outside the handler', _rejectOtherDestinationTypes);

/** Refuse a second route, an internal consumer and a re-export through Computers. */
function _refusesDestinationCopies()
{
  _destinationSettings();
  library('computers/main', '@opencrane/computers');
  write('apps/server/src/egress/domains-copy.ts', destinationImport);
  write('libs/computers/destinations/src/other.ts', "import './index.ts';");
  const barrel = "export * from '@opencrane/computers-destinations';";
  write('libs/computers/main/src/index.ts', barrel);
  expect(ruleNames(['libs', 'apps'])).toEqual([destinationRule, destinationRule, destinationRule]);
}
test('refuses destination settings from any other module', _refusesDestinationCopies);

/** Keep a copy of the dynamic import out of other app tests. */
function _refusesDestinationTestCopy()
{
  _destinationSettings();
  write('apps/server/test/egress-domains-copy.test.ts', destinationTestImport);
  expect(ruleNames(['apps'], testConfig)).toEqual([destinationRule]);
}
test('refuses destination settings in copied app tests', _refusesDestinationTestCopy);

const personalToolChoice =
  "import { setPersonalToolChoice } from '@opencrane/tools-catalogue-access/tool-permissions';";

/** Use the personal tool route and the tests that submit a command directly. */
function _personalToolPermissions()
{
  library('tools/catalogue/access', '@opencrane/tools-catalogue-access', {
    './tool-permissions': './src/tool-permissions.ts',
  });
  write('libs/tools/catalogue/access/src/tool-permissions.ts', 'export const setPersonalToolChoice = 1;');
  write('apps/server/src/integrations/access/tool-permissions.ts', personalToolChoice);
  write('apps/server/test/tools/approvals/approval-tool-choices.test.ts', personalToolChoice);
  write('tests/integration/models/personal-mcp/test/personal-tool-execution.test.ts', personalToolChoice);
}

/** Allow the same callers when checking app tests separately from production. */
function _allowsPersonalToolChoice()
{
  _personalToolPermissions();
  expect(ruleNames(['libs', 'apps', 'tests/integration'])).toEqual([]);
  expect(ruleNames(['apps'], testConfig)).toEqual([]);
}
test('allows personal tool choices in the route and both direct tests', _allowsPersonalToolChoice);

/** Refuse copies, internal imports and re-exports through Catalogue. */
function _refusesPersonalToolChoice()
{
  _personalToolPermissions();
  write('apps/server/src/integrations/tool-permissions.ts', personalToolChoice);
  write('libs/models/main/test/personal-tool-execution-copy.test.ts', personalToolChoice);
  const copiedTest = 'tests/integration/models/personal-mcp/test/personal-tool-execution-copy.test.ts';
  write(copiedTest, personalToolChoice);
  write('libs/tools/catalogue/access/src/other.ts', "import './tool-permissions.ts';");
  write('libs/tools/catalogue/access/src/index.ts', "export * from './tool-permissions.ts';");
  const rule = 'personal-tool-choices-only-in-route-and-tests';
  expect(ruleNames(['libs', 'apps', 'tests/integration'])).toEqual([rule, rule, rule, rule, rule]);
}
test('refuses personal tool choices from other callers', _refusesPersonalToolChoice);

/** Check the app test roots that the production scan does not visit. */
function _refusesChoiceAndApprovalTestCopies()
{
  _personalToolPermissions();
  _approvalRequests();
  write('apps/server/test/approval-tool-choices-copy.test.ts', personalToolChoice);
  write('apps/server/test/approvals-copy.test.ts', approvalRequestImport);
  const rules = ruleNames(['apps'], testConfig);
  expect(rules.sort()).toEqual([
    'approval-requests-only-in-chat-route',
    'personal-tool-choices-only-in-route-and-tests',
  ]);
}
test('refuses personal tool choices and approval requests in copied app tests',
  _refusesChoiceAndApprovalTestCopies);

/** Build the one HTTP caller that checks the viewer before asking for an explanation. */
function _toolExplanation()
{
  const entries = { './explanation': './src/tool-explanation.ts' };
  library('tools/catalogue/explanation', '@opencrane/tools-catalogue-explanation', entries);
  const declaration = 'export const loadExplanation = 1;';
  write('libs/tools/catalogue/explanation/src/tool-explanation.ts', declaration);
  const statement = "import { loadExplanation } from '@opencrane/tools-catalogue-explanation/explanation';";
  write('apps/server/src/integrations/access/explanation-routes.ts', statement);
  return statement;
}

/** Keep the original caller available to the production and test graphs. */
function _allowsToolExplanation()
{
  _toolExplanation();
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
  expect(ruleNames(['apps'], testConfig)).toEqual([]);
}
test('allows the tool explanation in its checked route', _allowsToolExplanation);

/** Keep the operation out of other routes, the public index and sibling modules. */
function _rejectsExplanationCopies()
{
  const statement = _toolExplanation();
  write('apps/server/src/integrations/explanation-routes.ts', statement);
  write('libs/tools/catalogue/explanation/src/index.ts', "export * from './tool-explanation.ts';");
  write('libs/tools/catalogue/explanation/src/other.ts', "import './tool-explanation.ts';");
  const rule = 'tool-explanation-only-in-checked-route';
  expect(ruleNames(['libs', 'apps'])).toEqual([rule, rule, rule]);
}
test('refuses tool explanation imports from other callers', _rejectsExplanationCopies);

/** Keep a dynamic test import from bypassing the route's viewer check. */
function _rejectsExplanationTests()
{
  _toolExplanation();
  const statement = "void import('@opencrane/tools-catalogue-explanation/explanation');";
  write('apps/server/test/explanation.test.ts', statement);
  expect(ruleNames(['apps'], testConfig)).toEqual(['tool-explanation-only-in-checked-route']);
}
test('refuses a direct tool explanation import in tests', _rejectsExplanationTests);
// Server shares only these Ops controls for Routines and private Memory test setup.
const clockFixture = "import '../../ops/test/support/routine-clock.ts';";
const routineClock = "import '../../../../ops/test/support/routine-clock.ts';";
const routineClaim = "import '../../../../ops/test/support/routine-claim.ts';";
const routineHandoff = "import '../../../../ops/test/support/routine-handoff.ts';";
const handoffFixture = "import '../../ops/test/support/routine-handoff.ts';";

/** Model the shared fixtures and a worker's private test helper. */
function _opsFixtures()
{
  write('apps/ops/test/support/routine-clock.ts', 'export function freeze() {}');
  write('apps/ops/test/support/routine-claim.ts', 'export function claim() {}');
  write('apps/ops/test/support/routine-handoff.ts', 'export function scan() {}');
  write('apps/ops/test/support/local.ts', 'export type State = string;');
}

/** Keep local Ops helpers and the exact cross-app fixtures available. */
function _allowsOpsFixtures()
{
  _opsFixtures();
  library('computers/main', '@opencrane/computers');
  library('isolation/main', '@opencrane/isolation');
  write('apps/ops/test/own.test.ts', "import './support/local.ts';");
  write('apps/server/test/support/memory/delivery/polling/installation.ts',
    "import '../../../../../../ops/test/support/routine-clock.ts';");
  write('apps/server/test/routines/composition/routine-composition.test.ts', routineClock);
  write('apps/server/test/routines/sender/routine-sender.test.ts', routineClock);
  write('apps/server/test/routines/session/routine-root.test.ts', routineClock);
  write('apps/server/test/routines/session/routine-session.test.ts', routineClaim);
  write('apps/server/test/routines/handoff/routine-handoff.test.ts', routineHandoff);
  write('apps/server/test/support/routines/delivery/routine-dispatch-observation.ts',
    "import '../../../../../ops/test/support/routine-handoff.ts';");
  write('apps/server/test/lifecycle.test.ts',
    "import '@opencrane/isolation'; await import('@opencrane/computers');");
  expect(ruleNames(['apps'], testConfig)).toEqual([]);
}
test('allows the current routine fixtures and the public computer libraries', _allowsOpsFixtures);

/** A new app, a dynamic import or a type export must obey the same boundary. */
function _refusesOpsImports()
{
  _opsFixtures();
  write('apps/ops/test/server.ts', "export * from './support/local.ts';");
  write('apps/server/test/bridge.test.ts', "import '../../ops/test/server.ts';");
  write('apps/decisions/test/client.test.ts', "await import('../../ops/test/server.ts');");
  write('apps/server/test/support/worker.ts',
    "export type { State } from '../../../ops/test/support/local.ts';");
  write('apps/server/test/routines/session/routine-session.test.ts',
    "import '../../../../ops/test/support/local.ts';");
  const rule = 'apps-do-not-import-ops-tests';
  expect(ruleNames(['apps'], testConfig)).toEqual([rule, rule, rule, rule]);
}
test('rejects Ops test imports including dynamic and type-only imports', _refusesOpsImports);

/** Each exception belongs to a particular helper and caller. */
function _refusesCopiedFixtures()
{
  _opsFixtures();
  write('apps/server/test/memory-delivery.test.ts', clockFixture);
  write('apps/server/test/routine-session-copy.test.ts', clockFixture);
  write('apps/server/test/routines/session/routine-session.test.ts', routineClock);
  write('apps/server/test/routines/session/routine-root.test.ts', routineClaim);
  write('apps/server/test/routines/handoff/routine-handoff.test.ts', routineClaim);
  write('apps/decisions/test/routine-handoff.test.ts', handoffFixture);
  write('apps/server/test/support/routine-dispatch-observation-copy.ts',
    "await import('../../../ops/test/support/routine-handoff.ts');");
  const names = ruleNames(['apps'], testConfig);
  expect(names.sort()).toEqual([
    'ops-routine-claim-only-in-existing-tests',
    'ops-routine-claim-only-in-existing-tests',
    'ops-routine-clock-only-in-existing-tests',
    'ops-routine-clock-only-in-existing-tests',
    'ops-routine-clock-only-in-existing-tests',
    'ops-routine-handoff-only-in-existing-tests',
    'ops-routine-handoff-only-in-existing-tests',
  ]);
}
test('refuses copied, swapped or new users of the routine fixtures', _refusesCopiedFixtures);
const pausingImport = "import '@opencrane/computers-control-pausing/writer';";
const pauseTimeImport = "import '@opencrane/computers-control-pausing/observation';";
const pauseWriterGuard = 'pause-writes-only-in-control-and-deadline';
const pauseTimeGuard = 'pause-observations-only-in-bridge';
const pauseClockGuard = 'pause-deadline-only-in-pausing';

/** Let the pause writer and the two bridge operations share exactly one clock. */
function _pauseFixtures()
{
  const base = 'libs/computers/control/pausing/src/';
  const entries = {
    './writer': './src/bridge-pausing.ts',
    './observation': './src/pause-observation.ts',
  };
  library('computers/control/pausing', '@opencrane/computers-control-pausing', entries);
  write(base + 'bridge-pause-time.ts', 'export const deadlines = new WeakMap();');
  write(base + 'bridge-pausing.ts', "import './bridge-pause-time.ts';");
  write(base + 'pause-observation.ts', "import { deadlines } from './bridge-pause-time.ts';");
}

/** Polling may clear an observation. Only the bridge and its watcher can write a pause. */
function _allowsPauseOperations()
{
  _pauseFixtures();
  const both = pausingImport + '\n' + pauseTimeImport;
  write('apps/server/src/chat/bridge/bridge-control.ts', both);
  write('apps/server/src/chat/bridge/bridge-deadline.ts', both);
  write('apps/server/src/chat/turns/bridge-poll.ts', pauseTimeImport);
  write('apps/server/test/computers/control/bridge/bridge-control.test.ts', pausingImport);
  write('apps/server/test/computers/control/bridge/bridge-gate.test.ts', pausingImport);
  write('apps/server/test/conversations/bridge/bridge-pausing.test.ts', pausingImport);
  write('apps/server/test/conversations/bridge/access/bridge-deadline.test.ts', both);
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
  expect(ruleNames(['apps'], testConfig)).toEqual([]);
}
test('keeps pause state and the original deadline with their callers', _allowsPauseOperations);

/** A copied bridge or a public barrel cannot expose the private deadline or its writer. */
function _refusesOtherPauseCallers()
{
  _pauseFixtures();
  write('apps/server/src/chat/turns/bridge-poll.ts', pausingImport);
  write('apps/server/src/chat/bridge/bridge-control-copy.ts', pauseTimeImport);
  write('libs/computers/control/pausing/src/index.ts', "export * from './bridge-pause-time.ts';");
  const rules = ruleNames(['apps', 'libs']);
  expect(rules.sort()).toEqual([pauseClockGuard, pauseTimeGuard, pauseWriterGuard]);
}
test('rejects copied pause operations and a public deadline export', _refusesOtherPauseCallers);

/** Treat dynamic test imports and relative access to the shared deadline the same way. */
function _refusesPauseTests()
{
  _pauseFixtures();
  write('apps/server/test/bridge-control-copy.test.ts',
    "await import('@opencrane/computers-control-pausing/writer');");
  write('apps/server/test/conversations/bridge/bridge-pausing.test.ts', pauseTimeImport);
  const target = '../../../../../../libs/computers/control/pausing/src/bridge-pause-time.ts';
  write('apps/server/test/conversations/bridge/access/bridge-deadline.test.ts',
    "import { deadlines } from '" + target + "';");
  const rules = ruleNames(['apps'], testConfig);
  expect(rules.sort()).toEqual([pauseClockGuard, pauseTimeGuard, pauseWriterGuard]);
}
test('keeps pause writes and the private clock out of other tests', _refusesPauseTests);
// Match the existing route for each operation, including direct and dynamic imports.
const checkedChatRoutes = [
  {
    entry: 'child-publication',
    folder: 'conversations/children/publication',
    name: '@opencrane/conversations-children-publication',
    path: '',
    target: 'publications.ts',
    route: 'apps/server/src/chat/commands/publications.ts',
    guard: 'child-publication-only-in-checked-route',
  },
  {
    entry: 'history-rows',
    folder: 'conversations/history/public',
    name: '@opencrane/conversations-history-public',
    path: '',
    target: 'rows.ts',
    route: 'apps/server/src/chat/live/history.ts',
    guard: 'history-rows-only-in-checked-route',
  },
  {
    entry: 'personal-chat',
    folder: 'conversations/sessions/personal',
    name: '@opencrane/conversations-sessions-personal',
    path: '',
    target: 'personal-chat.ts',
    route: 'apps/server/src/chat/commands/personal-chat-setup.ts',
    guard: 'personal-models-only-in-setup-and-plan-check',
  },
  {
    entry: 'initial-reply',
    folder: 'conversations/history/replies',
    name: '@opencrane/conversations-history-replies',
    path: '/initial',
    target: 'initial-reply.ts',
    route: 'apps/server/src/chat/credentials/turn-credentials.ts',
    guard: 'initial-reply-only-in-turn-credentials',
  },
  {
    entry: 'closure-history',
    folder: 'conversations/closure',
    name: '@opencrane/conversations-closure',
    path: '/history',
    target: 'closure-history.ts',
    route: 'apps/server/src/chat/commands/close-cleanup.ts',
    guard: 'closure-history-only-in-closed-chat-recovery',
  },
  {
    entry: 'plan-access',
    folder: 'conversations/sessions/personal',
    name: '@opencrane/conversations-sessions-personal',
    path: '/access',
    target: 'plan-access.ts',
    route: 'apps/server/src/chat/routes.ts',
    guard: 'plan-access-only-in-chat-route',
  },
];

/** Bind the restricted entry to the same source used by the real package. */
function _chatRouteFixture({ target, folder, name, path })
{
  const source = './src/' + target;
  const entries = { ['.' + path]: source };
  library(folder, name, entries);
  write('libs/' + folder + '/src/' + target, 'export function load() {}');
  return "'" + name + path + "'";
}

/** Route the command or page through Server's existing access checks. */
function _allowsCheckedChatRoute(operation)
{
  const name = _chatRouteFixture(operation);
  write(operation.route, 'import ' + name + ';');
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
}
test.each(checkedChatRoutes)('allows the checked chat route for $entry', _allowsCheckedChatRoute);

/** Copying the route must not grant permission to call either operation. */
function _refusesOtherChatRoutes(operation)
{
  const name = _chatRouteFixture(operation);
  const copy = operation.route.replace('.ts', '-copy.ts');
  write(copy, 'import ' + name + ';');
  expect(ruleNames(['libs', 'apps'])).toEqual([operation.guard]);
}
test.each(checkedChatRoutes)('rejects a copied chat route for $entry', _refusesOtherChatRoutes);

/** A package export must not give callers a second path to unchecked rows or writes. */
function _refusesChatBarrel(operation)
{
  _chatRouteFixture(operation);
  const barrel = "export * from './" + operation.target + "';";
  write('libs/' + operation.folder + '/src/index.ts', barrel);
  expect(ruleNames(['libs'])).toEqual([operation.guard]);
}
test.each(checkedChatRoutes)('rejects a public chat export for $entry', _refusesChatBarrel);

/** Tests should exercise the same access checks as the browser. */
function _refusesDirectChatTest(operation)
{
  const name = _chatRouteFixture(operation);
  const dynamic = 'await import(' + name + ');';
  write('apps/server/test/conversations/messages/chat-http.test.ts', dynamic);
  expect(ruleNames(['apps'], testConfig)).toEqual([operation.guard]);
}
test.each(checkedChatRoutes)('rejects a direct chat test import for $entry', _refusesDirectChatTest);
/** A send must check plan access before confirmation without choosing the payer again. */
function _separatesPersonalModelChecks()
{
  const sessions = 'libs/conversations/sessions/personal/src/';
  const entries = {
    '.': './src/personal-chat.ts',
    './access': './src/plan-access.ts',
  };
  library('conversations/sessions/personal', '@opencrane/conversations-sessions-personal', entries);
  write(sessions + 'personal-chat.ts', 'export function chatModel() {}');
  write(sessions + 'plan-access.ts', "import './personal-chat.ts';");
  const allowed = "import '@opencrane/conversations-sessions-personal/access';";
  write('apps/server/src/chat/routes.ts', allowed);
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
  const forbidden = "import '@opencrane/conversations-sessions-personal';";
  write('apps/server/src/chat/routes.ts', forbidden);
  write('apps/server/src/chat/commands/personal-chat-setup.ts', allowed);
  const expected = ['personal-models-only-in-setup-and-plan-check', 'plan-access-only-in-chat-route'];
  expect(ruleNames(['libs', 'apps']).sort()).toEqual(expected);
}
test('keeps model selection separate from plan confirmation', _separatesPersonalModelChecks);
const bridgeMessageGuard = 'bridge-input-only-in-message-delivery';
const bridgeMessageImport = "import '@opencrane/conversations-bridge/input';";

/** Locate the operation that assembles the text and files for one assistant turn. */
function _bridgeMessageFixture()
{
  const entry = { './input': './src/bridge-input.ts' };
  library('conversations/bridge', '@opencrane/conversations-bridge', entry);
  write('libs/conversations/bridge/src/bridge-input.ts',
    'export function turnMessage() {}');
}

/** Permit the bridge and only the tests that inspect the actual input frame. */
function _allowsMessageDelivery()
{
  _bridgeMessageFixture();
  write('apps/server/src/chat/turns/bridge-conversation.ts', bridgeMessageImport);
  write('apps/server/test/conversations/bridge/access/saved-upload-guards.test.ts', bridgeMessageImport);
  write('apps/server/test/conversations/shared/shared-assistant.test.ts', bridgeMessageImport);
  write('apps/server/test/conversations/turns/tools/turn-tools.test.ts', bridgeMessageImport);
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
  expect(ruleNames(['apps'], testConfig)).toEqual([]);
}
test('allows the bridge input and delivery checks', _allowsMessageDelivery);

/** Keep a copied bridge and the public package entry away from the input frame. */
function _refusesOtherMessageCallers()
{
  _bridgeMessageFixture();
  write('apps/server/src/chat/turns/bridge-conversation-copy.ts', bridgeMessageImport);
  expect(ruleNames(['libs', 'apps'])).toEqual([bridgeMessageGuard]);
  const barrel = "export * from './bridge-input.ts';";
  write('libs/conversations/bridge/src/index.ts', barrel);
  expect(ruleNames(['libs'])).toEqual([bridgeMessageGuard]);
}
test('rejects a copied caller or a public bridge input export', _refusesOtherMessageCallers);

/** Apply the same restriction to dynamic imports in tests. */
function _refusesCopiedDeliveryTests()
{
  _bridgeMessageFixture();
  const dynamic = "await import('@opencrane/conversations-bridge/input');";
  write('apps/server/test/turn-tools-copy.test.ts', dynamic);
  expect(ruleNames(['apps'], testConfig)).toEqual([bridgeMessageGuard]);
}
test('rejects copied bridge input tests', _refusesCopiedDeliveryTests);

/** Keep installation code independent of stored account data and NATS clients. */
function certificatePackages()
{
  library('event-store/main', '@opencrane/event-store');
  library('secrets/certificates', '@opencrane/secrets-certificates');
  library('secrets/main', '@opencrane/secrets');
}

function signsNatsPeers()
{
  certificatePackages();
  write('libs/event-store/main/src/peer.ts', "import '@opencrane/secrets-certificates';");
  const rules = ruleNames(['libs']);
  expect(rules).toEqual([]);
}
test('allows Event Store to use the service certificate issuer', signsNatsPeers);

function protectsCredentials()
{
  certificatePackages();
  write('libs/event-store/main/src/peer.ts', "import '@opencrane/secrets';");
  write('libs/secrets/certificates/src/key.ts', "import '@opencrane/event-store';");
  const rules = ruleNames(['libs']);
  expect(rules).toContain('library-order-event-store');
  expect(rules).toContain('library-order-secrets-certificates');
}
test('isolates the certificate issuer and keeps account secrets away from NATS', protectsCredentials);
