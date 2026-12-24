/** @file Exercise the library and app boundaries against small, independent source trees. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inspectArchitecture } from './architecture.mjs';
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
  const tree = new Map([
    ['libs/agents/main/package.json', '{}'], ['libs/people/main/package.json', '{}'],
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
