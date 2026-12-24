/** @file Exercise the permission checks through their command lines in disposable repositories. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { commitBase } from './test/support/git-repository.mjs';

const reads = fileURLToPath(new URL('./check-whole-stream-reads.mjs', import.meta.url));
const server = 'apps/server/src/models/access-changes.ts';
const admin = 'libs/admin/permissions/src/models/access-changes.ts';
const errors = 'libs/models/main/src/admission/access-change-errors.ts';
const index = 'libs/models/main/src/index.ts';
const manifest = 'libs/models/main/package.json';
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
const handlerImports = `import { serverEvent } from '@opencrane/event-store';
import { recordIdSchema } from '@opencrane/events';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz';
import { assistantCreatedDataSchema, legacyMemberRole, providerModelIdSchema,
  type EventEnvelope } from '@opencrane/events';
import { models, providerAuthority, ProviderConflict, ProviderRefused }
  from '@opencrane/models';
import { ChangeUnknown, TargetConflict } from '@opencrane/models';
import { readActiveMember } from '@opencrane/people';
import { history } from '@opencrane/event-store';
import { modelAccessCommandSchema, modelAccessReceiptSchema,
  modelAccessChangeSchema } from '@opencrane/protocol';
import { readEventAt, type StoredEvent } from '@opencrane/event-store';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people';`;
const definitions = `export class ChangeUnknown extends Error {}
type TargetReason = 'model_unavailable' | 'target_unavailable' | 'target_changed';
export class TargetConflict extends Error {
  constructor(reason: TargetReason) {
    super(reason);
  }
}`;
const publish = "export { ChangeUnknown, TargetConflict } from './admission/access-change-errors.ts';";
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
  write(index, publish);
  const models = { name: '@opencrane/models', exports: { '.': './src/index.ts' } };
  write(manifest, JSON.stringify(models));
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
  ['a retained Server file', server, 'export {};'],
  ['a changed role', admin, handler.replace("'admin'", "'member'")],
  ['a changed deadline', admin, handler.replace('1, deadline', '1, later')],
  ['another history reader', admin, handler.replace("history } from '@opencrane/event-store'",
    "history } from '@opencrane/models'")],
  ['a renamed type', admin, handler.replace('as ModelAccessOptions', 'as Other')],
  ['a second error definition', admin, handler + '\n' + definitions],
  ['an edited error', errors, definitions.replace('super(reason)', 'super()')],
  ['a new error import', errors, "import 'other';\n" + definitions],
  ['a commented out export', index, '// ' + publish],
  ['a different Models entry', manifest, '{"name":"@opencrane/models","exports":{".":"./other.ts"}}'],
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
