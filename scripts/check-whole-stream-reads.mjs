import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { sameImplementation, sameAfterListMove } from './whole-stream-moves.mjs';
import { baseCommit, readAtBase, mustNotRise } from './ci/baseline.mjs';

const baselinePath = 'scripts/whole-stream-reads.json';
const rebuildFiles = [
  'libs/projections/src/runner.ts',
  'apps/ops/src/replay.ts',
  'libs/authz/src/rebuild.ts',
];

/** Include future apps automatically and leave test fixtures outside the count. */
function isProductFile(file) {
  if (!file.endsWith('.ts') || /\.(test|spec)\.ts$/.test(file)) {
    return false;
  }
  const parts = file.split('/');
  return ['apps', 'libs'].includes(parts[0]) && parts[2] === 'src';
}

/** Identify a literal starting position of one. */
function isOne(node) {
  return node !== undefined && ts.isNumericLiteral(node) && node.text === '1';
}

/** Count stream reads from the start, including the default position. */
function isWholeStreamRead(node) {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'readStream') {
    return false;
  }
  const second = node.arguments[1];
  if (node.arguments.length === 1 || isOne(second)) {
    return true;
  }
  return second !== undefined && ts.isIdentifier(second) && second.text === 'undefined';
}

/** Recognise the shared reader at its definition as well as its call sites. */
function isReaderDeclaration(declaration) {
  if (!ts.isFunctionDeclaration(declaration)) return false;
  if (declaration.name?.text === 'history') return true;
  // Follow the reader even if its defining export changes name.
  const source = declaration.getSourceFile();
  return source.fileName.endsWith('/event-history.ts') && containsStreamRead(declaration);
}

/** Find the underlying read even inside a collection loop. */
function containsStreamRead(node) {
  if (ts.isCallExpression(node) && isWholeStreamRead(node)) return true;
  return ts.forEachChild(node, containsStreamRead);
}

/** Keep direct aliases visible even when the package is unavailable. */
function importsHistory(declaration) {
  if (!ts.isImportSpecifier(declaration)) return false;
  return (declaration.propertyName ?? declaration.name).text === 'history';
}

/** Resolve local aliases, namespace imports and re-exports without looping. */
function refersToHistory(expression, checker, visited = new Set()) {
  if (ts.isIdentifier(expression) && expression.text === 'history') return true;
  if (!ts.isIdentifier(expression) && !ts.isPropertyAccessExpression(expression)) return false;
  const reference = checker.getSymbolAtLocation(expression);
  if (!reference || visited.has(reference)) return false;
  visited.add(reference);
  if (reference.declarations?.some(importsHistory)) return true;
  const target = reference.flags & ts.SymbolFlags.Alias
    ? checker.getAliasedSymbol(reference)
    : reference;
  for (const declaration of target.declarations ?? []) {
    if (isReaderDeclaration(declaration)) return true;
    if (ts.isVariableDeclaration(declaration) && declaration.initializer &&
      refersToHistory(declaration.initializer, checker, visited)) return true;
  }
  return false;
}

/** Check each supported way of reading a complete stream. */
function isWholeStreamCall(node, checker) {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  if (isWholeStreamRead(node)) return true;
  if (ts.isIdentifier(callee) && callee.text === 'readEvents') return isOne(node.arguments[1]);
  return refersToHistory(callee, checker);
}

/** Collect source locations for the count and the failure report. */
function readLocations(source, checker) {
  const locations = [];
  /** Report each call once, even when an import has several names. */
  function visit(node) {
    if (isWholeStreamCall(node, checker)) {
      const position = source.getLineAndCharacterOfPosition(node.getStart(source));
      locations.push(`${source.fileName}:${position.line + 1}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return locations;
}

/** Include tracked and new source files, excluding local deletions. */
function productFiles() {
  const options = { encoding: 'utf8' };
  const argumentsList = ['ls-files', '--cached', '--others', '--exclude-standard', '-z'];
  const output = execFileSync('git', argumentsList, options);
  const paths = new Set(output.split('\0'));
  const files = [];
  for (const path of paths) {
    if (isProductFile(path) && existsSync(path)) files.push(path);
  }
  return files;
}

/** Bind workspace imports without following dependencies outside the product files. */
function scanReads() {
  const files = productFiles();
  const program = ts.createProgram(files, {
    noLib: true, types: [], noResolve: true,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: { '@opencrane/*': ['./libs/*/src/index.ts'] },
  });
  const checker = program.getTypeChecker();
  const reads = new Map();
  for (const file of files) {
    const locations = readLocations(program.getSourceFile(file), checker);
    if (locations.length > 0) reads.set(file, locations);
  }
  return { program, reads };
}

/** Reject malformed records before comparing allowances. */
function invalidBaseline(detail) {
  throw new Error(`Invalid whole-stream baseline: ${detail}`);
}

/** Require a map of paths rather than an indexed list. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Keep each replay exception tied to a readable explanation. */
function isOneLineReason(reason) {
  return typeof reason === 'string' && reason.trim() !== '' &&
    !reason.includes('\n') && !reason.includes('\r');
}

/** Reserve replay allowances for the three named recovery paths. */
function validateRebuild(entries, known) {
  const files = Object.keys(entries);
  if (files.length !== rebuildFiles.length) {
    invalidBaseline('expected exactly three rebuild files');
  }
  for (const file of rebuildFiles) {
    const entry = entries[file];
    if (!isRecord(entry)) {
      invalidBaseline(`missing rebuild file: ${file}`);
    }
    if (Object.hasOwn(known, file)) {
      invalidBaseline(`file in both lists: ${file}`);
    }
    if (!Number.isSafeInteger(entry.count) || entry.count < 0) {
      invalidBaseline(file);
    }
    if (!isOneLineReason(entry.reason)) {
      invalidBaseline(file);
    }
  }
}

/** Validate every recorded count, including the base used for comparison. */
function validateBaseline(baseline) {
  if (!isRecord(baseline) || !isRecord(baseline.known) || !isRecord(baseline.rebuild)) {
    invalidBaseline('expected known and rebuild maps');
  }
  for (const [file, count] of Object.entries(baseline.known)) {
    if (!isProductFile(file) || !Number.isSafeInteger(count) || count <= 0) {
      invalidBaseline(file);
    }
  }
  validateRebuild(baseline.rebuild, baseline.known);
}

/** Give both lists the same count representation after validation. */
function recordedCounts(baseline) {
  const counts = new Map(Object.entries(baseline.known));
  for (const [file, entry] of Object.entries(baseline.rebuild)) {
    counts.set(file, entry.count);
  }
  return counts;
}

/** Require exact counts so a removed read cannot leave a spare allowance. */
function checkCounts(baseline, reads) {
  const counts = recordedCounts(baseline);
  const files = new Set([...counts.keys(), ...reads.keys()]);
  const problems = [];
  for (const file of files) {
    const locations = reads.get(file) ?? [];
    const recorded = counts.get(file) ?? 0;
    if (locations.length === recorded) {
      continue;
    }
    problems.push(`${file}: recorded ${recorded}, found ${locations.length}; update removed reads`);
    problems.push(...locations);
  }
  return problems;
}

/** Only deleted files with recorded reads can supply a move. */
function removedFiles(previous) {
  const removed = new Map();
  for (const [file, count] of Object.entries(previous.known)) {
    if (existsSync(file)) continue;
    const content = readAtBase(file);
    if (content !== undefined) removed.set(file, { count, content });
  }
  return removed;
}

/** Match the unchanged implementation at a fresh path and consume each allowance at most once. */
function consumesMove(file, count, removed, program) {
  if (!removed.size || !existsSync(file) || readAtBase(file) !== undefined) return false;
  const content = readFileSync(file, 'utf8');
  for (const [oldFile, old] of removed) {
    if (old.count !== count) continue;
    if (sameImplementation(old.content, content) ||
        sameAfterListMove(old.content, program, file)) {
      removed.delete(oldFile);
      return true;
    }
  }
  return false;
}

/** Forbid increases per path and require one deleted source for each new entry. */
function compareWithBase(baseline, program) {
  if (!baseCommit()) return [];
  const previous = readAtBase(baselinePath);
  if (previous === undefined) return [];
  const before = JSON.parse(previous);
  validateBaseline(before);
  const removed = removedFiles(before);
  const prior = recordedCounts(before);
  const problems = [];
  // Rebuild paths are fixed by validateBaseline. Never lend their counts to product code.
  for (const [file, count] of recordedCounts(baseline)) {
    if (!prior.has(file)) {
      if (!consumesMove(file, count, removed, program)) {
        problems.push(`${file}: new baseline entry in known`);
      }
      continue;
    }
    const problem = mustNotRise(file, prior.get(file), count);
    if (problem) problems.push(problem);
  }
  return problems;
}

/** Report product and rebuild reads separately. */
function printTotals(baseline) {
  let knownTotal = 0;
  let rebuildTotal = 0;
  for (const count of Object.values(baseline.known)) {
    knownTotal += count;
  }
  for (const entry of Object.values(baseline.rebuild)) {
    rebuildTotal += entry.count;
  }
  console.log(`Whole-stream reads — known: ${knownTotal}; rebuild: ${rebuildTotal}.`);
}

/** Check both the source and the change from the base revision. */
function main() {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  validateBaseline(baseline);
  const { program, reads } = scanReads();
  const problems = checkCounts(baseline, reads);
  problems.push(...compareWithBase(baseline, program));
  printTotals(baseline);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  }
}

main();
