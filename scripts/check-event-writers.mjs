/** @file Check each event writer against its domain and the operations recorded at the base. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { eventRegistry } from '../libs/events/main/src/registry.ts';
import { formerLibraryPath, mustNotRise, readAtBase } from './ci/baseline.mjs';
import { sameMovedModule } from './whole-stream-moves.mjs';
import { movedDeparture } from './whole-stream-departure.mjs';
import { eventWriters } from './event-writers.mjs';
import { permissionWriters } from './permission-moves.mjs';

const exceptions = 'scripts/event-writer-exceptions.json';

/** Reject missing, invented and multiply owned events before checking the writers. */
function readOwnership(problems) {
  const map = JSON.parse(readFileSync('docs/architecture/area-map.json', 'utf8'));
  const expected = new Set();
  const owners = new Map();
  const paths = new Map();
  for (const event of eventRegistry) expected.add(event.type);
  for (const area of map.areas) {
    for (const event of area.events) {
      if (owners.has(event)) problems.push('Duplicate owner for ' + event);
      if (!expected.has(event)) problems.push('No registry entry for ' + event);
      owners.set(event, area.name);
    }
    for (const subdomain of area.subdomains) {
      for (const path of subdomain.paths) paths.set(path, area.name);
    }
  }
  for (const event of expected) {
    if (!owners.has(event)) problems.push('Missing owner for ' + event);
  }
  return { owners, paths };
}

/** Use the existing migration inventory while one source folder contains several domains. */
function legacyResponsibilities() {
  const inventory = readFileSync('docs/architecture/backend-moves.csv', 'utf8');
  const rows = inventory.trimEnd().split(/\r?\n/);
  const result = new Map();
  // Only the notes after these four plain fields can contain quoted commas.
  for (const row of rows.slice(1)) {
    const fields = row.split(',', 4);
    if (fields.length !== 4 || fields.join('').includes('"')) {
      throw new Error('Invalid inventory prefix: ' + row);
    }
    const domains = new Set();
    for (const responsibility of fields[3].split(' + ')) {
      domains.add(responsibility.split(' / ')[0]);
    }
    result.set(fields[0], domains);
  }
  return result;
}

/** Prefer the closest mapped directory once the operation moves into its own library. */
function responsibleDomains(file, paths, inventory) {
  const legacy = inventory.get(file) ?? inventory.get(formerLibraryPath(file));
  if (legacy) return legacy;
  let prefix = '';
  for (const path of paths.keys()) {
    const matches = path.endsWith('/') ? file.startsWith(path) : file === path;
    if (matches && path.length > prefix.length)
      prefix = path;
  }
  return new Set([paths.get(prefix)]);
}

/** Include untracked product source, without scanning test code or packages installed locally. */
function productFiles() {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'apps', 'libs'];
  const output = execFileSync('git', args, { encoding: 'utf8' });
  const files = new Set();
  for (const file of output.split('\0')) {
    const source = /^(?:apps\/[^/]+|libs(?:\/[^/]+)+)\/src\//.test(file);
    if (!source && !file.startsWith('apps/web/state/')) continue;
    if (!file.endsWith('.ts')) continue;
    if (/\.(test|spec|d)\.ts$/.test(file) || !existsSync(file)) continue;
    files.add(file);
  }
  return files;
}

/** Track each operation separately, including repeated decisions in the same function. */
function violations(ownership) {
  const result = new Map();
  const inventory = legacyResponsibilities();
  for (const file of productFiles()) {
    const domains = responsibleDomains(file, ownership.paths, inventory);
    const writers = eventWriters(file, readFileSync(file, 'utf8'));
    for (const writer of writers) {
      const owner = ownership.owners.get(writer.type);
      if (owner && domains.has(owner)) continue;
      const key = file + '#' + writer.operation + ' ' + writer.type;
      const locations = result.get(key) ?? [];
      const label = owner ?? 'unknown event type';
      locations.push(file + ':' + writer.line + ' (' + label + ')');
      result.set(key, locations);
    }
  }
  return result;
}

const separator = '#';

/** Keep the operation and event attached to their file when checking a rename. */
function sourcePath(site) {
  return site.slice(0, site.indexOf(separator));
}

/** Match each deleted file once, even if several operations in it have exceptions. */
function movedWriters(previous, found, moves) {
  const removed = new Map();
  for (const site of Object.keys(previous)) {
    const path = sourcePath(site);
    if (existsSync(path) || removed.has(path)) continue;
    const before = readAtBase(path);
    if (before !== undefined) removed.set(path, before);
  }
  for (const original of moves.values())
    removed.delete(original);
  for (const site of found.keys()) {
    if (!removed.size) break;
    const path = sourcePath(site);
    if (previous[site] || moves.has(path) || readAtBase(path) !== undefined) continue;
    const content = readFileSync(path, 'utf8');
    for (const [original, before] of removed) {
      if (!sameMovedModule(original, before, path, content)) continue;
      moves.set(path, original);
      removed.delete(original);
      break;
    }
  }
}

/** A move does not allow a different event or an additional call in the same operation. */
function priorCount(previous, moves, key) {
  const original = moves.get(sourcePath(key));
  const priorKey = original ? original + key.slice(key.indexOf(separator)) : key;
  return previous[priorKey] ?? 0;
}

/** No site can borrow an allowance from a different event, operation or file. */
function checkExceptions(found, problems) {
  const listed = JSON.parse(readFileSync(exceptions, 'utf8'));
  const base = readAtBase(exceptions);
  const previous = base === undefined ? undefined : JSON.parse(base);
  if (!listed || typeof listed !== 'object' || Array.isArray(listed)) {
    throw new Error('Expected event writer counts by site');
  }
  const moves = permissionWriters(found, problems);
  if (previous)
    movedWriters(previous, found, moves);
  const keys = new Set([...Object.keys(listed), ...found.keys()]);
  for (const key of keys) {
    const locations = found.get(key) ?? [];
    const count = listed[key] ?? 0;
    if (!Number.isSafeInteger(count) || count <= 0 || count !== locations.length) {
      problems.push(key + ': recorded ' + count + ', found ' + locations.length, ...locations);
    }
    if (previous) {
      const prior = movedDeparture(key, previous, listed) ? 1 : priorCount(previous, moves, key);
      const problem = mustNotRise(key, prior, count);
      if (problem) problems.push(problem);
    }
  }
}

const problems = [];
const ownership = readOwnership(problems);
const found = violations(ownership);
checkExceptions(found, problems);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Checked ' + ownership.owners.size + ' event owners with ' +
    found.size + ' recorded writer exceptions.');
}
