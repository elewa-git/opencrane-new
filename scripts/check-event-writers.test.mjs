import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { commitBase } from './test/support/git-repository.mjs';

const checker = fileURLToPath(new URL('./check-event-writers.mjs', import.meta.url));
const areaFile = 'docs/architecture/area-map.json';
const inventory = 'docs/architecture/backend-moves.csv';
const exceptions = 'scripts/event-writer-exceptions.json';
const toolsFile = 'libs/tools/catalogue/main/src/example.ts';
const otherFile = 'apps/server/src/files/other.ts';
const grant = "serverEvent({silo, subject, data, type: 'grant.given'});";
const grantSite = toolsFile + '#save grant.given';
let repo;

function write(path, data) {
  const file = join(repo, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}

function setup() {
  repo = mkdtempSync(join(tmpdir(), 'event-writers-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repo });
  write(areaFile, readFileSync(areaFile));
  write(inventory, 'Current file,Plan,Proposed destinations,Responsibility,Count,Note\n' +
    otherFile + ',Move,libs/files/submission/src/,Files / Submission,0,"Submit, then report."\n');
  write(exceptions, '{}');
}

function cleanup() {
  rmSync(repo, { recursive: true, force: true });
}

function runCheck(base = '') {
  const args = ['--experimental-strip-types', checker];
  const env = { ...process.env, BASE_SHA: base };
  return spawnSync(process.execPath, args, { cwd: repo, encoding: 'utf8', env });
}

beforeEach(setup);
afterEach(cleanup);

function allowOwnerAndReaders() {
  write(toolsFile, [
    "import { envelope } from '@opencrane/models';",
    "const event = envelope(silo, subject, 'mcp.catalogue_checked', data);",
    "if (event.type === 'file.uploaded') display(event);",
    "const parsed = z.literal('agent.file_changed');",
    "creationEvent(store, silo, subject, 'assistant.created');",
    "const view = { type: 'conversation.closed', time };",
  ].join('\n'));
  write(otherFile, "store.append({ event: { silo, subject, type: 'file.uploaded', data } });");
  write('libs/tools/main/src/example.test.ts', grant);
  write('apps/web/src/example.spec.ts', grant);
  write('apps/web/state/example.spec.ts', grant);
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
}

test('allows the owning library or legacy operation and ignores reads and test fixtures',
  allowOwnerAndReaders);

/** Only the three moved writers may record cleanup, binding and preparation results. */
function memoryWriters()
{
  const cleanup = "serverEvent({ type: 'memory.cleanup_recorded', data });";
  const binding = "serverEvent({ type: 'memory.maintenance_bound', data });";
  const preparation = "serverEvent({ type: 'memory.maintenance_recorded', data });";
  write('libs/memory/cleanup/src/memory-cleanup.ts', cleanup);
  write('libs/memory/maintenance/src/binding.ts', binding);
  write('libs/memory/maintenance/src/maintenance-preparation.ts', preparation);
  const writers = runCheck();
  expect(writers.status, writers.stderr).toBe(0);

  const history = 'libs/memory/maintenance/src/history.ts';
  write(history, preparation);
  const reader = runCheck();
  expect(reader.status).toBe(1);
  expect(reader.stderr).toContain(history + ':1');
}

test('keeps Memory receipts with the moved writers and out of history', memoryWriters);

/** Allow only the registered turn writer using the actual Memory context event name. */
function checkTurnRecordWriters()
{
  const writer = 'libs/conversations/main/src/turns/record.ts';
  const source = "'@opencrane/events-memory-context/values'";
  const names = 'import { MemoryContextEventType as Turn } from ' + source + ';';
  const append = 'serverEvent({ type: Turn.Recorded, data });';
  const shadowed = 'function issue(Turn) { ' + append + ' }';
  const owningCode = [names, append, shadowed].join('\n');
  const unrelated = "import { MemoryContextEventType as Turn } from '@opencrane/tools';";
  const unrelatedCode = [unrelated, append].join('\n');
  const otherCode = [names, append].join('\n');
  write(writer, owningCode);
  write(toolsFile, otherCode);
  write(otherFile, unrelatedCode);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).not.toContain(writer + ':2');
  expect(result.stderr).toContain(writer + ':3 (unknown event type)');
  expect(result.stderr).toContain(toolsFile + ':2 (Conversations)');
  expect(result.stderr).toContain(otherFile + ':2 (unknown event type)');
  expect(result.stderr).toContain('agent.memory_context_recorded');
}

test('checks ownership and shadowed names for recorded Memory turns', checkTurnRecordWriters);

/** A spending report cannot issue a charge just because it understands the event. */
function refuseSpendingReaders()
{
  const readers = [
    'libs/budgets/pages/src/member-budget.ts',
    'libs/budgets/stops/src/budget-turn.ts',
    'libs/models/spending/cursors/src/spending-calls-cursor.ts',
    'libs/models/spending/pages/src/spending-page.ts',
  ];
  const charge = "serverEvent({ type: 'budget.settled', data });";
  for (const reader of readers)
    write(reader, charge);
  const result = runCheck();
  expect(result.status).toBe(1);
  for (const reader of readers)
    expect(result.stderr).toContain(reader + ':1');
}

test('rejects a charge from every spending reader package', refuseSpendingReaders);

function rejectCrossDomainEvents() {
  write(toolsFile, [
    "import { serverEvent as build } from '@opencrane/event-store';",
    'function save() {',
    "  const type = allow ? 'grant.given' : 'grant.revoked';",
    '  const event = build({ subject, silo, type, data });',
    '  return store.append({ event });',
    '}',
    "appendMemoryPolicy(store, silo, 'memory.corrected', data, 0);",
  ].join('\n'));
  write(otherFile, [
    "const report = { silo, eventId, type: 'agent.file_changed' as const, value: data };",
    'fileCommand(store, report);',
    "const stop = { ...start, id, commandId, type: 'computer.view_stopped', time, data };",
    "return [{ type: 'computer.lost', resource: id, data }];",
  ].join('\n'));
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(toolsFile + ':4');
  expect(result.stderr).toContain(grantSite);
  expect(result.stderr).toContain('grant.revoked');
  expect(result.stderr).toContain('memory.corrected');
  expect(result.stderr).toContain('agent.file_changed');
  expect(result.stderr).toContain('computer.lost');
  expect(result.stderr).toContain('computer.view_stopped');
}

test('checks both grant choices, builders and commands sent through append helpers',
  rejectCrossDomainEvents);

function rejectNewDynamicSite() {
  write('apps/web/state/send.ts', 'function send(type) { return serverEvent({ type, data }); }');
  write('apps/new/src/send.ts', 'function send(type) { return serverEvent({ type, data }); }');
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('apps/new/src/send.ts#send');
  expect(result.stderr).toContain('apps/web/state/send.ts#send');
  expect(result.stderr).toContain('unresolved');
}

test('requires review for a new event construction whose type cannot be resolved',
  rejectNewDynamicSite);

function rejectChangedOwnerList() {
  const map = JSON.parse(readFileSync(areaFile, 'utf8'));
  const removed = map.areas[0].events.pop();
  map.areas[1].events.push('grant.given');
  write(areaFile, JSON.stringify(map));
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('grant.given');
  expect(result.stderr).toContain(removed);
}

test('requires exactly one owner per registry event', rejectChangedOwnerList);

function recordException() {
  write(toolsFile, 'function save() { ' + grant + ' }');
  const known = { [grantSite]: 1 };
  write(exceptions, JSON.stringify(known));
  return commitBase(repo);
}

function rejectExtraAndStale() {
  const base = recordException();
  write(toolsFile, 'function save() { ' + grant + grant + ' }');
  const extra = runCheck(base);
  expect(extra.status).toBe(1);
  expect(extra.stderr).toContain(grantSite);
  write(toolsFile, '');
  const stale = runCheck(base);
  expect(stale.status).toBe(1);
  expect(stale.stderr).toContain(grantSite);
  write(exceptions, '{}');
  const reduced = runCheck(base);
  expect(reduced.status, reduced.stderr).toBe(0);
}

test('checks site counts exactly and removes an exception with its last use', rejectExtraAndStale);

function rejectTransfer() {
  const base = recordException();
  write(toolsFile, 'function replacement() { ' + grant + ' }');
  const changed = { [toolsFile + '#replacement grant.given']: 1 };
  write(exceptions, JSON.stringify(changed));
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('replacement grant.given');
  expect(result.stderr).toContain('rose from 0 to 1');
}

test('refuses a new exception even when a different exception disappears', rejectTransfer);

function rejectDynamicAlternatives() {
  write(toolsFile, [
    "function phase(type: 'given' | 'revoked') {",
    "  return envelope(silo, subject, `grant.${type}`, data);",
    '}',
    "function send(flag) {",
    "  const types = { allow: 'mcp.catalogue_checked', deny: 'grant.revoked' };",
    '  return appendProvider(store, silo, id, memberId, command, types[flag], data);',
    '}',
    "function choose() { return ready ? 'grant.given' : 'grant.revoked'; }",
    'function issue() { return append(choose(), data); }',
    'function forward(fields) { return serverEvent(fields); }',
  ].join('\n'));
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('#phase grant.given');
  expect(result.stderr).toContain('#phase grant.revoked');
  expect(result.stderr).toContain('#send grant.revoked');
  expect(result.stderr).not.toContain('mcp.catalogue_checked');
  expect(result.stderr).toContain('#issue grant.given');
  expect(result.stderr).toContain('#forward unresolved');
}

test('checks local selectors, typed templates and unresolved event objects', rejectDynamicAlternatives);

function rejectCountIncrease() {
  const base = recordException();
  write(toolsFile, 'function save() { ' + grant + grant + ' }');
  write(exceptions, JSON.stringify({ [grantSite]: 2 }));
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('rose from 1 to 2');
}

test('rejects increasing a known count to cover new writes', rejectCountIncrease);

function checksActorExports() {
  const before = 'libs/models/main/src/actor.ts';
  const after = 'libs/models/main/src/budgets/actor.ts';
  const original = [
    "export { BudgetRefused } from './budgets/budget-refusal.ts';",
    "export { migrateBudgetDefault } from './budget-migration.ts';",
    'function save() { ' + grant + ' }',
  ].join('\n');
  const site = '#save grant.given';
  write(before, original);
  write(exceptions, JSON.stringify({ [before + site]: 1 }));
  const base = commitBase(repo);
  rmSync(join(repo, before));
  const refusal = original.replace('./budgets/budget-refusal.ts', './budget-refusal.ts');
  const grouped = refusal.replace('./budget-migration.ts', '../budget-migration.ts');
  write(after, grouped);
  write(exceptions, JSON.stringify({ [after + site]: 1 }));
  const result = runCheck(base);
  expect(result.status, result.stderr).toBe(0);

  write(after, grouped.replace('../budget-migration.ts', '../other.ts'));
  const redirected = runCheck(base);
  expect(redirected.status).toBe(1);
  expect(redirected.stderr).toContain('rose from 0 to 1');
}
test('keeps writer counts only when the actor exports the same modules', checksActorExports);

function checkMovedWriter() {
  const base = recordException();
  const original = readFileSync(join(repo, toolsFile), 'utf8');
  rmSync(join(repo, toolsFile));
  const moved = 'libs/tools/accounts/main/src/moved.ts';
  const site = moved + '#save grant.given';
  write(moved, '/** Record the grant. */\n' + original);
  write(exceptions, JSON.stringify({ [site]: 1 }));
  const carried = runCheck(base);
  expect(carried.status, carried.stderr).toBe(0);

  write(moved, original.replace('subject,', 'subject: other,'));
  const changed = runCheck(base);
  expect(changed.status).toBe(1);
  expect(changed.stderr).toContain('rose from 0 to 1');

  write(moved, original);
  write(toolsFile, original);
  write(exceptions, JSON.stringify({ [site]: 1, [grantSite]: 1 }));
  const copied = runCheck(base);
  expect(copied.status).toBe(1);
  expect(copied.stderr).toContain('rose from 0 to 1');
}

test('only the unchanged writer can keep its exception when its old path disappears',
  checkMovedWriter);

function rejectNestedWriters() {
  const general = 'libs/agents/main/src/save.ts';
  const specific = 'libs/agents/personal/onboarding/src/welcome/save.ts';
  write(general, grant);
  write(specific, grant);
  write('libs/agents/personal/onboarding/src/welcome/save.test.ts', grant);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(general);
  expect(result.stderr).toContain(specific);
  expect(result.stderr).not.toContain('save.test.ts');
}

test('checks untracked writers in main and nested domain packages', rejectNestedWriters);

/** Enforce ownership on the resolved event and keep a shadowed value visible. */
function checkDecisionOwnership()
{
  const writer = 'libs/models/decisions/handler/src/record.ts';
  const imports = "import { DecisionEventType as Decision } from '@opencrane/events-decisions';";
  const choice = 'envelope(silo, subject, Decision.Recorded, data);';
  const shadow = 'function nested(Decision) { ' + choice + ' }';
  const modelCode = [imports, choice, shadow].join('\n');
  const toolsCode = [imports, choice].join('\n');
  write(writer, modelCode);
  write(toolsFile, toolsCode);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(toolsFile + ':2 (Models and spending)');
  expect(result.stderr).toContain(writer + ':3 (unknown event type)');
  expect(result.stderr).not.toContain(writer + ':2');
}

test('enforces decision ownership and still reports a shadowed writer', checkDecisionOwnership);

const discoveryAgent = 'apps/agent-gateway/src/discovery/install-worker.ts';
const discoveryChoices = [
  "envelope(silo, subject, 'mcp.server_discovered', data);",
  "envelope(silo, subject, 'mcp.server_rejected', data);",
];
const discoverySource = discoveryChoices.join('\n');

/** Both successful and failed discovery belong to the catalogue worker in Agent Gateway. */
function checkDiscoveryOwner()
{
  write(discoveryAgent, discoverySource);
  const result = runCheck();
  const status = expect(result.status, result.stderr);
  status.toBe(0);
}

/** A specific worker cannot claim another domain or authorise an adjacent module. */
function checkDiscoveryNeighbours()
{
  const sibling = 'apps/agent-gateway/src/discovery/main.ts';
  const lookalike = discoveryAgent + '-copy.ts';
  write(discoveryAgent, grant);
  write(sibling, discoverySource);
  write(lookalike, discoverySource);
  const result = runCheck();
  const status = expect(result.status);
  status.toBe(1);
  const failures = expect(result.stderr);
  failures.toContain(discoveryAgent + ':1');
  failures.toContain('grant.given');
  for (const other of [sibling, lookalike]) {
    failures.toContain(other + ':1');
    failures.toContain(other + ':2');
  }
}

test('accepts both discovery outcomes from the installation worker', checkDiscoveryOwner);
test('keeps discovery with its own worker and domain', checkDiscoveryNeighbours);

/** Only the writer may record a transition, even when another caller can observe its deadline. */
function checkPauseOwnership()
{
  const folder = 'libs/computers/control/pausing/src/';
  const writer = folder + 'bridge-pausing.ts';
  const observer = folder + 'pause-observation.ts';
  const contract = '@opencrane/events-computers-control/control';
  const binding = "import { TakeoverEvent as Pause } from '" + contract + "';";
  const choice = 'envelope(silo, subject, Pause.Paused, data);';
  const shadow = 'function nested(Pause) { ' + choice + ' }';
  const allowed = [binding, choice, shadow].join('\n');
  const copy = [binding, choice].join('\n');
  write(writer, allowed);
  write(observer, copy);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(observer + ':2 (Computers)');
  expect(result.stderr).toContain(writer + ':3 (unknown event type)');
  expect(result.stderr).not.toContain(writer + ':2');
}

test('keeps pause writes out of the deadline observer', checkPauseOwnership);
