/** @file Set up an isolated Git repository and ledger for whole-stream read checks. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('../../check-whole-stream-reads.mjs', import.meta.url));
/** Set each type of rebuild to zero unless the test supplies a different count. */
export const rebuild = {
  'libs/projections/src/runner.ts': { count: 0, reason: 'Rebuild projections.' },
  'apps/ops/src/replay.ts': { count: 0, reason: 'Replay the event log.' },
  'libs/authz/src/rebuild.ts': { count: 0, reason: 'Rebuild access relations.' },
};
/** Use the path to this case's disposable checkout when creating a base commit. */
export let repository;

/** Create the fixture folders before writing a file into the temporary checkout. */
export function writeFile(file, content) {
  const target = join(repository, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

/** Record the whole-stream reads that the current version of the fixture claims. */
export function writeBaseline(known = {}, exceptions = rebuild) {
  writeFile('scripts/whole-stream-reads.json', JSON.stringify({ known, rebuild: exceptions }));
}

/** Start each comparison with an empty ledger in a separate Git repository. */
export function createRepository() {
  repository = mkdtempSync(join(tmpdir(), 'whole-stream-reads-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
  writeBaseline();
}

/** Remove the temporary files and Git history after each comparison. */
export function removeRepository() {
  rmSync(repository, { recursive: true, force: true });
}

/** Run the actual read guard against the selected base in the temporary checkout. */
export function runCheck(base = '') {
  const env = { ...process.env, BASE_SHA: base };
  return spawnSync(process.execPath, [checker], { cwd: repository, encoding: 'utf8', env });
}


/** Use a separate library path to test a valid move or an unexpected destination. */
export const destination = 'libs/conversations/src/example.ts';
/** Repeat a complete conversation read to exercise the exact allowance in a fixture. */
export const original = "history(store, 'conversation');\n";
