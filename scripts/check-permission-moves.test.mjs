/** @file Exercise the permission checks through their command lines in disposable repositories. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { commitBase } from './test/support/git-repository.mjs';
import { accessExample, grantExample } from './test/support/permission-handlers.mjs';

const reads = fileURLToPath(new URL('./check-whole-stream-reads.mjs', import.meta.url));
const writers = fileURLToPath(new URL('./check-event-writers.mjs', import.meta.url));
const writerCounts = 'scripts/event-writer-exceptions.json';
const server = 'apps/server/src/models/access-changes.ts';
const admin = 'libs/admin/permissions/src/models/access-changes.ts';
const errors = 'libs/models/access/src/access-change-errors.ts';
const accessManifest = 'libs/models/access/package.json';
const registryManifest = 'libs/models/providers/registry/package.json';
const readCounts = 'scripts/whole-stream-reads.json';
const rebuild = {
  'libs/projections/src/runner.ts': { count: 0, reason: 'Rebuild projections.' },
  'apps/ops/src/replay.ts': { count: 0, reason: 'Replay events.' },
  'libs/authz/src/rebuild.ts': { count: 0, reason: 'Apply access.' },
};
const originalImports = `import { serverEvent } from '@opencrane/event-store';
import { recordIdSchema } from '@opencrane/events';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz';
import { assistantCreatedDataSchema, legacyMemberRole, providerModelIdSchema,
  type EventEnvelope } from '@opencrane/events';
import { history, models, providerAuthority, readActiveMember, ProviderConflict, ProviderRefused }
  from '@opencrane/models';
import { modelAccessCommandSchema, modelAccessReceiptSchema,
  modelAccessChangeSchema } from '@opencrane/protocol';
import { readEventAt, type StoredEvent } from '@opencrane/event-store';
import type { GroupOptions as ModelAccessOptions } from '../members/group-routes.ts';`;
const handlerImports = `import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { providerAuthority, ProviderConflict, ProviderRefused } from '@opencrane/models-providers-registry';
import { models } from '@opencrane/models-pricing';
import { ChangeUnknown, TargetConflict } from '@opencrane/models-access/errors';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { modelAccessCommandSchema, modelAccessReceiptSchema,
  modelAccessChangeSchema } from '@opencrane/protocol-models-access';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people-groups/options';`;
const definitions = `export class ChangeUnknown extends Error {}
type TargetReason = 'model_unavailable' | 'target_unavailable' | 'target_changed';
export class TargetConflict extends Error {
  constructor(reason: TargetReason) {
    super(reason);
  }
}`;
const handlers = `export async function writeAccess(options) {
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  await history(options.store, subject, options.silo, deadline);
  await providerAuthority(options.store, options.binding, memberId);
  const type = input.action === 'grant' ? 'grant.given' : 'grant.revoked';
  return serverEvent({ type, data });
}
function readFirstTarget(store) { return store.readStream(target, 1, deadline); }
function readTargetHistory(store) { return history(store, subject, silo, deadline); }
function startingGrantTarget(store, team) {
  if (team) return store.readStream('assistant-*', 1, deadline);
  return store.readStream(subject, 1, deadline);
}
export function readChange(store) { return history(store, grant, silo, deadline); }`;
const original = [originalImports, definitions, handlers].join('\n');
const handler = [handlerImports, '/** Check membership before changing a grant. */', handlers].join('\n');
let repository;

function write(file, content)
{
  const target = join(repository, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function prepare()
{
  repository = mkdtempSync(join(tmpdir(), 'permission-moves-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
  const docs = 'docs/architecture/';
  write(docs + 'area-map.json', readFileSync(docs + 'area-map.json'));
  write(docs + 'backend-moves.csv', readFileSync(docs + 'backend-moves.csv'));
}

function cleanUp()
{
  rmSync(repository, { recursive: true, force: true });
}

beforeEach(prepare);
afterEach(cleanUp);

function run(script, base)
{
  const env = { ...process.env, BASE_SHA: base };
  const args = ['--experimental-strip-types', script];
  return spawnSync(process.execPath, args, { cwd: repository, env, encoding: 'utf8' });
}

function moveModel()
{
  write(server, original);
  write(readCounts, JSON.stringify({ known: { [server]: 6 }, rebuild }));
  const base = commitBase(repository);
  rmSync(join(repository, server));
  write(admin, handler);
  write(errors, '/** Report an uncertain write. */\n' + definitions);
  const access = {
    name: '@opencrane/models-access',
    exports: { './errors': './src/access-change-errors.ts' },
  };
  const registry = {
    name: '@opencrane/models-providers-registry',
    exports: { '.': './src/providers.ts' },
  };
  write(accessManifest, JSON.stringify(access));
  write(registryManifest, JSON.stringify(registry));
  write(readCounts, JSON.stringify({ known: { [admin]: 6 }, rebuild }));
  return base;
}

function acceptModel()
{
  const result = run(reads, moveModel());
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 6; rebuild: 0');
}

test('keeps the six model grant reads with one handler and the original Models errors', acceptModel);

const modelChanges = [
  ['the old member check', admin, handler.replace('people-access/member-authority', 'people')],
  ['the old group options', admin, handler.replace('people-groups/options', 'people')],
  ['the old membership import', admin, handler.replace('authz/members', 'authz')],
  ['the old model ID barrel', admin, handler.replace('events-models-providers/ids', 'events')],
  ['the former model module', admin,
    handler.replace('events-models-providers/ids', 'events-models-providers')],
  ['a different model ID check', admin,
    handler.replace('events-models-providers/ids', 'events-fields/ids')],
  ['the retired pricing import', admin, handler.replace('@opencrane/models-pricing', '@opencrane/models')],
  ['a different pricing source', admin, handler.replace('models-pricing', 'other-pricing')],
  ['a retained Server file', server, 'export {};'],
  ['a changed role', admin, handler.replace("'admin'", "'member'")],
  ['a changed deadline', admin, handler.replace('1, deadline', '1, later')],
  ['another history reader', admin, handler.replace("history } from '@opencrane/event-store/event-history'",
    "history } from '@opencrane/models'")],
  ['a redirected membership check', admin,
    handler.replace('events-people-membership/records', 'events-people-membership')],
  ['the retired role export', admin,
    handler.replace('events-people-membership/records', 'events')],
  ['a redirected assistant check', admin, handler.replace('events-agents', 'events-other')],
  ['a retired model access contract', admin,
    handler.replace('@opencrane/protocol-models-access', '@opencrane/protocol')],
  ['a redirected envelope', admin, handler.replace('events-envelope/types', 'events/other')],
  ['the former envelope export', admin, handler.replace('events-envelope/types', 'events/envelope')],
  ['a renamed type', admin, handler.replace('as ModelAccessOptions', 'as Other')],
  ['a second error definition', admin, handler + '\n' + definitions],
  ['an edited error', errors, definitions.replace('super(reason)', 'super()')],
  ['a new error import', errors, "import 'other';\n" + definitions],
  ['a commented out export', errors, definitions.replace('export class ChangeUnknown', '// export class ChangeUnknown')],
  ['the old provider barrel', admin, handler.replace('models-providers-registry', 'models')],
  ['the old error barrel', admin, handler.replace('models-access/errors', 'models')],
  ['redirected model errors', accessManifest, JSON.stringify({
    name: '@opencrane/models-access',
    exports: { './errors': './other.ts' },
  })],
  ['redirected provider checks', registryManifest, JSON.stringify({
    name: '@opencrane/models-providers-registry',
    exports: { '.': './other.ts' },
  })],
  ['a different access package', accessManifest, JSON.stringify({
    name: '@opencrane/models',
    exports: { './errors': './src/access-change-errors.ts' },
  })],
  ['a different registry package', registryManifest, JSON.stringify({
    name: '@opencrane/models',
    exports: { '.': './src/providers.ts' },
  })],
];

function rejectModelChange(_reason, path, content)
{
  const base = moveModel();
  write(path, content);
  const result = run(reads, base);
  expect(result.status, result.stdout).toBe(1);
  expect(result.stderr).toContain(admin);
}

test.each(modelChanges)('rejects a model grant move with %s', rejectModelChange);

function rejectDifferentDestination()
{
  const base = moveModel();
  const other = 'libs/admin/permissions/src/models/other.ts';
  rmSync(join(repository, admin));
  write(other, handler);
  write(readCounts, JSON.stringify({ known: { [other]: 6 }, rebuild }));
  const result = run(reads, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(other + ': new baseline entry');
}

test('does not transfer the six reads to a different model handler', rejectDifferentDestination);

function rejectAnotherCopy()
{
  const base = moveModel();
  const copy = 'libs/other/main/src/unchanged.ts';
  write(copy, original);
  // An ordinary move would match this identical copy before looking at the Admin handler.
  write(readCounts, JSON.stringify({ known: { [copy]: 6, [admin]: 6 }, rebuild }));
  const result = run(reads, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(copy + ': new baseline entry');
}

test('cannot reuse the six model reads to pay for a second whole file', rejectAnotherCopy);

const toolReads = {
  server: accessExample.route,
  admin: 'libs/admin/permissions/src/integrations/access-reads.ts',
  catalogue: accessExample.reader,
  entry: './access-reads',
  target: './src/access-reads.ts',
  before: 1,
  after: { [accessExample.reader]: 1 },
  imports: accessExample.previous,
  handlers: accessExample.handlers,
  handlerImports: accessExample.routeImports,
  operations: accessExample.operations,
  operationImports: accessExample.readerImports,
  publish: accessExample.readerExport,
};
const toolAdmin = 'libs/admin/permissions/src/integrations/access-changes.ts';
const toolChanges = {
  server: grantExample.grantRoute,
  admin: toolAdmin,
  catalogue: grantExample.grantReader,
  entry: './access-changes',
  target: './src/access-changes.ts',
  before: 4,
  after: { [grantExample.grantReader]: 2, [toolAdmin]: 2 },
  imports: grantExample.originalGrantImports,
  handlers: grantExample.grantHandlers,
  handlerImports: grantExample.grantHandlerImports,
  operations: grantExample.grantOperations,
  operationImports: grantExample.grantOperationImports,
  publish: grantExample.grantExport,
};

function moveTools(example)
{
  const source = [example.imports, example.handlers, example.operations].join('\n');
  write(example.server, source);
  const known = { [example.server]: example.before };
  write(readCounts, JSON.stringify({ known, rebuild }));
  const base = commitBase(repository);
  rmSync(join(repository, example.server));
  write(example.admin, [example.handlerImports, example.handlers].join('\n'));
  write(example.catalogue, [example.operationImports, example.operations, example.publish].join('\n'));
  const catalogue = { name: '@opencrane/tools-catalogue-access', exports: { [example.entry]: example.target } };
  write('libs/tools/catalogue/access/package.json', JSON.stringify(catalogue));
  write(readCounts, JSON.stringify({ known: example.after, rebuild }));
  return base;
}

function acceptToolMove(example)
{
  const result = run(reads, moveTools(example));
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: ' + example.before + '; rebuild: 0');
}

test.each([toolReads, toolChanges])('keeps the original Catalogue split for $entry', acceptToolMove);

const toolEdits = [
  [toolReads, 'an indirect membership check', 'catalogue', 'authz/members', 'authz'],
  [toolChanges, 'an indirect membership check', 'admin', 'authz/members', 'authz'],
  [toolChanges, 'a retired grant command', 'admin', 'protocol-models-access', 'protocol'],
  [toolChanges, 'a redirected grant command', 'catalogue', 'protocol-models-access', 'protocol-other'],
  [toolReads, 'a retired candidate search', 'admin', 'protocol-models-access', 'protocol'],
  [toolReads, 'a retired member check', 'admin', 'people-access/member-authority', 'people'],
  [toolChanges, 'a retired group contract', 'catalogue', 'people-groups/options', 'people'],
  [toolReads, 'a retired inventory import', 'catalogue', 'projections-people-members/inventory', 'projections'],
  [toolReads, 'a retired grant query', 'admin', 'projections-models-access', 'projections'],
  [toolReads, 'a redirected grant row', 'catalogue', 'protocol-models-access', 'protocol-other'],
  [toolChanges, 'a redirected role check', 'catalogue', 'events-people-membership/records', 'events'],
  [toolChanges, 'another event source', 'catalogue', 'events-envelope/types', 'events/other'],
  [toolChanges, 'a changed permission check', 'admin', "'admin'", "'member'"],
  [toolChanges, 'a different target stream', 'catalogue', 'targetSubject', 'otherSubject'],
  [toolChanges, 'a redirected dependency', 'admin', 'tools-catalogue-access', 'other'],
  [toolReads, 'a missing permission check', 'admin', 'readActiveMember();', ''],
  [toolReads, 'a changed reader deadline', 'catalogue', '1, deadline', '1, later'],
  [toolReads, 'a changed helper binding', 'admin', 'registered,', 'other as registered,'],
];

function rejectToolEdit(example, _reason, location, before, after)
{
  const base = moveTools(example);
  const file = example[location];
  const content = readFileSync(join(repository, file), 'utf8');
  expect(content).toContain(before);
  write(file, content.replace(before, after));
  const result = run(reads, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(example.admin);
}

test.each(toolEdits)('rejects a changed tool handler or reader %#', rejectToolEdit);

function rejectOldHandler(example)
{
  const base = moveTools(example);
  // Even the handler that lost all its reads must be removed.
  write(example.server, 'export {};');
  const result = run(reads, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(example.admin);
}

test.each([toolChanges, toolReads])('refuses two $entry handlers', rejectOldHandler);

function rejectAnotherToolCopy(example)
{
  const base = moveTools(example);
  const copy = 'apps/other/src/unchanged.ts';
  write(copy, [example.imports, example.handlers, example.operations].join('\n'));
  const known = { [copy]: example.before, ...example.after };
  write(readCounts, JSON.stringify({ known, rebuild }));
  const result = run(reads, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(copy + ': new baseline entry');
}

test.each([toolChanges, toolReads])('refuses a second use of the original $entry reads',
  rejectAnotherToolCopy);

function rejectReadIncrease()
{
  const base = moveTools(toolChanges);
  const content = readFileSync(join(repository, toolAdmin), 'utf8');
  write(toolAdmin, content + '\nstore.readStream(subject, 1, deadline);');
  const known = { ...toolChanges.after, [toolAdmin]: 3 };
  write(readCounts, JSON.stringify({ known, rebuild }));
  const result = run(reads, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(toolAdmin);
}

test('refuses an extra grant read even when the new ledger already counts it', rejectReadIncrease);

function rejectRedirectedPackage()
{
  const base = moveTools(toolReads);
  const redirected = { name: '@opencrane/other', exports: { './access-reads': toolReads.target } };
  write('libs/tools/catalogue/access/package.json', JSON.stringify(redirected));
  const result = run(reads, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(toolReads.admin);
}

test('requires the Catalogue package named by the permission imports', rejectRedirectedPackage);

const writerExamples = [
  { server, admin, operation: 'writeAccess', move: moveModel },
  { server: toolChanges.server, admin: toolAdmin, operation: 'writeToolAccess', move: moveTools },
];

function writerSites(file, operation)
{
  const prefix = file + '#' + operation;
  return { [prefix + ' grant.given']: 1, [prefix + ' grant.revoked']: 1 };
}

function moveWriter(example, existing)
{
  if (existing)
    write(writerCounts, JSON.stringify(writerSites(example.server, example.operation)));
  const base = example.move(toolChanges);
  write(writerCounts, JSON.stringify(writerSites(example.admin, example.operation)));
  return base;
}

function acceptWriter(example)
{
  const result = run(writers, moveWriter(example, true));
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('2 recorded writer exceptions');
}

test.each(writerExamples)('keeps both existing $operation grant writer exceptions', acceptWriter);

function rejectChangedWriter(example)
{
  const base = moveWriter(example, false);
  const content = readFileSync(join(repository, example.admin), 'utf8');
  write(example.admin, content.replace("'admin'", "'member'"));
  const result = run(writers, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(example.admin);
}

test.each(writerExamples)('checks $operation before the first writer ledger', rejectChangedWriter);

function acceptFirstLedger(example)
{
  const result = run(writers, moveWriter(example, false));
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('2 recorded writer exceptions');
}

test.each(writerExamples)('traces $operation directly to the original Server source', acceptFirstLedger);

function rejectExtraWriter(example)
{
  const base = moveWriter(example, false);
  const sites = writerSites(example.admin, example.operation);
  sites[example.admin + '#' + example.operation + ' grant.given'] = 2;
  const content = readFileSync(join(repository, example.admin), 'utf8');
  const extra = "serverEvent({ type: 'grant.given', data });\n  serverEvent({";
  write(example.admin, content.replace('serverEvent({', extra));
  write(writerCounts, JSON.stringify(sites));
  const result = run(writers, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(example.admin);
}

test.each(writerExamples)('refuses a count increase before recording $operation', rejectExtraWriter);

function rejectTwoWriters(example)
{
  const base = moveWriter(example, true);
  const copy = 'libs/other/main/src/unchanged.ts';
  const from = readFileSync(join(repository, example.admin), 'utf8');
  write(copy, from);
  const sites = { ...writerSites(copy, example.operation), ...writerSites(example.admin, example.operation) };
  write(writerCounts, JSON.stringify(sites));
  const result = run(writers, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(example.admin);
}

test.each(writerExamples)('never assigns both $operation exceptions twice', rejectTwoWriters);

function rejectRedirectedWriter()
{
  const example = writerExamples[0];
  const base = moveWriter(example, false);
  const redirected = 'libs/other/main/src/access-changes.ts';
  rmSync(join(repository, example.admin));
  write(redirected, handler);
  write(writerCounts, JSON.stringify(writerSites(redirected, example.operation)));
  const result = run(writers, base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(example.admin);
}

test('refuses a redirected grant writer even without an older writer ledger', rejectRedirectedWriter);
