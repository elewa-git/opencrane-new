/** @file Select the Git revision used to detect new violations in CI and local checks. */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

/** Use CI's comparison commit or find where this branch diverged from main. */
export function baseCommit() {
  if (process.env.BASE_SHA) {
    return process.env.BASE_SHA;
  }
  try {
    const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    const output = execFileSync('git', ['merge-base', 'origin/main', 'HEAD'], options);
    return output.trim();
  } catch {
    // A new clone may not have a remote base to compare with yet.
    return undefined;
  }
}

/** Read the old ledger from Git even when the proposed change edits the same file. */
export function readAtBase(path) {
  return readAtRevision(path, baseCommit());
}

/** Inspect the source as it stood at an earlier move without changing the working tree. */
export function readAtRevision(path, base)
{
  if (!base) {
    return undefined;
  }
  try {
    const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    return execFileSync('git', ['show', `${base}:${path}`], options);
  } catch {
    // Treat a file absent from the base as an empty starting ledger.
    return undefined;
  }
}

/** Read all parts of a move from the same revision, including the original type exports. */
export function contentAtMove(file, revision)
{
  if (revision)
    return readAtRevision(file, revision);
  if (existsSync(file))
    return readFileSync(file, 'utf8');
}

/** Tell the developer which recorded limit grew and by how much. */
export function mustNotRise(label, before, after) {
  if (after > before) {
    return `${label} rose from ${before} to ${after}`;
  }
  return undefined;
}

/** A main package keeps the same library and file. Copies and sibling packages start fresh. */
export function formerLibraryPath(file) {
  const original = file.replace(/^(libs\/[^/]+)\/main\/(src|test)\//, '$1/$2/');
  if (original !== file && !existsSync(original)) return original;
  return file;
}

/** Start new rules at the last commit before adoption on the long-running migration branch. */
const firstInventory = 'c0e04f7f0d271216f0f2bbf50ee7f0c4f89f5917';

/** A clone or a squash merge can have a different history from the migration branch. */
function isAncestor(older, newer)
{
  const args = ['merge-base', '--is-ancestor', older, newer];
  const comparison = spawnSync('git', args, { encoding: 'utf8' });
  if (comparison.error)
    throw comparison.error;
  if (comparison.status === 0)
    return true;
  if (comparison.status === 1 || comparison.status === 128)
    return false;
  throw new Error(comparison.stderr);
}

/** Honour later bases so fixing a finding permanently removes its allowance. */
export function qualityBase()
{
  const requested = process.env.QUALITY_BASE_SHA || baseCommit() || 'HEAD';
  const args = ['rev-parse', '--verify', '--end-of-options', requested + '^{commit}'];
  const revision = execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' });
  const base = revision.trim();
  if (isAncestor(firstInventory, 'HEAD') && isAncestor(base, firstInventory))
    return firstInventory;
  return base;
}
