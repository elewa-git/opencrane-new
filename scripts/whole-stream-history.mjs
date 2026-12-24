/** @file Prove a recorded move before accepting separate changes to the reader. */
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

import ts from 'typescript';

import { baseCommit } from './ci/baseline.mjs';
import { sameImplementation } from './whole-stream-moves.mjs';

const ledgers = new Map();

/** Read repository objects without checking out previous source or executing it. */
function git(args)
{
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  return execFileSync('git', args, options);
}

/** Follow each version on the branch, including edits before a pull request merge. */
function revisions(start, file)
{
  const args = [
    'log', '--full-history', '--reverse', '--no-renames', '--format=%H',
    start + '..HEAD', '--', file,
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

/** Require the allowance to leave the old file once and stay with the new owner. */
function sameCount(move, previous, request)
{
  const { file, ledger, count } = request;
  const before = allowances(move + '^', ledger);
  if (before[previous] !== count || Object.hasOwn(before, file))
    return false;
  const changes = revisions(move, ledger);
  for (const revision of [move, ...changes])
  {
    const known = allowances(revision, ledger);
    if (known[file] !== count || Object.hasOwn(known, previous))
      return false;
  }
  return true;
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

/** Refuse a changed stream or an extra read even if a later commit restored it. */
function sameReads(request, versions, original)
{
  const { file, count, isRead, program } = request;
  const expected = pastCalls(file, original, isRead);
  if (expected.length !== count)
    return false;
  for (const revision of versions)
  {
    const text = git(['show', revision + ':' + file]);
    const calls = pastCalls(file, text, isRead);
    if (!isDeepStrictEqual(expected, calls))
      return false;
  }
  const current = expressions(program.getSourceFile(file), program.getTypeChecker(), isRead);
  return isDeepStrictEqual(expected, current);
}

/** Use only a single matching deletion in the same commit that added the new path. */
function originalPath(request, commit, moved)
{
  const changes = movedPaths(commit);
  if (changes.get(request.file) !== 'A')
    return;
  let match;
  for (const [previous, old] of request.removed)
  {
    if (old.count !== request.count || changes.get(previous) !== 'D')
      continue;
    if (!sameImplementation(old.content, moved))
      continue;
    const parent = git(['show', commit + '^:' + previous]);
    if (match || !sameImplementation(parent, moved))
      return;
    match = previous;
  }
  return match;
}

/** Keep the strict comparison for the move, then check the same calls in later edits. */
export function consumesCommittedMove(request)
{
  const [move, ...later] = revisions(baseCommit(), request.file);
  if (!move)
    return false;
  const moved = git(['show', move + ':' + request.file]);
  const previous = originalPath(request, move, moved);
  if (!previous || revisions(move, previous).length !== 0)
    return false;
  if (!sameCount(move, previous, request) || !sameReads(request, later, moved))
    return false;
  request.removed.delete(previous);
  return true;
}
