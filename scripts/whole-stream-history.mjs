/** @file Prove a recorded move before accepting separate changes to the reader. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import ts from 'typescript';

import { baseCommit, readAtRevision } from './ci/baseline.mjs';
import { sameImplementation } from './ci/module-moves.mjs';
import { sameMovedModule } from './whole-stream-moves.mjs';

const ledgers = new Map();

/** Read repository objects without checking out previous source or executing it. */
function git(args)
{
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  return execFileSync('git', args, options);
}

/** Follow each version on the branch, including edits before a pull request merge. */
export function revisions(start, file, end = 'HEAD')
{
  const paths = Array.isArray(file) ? file : [file];
  const args = [
    'log', '--full-history', '--reverse', '--no-renames', '--format=%H',
    start + '..' + end, '--', ...paths,
  ];
  const history = git(args).trim();
  if (!history)
    return [];
  return history.split('\n');
}

/** Check paths independently of Git's estimate of how similar the files are. */
function movedPaths(commit)
{
  const args = [
    'diff', '--no-renames', '--name-status', '--diff-filter=AD', '-z',
    commit + '^', commit, '--',
  ];
  const paths = git(args).split('\0');
  const changes = new Map();
  for (let index = 0; index < paths.length - 1; index += 2)
    changes.set(paths[index + 1], paths[index]);
  return changes;
}

/**
 * Verify the original extraction of the event builder before considering later edits.
 * The budget reader stayed in Models. Only the builder crossed into Event Store.
 */
export function committedModelBuilder(original, remainder, builder)
{
  const first = 'libs/event-store/src/model-event.ts';
  const current = 'libs/event-store/main/src/model-event.ts';
  const reader = 'libs/models/src/budget-migration.ts';
  const base = baseCommit();
  if (!base || existsSync(first) || !existsSync(current))
    return false;
  const history = revisions(base, first);
  if (history.length !== 2)
    return false;
  const [extraction, move] = history;
  if (movedPaths(extraction).get(first) !== 'A')
    return false;
  const changes = movedPaths(move);
  if (changes.get(first) !== 'D' || changes.get(current) !== 'A')
    return false;
  const [added] = revisions(base, current);
  if (added !== move)
    return false;
  const extracted = git(['show', extraction + ':' + first]);
  const relocated = git(['show', move + ':' + current]);
  if (extracted !== builder || relocated !== builder)
    return false;
  const parent = git(['show', extraction + '^:' + reader]);
  const remaining = git(['show', extraction + ':' + reader]);
  return sameImplementation(original, parent) && sameImplementation(remainder, remaining);
}

/** Keep ordinary reads and rebuilds separate even when they have the same count. */
function allowances(commit, ledger, rebuild = false)
{
  if (!ledgers.has(commit))
  {
    const text = git(['show', commit + ':' + ledger]);
    ledgers.set(commit, JSON.parse(text));
  }
  const entries = ledgers.get(commit);
  if (!rebuild)
    return entries.known;
  const counts = Object.create(null);
  for (const [file, entry] of Object.entries(entries.rebuild))
    counts[file] = entry.count;
  return counts;
}

/** Only the current file may hold the recorded reads at a given revision. */
function oneOwner(known, paths, owner, count)
{
  for (const path of paths)
  {
    if (path !== owner && Object.hasOwn(known, path))
      return false;
  }
  return known[owner] === count;
}

/** Require every allowance to change hands in the same commit as its source. */
function sameCount(request, base, transfers)
{
  const { ledger, count, rebuild } = request;
  let owner = transfers[0].previous;
  const paths = new Set([owner]);
  const destinations = new Map();
  for (const transfer of transfers)
  {
    paths.add(transfer.file);
    destinations.set(transfer.move, transfer);
  }
  if (!oneOwner(allowances(base, ledger, rebuild), paths, owner, count))
    return false;
  for (const revision of revisions(base, ledger))
  {
    const transfer = destinations.get(revision);
    if (transfer)
    {
      const before = allowances(revision + '^', ledger, rebuild);
      if (transfer.previous !== owner || !oneOwner(before, paths, owner, count))
        return false;
      owner = transfer.file;
    }
    if (!oneOwner(allowances(revision, ledger, rebuild), paths, owner, count))
      return false;
  }
  return owner === request.file;
}

/** Compare each call with its arguments as written, in source order. */
function expressions(source, checker, isRead)
{
  const calls = [];
  /** Record actual calls only, excluding comments, text and declarations. */
  function visit(node)
  {
    if (isRead(node, checker))
      calls.push(node.getText(source));
    ts.forEachChild(node, visit);
  }
  visit(source);
  return calls;
}

/** Resolve local aliases against the historical source, never against today's imports. */
function pastCalls(file, text, isRead)
{
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const options = { noLib: true, noResolve: true, types: [] };
  const host = ts.createCompilerHost(options);
  /** Limit this check to the original file and its explicit import bindings. */
  function readSource(path)
  {
    if (path === file)
      return source;
  }
  host.getSourceFile = readSource;
  const program = ts.createProgram([file], options, host);
  return expressions(source, program.getTypeChecker(), isRead);
}

/** Follow the reviewed deadline extraction only after the two account readers had moved. */
export function accountDeadlineReads(revision, transfer, expected)
{
  const namedTimeout = '0ecd815602a1a15cdde0c2abb626da2d7e15aa93';
  if (revision !== namedTimeout || !transfer.move || transfer.move === revision)
    return expected;

  const cleanup = 'libs/tools/accounts/src/connection-cleanup.ts';
  const original = 'history(store, subject, silo, performance.now() + 10_000)';
  if (transfer.file === cleanup && isDeepStrictEqual(expected, [original]))
    return ['history(store, subject, silo, deadline)'];

  const reconciliation = 'libs/tools/accounts/src/connection-reconciliation.ts';
  const stage = 'history(store, subject, stage.siloId, performance.now() + 10_000)';
  if (transfer.file !== reconciliation || !isDeepStrictEqual(expected, [stage, stage]))
    return expected;

  // The second read starts a fresh ten seconds after closing the operation.
  return [
    'history(store, subject, stage.siloId, deadline)',
    'history(store, subject, stage.siloId, performance.now() + maintenanceTimeoutMs)',
  ];
}

/** Refuse a changed stream or an extra read even if a later move restored it. */
function sameReads(request, base, transfers)
{
  const { file, count, isRead, program } = request;
  const first = transfers[0];
  let expected = pastCalls(first.file, first.content, isRead);
  if (expected.length !== count)
    return false;
  const fileBeforeMove = first.previous;
  if (fileBeforeMove === 'apps/server/src/integrations/install-worker.ts' &&
    first.file === 'apps/agent-gateway/src/discovery/install-worker.ts')
  {
    const registration = 'history(store, `mcp-${serverId}`, silo)';
    if (!isDeepStrictEqual(expected, [registration, registration]))
      return false;
  }
  const preparation = revisions(base, fileBeforeMove, first.move + '^');
  const original = { file: fileBeforeMove, versions: [base, ...preparation] };
  for (const transfer of [original, ...transfers])
  {
    for (const revision of transfer.versions)
    {
      const text = git(['show', revision + ':' + transfer.file]);
      const calls = pastCalls(transfer.file, text, isRead);
      expected = accountDeadlineReads(revision, transfer, expected);
      if (!isDeepStrictEqual(expected, calls))
        return false;
    }
  }
  const current = expressions(program.getSourceFile(file), program.getTypeChecker(), isRead);
  return isDeepStrictEqual(expected, current);
}

/** Match one deletion by the implementation and allowance just before this move. */
function originalPath(request, transfer)
{
  const { move, file, content } = transfer;
  const changes = movedPaths(move);
  if (changes.get(file) !== 'A')
    return;
  const before = allowances(move + '^', request.ledger);
  let match;
  for (const [previous, status] of changes)
  {
    if (status !== 'D' || before[previous] !== request.count)
      continue;
    const parent = git(['show', move + '^:' + previous]);
    const actor = previous === 'libs/models/main/src/actor.ts' &&
      file === 'libs/models/main/src/budgets/actor.ts';
    const unchanged = actor ? sameMovedModule(previous, parent, file, content) :
      sameImplementation(parent, content);
    if (!unchanged)
      continue;
    if (match)
      return;
    match = previous;
  }
  return match;
}

/** Follow a reader backwards, ending each earlier path just before its deletion. */
function traceTransfers(request, base)
{
  const original = allowances(base, request.ledger);
  const transfers = [];
  let file = request.file;
  let end = 'HEAD';
  while (!Object.hasOwn(original, file))
  {
    const versions = revisions(base, file, end);
    const move = versions[0];
    if (!move)
      return;
    const content = git(['show', move + ':' + file]);
    const transfer = { move, file, content, versions };
    const previous = originalPath(request, transfer);
    if (!previous || existsSync(previous) || revisions(move, previous).length !== 0)
      return;
    transfers.unshift({ ...transfer, previous });
    file = previous;
    end = move + '^';
  }
  return transfers;
}

/** Recognise only the earlier replacement of two inline platforms by the registration check. */
function preparedImageInputs(first, old)
{
  if (first.previous !== 'apps/ops/src/hosted-image-inputs.ts' ||
      first.file !== 'apps/ops/src/dispatcher/hosted-image-inputs.ts' || old.count !== 1)
    return false;
  const choices = "platform: z.enum(['linux/amd64', 'linux/arm64'])";
  if (!old.content.includes(choices))
    return false;
  const binding = "import { hostedImagePlatformSchema } from " +
    "'@opencrane/events-tools-registration/platform';";
  const source = ts.createSourceFile(first.file, first.content, ts.ScriptTarget.Latest, true);

  /** A comment or an import with the same name from another module cannot supply the check. */
  function importsPlatform(statement)
  {
    return ts.isImportDeclaration(statement) && statement.getText(source) === binding;
  }

  if (!source.statements.some(importsPlatform))
    return false;
  const prepared = old.content.replace(choices, 'platform: hostedImagePlatformSchema');
  return sameImplementation(binding + '\n' + prepared, first.content);
}

/** Check only the earlier index syntax and line breaks in the destination check. */
function preparedDestination(first, old)
{
  const origin = 'apps/server/src/routine-company-preflight.ts';
  const target = 'apps/server/src/routines/restrictions/routine-company-preflight.ts';
  if (first.previous !== origin || first.file !== target || old.count !== 4)
    return false;
  const source = ts.createSourceFile(origin, old.content, ts.ScriptTarget.Latest, true);

  /** Keep every substitution inside the original destination check. */
  function isDestination(statement)
  {
    return ts.isFunctionDeclaration(statement) && statement.name?.text === 'destinationDigest';
  }

  const check = source.statements.find(isDestination);
  if (!check)
    return false;
  const original = check.getText(source);
  const edits = [
    ['destinationDigest(rows: StoredEvent[]) {', 'destinationDigest(rows: StoredEvent[])\n{'],
    ['isRegistration(row: StoredEvent) {', 'isRegistration(row: StoredEvent)\n  {'],
    ["data.kind !== 'remote'", "data['kind'] !== 'remote'"],
    ["typeof data.locator !== 'string') refuse();", "typeof data['locator'] !== 'string')\n    refuse();"],
    ['new URL(data.locator).origin', "new URL(data['locator']).origin"],
  ];
  let updated = original;
  for (const [before, after] of edits)
  {
    if (!updated.includes(before))
      return false;
    updated = updated.replace(before, after);
  }
  const before = old.content.slice(0, check.getStart(source));
  const after = old.content.slice(check.end);
  return sameImplementation(before + updated + after, first.content);
}

/** Require the single extracted release type to come from the existing credential contract. */
function preparedSuccess(first, old)
{
  const origin = 'apps/server/src/routine-success.ts';
  const target = 'apps/server/src/routines/recovery/routine-success.ts';
  if (first.previous !== origin || first.file !== target || old.count !== 1)
    return false;
  const alias = 'type Release = z.infer<typeof companyCredentialReleaseSchema>;';
  const binding = 'import type { CompanyCredentialRelease as Release } from ' +
    "'@opencrane/events-tools-credentials/types';";
  const source = ts.createSourceFile(target, first.content, ts.ScriptTarget.Latest, true);

  /** Ignore comments containing a lookalike import. */
  function importsRelease(statement)
  {
    return ts.isImportDeclaration(statement) && statement.getText(source) === binding;
  }

  if (!old.content.includes(alias + '\n') || !source.statements.some(importsRelease))
    return false;
  const prepared = binding + '\n' + old.content.replace(alias + '\n', '');
  return sameImplementation(prepared, first.content);
}

/** Require the first and only change of ownership to be this exact transfer. */
function preparedRoutine(request, base, first, old)
{
  if (first.file !== request.file)
    return false;
  if (!preparedDestination(first, old) && !preparedSuccess(first, old))
    return false;
  const moves = ownershipChanges(base, first.previous, first.file);
  return moves.length === 1 && moves[0] === first.move;
}

// Pin the preparation that was inspected before the final chat moves. Do not
// accept a replacement revision from the environment or from the read ledger.
const reviewedChat = '8cdd853948922548b2eef4b45e48cfc911ef2f39';
const chat = 'apps/server/src/chat/';
const reports = chat + 'reports/reports.ts';
const reviewedDestinations = new Set([
  chat + 'approvals/approvals.ts',
  chat + 'approvals/bridge-approvals.ts',
  chat + 'budgets/budget-stops.ts',
  chat + 'children/child-routes.ts',
  chat + 'commands/close-cleanup.ts',
  chat + 'live/private-output.ts',
  reports,
]);

/** Find every addition and deletion on both paths, including temporarily reused paths. */
function ownershipChanges(base, previous, file)
{
  const args = [
    'log', '--full-history', '--reverse', '--no-renames', '--diff-filter=AD', '--format=%H',
    base + '..HEAD', '--', previous, file,
  ];
  const changes = git(args).trim();
  if (!changes)
    return [];
  return changes.split('\n');
}

/** Verify a single rebuild transfer and preserve each call through subsequent edits. */
export function sameRebuildMove(request, original, current)
{
  const base = baseCommit();
  const { previous, file } = request;
  const moves = ownershipChanges(base, previous, file);
  if (!moves.length)
    return sameImplementation(original, current);
  if (moves.length !== 1)
    return false;
  const [move] = moves;
  const changes = movedPaths(move);
  if (changes.get(previous) !== 'D' || changes.get(file) !== 'A')
    return false;
  const parent = readAtRevision(previous, move + '^');
  const content = readAtRevision(file, move);
  if (parent === undefined || content === undefined)
    return false;
  if (!sameImplementation(original, content) || !sameImplementation(parent, content))
    return false;
  const versions = [move, ...revisions(move, file)];
  const transfer = { move, previous, file, content, versions };
  return sameCount(request, base, [transfer]) && sameReads(request, base, [transfer]);
}

/** Six readers returned to their original locations. Reports has always stayed in chat. */
function chatTransfers(request, previous, moves)
{
  const { file } = request;
  const destinations = file === reports ? [file] : [file, previous, file];
  if (moves.length !== destinations.length)
    return;

  const transfers = [];
  let owner = previous;
  for (const [index, move] of moves.entries()) {
    const destination = destinations[index];
    const content = readAtRevision(destination, move);
    if (content === undefined)
      return;
    const end = moves[index + 1] ? moves[index + 1] + '^' : 'HEAD';
    const versions = [move, ...revisions(move, destination, end)];
    const transfer = { move, file: destination, previous: owner, content, versions };
    // Require the same implementation in the deleted file and the new one.
    if (originalPath(request, transfer) !== owner)
      return;
    transfers.push(transfer);
    owner = destination;
  }
  return transfers;
}

/** Accept only the reviewed source and a single final move after the inspected revision. */
function followsReviewedSource(transfer, reviewed)
{
  const { previous, move, content } = transfer;
  const approved = readAtRevision(previous, reviewed);
  if (approved === undefined || !sameImplementation(approved, content))
    return false;
  const common = git(['merge-base', reviewed, move + '^']).trim();
  if (common !== reviewed)
    return false;
  const changes = revisions(reviewed, previous);
  return changes.length === 1 && changes[0] === move;
}

/**
 * Verify the exceptional history of a reviewed chat reader. The caller supplies
 * the fixed review revision. Tests use a separate repository and review commit.
 * Consume the allowance only after proving each transfer, ledger and read.
 */
export function consumesReviewedChatMove(request, base, reviewed)
{
  const { file, count, removed } = request;
  if (!reviewedDestinations.has(file))
    return false;
  const previous = chat + file.slice(file.lastIndexOf('/') + 1);
  const old = removed.get(previous);
  if (!old || old.count !== count || existsSync(previous))
    return false;
  const moves = ownershipChanges(base, previous, file);
  const transfers = chatTransfers(request, previous, moves);
  if (!transfers || !followsReviewedSource(transfers.at(-1), reviewed))
    return false;
  if (!sameCount(request, base, transfers) || !sameReads(request, base, transfers))
    return false;
  removed.delete(previous);
  return true;
}

/** Keep strict comparisons for all moves, then consume only the original allowance. */
export function consumesCommittedMove(request)
{
  const base = baseCommit();
  if (reviewedDestinations.has(request.file))
    return consumesReviewedChatMove(request, base, reviewedChat);
  const transfers = traceTransfers(request, base);
  if (!transfers?.length)
    return false;
  const first = transfers[0];
  const old = request.removed.get(first.previous);
  if (old?.count !== request.count)
    return false;
  // A reviewed type extraction can precede the move. originalPath checks the move itself.
  if (!sameMovedModule(first.previous, old.content, first.file, first.content, first.move) &&
      !preparedImageInputs(first, old) && !preparedRoutine(request, base, first, old) &&
      !request.matchesPreparedReader(request, first, old))
    return false;
  if (!sameCount(request, base, transfers) || !sameReads(request, base, transfers))
    return false;
  request.removed.delete(first.previous);
  return true;
}
