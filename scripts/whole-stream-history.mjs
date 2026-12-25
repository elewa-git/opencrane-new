/** @file Prove a recorded move before accepting separate changes to the reader. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import ts from 'typescript';

import { baseCommit } from './ci/baseline.mjs';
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
function revisions(start, file, end = 'HEAD')
{
  const args = [
    'log', '--full-history', '--reverse', '--no-renames', '--format=%H',
    start + '..' + end, '--', file,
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

/** Use the recorded allowance at each commit, including changes to the ledger alone. */
function allowances(commit, ledger)
{
  if (!ledgers.has(commit))
  {
    const text = git(['show', commit + ':' + ledger]);
    ledgers.set(commit, JSON.parse(text).known);
  }
  return ledgers.get(commit);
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
  const { ledger, count } = request;
  let owner = transfers[0].previous;
  const paths = new Set([owner]);
  const destinations = new Map();
  for (const transfer of transfers)
  {
    paths.add(transfer.file);
    destinations.set(transfer.move, transfer);
  }
  if (!oneOwner(allowances(base, ledger), paths, owner, count))
    return false;
  for (const revision of revisions(base, ledger))
  {
    const transfer = destinations.get(revision);
    if (transfer)
    {
      const before = allowances(revision + '^', ledger);
      if (transfer.previous !== owner || !oneOwner(before, paths, owner, count))
        return false;
      owner = transfer.file;
    }
    if (!oneOwner(allowances(revision, ledger), paths, owner, count))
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

/** Refuse a changed stream or an extra read even if a later move restored it. */
function sameReads(request, base, transfers)
{
  const { file, count, isRead, program } = request;
  const first = transfers[0];
  const expected = pastCalls(first.file, first.content, isRead);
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

/** Keep strict comparisons for all moves, then consume only the original allowance. */
export function consumesCommittedMove(request)
{
  const base = baseCommit();
  const transfers = traceTransfers(request, base);
  if (!transfers?.length)
    return false;
  const first = transfers[0];
  const old = request.removed.get(first.previous);
  if (old?.count !== request.count)
    return false;
  // A reviewed type extraction can precede the move. originalPath checks the move itself.
  if (!sameMovedModule(first.previous, old.content, first.file, first.content) &&
      !preparedImageInputs(first, old) && !request.matchesPreparedReader(request, first, old))
    return false;
  if (!sameCount(request, base, transfers) || !sameReads(request, base, transfers))
    return false;
  request.removed.delete(first.previous);
  return true;
}
