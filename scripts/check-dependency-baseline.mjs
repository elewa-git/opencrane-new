import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { formerLibraryPath, mustNotRise, readAtBase } from './ci/baseline.mjs';
import { sameImplementation } from './ci/module-moves.mjs';

const baselinePath = '.dependency-cruiser-known-violations.json';
const infraPath = '.dependency-cruiser-infra-violations.json';
const cruiser = fileURLToPath(new URL('../node_modules/.bin/depcruise', import.meta.url));
const report = new URL('./dependency-report.mjs', import.meta.url);

/**
 * Check each app's source and every library, including its test helpers.
 * The separate test rules cover the rest of each app.
 */
function productRoots() {
  const roots = ['libs'];
  if (existsSync('tests/events'))
    roots.push('tests/events');
  if (existsSync('tests/integration'))
    roots.push('tests/integration');
  if (existsSync('tests/fixtures'))
    roots.push('tests/fixtures');
  if (existsSync('apps/web/state')) roots.push('apps/web/state');
  for (const name of readdirSync('apps')) {
    const source = `apps/${name}/src`;
    if (existsSync(source)) {
      roots.push(source);
    }
  }
  return roots;
}

/** Ask dependency-cruiser for complete entries so that stale exceptions are visible. */
function currentViolations(roots, filters = []) {
  const args = [...roots, ...filters, '--config', '.dependency-cruiser.cjs',
    '--no-ignore-known', '--output-type', 'plugin:' + report.href];
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  const output = execFileSync(cruiser, args, options);
  return JSON.parse(output);
}

/** Tell the reader which import and rule need attention. */
function describe(entry) {
  return `${entry.rule.name}: ${entry.from} → ${entry.to}`;
}

/** Include the import kind and full cycle path when identifying an exception. */
function indexOfEntry(entries, entry) {
  /** Ignore differences in the order of JSON object fields. */
  function matches(candidate) {
    return isDeepStrictEqual(entry, candidate);
  }
  return entries.findIndex(matches);
}

/** Match every recorded import exactly once. */
function compareViolations(listed, actual) {
  const problems = [];
  const remaining = [...actual];
  for (const entry of listed) {
    const index = indexOfEntry(remaining, entry);
    if (index === -1) {
      problems.push(`${describe(entry)}: no longer occurs; remove from baseline`);
    } else {
      remaining.splice(index, 1);
    }
  }
  for (const entry of remaining) {
    problems.push(`${describe(entry)}: new violation outside the baseline`);
  }
  return problems;
}

/** Move an exception only with the original file, never to a copy or replacement. */
function priorFile(file) {
  const original = formerLibraryPath(file);
  if (original === file || !existsSync(file) || readAtBase(file) !== undefined) {
    return file;
  }
  const previous = readAtBase(original);
  if (previous !== undefined && sameImplementation(previous, readFileSync(file, 'utf8'))) {
    return original;
  }
  return file;
}

/** Match a direct relative import exactly, including the file extension. */
function relativeImport(from, to) {
  const path = posix.relative(posix.dirname(from), to);
  return path.startsWith('../') ? path : './' + path;
}

/** Undo only the move to main. An npm specifier must stay unchanged. */
function priorInfraEntry(entry) {
  const from = priorFile(entry.from);
  const to = priorFile(entry.to);
  const prior = { ...entry, from, to };
  if (entry.unresolvedTo === relativeImport(entry.from, entry.to)) {
    prior.unresolvedTo = relativeImport(from, to);
  }
  return prior;
}

/** Keep the two budgets separate and prevent trading one exception for another. */
function checkBaseline(path, label, listed) {
  const previous = readAtBase(path);
  if (previous === undefined) {
    return [];
  }
  const before = JSON.parse(previous);
  const problem = mustNotRise(label, before.length, listed.length);
  if (problem) {
    return [problem];
  }
  const problems = [];
  for (const entry of listed) {
    let index = indexOfEntry(before, entry);
    if (index === -1 && path === infraPath) {
      index = indexOfEntry(before, priorInfraEntry(entry));
    }
    if (index === -1) {
      problems.push(`${describe(entry)}: new exception in ${path}`);
    } else {
      before.splice(index, 1);
    }
  }
  return problems;
}

/** Check product imports independently so the infrastructure ledger cannot hide one. */
function main() {
  const listed = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const infra = JSON.parse(readFileSync(infraPath, 'utf8'));
  const roots = productRoots();
  // Count imports from shared infrastructure only in the full scan below.
  const product = currentViolations(roots, ['--include-only', '^(?!infra/)']);
  const problems = compareViolations(listed, product);
  problems.push(...checkBaseline(baselinePath, 'Dependency baseline entries', listed));

  // Infrastructure reaches extra test helpers and scripts outside its own directory.
  const combined = currentViolations([...roots, 'infra']);
  problems.push(...compareViolations([...product, ...infra], combined));
  problems.push(...checkBaseline(infraPath, 'Infrastructure baseline entries', infra));

  for (const problem of problems) {
    console.error(problem);
  }
  process.exitCode = problems.length ? 1 : 0;
}

main();
