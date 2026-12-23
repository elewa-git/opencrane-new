import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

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

export function readAtBase(path) {
  const base = baseCommit();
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
