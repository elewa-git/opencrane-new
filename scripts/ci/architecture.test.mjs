/** @file Exercise the library and app boundaries against small, independent source trees. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inspectArchitecture, sizeReview } from './architecture.mjs';
import { regressions } from './quality-files.mjs';

function files(root, count)
{
  const tree = new Map();
  for (let index = 0; index < count; index++)
    tree.set(root + '/' + index + '.ts', 'export const ready = true;');
  return tree;
}

function sizeLimits()
{
  const library = files('libs/agents/personal/onboarding/src', 4);
  library.set('libs/agents/personal/onboarding/package.json', '{}');
  library.set('libs/agents/personal/onboarding/src/sub/welcome.types.ts', 'export type Id = string;');
  library.set('libs/agents/personal/onboarding/README.md', '# Onboarding');
  const app = files('apps/web/src/app/features/people', 3);
  app.set('apps/web/src/app/features/people/members.component.html', '<p>Members</p>');
  app.set('apps/web/src/app/features/people/members.component.css', 'p {}');
  app.set('apps/web/src/app/features/people/sub/details.component.html', '<p>Details</p>');
  const tree = new Map([...library, ...app]);
  assert.deepEqual(inspectArchitecture(tree), []);
  tree.set('apps/web/src/app/features/people/members.component.spec.ts', 'test();');
  tree.set('libs/agents/personal/onboarding/test/retry.test.ts', 'test();');
  const findings = inspectArchitecture(tree);
  assert.equal(findings.length, 2);
  assert.ok(findings.some(issue => issue.rule === 'library-review' && issue.count === 6));
  assert.ok(findings.some(issue => issue.rule === 'app-folder' && issue.count === 6));
}

test('count nested library files together and each app folder independently', sizeLimits);

function importOwners()
{
  const agents = { dependencies: { '@opencrane/onboarding': '0.1.0' } };
  const tree = new Map([
    ['libs/agents/main/package.json', JSON.stringify(agents)],
    ['libs/people/main/package.json', '{}'],
    ['libs/agents/shared/package.json', '{}'], ['libs/tools/main/package.json', '{}'],
    ['libs/auth/main/package.json', '{}'], ['libs/events/main/package.json', '{}'],
    ['libs/agents/main/src/index.ts', "export { welcome } from '@opencrane/onboarding';"],
    ['libs/people/main/src/roles.ts', "export type { Role } from './roles.types.ts';"],
    ['libs/agents/shared/src/commands.ts', "export * from './save.ts';"],
    ['libs/tools/main/src/alias.ts', "import { run as execute } from './run.ts'; export { execute };"],
    ['libs/auth/main/src/session.ts', 'const id = 1; export { id };'],
    ['libs/events/main/src/group.ts', "import { events } from './extra.ts'; export const all = [...events];"],
  ]);
  const findings = inspectArchitecture(tree);
  assert.equal(findings.length, 4);
  assert.ok(findings.every(issue => issue.rule === 'barrel'));
}

test('detect forwarding in any file including renamed imports and types', importOwners);

function serviceOwners()
{
  const source = "import { createServer as start } from 'node:http'; start(handler).listen(8080);";
  const tree = new Map([
    ['libs/people/main/package.json', '{}'], ['libs/auth/main/package.json', '{}'],
    ['libs/tools/main/package.json', '{}'],
    ['apps/approver/src/main.ts', source],
    ['libs/people/main/test/listener.test.ts', source],
    ['libs/people/main/src/listener.ts', source],
    ['libs/tools/main/src/http.ts', 'const text = "server.listen(port)";'],
    ['libs/auth/main/src/worker.ts', 'const child = new Worker(workerFile);'],
  ]);
  const findings = inspectArchitecture(tree);
  assert.equal(findings.length, 2);
  assert.ok(findings.every(issue => issue.rule === 'service-entry'));
}

test('keep live service startup in apps and allow test servers', serviceOwners);

function preserveProgress()
{
  const before = files('apps/server/src', 7);
  const after = files('apps/server/src', 6);
  assert.deepEqual(regressions(inspectArchitecture(before), inspectArchitecture(after)), []);
  const old = inspectArchitecture(after);
  after.set('apps/server/src/another.ts', 'export const example = 1;');
  assert.equal(regressions(old, inspectArchitecture(after)).length, 1);
  const elsewhere = files('apps/ops/src', 6);
  assert.equal(regressions(old, inspectArchitecture(elsewhere)).length, 1);
}

test('an old violation cannot pay for growth or a new violation in another folder', preserveProgress);

function inspectLibrary(lines)
{
  const tree = new Map([
    ['libs/people/main/package.json', '{}'],
    ['libs/people/main/src/member.ts', lines.join('\n')],
  ]);
  return inspectArchitecture(tree);
}

function rejectForwardedAliases()
{
  const findings = inspectLibrary([
    "import { run as perform } from './run.ts';",
    "import type { Role } from './roles.ts';",
    "import * as jobs from './jobs.ts';",
    'export const execute = perform;',
    'export type AccessRole = Role;',
    "export type Person = import('./people.ts').Person;",
    'export default (perform);',
    'const alias = jobs.start;',
    'export { alias as begin };',
    'export const invoke = () => perform();',
    'export type Member = { role: Role };',
    'export type Roles = ReadonlyArray<Role>;',
  ]);
  assert.deepEqual(findings.map(issue => issue.line), [4, 5, 6, 7, 9]);
  assert.ok(findings.every(issue => issue.rule === 'barrel'));
}

test('reject renamed constants, type aliases and wrapped defaults forwarding another module',
  rejectForwardedAliases);

function rejectAliasedServices()
{
  const findings = inspectLibrary([
    "import { WebSocketServer as Server } from 'ws';",
    "import * as sockets from 'ws';",
    "import { Worker as Task } from 'node:worker_threads';",
    "import { createSocket as datagram } from 'node:dgram';",
    "import * as udp from 'node:dgram';",
    'new Server({ port: 8080 });',
    'new sockets.WebSocketServer({ port: 8080 });',
    'new Task(url);',
    "datagram('udp4').bind(port);",
    "const socket = udp.createSocket('udp4');",
    'socket.bind(port);',
    'const start = api.listen.bind(api);',
    'start(port);',
    "api['listen'](port);",
  ]);
  assert.deepEqual(findings.map(issue => issue.line), [6, 7, 8, 9, 11, 13, 14]);
  assert.ok(findings.every(issue => issue.rule === 'service-entry'));
}

test('keep aliased WebSocket, datagram and bound listener calls in apps', rejectAliasedServices);

function ignoreUnrelatedNames()
{
  const findings = inspectLibrary([
    'class Worker {}',
    'new Worker();',
    "const listen = 'get';",
    'api[listen](request);',
    'const callback = task.bind(receiver);',
    'callback();',
    'const unused = api.listen.bind(api);',
    'function helper(start) { start(port); }',
  ]);
  assert.deepEqual(findings, []);
}

test('allow local Worker classes, unrelated keys and uncalled listener bindings', ignoreUnrelatedNames);

function libraryLaunchScripts()
{
  const root = {
    scripts: {
      provision: 'node --experimental-strip-types libs/handlers/main/src/provision.ts',
      deploy: 'npm run build && NICE=1 nice -n 10 node "./libs/handlers/main/src/run job.mjs"',
      daemon: 'cd libs/handlers/main && node --import tsx src/daemon.ts',
    },
  };
  const application = {
    scripts: { setup: "node -- '../../libs/people/main/src/create.ts' --dry-run" },
  };
  const library = {
    scripts: { worker: 'npx tsx ./src/jobs/start.ts' },
  };
  const tree = new Map([
    ['package.json', JSON.stringify(root)],
    ['apps/server/package.json', JSON.stringify(application)],
    ['libs/agents/personal/onboarding/package.json', JSON.stringify(library)],
  ]);
  const findings = inspectArchitecture(tree);
  assert.equal(findings.length, 5);
  assert.ok(findings.every(issue => issue.rule === 'service-entry'));
  assert.ok(findings.some(issue => issue.detail.includes('scripts.provision')));
  assert.ok(findings.some(issue => issue.detail.includes('libs/handlers/main/src/run job.mjs')));
  assert.ok(findings.some(issue => issue.detail.includes('libs/handlers/main/src/daemon.ts')));
  assert.ok(findings.some(issue => issue.detail.includes('libs/people/main/src/create.ts')));
  assert.ok(findings.some(issue => issue.detail.includes('libs/agents/personal/onboarding/src/jobs/start.ts')));
}

test('detect direct library launchers in root, app and nested workspace npm scripts',
  libraryLaunchScripts);

function libraryExecutables()
{
  const root = { bin: { launch: './libs/memory/main/src/worker.js', replay: 'apps/ops/src/replay.ts' } };
  const library = { name: '@opencrane/people', bin: './src/cli.cjs' };
  const tree = new Map([
    ['package.json', JSON.stringify(root)],
    ['libs/people/main/package.json', JSON.stringify(library)],
  ]);
  const findings = inspectArchitecture(tree);
  assert.equal(findings.length, 2);
  assert.ok(findings.some(issue => issue.detail.includes('bin.launch')));
  assert.ok(findings.some(issue => issue.detail.includes('libs/people/main/src/cli.cjs')));
  root.bin.launch = './libs/memory/main/src/replacement.js';
  tree.set('package.json', JSON.stringify(root));
  const blocked = regressions(findings, inspectArchitecture(tree));
  assert.equal(blocked.length, 1);
  assert.ok(blocked[0].detail.includes('replacement.js'));
}

test('check bin strings and maps and retire allowances when their target changes', libraryExecutables);

function acceptLibraryTooling()
{
  const library = 'libs/people/main/src/roles.ts';
  const scripts = {
    lint: 'eslint --fix ' + library,
    nested: 'cd libs/people/main/src && eslint roles.ts && tsc --noEmit',
    typecheck: 'tsc --noEmit ' + library,
    tests: 'nice -n 10 npx vitest run ' + library,
    unit: 'node --experimental-strip-types --test ' + library,
    spec: 'node libs/people/main/src/roles.spec.ts',
    check: 'node --check ' + library,
    scan: 'node --import tsx scripts/check.mjs ' + library,
    replay: 'node apps/ops/src/replay.ts --config ' + library,
    forward: 'npm run check -- node ' + library,
    message: 'echo "Run node ' + library + ' && stay here"',
    file: 'node -e "console.log(process.argv)" ' + library,
    load: 'node --require ' + library + ' apps/ops/src/replay.ts',
  };
  const workspace = { scripts: { measure: 'node test/measure.ts', lint: 'eslint src' } };
  const tree = new Map([
    ['package.json', JSON.stringify({ scripts })],
    ['libs/people/main/package.json', JSON.stringify(workspace)],
    ['libs/people/main/test/example/package.json', JSON.stringify({ bin: '../../src/helper.js' })],
    ['libs/people/main/src/templates/package.json', JSON.stringify({ bin: './example.js' })],
  ]);
  assert.deepEqual(inspectArchitecture(tree), []);
}

test('ignore tooling, test runners, metadata and arguments passed to a different executable',
  acceptLibraryTooling);

function workerEntry()
{
  const source = [
    "import { parentPort as channel, workerData } from 'node:worker_threads';",
    'const parent = channel;',
    'parent.postMessage(run(workerData));',
  ].join('\n');
  const helper = [
    'export function inspect(parentPort, workerData) {',
    '  parentPort.postMessage(run(workerData));',
    '}',
  ].join('\n');
  const tree = new Map([
    ['libs/files/submission/package.json', '{}'],
    ['libs/files/submission/src/worker.ts', source],
    ['libs/files/submission/src/helper.ts', helper],
    ['libs/files/submission/test/worker.test.ts', source],
    ['apps/server/src/inspection/worker.ts', source],
  ]);
  const findings = inspectArchitecture(tree);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].path, 'libs/files/submission/src/worker.ts');
  assert.equal(findings[0].rule, 'service-entry');
}

test('keep the worker entry point in an app even when another file starts the thread', workerEntry);

function processEntry()
{
  const findings = inspectLibrary([
    "import runtime, { stdin as input } from 'node:process';",
    "import { fork as run } from 'child_process';",
    'const parent = process;',
    "parent.on('SIGTERM', stop);",
    "runtime.once('message', handle);",
    "input.on('data', receive);",
    "process.stdin.on('end', stop);",
    "run('./worker.mjs');",
    "process.on('warning', log);",
    "function helper(process) { process.on('SIGINT', stop); }",
    "function pump(input) { input.on('data', read); }",
  ]);
  assert.deepEqual(findings.map(issue => issue.line), [4, 5, 6, 7, 8]);
  assert.ok(findings.every(issue => issue.rule === 'service-entry'));
}

test('keep Node child entry points and process control in apps', processEntry);

function childLaunch()
{
  const findings = inspectLibrary([
    "import { spawn as start } from 'node:child_process';",
    "import * as commands from 'child_process';",
    'const launch = start;',
    'launch(binary, args);',
    "commands.spawn('kubectl', args);",
    "commands.execFile('git', args, done);",
    "function unrelated(start) { start('ignored'); }",
  ]);
  assert.deepEqual(findings.map(issue => issue.line), [4, 5, 6]);
  assert.ok(findings.every(issue => issue.rule === 'child-process'));
}

test('require review of child processes without mistaking every command for a service', childLaunch);

function wrappedCommands()
{
  const findings = inspectLibrary([
    "import { execFile as command, execFileSync } from 'node:child_process';",
    "import * as commands from 'child_process';",
    "import { promisify as asynchronous } from 'node:util';",
    "import * as util from 'util';",
    "import { readFile } from 'node:fs';",
    "import { promisify } from './local.ts';",
    'const execute = asynchronous(command);',
    "execute('kubectl', args);",
    "util.promisify(commands.execFile)('git', args);",
    "commands.spawnSync('git', args);",
    "execFileSync('kubectl', args);",
    'const read = util.promisify(readFile);',
    'const unrelated = promisify(command);',
    'function helper(command) { return asynchronous(command); }',
  ]);
  const lines = findings.map(issue => issue.line);
  assert.deepEqual(lines, [7, 9, 10, 11]);
  assert.ok(findings.every(issue => issue.rule === 'child-process'));
}

test('detect Node command launchers even when prepared through promisify', wrappedCommands);

function showSizeReviews()
{
  const group = { path: 'libs/people/main', count: 8, rule: 'library-review' };
  const app = { path: 'apps/server/src', count: 12, rule: 'app-folder' };
  const other = { ...app, path: 'apps/ops/src' };
  const differentRule = { path: 'libs/people/main/other.ts', rule: 'barrel', detail: 'private' };
  const external = { ...group, path: '/srv/project' };
  const outside = { ...app, path: 'apps/../private' };
  const current = [group, app, differentRule, other, external, outside];
  const result = sizeReview(current, [app, differentRule]);
  const rows = result.split('\n');
  const expected = [
    '| `apps/ops/src` | 12 | Split folder | Existing |',
    '| `apps/server/src` | 12 | Split folder | Blocking |',
    '| `libs/people/main` | 8 | Review library | Existing |',
  ];
  const start = rows.indexOf(expected[0]);
  assert.deepEqual(rows.slice(start, start + expected.length), expected);
  assert.doesNotMatch(result, /other\.ts|private|srv/u);
  assert.equal(current[0], group);
}

test('rank every oversized group by size and distinguish growth from earlier findings',
  showSizeReviews);

function keepReviewPathsInCells()
{
  const app = { path: 'apps/web/`|\n</details>', count: 7, rule: 'app-folder' };
  const result = sizeReview([app], []);
  assert.ok(result.includes(encodeURI(app.path)));
  assert.equal(result.split('</details>').length, 2);
  const clean = sizeReview([{ rule: 'barrel' }], []);
  assert.doesNotMatch(clean, /<details>/u);
}

test('keep unusual paths inside table cells and omit empty review lists', keepReviewPathsInCells);

function integrationSuiteLimit(folder)
{
  const tree = files(folder + '/test', 4);
  tree.set(folder + '/package.json', '{}');
  tree.set(folder + '/test/examples/source.ts', 'export const source = "example";');
  assert.deepEqual(inspectArchitecture(tree), []);
  tree.set(folder + '/test/failure.test.ts', '');
  const findings = inspectArchitecture(tree);
  assert.deepEqual(findings, [{ rule: 'library-review', path: folder, count: 6 }]);
  const review = sizeReview(findings, findings);
  assert.ok(review.includes(folder));
}

function checkTestPackages()
{
  integrationSuiteLimit('tests/events/children');
  integrationSuiteLimit('tests/integration/event-store/recovery');
}

test('count helpers with their registry or integration suite', checkTestPackages);

/** Include every workspace that a production import can load in the deployment graph. */
function runtimeWorkspaceImports()
{
  const server = {
    name: '@opencrane/server',
    dependencies: { '@opencrane/tools': '0.1.0' },
    devDependencies: { '@opencrane/tools-verification': '0.1.0' },
  };
  const code = [
    "import { verify } from '@opencrane/tools-verification/client';",
    "import { type Role, issue } from '@opencrane/roles';",
    "import '@opencrane/startup';",
    "const load = () => import('@opencrane/remote/listener');",
    "import { use } from '@opencrane/tools/use';",
    "import type { Key } from '@opencrane/private/keys';",
    "import { type Result } from '@opencrane/replies';",
    "import { local } from '@opencrane/server/local';",
    "const fixture = require('@opencrane/bootstrap');",
    "const label = '@opencrane/tools-verification';",
    "type RecordId = import('@opencrane/fields').RecordId;",
  ];
  const serverPath = 'apps/server/src/settings/main.ts';
  const libraryPath = 'libs/tools/approval/main/src/settings.ts';
  const library = { name: '@opencrane/tools-approval' };
  const tree = new Map([
    ['apps/server/package.json', JSON.stringify(server)],
    [serverPath, code.join('\n')],
    ['apps/server/src/settings/main.test.ts', code[0]],
    ['libs/tools/approval/main/package.json', JSON.stringify(library)],
    [libraryPath, "import { event } from '@opencrane/events-definitions';"],
  ]);
  const findings = inspectArchitecture(tree);
  assert.deepEqual(findings, [
    { rule: 'runtime-dependency', path: serverPath, detail: '@opencrane/tools-verification', line: 1 },
    { rule: 'runtime-dependency', path: serverPath, detail: '@opencrane/roles', line: 2 },
    { rule: 'runtime-dependency', path: serverPath, detail: '@opencrane/startup', line: 3 },
    { rule: 'runtime-dependency', path: serverPath, detail: '@opencrane/remote', line: 4 },
    { rule: 'runtime-dependency', path: serverPath, detail: '@opencrane/replies', line: 7 },
    { rule: 'runtime-dependency', path: serverPath, detail: '@opencrane/bootstrap', line: 9 },
    { rule: 'runtime-dependency', path: libraryPath, detail: '@opencrane/events-definitions', line: 1 },
  ]);
}

test('require direct runtime imports in the owning workspace dependencies', runtimeWorkspaceImports);
